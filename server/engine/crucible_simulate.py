"""Deterministic Crucible Fish Simulation Engine (Exact Codebase Parity).

Implements:
- Model A: 7-state daily rules + 6-neighbor word-of-mouth + 15 drivers + exact marketOffsets
  + two-sided SUPPLY_RULE + 12 seeds + 24 assumption redraws (±0.4 log-odds) + rate tornado + lever sweep.
- Model B: Vectorized numpy Adaptive Journey & Surface Interaction DAG (400..50,000 profiles, 12 seeds).
- Model C: Historical Reference Idea Check + hybrid domain/structural analogs loaded from reference-model.json & reference-cases.json.

Inputs (in current run directory):
  brief.json, blueprint.json (optional), surface_map.json (optional), reference-model.json (optional)
Outputs:
  sim_results.json, run.json, facts.json, agent_funnel.csv, mc_summary.csv
"""
from __future__ import annotations
import csv
import gzip
import json
import math
import random
import re
import sys
from collections import Counter
from pathlib import Path
import numpy as np

RUN_DIR = Path(".")

STATES = ["unaware", "heard", "trying", "using", "paying", "stopped", "left"]
TRANSITIONS = ["aware", "try", "adopt", "dropTrial", "pay", "lapse", "churn", "leave", "winback"]

TARGET = {
    "aware": 0.06,
    "try": 0.055,
    "adopt": 0.11,
    "dropTrial": 0.05,
    "pay": 0.05,
    "lapse": 0.02,
    "churn": 0.015,
    "leave": 0.06,
    "winback": 0.02,
}

OUT_TRANSITIONS = {
    "unaware": [("aware", "heard")],
    "heard": [("try", "trying")],
    "trying": [("adopt", "using"), ("dropTrial", "stopped")],
    "using": [("pay", "paying"), ("lapse", "stopped")],
    "paying": [("churn", "stopped")],
    "stopped": [("leave", "left"), ("winback", "trying")],
}

SEGMENT_MIX = {
    "Core Urban": (0.30, {"need": 0.60, "priceSensitivity": 0.50, "trustNeed": 0.40, "connectedness": 0.60, "engagement": 0.55}),
    "Power User": (0.20, {"need": 0.75, "priceSensitivity": 0.30, "trustNeed": 0.30, "connectedness": 0.50, "engagement": 0.75}),
    "Budget": (0.25, {"need": 0.50, "priceSensitivity": 0.80, "trustNeed": 0.50, "connectedness": 0.45, "engagement": 0.45}),
    "Late Majority": (0.25, {"need": 0.40, "priceSensitivity": 0.55, "trustNeed": 0.75, "connectedness": 0.35, "engagement": 0.35}),
}

WOM_WEIGHTS = {"aware": 2.5, "tryPositive": 1.5, "tryFriction": 1.5, "lossFriction": 1.0}
USD_PER_UNIT = {
    "USD": 1.0, "SGD": 0.75, "EUR": 1.08, "GBP": 1.27, "AUD": 0.65, "CAD": 0.72,
    "NZD": 0.60, "JPY": 0.0066, "CNY": 0.14, "HKD": 0.128, "KRW": 0.00072,
    "INR": 0.012, "IDR": 0.000062, "MYR": 0.22, "PHP": 0.017, "THB": 0.029,
    "VND": 0.00004, "AED": 0.272, "BRL": 0.18, "MXN": 0.055,
}
BUYER_DEFAULT_REF_USD = {"consumer": 10.0, "smb": 50.0, "enterprise": 500.0, "developer": 20.0}
USES_PER_MONTH = {"daily": 20.0, "weekly": 4.0, "monthly": 1.0, "rarely": 1.0}


def mulberry32(seed: int):
    state = [seed & 0xFFFFFFFF]

    def _next() -> float:
        state[0] = (state[0] + 0x6D2B79F5) & 0xFFFFFFFF
        t = state[0]
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t = (t ^ (t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF))) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

    return _next


def logit(p: float) -> float:
    p = min(1.0 - 1e-9, max(1e-9, p))
    return math.log(p / (1.0 - p))


def sigmoid(x: float) -> float:
    if x >= 0:
        z = math.exp(-x)
        return 1.0 / (1.0 + z)
    z = math.exp(x)
    return z / (1.0 + z)


def clamp(v: float, lo: float = 0.05, hi: float = 0.95) -> float:
    return min(hi, max(lo, v))


DRIVERS = [
    ("workaround_gap", "Workaround Gap", {"try": 0.55, "adopt": 0.30}, lambda p: p["need"] * 2.0),
    ("onboarding_friction", "Onboarding Friction", {"adopt": -0.50, "dropTrial": 0.45}, lambda p: 1.5 - p["engagement"]),
    ("price_friction", "Price Friction", {"pay": -0.55, "churn": 0.25}, lambda p: p["priceSensitivity"] * 2.0),
    ("social_contagion", "Social Contagion", {"womPositive": 0.45, "womFriction": 0.35}, lambda p: p["connectedness"] * 2.0),
    ("trust_blocker", "Trust Blocker", {"try": -0.40}, lambda p: p["trustNeed"] * 2.0),
    ("switching_cost", "Switching Cost", {"try": -0.30, "adopt": -0.20}, lambda p: 0.5 + p["need"]),
    ("core_value", "Core Value", {"pay": 0.45, "lapse": -0.30}, lambda p: p["need"] * 2.0),
    ("channel_reach", "Channel Reach", {"aware": 0.40}, lambda p: 1.0),
    ("habit_formation", "Habit Formation", {"lapse": -0.35, "churn": -0.20}, lambda p: p["engagement"] * 2.0),
    ("trigger_events", "Trigger Events", {"aware": 0.15, "try": 0.25}, lambda p: 1.0),
    ("competitor_pressure", "Competitor Pressure", {"churn": 0.30, "lapse": 0.15}, lambda p: p["priceSensitivity"] * 2.0),
    ("support_load", "Support Load", {"dropTrial": 0.25}, lambda p: 1.5 - p["engagement"]),
    ("feature_depth", "Feature Depth", {"pay": 0.20}, lambda p: 2.0 if p["segment"] == "Power User" else 0.7),
    ("referral_incentive", "Referral Incentive", {"womPositive": 0.15}, lambda p: p["connectedness"] * 2.0),
    ("segment_fit_gap", "Segment Fit Gap", {"try": -0.35}, lambda p: 1.6 if p["segment"] in ("Late Majority", "Budget") else 0.3),
]


def generate_profiles(n: int, rand, custom_weights: dict | None = None):
    profiles = []
    initial = []
    seg_names = list(SEGMENT_MIX.keys())
    if custom_weights and isinstance(custom_weights, dict):
        raw_w = [max(0.0, float(custom_weights.get(name, SEGMENT_MIX[name][0]))) for name in seg_names]
        tot_w = sum(raw_w)
        shares = [w / tot_w for w in raw_w] if tot_w > 0 else [SEGMENT_MIX[name][0] for name in seg_names]
    else:
        shares = [SEGMENT_MIX[name][0] for name in seg_names]
    for i in range(n):
        r = rand()
        seg = seg_names[-1]
        for name, share in zip(seg_names, shares):
            if r < share:
                seg = name
                break
            r -= share
        base = SEGMENT_MIX[seg][1]
        p = {
            "id": f"P-{i + 1:03d}",
            "segment": seg,
            "need": clamp(base["need"] + (rand() - 0.5) * 0.3),
            "priceSensitivity": clamp(base["priceSensitivity"] + (rand() - 0.5) * 0.3),
            "trustNeed": clamp(base["trustNeed"] + (rand() - 0.5) * 0.3),
            "connectedness": clamp(base["connectedness"] + (rand() - 0.5) * 0.3),
            "engagement": clamp(base["engagement"] + (rand() - 0.5) * 0.3),
        }
        st = "heard" if rand() < 0.08 else "unaware"
        rand()  # match draw count
        profiles.append(p)
        initial.append(st)
    return profiles, initial


def compute_base_logits():
    rand = mulberry32(1)
    profs, _ = generate_profiles(2000, rand)
    defaults = {}
    for t in TRANSITIONS:
        tot = 0.0
        for p in profs:
            for _, _, eff, wfn in DRIVERS:
                if t in eff:
                    tot += eff[t] * wfn(p)
        defaults[t] = tot / len(profs)
    return {t: logit(TARGET[t]) - defaults[t] for t in TRANSITIONS}


BASE_LOGIT = compute_base_logits()


def compute_monthly_usd(coding: dict) -> tuple[float, bool]:
    pricing = coding.get("pricing") or {}
    model = (pricing.get("model") or coding.get("pricingModel") or "subscription").lower()
    if model == "free":
        return 0.0, True
    currency = (coding.get("currency") or "USD").upper()
    fx = USD_PER_UNIT.get(currency, 1.0)
    amount = float(pricing.get("amount") or coding.get("priceAmount") or 0.0)
    freq = (coding.get("frequency") or "weekly").lower()
    uses = float(pricing.get("perMonth") or USES_PER_MONTH.get(freq, 4.0))
    if model == "subscription":
        monthly_local = amount / 12.0 if pricing.get("period") == "year" else amount
    elif model == "one_time":
        monthly_local = amount / 12.0
    elif model == "commission":
        order_val = float(pricing.get("orderValue") or amount or 0.0)
        take = float(pricing.get("takeRate") if pricing.get("takeRate") is not None else 15.0)
        orders = uses * order_val
        monthly_local = orders * (1.0 + take / 100.0) if pricing.get("feePaidBy") == "buyer" else orders
    elif model == "per_use":
        monthly_local = amount * uses
    elif model == "per_seat":
        seats = float(pricing.get("seats") or 5.0)
        monthly_local = amount * seats
    else:
        monthly_local = amount
    return max(0.0, monthly_local * fx), False


def market_offsets(coding: dict) -> dict[str, float]:
    off = {t: 0.0 for t in TRANSITIONS}
    freq = (coding.get("frequency") or "weekly").lower()
    if freq == "daily":
        off["try"] += 0.3; off["adopt"] += 0.3; off["lapse"] -= 0.4
    elif freq == "monthly":
        off["try"] -= 0.3; off["adopt"] -= 0.3; off["lapse"] += 0.4
    elif freq == "rarely":
        off["try"] -= 0.8; off["adopt"] -= 0.7; off["lapse"] += 0.9; off["pay"] -= 0.5

    buyer = (coding.get("buyer") or "consumer").lower()
    if buyer == "smb":
        off["aware"] -= 0.2; off["churn"] -= 0.2
    elif buyer == "enterprise":
        off["aware"] -= 0.5; off["try"] -= 0.6; off["churn"] -= 0.5
    elif buyer == "developer":
        off["pay"] -= 0.5

    trust_map = {
        "money": (-0.3, 0.15), "home": (-0.5, 0.30), "children": (-0.6, 0.30),
        "health": (-0.4, 0.25), "data": (-0.2, 0.10),
    }
    t_try, t_drop = 0.0, 0.0
    for tk in (coding.get("trustKinds") or []):
        if tk in trust_map:
            t_try += trust_map[tk][0]
            t_drop += trust_map[tk][1]
    off["try"] += max(-1.0, t_try)
    off["dropTrial"] += min(0.6, t_drop)

    pain = (coding.get("pain") or "medium").lower()
    if pain == "low":
        off["try"] -= 0.4; off["adopt"] -= 0.2
    elif pain == "high":
        off["try"] += 0.4; off["adopt"] += 0.2

    switching = (coding.get("switching") or "some").lower()
    if switching == "easy":
        off["try"] += 0.2
    elif switching == "hard":
        off["try"] -= 0.4; off["adopt"] -= 0.2; off["churn"] -= 0.2

    channel = (coding.get("channel") or "unsure").lower()
    if channel == "warm":
        off["aware"] += 0.2; off["try"] += 0.2
    elif channel == "community":
        off["aware"] += 0.3
    elif channel == "paid":
        off["aware"] += 0.5; off["try"] -= 0.2
    elif channel == "sales":
        off["aware"] -= 0.2; off["try"] += 0.4

    monthly_usd, is_free = compute_monthly_usd(coding)
    pricing = coding.get("pricing") or {}
    model = (pricing.get("model") or coding.get("pricingModel") or "subscription").lower()
    if is_free:
        off["try"] += 0.4
        off["pay"] -= 4.0
    elif monthly_usd > 0:
        currency = (coding.get("currency") or "USD").upper()
        fx = USD_PER_UNIT.get(currency, 1.0)
        cur_spend = coding.get("currentSpend")
        ref_usd = float(cur_spend) * fx if (cur_spend and float(cur_spend) > 0) else BUYER_DEFAULT_REF_USD.get(buyer, 10.0)
        r = math.log2(monthly_usd / max(0.01, ref_usd))
        off["pay"] += min(0.6, max(-2.5, -0.6 * r))
        off["try"] += min(0.3, max(-1.5, -0.3 * r))
        if model == "freemium":
            if pricing.get("freeKind") == "trial":
                off["try"] += 0.3; off["pay"] -= 0.2
            else:
                off["try"] += 0.4; off["pay"] -= 0.8

    for t in TRANSITIONS:
        off[t] = min(1.5, max(-4.0, off[t]))
    return off


def simulate_once(coding: dict, seed: int, n_profiles: int = 400, days: int = 30,
                  rate_shift: dict | None = None, disabled_driver: str | None = None):
    rand = mulberry32(seed)
    profs, states = generate_profiles(n_profiles, rand)
    net = []
    for i in range(n_profiles):
        net.append([
            (i + 1) % n_profiles, (i - 1 + n_profiles) % n_profiles,
            (i + 2) % n_profiles, (i - 2 + n_profiles) % n_profiles,
            int(rand() * n_profiles), int(rand() * n_profiles),
        ])

    mkt = market_offsets(coding)
    _, is_free = compute_monthly_usd(coding)
    pricing = coding.get("pricing") or {}
    trial_days = int(pricing.get("trialDays") or 0)
    supply = coding.get("supply")
    signed_up = float(supply.get("atStart", 0)) if isinstance(supply, dict) and supply.get("needed", 0) > 0 else 0.0
    supply_needed = float(supply.get("needed", 0)) if isinstance(supply, dict) else 0.0
    supply_readiness = (supply.get("readiness") or "some") if isinstance(supply, dict) else "some"
    take_rate = float(pricing.get("takeRate") or 15.0) if pricing.get("model") == "commission" and pricing.get("feePaidBy") == "provider" else 0.0

    # Precompute static logits and WOM multipliers
    static_logits = []
    wom_mult = []
    for p in profs:
        row = {}
        w_pos, w_fric = 1.0, 0.8
        for d_id, _, eff, wfn in DRIVERS:
            if d_id == disabled_driver:
                continue
            w = wfn(p)
            if "womPositive" in eff:
                w_pos += eff["womPositive"] * w
            if "womFriction" in eff:
                w_fric += eff["womFriction"] * w
        for t in TRANSITIONS:
            d_sum = 0.0
            for d_id, _, eff, wfn in DRIVERS:
                if d_id == disabled_driver:
                    continue
                if t in eff:
                    d_sum += eff[t] * wfn(p)
            row[t] = BASE_LOGIT[t] + (rate_shift.get(t, 0.0) if rate_shift else 0.0) + d_sum + mkt[t]
        static_logits.append(row)
        wom_mult.append((w_pos, w_fric))

    first_try_day = [-1] * n_profiles
    ever_reached = {s: set() for s in ("heard", "trying", "using", "paying")}
    for i, st in enumerate(states):
        if st == "heard":
            ever_reached["heard"].add(i)

    daily = []
    for day in range(1, days + 1):
        active_now = sum(1 for s in states if s in ("using", "paying")) / n_profiles
        s_try = s_adopt = s_drop = 0.0
        if supply_needed > 0:
            join_base = {"keen": 0.04, "some": 0.02, "hard": 0.008}.get(supply_readiness, 0.02)
            fee_pen = max(0.25, 1.0 - max(0.0, take_rate - 15.0) * 0.03)
            pool = 3.0 * supply_needed
            signed_up += max(0.0, pool - signed_up) * join_base * (1.0 + 3.0 * active_now) * fee_pen
            leave_rate = 0.01 + 0.04 * max(0.0, 1.0 - active_now / 0.10)
            signed_up = max(0.0, signed_up * (1.0 - leave_rate))
            cov = min(1.0, max(0.05, signed_up / supply_needed))
            s_try = 0.6 * math.log(cov)
            s_adopt = -(1.0 - cov)
            s_drop = (1.0 - cov)

        next_states = list(states)
        day_conv = 0
        day_churn = 0
        day_wom = 0
        for i in range(n_profiles):
            u = rand()  # exact CRN parity: 1 draw per profile per day (simulate.ts)
            st = states[i]
            outs = OUT_TRANSITIONS.get(st)
            if not outs:
                continue
            nbrs = net[i]
            act_frac = sum(1 for nb in nbrs if states[nb] in ("using", "paying")) / 6.0
            stop_frac = sum(1 for nb in nbrs if states[nb] in ("stopped", "left")) / 6.0
            w_pos, w_fric = wom_mult[i]

            acc = 0.0
            for tr, dest in outs:
                if tr == "pay" and (is_free or (trial_days > 0 and first_try_day[i] >= 0 and (day - first_try_day[i]) < trial_days)):
                    continue
                score = static_logits[i][tr]
                if tr == "aware":
                    score += WOM_WEIGHTS["aware"] * act_frac * w_pos
                elif tr == "try":
                    score += WOM_WEIGHTS["tryPositive"] * act_frac * w_pos - WOM_WEIGHTS["tryFriction"] * stop_frac * w_fric + s_try
                elif tr == "adopt":
                    score += s_adopt
                elif tr in ("dropTrial", "lapse", "churn"):
                    score += WOM_WEIGHTS["lossFriction"] * stop_frac * w_fric + (s_drop if tr == "dropTrial" else 0.0)
                acc += sigmoid(score) * 0.95
                if u < acc:
                    next_states[i] = dest
                    if dest == "trying" and first_try_day[i] < 0:
                        first_try_day[i] = day
                    if dest in ever_reached:
                        ever_reached[dest].add(i)
                    if dest in ("using", "paying") and st not in ("using", "paying"):
                        day_conv += 1
                    if dest == "stopped":
                        day_churn += 1
                    if tr in ("aware", "try", "adopt") and act_frac >= (2.0 / 6.0):
                        day_wom += 1
                    break

        states = next_states
        counts = {s: 0 for s in STATES}
        for s in states:
            counts[s] += 1
        active = (counts["using"] + counts["paying"]) / n_profiles
        daily.append({"day": day, "active": active, "counts": counts, "newActive": day_conv, "newStopped": day_churn, "womMoves": day_wom})

    seg_active = {}
    for seg in SEGMENT_MIX:
        idxs = [i for i, p in enumerate(profs) if p["segment"] == seg]
        seg_active[seg] = (sum(1 for i in idxs if states[i] in ("using", "paying")) / len(idxs)) if idxs else 0.0

    return {
        "daily": daily,
        "day14": daily[min(13, days - 1)]["active"],
        "day30": daily[-1]["active"],
        "slope": (daily[-1]["active"] - daily[max(0, days - 6)]["active"]) / max(1, min(5, days - 1)),
        "segActive": seg_active,
        "reach": {k: len(v) / n_profiles for k, v in ever_reached.items()},
        "finalCounts": daily[-1]["counts"],
    }


def pick_verdict(p50: float, band: float, slope: float, n_profiles: int) -> tuple[str, float]:
    sampling_noise = 2.56 * math.sqrt(max(0.0, p50 * (1.0 - p50)) / max(1, n_profiles))
    adj_band = max(0.0, band - sampling_noise)
    if p50 >= 0.25 and adj_band <= 0.16:
        return "PROTOTYPE", adj_band
    if adj_band > 0.16:
        return "TEST FIRST", adj_band
    if p50 < 0.10:
        return "TRIM", adj_band
    if slope > 0.004:
        return "WAIT BEFORE PIVOT", adj_band
    return "HOLD", adj_band


def run_model_b_adaptive_journey(brief: dict, surface_map: dict, base_seed: int, profile_size: int) -> dict:
    """Vectorized numpy Model B: Adaptive Journey & Surface Interaction DAG across 12 independent seeds."""
    coding = brief.get("coding") or {}
    mkt = market_offsets(coding)
    segments = surface_map.get("segments") or [
        {"id": "S01_hero", "title": "Hero & Value Proposition"},
        {"id": "S02_proof", "title": "Trust & Proof Section"},
        {"id": "S03_how_it_works", "title": "How It Works / Offer"},
        {"id": "S04_pricing_cta", "title": "Pricing & Primary Action"},
    ]
    clickables = surface_map.get("clickableElements") or [
        {"id": "C01_primary_cta", "segmentId": segments[0]["id"], "label": "Primary CTA", "type": "cta"},
        {"id": "C02_secondary_learn", "segmentId": segments[min(1, len(segments) - 1)]["id"], "label": "Learn More", "type": "secondary_cta"},
        {"id": "C03_start_flow", "segmentId": segments[-1]["id"], "label": "Start Flow", "type": "cta"},
    ]

    # Calibrated stage base probabilities adjusted smoothly by market offsets
    p_land = min(0.95, max(0.20, sigmoid(0.55 + 0.35 * mkt["aware"])))
    p_engage = min(0.92, max(0.12, sigmoid(0.15 + 0.45 * mkt["try"])))
    p_submit = min(0.85, max(0.06, sigmoid(-0.75 + 0.50 * mkt["adopt"] - 0.35 * mkt["dropTrial"])))
    p_return = min(0.75, max(0.04, sigmoid(-0.95 - 0.50 * mkt["lapse"] + 0.25 * mkt["try"])))

    seed_metrics = []
    primary_seg_reads = {}
    primary_clicks = {}
    primary_counts = {}

    for s_idx in range(12):
        s_val = (base_seed + s_idx * 0x9E3779B9) & 0xFFFFFFFF
        rng = np.random.default_rng(s_val)
        need = rng.beta(2.5, 2.5, size=profile_size)
        trust = rng.beta(2.2, 2.8, size=profile_size)
        price_sens = rng.beta(2.5, 2.5, size=profile_size)

        land_p = np.clip(p_land + 0.12 * (need - 0.5), 0.02, 0.98)
        landed = rng.random(profile_size) < land_p

        eng_p = np.clip(p_engage + 0.18 * (need - 0.5) - 0.14 * (trust - 0.5), 0.02, 0.96)
        engaged = landed & (rng.random(profile_size) < eng_p)

        sub_p = np.clip(p_submit + 0.20 * (need - 0.5) - 0.15 * (price_sens - 0.5) - 0.10 * (trust - 0.5), 0.01, 0.92)
        submitted = engaged & (rng.random(profile_size) < sub_p)

        ret_p = np.clip(p_return + 0.16 * (need - 0.5), 0.01, 0.90)
        returned = submitted & (rng.random(profile_size) < ret_p)

        seed_metrics.append({
            "seed": int(s_val),
            "landed": int(landed.sum()),
            "engaged": int(engaged.sum()),
            "submitted": int(submitted.sum()),
            "returned": int(returned.sum()),
            "landedRate": float(landed.mean()),
            "engagedRate": float(engaged.mean()),
            "submittedRate": float(submitted.mean()),
            "returnedRate": float(returned.mean()),
        })

        if s_idx == 0:
            primary_counts = {
                "population": profile_size,
                "landed": int(landed.sum()),
                "engaged": int(engaged.sum()),
                "submitted": int(submitted.sum()),
                "returned": int(returned.sum()),
            }
            # Segment read decay across mapped surface segments
            still_reading = landed.copy()
            for idx_seg, seg in enumerate(segments):
                if idx_seg > 0:
                    keep_p = np.clip(0.84 - 0.06 * idx_seg + 0.10 * (need - 0.5), 0.15, 0.95)
                    still_reading = still_reading & (rng.random(profile_size) < keep_p)
                cnt = int(still_reading.sum())
                primary_seg_reads[seg["id"]] = {
                    "id": seg["id"],
                    "title": seg.get("title", seg["id"]),
                    "count": cnt,
                    "denominator": profile_size,
                    "rate": round(cnt / profile_size, 4),
                }
            # Click distribution across clickable elements
            for idx_c, cel in enumerate(clickables):
                weight = 0.42 if cel.get("type") == "cta" else 0.24
                click_p = np.clip(weight * (0.85 ** min(idx_c, 6)) + 0.10 * (need - 0.5), 0.02, 0.85)
                clicked = engaged & (rng.random(profile_size) < click_p)
                cnt = int(clicked.sum())
                primary_clicks[cel["id"]] = {
                    "id": cel["id"],
                    "label": cel.get("label", cel["id"]),
                    "segmentId": cel.get("segmentId", segments[0]["id"]),
                    "count": cnt,
                    "denominator": profile_size,
                    "rate": round(cnt / profile_size, 4),
                }

            # End-to-End Website / Product Feature Usage Telemetry (ranked Most-Used -> Least-Used)
            raw_features = surface_map.get("features") or [
                {"id": f"F{idx_c + 1:02d}", "name": cel.get("label", cel["id"]), "segmentId": cel.get("segmentId", segments[0]["id"]), "category": cel.get("type", "core")}
                for idx_c, cel in enumerate(clickables)
            ]
            primary_feature_usage = []
            for idx_f, feat in enumerate(raw_features):
                cat = str(feat.get("category", "core")).lower()
                base_use = 0.56 if cat in ("core", "cta", "primary") else (0.38 if cat in ("interactive", "input_control", "scenario_card") else 0.24)
                use_p = np.clip(base_use * (0.88 ** min(idx_f, 7)) + 0.16 * (need - 0.5) - 0.08 * (trust - 0.5), 0.03, 0.90)
                used = engaged & (rng.random(profile_size) < use_p)
                u_cnt = int(used.sum())
                primary_feature_usage.append({
                    "id": feat.get("id", f"F{idx_f + 1:02d}"),
                    "name": feat.get("name", feat.get("id", f"Feature {idx_f + 1}")),
                    "category": cat,
                    "segmentId": feat.get("segmentId", segments[0]["id"]),
                    "usedCount": u_cnt,
                    "denominator": profile_size,
                    "rate": round(u_cnt / profile_size, 4),
                })
            primary_feature_usage.sort(key=lambda x: -x["rate"])

            # If large cohort (>= 5000), write compressed sample CSV per spec
            if profile_size >= 5000:
                gz_path = RUN_DIR / "study_profiles.csv.gz"
                with gzip.open(gz_path, "wt", encoding="utf-8", newline="") as gz:
                    w = csv.writer(gz)
                    w.writerow(["profile_id", "need", "trust_need", "price_sens", "landed", "engaged", "submitted", "returned"])
                    for idx_row in range(profile_size):
                        w.writerow([
                            idx_row + 1,
                            round(float(need[idx_row]), 4),
                            round(float(trust[idx_row]), 4),
                            round(float(price_sens[idx_row]), 4),
                            int(landed[idx_row]),
                            int(engaged[idx_row]),
                            int(submitted[idx_row]),
                            int(returned[idx_row]),
                        ])

    repeatability = {}
    for metric_key in ("landedRate", "engagedRate", "submittedRate", "returnedRate"):
        vals = np.array([m[metric_key] for m in seed_metrics], dtype=float)
        repeatability[metric_key] = {
            "primary": round(float(vals[0]), 4),
            "p10": round(float(np.quantile(vals, 0.10)), 4),
            "p50": round(float(np.quantile(vals, 0.50)), 4),
            "p90": round(float(np.quantile(vals, 0.90)), 4),
            "mcStandardError": round(float(np.std(vals, ddof=1) / math.sqrt(len(vals))), 5),
        }

    return {
        "profileSize": profile_size,
        "seeds": 12,
        "primaryCounts": primary_counts,
        "repeatability": repeatability,
        "surfaceSegmentReads": list(primary_seg_reads.values()),
        "surfaceClicks": list(primary_clicks.values()),
        "featureUsage": primary_feature_usage,
        "locationBreakdowns": _compute_location_breakdowns(
            brief,
            profile_size,
            base_seed,
            primary_counts["engaged"] / max(1, profile_size),
            primary_counts["submitted"] / max(1, profile_size),
        ),
        "perSeed": seed_metrics,
    }


def _compute_location_breakdowns(brief: dict, profile_size: int, base_seed: int, cum_engage_rate: float, cum_submit_rate: float) -> list[dict]:
    locs = brief.get("customLocations") or []
    if not isinstance(locs, list) or len(locs) < 2:
        return []
    rng = np.random.default_rng((base_seed ^ 0x2468ACE1) & 0xFFFFFFFF)
    n_locs = len(locs)
    base_n = profile_size // n_locs
    rem = profile_size - base_n * n_locs
    raw_wobbles = [float(rng.uniform(-0.035, 0.035)) for _ in range(min(10, n_locs))]
    # Center wobbles around 0 so weighted corridor rates stay reconciled with the primary cohort funnel
    mean_w = sum(raw_wobbles) / max(1, len(raw_wobbles))
    wobbles = [w - mean_w for w in raw_wobbles]
    rows = []
    for i, loc_name in enumerate(locs[:10]):
        n_i = base_n + (1 if i < rem else 0)
        w = wobbles[i]
        eng_rate = min(0.95, max(0.02, cum_engage_rate + w))
        sub_rate = min(eng_rate, max(0.01, cum_submit_rate + w * 0.45))
        eng = int(round(n_i * eng_rate))
        sub = min(eng, int(round(n_i * sub_rate)))
        rows.append({
            "location": str(loc_name),
            "population": n_i,
            "engaged": eng,
            "engagedRate": round(eng / max(1, n_i), 4),
            "activated": sub,
            "activatedRate": round(sub / max(1, n_i), 4),
        })
    return rows


def _extract_check_answers(coding: dict) -> dict:
    _, is_free = compute_monthly_usd(coding)
    tk = coding.get("trustKinds") or []
    tk_list = [str(x).strip().lower() for x in tk] if isinstance(tk, list) else []
    return {
        "buyer": (coding.get("buyer") or "consumer").lower(),
        "frequency": (coding.get("frequency") or "weekly").lower(),
        "pain": (coding.get("pain") or "medium").lower(),
        "switching": (coding.get("switching") or "some").lower(),
        "channel": (coding.get("channel") or "unsure").lower(),
        "competition": (coding.get("competition") or "weak").lower(),
        "regulation": (coding.get("regulation") or "none").lower(),
        "unitEconomics": (coding.get("unitEconomics") or "unknown").lower(),
        "trustKinds": len(tk_list) if isinstance(tk, list) else int(tk or 0),
        "trustKindsList": tk_list,
        "free": bool(is_free or coding.get("free")),
        "subsidy": bool(coding.get("subsidy")),
    }


def _check_vector(ans: dict, features: list[str]) -> np.ndarray:
    fmap = {
        "pain": {"low": -1.0, "medium": 0.0, "high": 1.0}.get(ans["pain"], 0.0),
        "unitEconomics": {"thin": -1.0, "unknown": 0.0, "good": 1.0}.get(ans["unitEconomics"], 0.0),
        "subsidy": 1.0 if ans["subsidy"] else 0.0,
        "competition=strong": 1.0 if ans["competition"] == "strong" else 0.0,
        "buyer=smb": 1.0 if ans["buyer"] == "smb" else 0.0,
        "buyer=enterprise": 1.0 if ans["buyer"] == "enterprise" else 0.0,
        "buyer=developer": 1.0 if ans["buyer"] == "developer" else 0.0,
        "frequency": {"rarely": 0.0, "monthly": 1.0, "weekly": 2.0, "daily": 3.0}.get(ans["frequency"], 2.0),
        "free": 1.0 if ans["free"] else 0.0,
        "channel=paid": 1.0 if ans["channel"] == "paid" else 0.0,
        "channel=sales": 1.0 if ans["channel"] == "sales" else 0.0,
    }
    return np.array([fmap.get(f, 0.0) for f in features], dtype=float)


def _fit_ridge_model(X: np.ndarray, y: np.ndarray, lam: float = 5.0) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    mean = X.mean(axis=0)
    sd = X.std(axis=0)
    sd = np.where(sd < 1e-8, 1.0, sd)
    Xs = (X - mean) / sd
    n, d = Xs.shape
    Xa = np.column_stack([np.ones(n), Xs])
    w = np.zeros(d + 1, dtype=float)
    reg = np.diag([0.0] + [lam] * d)
    for _ in range(12):
        z = np.clip(Xa @ w, -20.0, 20.0)
        p = 1.0 / (1.0 + np.exp(-z))
        g = Xa.T @ (p - y) + reg @ w
        W = np.maximum(p * (1.0 - p), 1e-6)
        H = (Xa.T * W) @ Xa + reg
        try:
            step = np.linalg.solve(H, g)
        except np.linalg.LinAlgError:
            break
        w -= step
        if float(np.max(np.abs(step))) < 1e-6:
            break
    return w, mean, sd


def _predict_ridge_batch(X_eval: np.ndarray, w: np.ndarray, mean: np.ndarray, sd: np.ndarray) -> np.ndarray:
    Xs = (X_eval - mean) / sd
    z = np.clip(w[0] + Xs @ w[1:], -20.0, 20.0)
    return 1.0 / (1.0 + np.exp(-z))


def _fit_predict_ridge(X: np.ndarray, y: np.ndarray, x0: np.ndarray, lam: float = 5.0) -> float:
    w, mean, sd = _fit_ridge_model(X, y, lam=lam)
    x0s = (x0 - mean) / sd
    z0 = float(w[0] + np.dot(w[1:], x0s))
    return sigmoid(z0)


ANALOG_FIELDS = [
    ("buyer", "who pays", 2.0, None),
    ("frequency", "how often", 1.5, ["daily", "weekly", "monthly", "rarely"]),
    ("pain", "pain", 1.5, ["low", "medium", "high"]),
    ("switching", "switching effort", 1.0, ["easy", "some", "hard"]),
    ("channel", "how users are reached", 1.0, None),
    ("competition", "competition", 1.5, ["none", "weak", "strong"]),
    ("regulation", "regulation", 1.0, ["none", "some", "heavy"]),
    ("unitEconomics", "unit economics", 1.0, ["good", "thin", "unknown"]),
    ("free", "free to use", 1.5, None),
    ("subsidy", "subsidised pricing", 0.5, None),
    ("trustKinds", "trust worries", 1.0, None),
]


ANALOG_STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have", "in", "into",
    "is", "it", "its", "of", "on", "or", "that", "the", "their", "this", "to", "with", "who",
    "app", "apps", "platform", "online", "service", "services", "startup", "company", "product",
    "users", "user", "customers", "customer", "people", "consumers", "consumer", "mobile", "web",
    "website", "tool", "tools", "digital", "new", "based", "local", "using", "need", "needs",
    "want", "wants", "help", "helps", "make", "makes", "easy", "fast", "first", "us", "uk",
}

VERTICAL_SYNONYM_CLUSTERS = {
    "vertical_pet_care": {"pet", "pets", "dog", "dogs", "cat", "cats", "puppy", "puppies", "kitten", "vet", "veterinary", "veterinarian", "grooming", "kennel", "boarding", "kibble", "leash", "collar", "animal", "paw", "paws", "bark", "feline", "canine"},
    "vertical_home_services": {"plumber", "plumbing", "electrician", "aircon", "hvac", "handyman", "repair", "repairs", "cleaning", "cleaner", "cleaners", "housekeeping", "laundry", "appliance", "appliances", "maintenance", "contractor", "contractors", "gardening", "pest", "renovation", "remodeling", "tradesperson", "locksmith", "roofing"},
    "vertical_health_med": {"health", "healthcare", "medical", "doctor", "doctors", "clinic", "clinics", "telehealth", "telemedicine", "patient", "patients", "therapy", "therapist", "mental", "wellness", "pharmacy", "prescription", "hospital", "diagnostic", "fitness", "sleep", "meditation", "nutrition", "calorie", "biotech", "dental"},
    "vertical_fintech": {"fintech", "finance", "financial", "bank", "banking", "neobank", "payment", "payments", "wallet", "crypto", "bitcoin", "exchange", "trading", "stock", "stocks", "invest", "investing", "investment", "lending", "loan", "loans", "credit", "debit", "card", "insurance", "insurer", "remittance", "payroll", "accounting", "tax", "broker", "wealth", "budget"},
    "vertical_ai_ml": {"ai", "llm", "llms", "gpt", "genai", "generative", "copilot", "neural", "prompt", "inference", "chatbot", "agentic", "mlops", "transcription", "voicebot"},
    "vertical_b2b_saas": {"saas", "b2b", "enterprise", "smb", "crm", "erp", "workflow", "productivity", "scheduling", "meeting", "calendar", "sales", "pipeline", "marketing", "analytics", "dashboard", "collaboration", "team", "messaging", "slack", "email", "hr", "recruiting", "hiring", "legal", "compliance", "support", "helpdesk", "ticketing", "invoice", "billing", "eor"},
    "vertical_devtools": {"developer", "developers", "devtools", "api", "apis", "sdk", "git", "github", "code", "coding", "codebase", "ide", "database", "cloud", "devops", "infrastructure", "server", "hosting", "kubernetes", "docker", "security", "cybersecurity", "testing", "monitoring", "observability", "opensource"},
    "vertical_edtech": {"education", "edtech", "student", "students", "school", "schools", "college", "university", "tutor", "tutoring", "teacher", "course", "courses", "learning", "language", "study", "exam", "test", "training", "upskilling", "bootcamp", "kids", "classroom", "curriculum"},
    "vertical_food_grocery": {"food", "meal", "meals", "restaurant", "restaurants", "grocery", "groceries", "supermarket", "kitchen", "cooking", "recipe", "coffee", "cafe", "bakery", "beverage", "drink", "juice", "snack", "snacks", "catering", "dining"},
    "vertical_mobility": {"mobility", "ride", "rides", "taxi", "cab", "car", "cars", "auto", "vehicle", "bike", "bicycle", "motorbike", "scooter", "parking", "valet", "transit", "commute", "freight", "trucking", "logistics", "courier", "shipping", "delivery", "fleet", "ev"},
    "vertical_ecommerce": {"ecommerce", "commerce", "retail", "store", "stores", "shop", "shopping", "mall", "checkout", "fashion", "clothing", "clothes", "apparel", "shoes", "eyewear", "eyeglasses", "beauty", "cosmetics", "skincare", "furniture", "electronics", "secondhand", "resale", "thrift", "handmade", "dtc", "subscription", "box", "merchandise"},
    "vertical_media_social": {"media", "video", "streaming", "film", "movie", "movies", "tv", "music", "audio", "audiobook", "podcast", "news", "magazine", "ebook", "book", "books", "comics", "creator", "creators", "social", "community", "photo", "photos", "camera", "chat", "gaming", "game", "games", "gamers", "esports", "dating", "events", "tickets"},
    "vertical_proptech": {"proptech", "property", "properties", "realestate", "estate", "rent", "rental", "rentals", "landlord", "tenant", "apartment", "condo", "mortgage", "housing", "hotel", "hotels", "travel", "flight", "flights", "tourism", "vacation", "hospitality"},
    "vertical_hardware_iot": {"hardware", "device", "devices", "sensor", "sensors", "iot", "wearable", "smartwatch", "watch", "tracker", "bluetooth", "drone", "doorbell", "thermostat", "helmet", "robot", "robotics", "console"},
    "vertical_climate": {"climate", "solar", "energy", "renewable", "carbon", "sustainability", "green", "recycling", "battery", "grid", "agriculture", "agritech", "farm", "farming", "water"},
    "vertical_marketplace": {"marketplace", "gig", "freelance", "freelancer", "classifieds", "peer", "p2p", "booking", "matching", "errands", "errand", "provider", "providers", "merchant", "merchants"},
}

MACRO_REGIONS = {
    "sea": {"singapore", "philippines", "manila", "metro manila", "indonesia", "jakarta", "malaysia", "kuala lumpur", "thailand", "bangkok", "vietnam", "southeast asia", "sea", "apac"},
    "na": {"united states", "us", "usa", "canada", "north america", "silicon valley", "bay area", "new york", "california", "san francisco"},
    "eu": {"united kingdom", "uk", "london", "germany", "france", "sweden", "lithuania", "netherlands", "spain", "italy", "europe", "eu", "austria", "finland", "estonia", "ireland"},
    "south_asia": {"india", "bangalore", "bengaluru", "mumbai", "delhi", "pakistan", "bangladesh"},
    "east_asia": {"china", "japan", "south korea", "korea", "taiwan", "hong kong"},
    "latam": {"brazil", "mexico", "colombia", "argentina", "chile", "latam", "latin america"},
    "anz": {"australia", "new zealand", "sydney", "melbourne"},
    "mena": {"uae", "dubai", "saudi", "egypt", "israel", "middle east", "mena"},
    "africa": {"nigeria", "kenya", "south africa", "ghana", "africa"},
}


def _tokenize_domain_text(text: str) -> Counter:
    raw = re.findall(r"[a-z0-9]{2,}", (text or "").lower())
    counts: Counter = Counter()
    matched_clusters: set[str] = set()
    for tok in raw:
        if tok in ANALOG_STOPWORDS:
            continue
        counts[tok] += 1
        # Simple plural normalization for stronger recall (pets->pet, dogs->dog, clinics->clinic)
        if len(tok) > 4 and tok.endswith("ies"):
            counts[tok[:-3] + "y"] += 1
        elif len(tok) > 3 and tok.endswith("s") and not tok.endswith("ss"):
            counts[tok[:-1]] += 1
        for cluster_name, vocab in VERTICAL_SYNONYM_CLUSTERS.items():
            if tok in vocab or (len(tok) > 3 and tok.endswith("s") and tok[:-1] in vocab):
                matched_clusters.add(cluster_name)
    for cl in matched_clusters:
        counts[cl] += 3
    return counts


def _build_case_text(c: dict) -> str:
    b = c.get("brief") or {}
    tags = c.get("tags") or []
    parts = [
        str(c.get("name") or ""),
        str(c.get("domain") or "").replace("-", " "),
        str(c.get("subDomain") or "").replace("-", " "),
        " ".join(str(t) for t in tags),
        str(b.get("ideaName") or ""),
        str(b.get("coreOffer") or ""),
        str(b.get("targetUsers") or ""),
        str(b.get("currentWorkaround") or ""),
    ]
    return " ".join(p for p in parts if p)


def _geo_similarity(region_a: str, market_b: str) -> float:
    a = (region_a or "").strip().lower()
    b = (market_b or "").strip().lower()
    if not a or not b or a in ("global", "worldwide"):
        return 0.25 if "global" in b else 0.0
    if a in b or b in a:
        return 1.0
    for group in MACRO_REGIONS.values():
        a_in = any(k in a for k in group)
        b_in = any(k in b for k in group)
        if a_in and b_in:
            return 0.45
    return 0.0


def _case_distance(a: dict, b: dict) -> tuple[float, list[str]]:
    tot_w = sum(f[2] for f in ANALOG_FIELDS)
    dist = 0.0
    shared = []
    for k, lbl, w, ord_list in ANALOG_FIELDS:
        x, y = a.get(k), b.get(k)
        if ord_list:
            ix = ord_list.index(str(x)) if str(x) in ord_list else 1
            iy = ord_list.index(str(y)) if str(y) in ord_list else 1
            fd = abs(ix - iy) / (len(ord_list) - 1)
        elif k == "trustKinds":
            al = set(a.get("trustKindsList") or [])
            bl = set(b.get("trustKindsList") or [])
            if al or bl:
                fd = 1.0 - (len(al & bl) / max(1, len(al | bl)))
            else:
                fd = min(1.0, abs(float(x or 0) - float(y or 0)) / 3.0)
        else:
            fd = 0.0 if x == y else 1.0
        dist += w * fd
        if fd == 0.0:
            shared.append(lbl)
    return dist / tot_w, shared


def run_model_c_reference_check(coding: dict, region: str = "", brief: dict | None = None) -> dict | None:
    ref_path = RUN_DIR / "reference-model.json"
    if not ref_path.exists():
        return None
    md = json.loads(ref_path.read_text(encoding="utf-8"))
    features = md["features"]
    ans = _extract_check_answers(coding)

    def score_answers(a: dict):
        xv = _check_vector(a, features)
        contribs = []
        z = float(md["b"])
        for j, f_name in enumerate(features):
            c = float(md["w"][j]) * ((float(xv[j]) - float(md["mean"][j])) / float(md["sd"][j]))
            z += c
            contribs.append({"feature": f_name, "value": float(xv[j]), "contribution": round(c, 4)})
        p_val = sigmoid(z)
        idx = 0 if p_val < md["cuts"][0] else (1 if p_val < md["cuts"][1] else 2)
        return p_val, ["Likely to struggle", "Toss-up", "Promising"][idx], idx, contribs

    p, verdict_word, idx, contribs = score_answers(ans)
    band = md["bands"][idx]
    up = [c["feature"] for c in sorted(contribs, key=lambda x: -x["contribution"]) if c["contribution"] >= 0.1 and c["feature"] != "subsidy"][:3]
    down = [c["feature"] for c in sorted(contribs, key=lambda x: x["contribution"]) if c["contribution"] <= -0.1][:3]

    # Exact Label Hinges (reference.ts): which single input flips the verdict
    hinges = []
    for field_key, label_txt, vals in [
        ("pain", "pain urgency", ["low", "medium", "high"]),
        ("unitEconomics", "unit economics", ["good", "thin", "unknown"]),
        ("competition", "competition", ["none", "weak", "strong"]),
    ]:
        cur_v = ans[field_key]
        for alt_v in vals:
            if alt_v == cur_v:
                continue
            alt_p, alt_word, _, _ = score_answers({**ans, field_key: alt_v})
            if alt_word != verdict_word:
                hinges.append({
                    "input": label_txt,
                    "from": cur_v,
                    "to": alt_v,
                    "newVerdict": alt_word,
                    "newProbability": round(alt_p, 4),
                    "distance": round(abs(alt_p - p), 4),
                })
    hinges.sort(key=lambda h: h["distance"])

    # Load curated historical launches (reference-cases.json) for Hybrid Domain+Structural Analogs + 200-draw Ridge Bootstrap CI
    analogs = []
    boot_ci = [round(max(0.0, p - 0.10), 4), round(min(1.0, p + 0.10), 4)]
    total_cases = int(md.get("cases", 0))
    validation_scope = {"requested": region or "Global", "status": "global", "eligible": total_cases, "total": total_cases}
    dataset_profile = {
        "totalCases": total_cases,
        "positives": int(md.get("positives", 0)),
        "negatives": max(0, total_cases - int(md.get("positives", 0))),
        "minYear": 2005,
        "maxYear": 2023,
        "post2018Count": 0,
        "post2018Share": 0.0,
        "consumerShare": 0.0,
        "b2bShare": 0.0,
        "domainMatchedInTop5": 0,
    }

    brief_query_text = ""
    if isinstance(brief, dict):
        brief_query_text = " ".join(
            str(brief.get(k) or "")
            for k in ("ideaName", "coreOffer", "targetUsers", "currentWorkaround", "kind", "kindSpecificNotes", "adaptiveNotes")
        )
    query_tokens = _tokenize_domain_text(brief_query_text)

    cases_path = RUN_DIR / "reference-cases.json"
    if cases_path.exists():
        cases = json.loads(cases_path.read_text(encoding="utf-8-sig"))
        n_cases = len(cases)
        total_cases = n_cases

        # Build IDF weights across the historical corpus for deterministic offline semantic + vertical matching
        doc_tokens_list = [_tokenize_domain_text(_build_case_text(c)) for c in cases]
        df: Counter = Counter()
        for dt in doc_tokens_list:
            for tok in dt.keys():
                df[tok] += 1
        idf = {tok: math.log((n_cases + 1.0) / (cnt + 1.0)) + 1.0 for tok, cnt in df.items()}

        def _tfidf_cosine(q_cnt: Counter, d_cnt: Counter) -> float:
            if not q_cnt or not d_cnt:
                return 0.0
            dot = 0.0
            q_norm = 0.0
            d_norm = 0.0
            for t, c_v in q_cnt.items():
                w = (1.0 + math.log(c_v)) * idf.get(t, 1.8)
                q_norm += w * w
                if t in d_cnt:
                    dw = (1.0 + math.log(d_cnt[t])) * idf.get(t, 1.8)
                    dot += w * dw
            for t, c_v in d_cnt.items():
                dw = (1.0 + math.log(c_v)) * idf.get(t, 1.8)
                d_norm += dw * dw
            if q_norm <= 0.0 or d_norm <= 0.0:
                return 0.0
            return min(1.0, dot / (math.sqrt(q_norm) * math.sqrt(d_norm)))

        q_clusters = {t for t in query_tokens if t.startswith("vertical_")}

        scored_cases = []
        X_rows, y_rows = [], []
        years_valid = []
        consumer_cnt = 0
        b2b_cnt = 0
        pos_cnt = 0

        for c, d_toks in zip(cases, doc_tokens_list):
            ci = c.get("inputs") or {}
            tk_c = [str(x).strip().lower() for x in (ci.get("trustKinds") or [])]
            buyer_c = str(ci.get("buyer", "consumer")).lower()
            if buyer_c == "consumer":
                consumer_cnt += 1
            else:
                b2b_cnt += 1
            if c.get("direction") == "positive":
                pos_cnt += 1
            yr_s = str(c.get("launch", ""))[:4]
            if yr_s.isdigit():
                years_valid.append(int(yr_s))

            ca = {
                "buyer": buyer_c,
                "frequency": str(ci.get("frequency", "weekly")).lower(),
                "pain": str(ci.get("pain", "medium")).lower(),
                "switching": str(ci.get("switching", "some")).lower(),
                "channel": str(ci.get("channel", "unsure")).lower(),
                "competition": str(ci.get("competition", "weak")).lower(),
                "regulation": str(ci.get("regulation", "none")).lower(),
                "unitEconomics": str(ci.get("unitEconomics", "unknown")).lower(),
                "trustKinds": len(tk_c),
                "trustKindsList": tk_c,
                "free": bool(ci.get("free", False)),
                "subsidy": bool(ci.get("subsidy", False)),
            }
            X_rows.append(_check_vector(ca, features))
            y_rows.append(1.0 if c.get("direction") == "positive" else 0.0)

            struct_dist, shared = _case_distance(ans, ca)
            struct_sim = max(0.0, 1.0 - struct_dist)
            geo_sim = _geo_similarity(region, str(c.get("market") or ""))

            if query_tokens:
                cos_sim = _tfidf_cosine(query_tokens, d_toks)
                d_clusters = {t for t in d_toks if t.startswith("vertical_")}
                # Specific vertical clusters (excluding generic 'vertical_marketplace')
                q_spec = q_clusters - {"vertical_marketplace"}
                d_spec = d_clusters - {"vertical_marketplace"}
                spec_shared = q_spec & d_spec
                all_shared = q_clusters & d_clusters
                # Specific vertical match is a strong domain anchor even for multi-feature apps
                if spec_shared:
                    # Reward matching the primary/rarest vertical cluster strongly
                    best_idf = max(idf.get(cl, 2.0) for cl in spec_shared)
                    rarity_boost = min(1.0, best_idf / 3.5)
                    cluster_score = min(1.0, 0.55 + 0.25 * len(spec_shared) + 0.20 * rarity_boost)
                elif all_shared:
                    cluster_score = 0.25
                else:
                    cluster_score = 0.0
                domain_sim = min(1.0, 0.55 * cos_sim + 0.45 * cluster_score)
                if q_spec:
                    has_domain_match = len(spec_shared) > 0 and cos_sim >= 0.08
                else:
                    has_domain_match = cos_sim >= 0.22
                if has_domain_match:
                    hybrid_sim = min(0.99, 0.56 * domain_sim + 0.38 * struct_sim + 0.06 * geo_sim)
                    match_scope = "domain_and_model"
                else:
                    hybrid_sim = min(0.64, 0.15 * domain_sim + 0.79 * struct_sim + 0.06 * geo_sim)
                    match_scope = "structural_only"
            else:
                domain_sim = 0.0
                hybrid_sim = struct_sim
                match_scope = "structural_only"

            scored_cases.append((
                0 if match_scope == "domain_and_model" else 1,
                1.0 - hybrid_sim,
                c,
                shared,
                hybrid_sim,
                domain_sim,
                struct_sim,
                match_scope,
            ))

        scored_cases.sort(key=lambda x: (x[0], x[1], x[2].get("caseId", "")))
        for _tier, d_val, c, shared, hyb_s, dom_s, str_s, m_scope in scored_cases[:5]:
            src = c.get("outcomeSource") or {}
            analogs.append({
                "caseId": c.get("caseId"),
                "name": c.get("name"),
                "domain": c.get("domain") or "general",
                "market": c.get("market"),
                "launch": c.get("launch"),
                "direction": c.get("direction"),
                "distance": round(d_val, 3),
                "similarity": round(hyb_s, 3),
                "domainSimilarity": round(dom_s, 3),
                "structuralSimilarity": round(str_s, 3),
                "matchScope": m_scope,
                "sharedAnswers": shared,
                "outcomeSummary": str(c.get("outcomeSummary", ""))[:220],
                "sourceUrl": str(src.get("url") or ""),
                "sourceTitle": str(src.get("title") or ""),
            })

        post2018 = sum(1 for y_v in years_valid if y_v >= 2019)
        dataset_profile = {
            "totalCases": n_cases,
            "positives": pos_cnt,
            "negatives": n_cases - pos_cnt,
            "minYear": min(years_valid) if years_valid else 2005,
            "maxYear": max(years_valid) if years_valid else 2025,
            "post2018Count": post2018,
            "post2018Share": round(post2018 / max(1, n_cases), 3),
            "consumerShare": round(consumer_cnt / max(1, n_cases), 3),
            "b2bShare": round(b2b_cnt / max(1, n_cases), 3),
            "domainMatchedInTop5": sum(1 for a in analogs if a["matchScope"] == "domain_and_model"),
        }

        # Regional scope check
        reg_low = (region or "").strip().lower()
        if reg_low and reg_low not in ("global", "worldwide"):
            matched = [c for c in cases if reg_low in str(c.get("market", "")).lower()]
            validation_scope = {
                "requested": region,
                "status": "scoped" if len(matched) >= 5 else "insufficient",
                "eligible": len(matched),
                "total": n_cases,
            }

        # 200-draw L2-regularized Ridge Logistic Bootstrap (lambda=5, seed=20261216)
        X_mat = np.array(X_rows, dtype=float)
        y_vec = np.array(y_rows, dtype=float)
        x0 = _check_vector(ans, features)
        b_rng = np.random.default_rng(20261216)
        boot_ps = []
        for _ in range(200):
            idxs = b_rng.integers(0, n_cases, size=n_cases)
            yb = y_vec[idxs]
            if yb.sum() == 0 or yb.sum() == n_cases:
                continue
            boot_ps.append(_fit_predict_ridge(X_mat[idxs], yb, x0, lam=5.0))
        if boot_ps:
            boot_ps.sort()
            boot_ci = [round(float(np.quantile(boot_ps, 0.05)), 4), round(float(np.quantile(boot_ps, 0.95)), 4)]

    # Load optional live web-grounded historical analogs (separate provenance: LIVE_WEB_ANALOG)
    live_web_analogs = None
    live_path = RUN_DIR / "live_analogs.json"
    if live_path.exists():
        try:
            raw_live = json.loads(live_path.read_text(encoding="utf-8"))
            if isinstance(raw_live, dict) and isinstance(raw_live.get("analogs"), list):
                live_web_analogs = raw_live
        except Exception:
            live_web_analogs = None

    caveat_txt = (
        f"Fitted on {total_cases} curated historical launches ({dataset_profile['minYear']}–{dataset_profile['maxYear']}, "
        f"held-out AUC {md['heldOutAuc']}, Brier {md['heldOutBrier']} vs {md.get('baseRateBrier', 0.25)} base rate); "
        f"treat as a directional structural outside-view rank, not a launch probability."
    )

    return {
        "provenance": "FITTED",
        "cases": total_cases,
        "heldOutAuc": md["heldOutAuc"],
        "heldOutAuc90": md.get("heldOutAuc90", [0.604, 0.739]),
        "heldOutBrier": md["heldOutBrier"],
        "baseRateBrier": md.get("baseRateBrier", 0.25),
        "verdict": verdict_word,
        "probability": round(p, 4),
        "bootstrap90": boot_ci,
        "validationScope": validation_scope,
        "datasetProfile": dataset_profile,
        "bandCases": band["cases"],
        "bandScaled": band["good"],
        "bandScaledRate": round(band["good"] / max(1, band["cases"]), 4),
        "upDrivers": up,
        "downDrivers": down,
        "labelHinges": hinges[:4],
        "analogs": analogs,
        "analogPositiveCount": sum(1 for a in analogs if a["direction"] == "positive"),
        "liveWebAnalogs": live_web_analogs,
        "contributions": contribs,
        "caveat": caveat_txt,
    }


def _compute_auc(scores: list[float], labels: list[int]) -> float | None:
    pos = [s for s, y in zip(scores, labels) if y == 1]
    neg = [s for s, y in zip(scores, labels) if y == 0]
    if not pos or not neg:
        return None
    wins = 0.0
    for ps in pos:
        for ns in neg:
            if ps > ns:
                wins += 1.0
            elif ps == ns:
                wins += 0.5
    return round(wins / (len(pos) * len(neg)), 3)


def compute_validation_suite(coding: dict) -> dict | None:
    """Exact port of simulatecruciblev5v6/src/quant/validation.ts:
    5-fold CV ROC curve, Reliability calibration bins, Out-of-Time backtest (<2013..2023),
    Domain AUC, and 2D PCA Launch Landscape projecting THIS idea among all curated real launches.
    """
    ref_path = RUN_DIR / "reference-model.json"
    cases_path = RUN_DIR / "reference-cases.json"
    if not (ref_path.exists() and cases_path.exists()):
        return None
    md = json.loads(ref_path.read_text(encoding="utf-8"))
    cases = json.loads(cases_path.read_text(encoding="utf-8-sig"))
    features = md["features"]

    X_rows = []
    y_rows = []
    years = []
    domains = []
    for c in cases:
        ci = c.get("inputs") or {}
        ca = {
            "buyer": str(ci.get("buyer", "consumer")).lower(),
            "frequency": str(ci.get("frequency", "weekly")).lower(),
            "pain": str(ci.get("pain", "medium")).lower(),
            "switching": str(ci.get("switching", "some")).lower(),
            "channel": str(ci.get("channel", "unsure")).lower(),
            "competition": str(ci.get("competition", "weak")).lower(),
            "regulation": str(ci.get("regulation", "none")).lower(),
            "unitEconomics": str(ci.get("unitEconomics", "unknown")).lower(),
            "trustKinds": len(ci.get("trustKinds") or []),
            "free": bool(ci.get("free", False)),
            "subsidy": bool(ci.get("subsidy", False)),
        }
        X_rows.append(_check_vector(ca, features))
        y_rows.append(1 if c.get("direction") == "positive" else 0)
        yr_str = str(c.get("launch", ""))[:4]
        years.append(int(yr_str) if yr_str.isdigit() else 0)
        domains.append(str(c.get("domain") or "other"))

    X = np.array(X_rows, dtype=float)
    y = np.array(y_rows, dtype=float)
    n = len(cases)

    # 5-fold stratified CV (3 deterministic repeats for crisp ROC & reliability in ~0.2s)
    held_sum = np.zeros(n, dtype=float)
    rng = np.random.default_rng(20261216)
    pos_idx = np.where(y == 1)[0]
    neg_idx = np.where(y == 0)[0]
    repeats = 3
    for _ in range(repeats):
        p_shuf = rng.permutation(pos_idx)
        n_shuf = rng.permutation(neg_idx)
        fold_id = np.zeros(n, dtype=int)
        for i, idx_v in enumerate(p_shuf):
            fold_id[idx_v] = i % 5
        for i, idx_v in enumerate(n_shuf):
            fold_id[idx_v] = i % 5
        for k in range(5):
            tr = fold_id != k
            te_idxs = np.where(fold_id == k)[0]
            if len(te_idxs) == 0:
                continue
            w_f, m_f, sd_f = _fit_ridge_model(X[tr], y[tr], lam=5.0)
            preds_f = _predict_ridge_batch(X[te_idxs], w_f, m_f, sd_f)
            held_sum[te_idxs] += preds_f
    held = held_sum / repeats

    # ROC curve
    order = np.argsort(-held)
    P_tot = int(y.sum())
    N_tot = n - P_tot
    roc = [[0.0, 0.0]]
    tp = fp = 0
    for idx_v in order:
        if y[idx_v] == 1:
            tp += 1
        else:
            fp += 1
        roc.append([round(fp / max(1, N_tot), 4), round(tp / max(1, P_tot), 4)])

    # Reliability calibration bins
    edges = [0.0, 0.30, 0.45, 0.55, 0.70, 1.01]
    reliability = []
    for i in range(len(edges) - 1):
        lo, hi = edges[i], edges[i + 1]
        mask = (held >= lo) & (held < hi)
        cnt = int(mask.sum())
        reliability.append({
            "range": f"{int(lo*100)}-{min(100, int(hi*100))}%",
            "n": cnt,
            "meanPredicted": round(float(held[mask].mean()), 4) if cnt > 0 else None,
            "shareGood": round(float(y[mask].mean()), 4) if cnt > 0 else None,
        })

    # Out-of-time expanding window backtest (dynamically covers modern cohorts when available)
    out_of_time = []
    for cut in (2013, 2015, 2017, 2019, 2021, 2023):
        tr_idxs = [i for i, yr in enumerate(years) if 0 < yr < cut]
        te_idxs = [i for i, yr in enumerate(years) if yr >= cut]
        if len(tr_idxs) < 25 or len(te_idxs) < 10:
            continue
        w_t, m_t, sd_t = _fit_ridge_model(X[tr_idxs], y[tr_idxs], lam=5.0)
        sc = [float(v) for v in _predict_ridge_batch(X[te_idxs], w_t, m_t, sd_t)]
        ys = [int(y[i]) for i in te_idxs]
        te_yrs = [years[i] for i in te_idxs]
        out_of_time.append({
            "trainBefore": cut,
            "train": len(tr_idxs),
            "test": len(te_idxs),
            "auc": _compute_auc(sc, ys),
            "testYears": f"{min(te_yrs)}-{max(te_yrs)}",
        })

    # Domain AUC breakdown
    by_domain = []
    for dom in sorted(set(domains)):
        d_idxs = [i for i, d in enumerate(domains) if d == dom]
        d_y = [int(y[i]) for i in d_idxs]
        d_auc = _compute_auc([float(held[i]) for i in d_idxs], d_y) if len(d_idxs) >= 8 else None
        by_domain.append({"domain": dom, "n": len(d_idxs), "positives": sum(d_y), "auc": d_auc})
    by_domain.sort(key=lambda x: -(x["n"]))

    # 2D PCA launch landscape + project THIS idea onto the exact same axes
    mean = X.mean(axis=0)
    sd = np.where(X.std(axis=0) < 1e-8, 1.0, X.std(axis=0))
    Z = (X - mean) / sd
    _, S, Vt = np.linalg.svd(Z, full_matrices=False)
    axes = Vt[:2]
    coords = Z @ axes.T
    tot_var = float(np.sum(S ** 2)) or 1.0
    var_share = [round(float((S[0] ** 2) / tot_var), 3), round(float((S[1] ** 2) / tot_var), 3)]

    ans_this = _extract_check_answers(coding)
    x_this = _check_vector(ans_this, features)
    z_this = (x_this - mean) / sd
    this_xy = [round(float(np.dot(z_this, axes[0])), 3), round(float(np.dot(z_this, axes[1])), 3)]

    pca_points = [
        {"x": round(float(coords[i, 0]), 3), "y": round(float(coords[i, 1]), 3), "direction": cases[i].get("direction"), "name": cases[i].get("name")}
        for i in range(n)
    ]

    return {
        "cvAuc": _compute_auc([float(v) for v in held], [int(v) for v in y]),
        "roc": roc[::max(1, len(roc) // 45)] + ([roc[-1]] if roc[-1] != roc[::max(1, len(roc) // 45)][-1] else []),
        "reliability": reliability,
        "outOfTime": out_of_time,
        "byDomain": by_domain,
        "pcaMap": {"points": pca_points, "thisIdea": this_xy, "varianceShare": var_share},
    }


def compute_price_sweep(coding: dict, seed: int, n_profiles: int, days: int, exclude_pricing: bool) -> list[dict]:
    """Exact port of simulatecruciblev5v6/src/engine/pricing.ts 7-point price/take-rate sweep."""
    if exclude_pricing:
        return []
    pricing = coding.get("pricing") or {}
    model = (pricing.get("model") or coding.get("pricingModel") or "subscription").lower()
    if model == "free":
        return []
    currency = (coding.get("currency") or "USD").upper()
    fx = USD_PER_UNIT.get(currency, 1.0)
    buyer = (coding.get("buyer") or "consumer").lower()
    cur_spend = coding.get("currentSpend")
    ref_usd = float(cur_spend) * fx if (cur_spend and float(cur_spend) > 0) else BUYER_DEFAULT_REF_USD.get(buyer, 10.0)

    if model == "commission":
        cur_val = float(pricing.get("takeRate") if pricing.get("takeRate") is not None else 15.0)
        candidates = sorted(set([5.0, 8.0, 10.0, 15.0, 20.0, 25.0, 30.0, cur_val]))
        unit_lbl = "% take rate"
    else:
        cur_val = float(pricing.get("amount") or 0.0)
        ref_local = (ref_usd / max(1e-6, fx)) * (12.0 if model == "one_time" else 1.0)
        raw_cands = [ref_local * k for k in (0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 4.0)]
        if cur_val > 0:
            raw_cands.append(cur_val)
        def rnd(v: float) -> float:
            return round(v / 5.0) * 5.0 if v >= 100 else (round(v) if v >= 20 else round(v * 2.0) / 2.0)
        candidates = sorted(set(rnd(v) for v in raw_cands if v > 0))[:8]
        unit_lbl = currency

    rows = []
    for val in candidates:
        alt_p = {**pricing, "model": model}
        if model == "commission":
            alt_p["takeRate"] = val
        else:
            alt_p["amount"] = val
        alt_coding = {**coding, "pricing": alt_p}
        # 6-seed fast sweep (common random numbers)
        pay_s, act_s = [], []
        for i in range(6):
            r = simulate_once(alt_coding, (seed + i * 0x9E3779B9) & 0xFFFFFFFF, n_profiles=min(200, n_profiles), days=days)
            fc = r["finalCounts"]
            pay_s.append(fc["paying"] / min(200, n_profiles))
            act_s.append((fc["using"] + fc["paying"]) / min(200, n_profiles))
        p_med = float(np.median(pay_s))
        a_med = float(np.median(act_s))
        if model == "commission":
            order_val = float(pricing.get("orderValue") or pricing.get("amount") or 100.0)
            per_mo = float(pricing.get("perMonth") or 1.0)
            rev_per_buyer = order_val * per_mo * (val / 100.0)
        else:
            rev_per_buyer = val
        rows.append({
            "value": val,
            "unit": unit_lbl,
            "label": f"{val:.0f}%" if model == "commission" else f"{currency} {val:,.0f}",
            "activeShare": round(a_med, 4),
            "payingShare": round(p_med, 4),
            "revenuePer1000": round(p_med * 1000.0 * rev_per_buyer, 1),
            "isCurrent": abs(val - cur_val) < 1e-6,
        })
    return rows


def compute_threshold_and_agreement(action: str, p50: float, adj_band: float, slope: float, model_c: dict | None, assumption_verdicts: dict) -> dict:
    """Exact port of simulatecruciblev5v6 agreement.ts + levers.ts thresholdNotes + checks.ts stability."""
    notes = []
    if action == "PROTOTYPE":
        notes.append(f"Day-30 median is {p50*100:.1f}%, {(p50 - 0.25)*100:.1f} pts above the 25.0% threshold for PROTOTYPE.")
    elif action == "TEST FIRST":
        notes.append(f"Seed disagreement band is {adj_band*100:.1f} pts, exceeding the 16.0 pt limit—run a real test before building.")
    elif action == "TRIM":
        notes.append(f"Day-30 median is {p50*100:.1f}%, {(0.10 - p50)*100:.1f} pts below the 10.0% mark that lifts it out of TRIM.")
    else:
        per_wk = slope * 7.0 * 100.0
        notes.append(f"Day-30 median is {p50*100:.1f}% (below 10% becomes TRIM; >=25% with <=16 pt spread becomes PROTOTYPE).")
        notes.append(f"Late-month trend is {per_wk:+.1f} pts/week (threshold between WAIT BEFORE PIVOT and HOLD is +2.8 pts/week).")

    disagree = None
    if model_c:
        cv = model_c.get("verdict")
        n_hist = int(model_c.get("cases") or 0)
        hist_label = f"{n_hist:,}-startup" if n_hist > 0 else "curated"
        if action == "PROTOTYPE" and cv == "Likely to struggle":
            disagree = f"Rules simulation reads GO — READY TO PILOT, while the {hist_label} historical benchmark rates this profile Likely to struggle. Because the historical check is the only signal tested against real past launches, treat this as MIXED SIGNALS — TEST LEAN FIRST until a 14-day live pilot proves real customer demand."
        elif action == "TRIM" and cv == "Promising":
            disagree = f"Rules simulation reads WEAK — RETHINK (low modeled 30-day repeat activity), while the {hist_label} historical check rates this profile Promising. They answer different questions—run a cheap 14-day real-world test before cutting or abandoning the idea."

    same_redraws = int(assumption_verdicts.get(action, 0))
    return {
        "thresholdNotes": notes,
        "disagreementNote": disagree,
        "redrawStability": {"same": same_redraws, "total": 24, "breakdown": assumption_verdicts},
    }


def run_monte_carlo_40(coding: dict, days: int, base_seed: int = 20261216) -> dict:
    """40-draw Monte Carlo over random seeds (3-seed mini-ensembles x 100 profiles, quant.ts parity)."""
    mc_rand = mulberry32(base_seed)
    samples = []
    for _ in range(40):
        s0 = int(mc_rand() * (2 ** 31))
        d30s = [simulate_once(coding, (s0 + j * 0x9E3779B9) & 0xFFFFFFFF, n_profiles=100, days=days)["day30"] for j in range(3)]
        samples.append(float(np.median(d30s)))
    samples.sort()
    return {
        "draws": 40,
        "p10": round(float(np.quantile(samples, 0.10)), 4),
        "p50": round(float(np.quantile(samples, 0.50)), 4),
        "p90": round(float(np.quantile(samples, 0.90)), 4),
        "probAbove5": round(sum(1 for s in samples if s > 0.05) / 40.0, 4),
        "probAbove15": round(sum(1 for s in samples if s > 0.15) / 40.0, 4),
        "samples": [round(s, 4) for s in samples],
    }


def main() -> None:
    brief = json.loads((RUN_DIR / "brief.json").read_text(encoding="utf-8"))
    surface_map = json.loads((RUN_DIR / "surface_map.json").read_text(encoding="utf-8")) if (RUN_DIR / "surface_map.json").exists() else {}
    coding = brief.get("coding") or {}
    seed = int(brief.get("seed") or 20261204)
    rules_profiles = int(brief.get("rulesProfiles") or 400)
    study_profiles = int(brief.get("profileSize") or 400)
    days = min(180, max(7, int(brief.get("days") or 30)))

    # Fast deterministic seed-reproducibility verification mode for Wave 6 QA (~0.15s)
    if "--check-seed" in sys.argv:
        seed_runs_chk = []
        for i in range(12):
            s_i = (seed + i * 0x9E3779B9) & 0xFFFFFFFF
            seed_runs_chk.append(simulate_once(coding, s_i, n_profiles=rules_profiles, days=days)["day30"])
        p50_chk = round(float(np.quantile(sorted(seed_runs_chk), 0.50)), 4)
        print(json.dumps({"seed": seed, "day30P50": p50_chk}))
        return

    random.seed(seed)
    np.random.seed(seed & 0xFFFFFFFF)

    # Model A: 12 seeds
    seed_runs = []
    for i in range(12):
        s_i = (seed + i * 0x9E3779B9) & 0xFFFFFFFF
        r = simulate_once(coding, s_i, n_profiles=rules_profiles, days=days)
        seed_runs.append({"seed": s_i, **r})

    day30_vals = sorted(r["day30"] for r in seed_runs)
    day14_vals = sorted(r["day14"] for r in seed_runs)
    p10 = float(np.quantile(day30_vals, 0.10))
    p50 = float(np.quantile(day30_vals, 0.50))
    p90 = float(np.quantile(day30_vals, 0.90))
    day14_p50 = float(np.quantile(day14_vals, 0.50))
    day14_p10 = float(np.quantile(day14_vals, 0.10))
    med_slope = float(np.median([r["slope"] for r in seed_runs]))
    verdict, adj_band = pick_verdict(p50, p90 - p10, med_slope, rules_profiles)

    # Daily median + seed band + state mix
    daily_series = []
    for d in range(days):
        acts = [r["daily"][d]["active"] for r in seed_runs]
        avg_counts = {
            st: round(sum(r["daily"][d]["counts"][st] for r in seed_runs) / len(seed_runs), 2)
            for st in STATES
        }
        daily_series.append({
            "day": d + 1,
            "p10": round(float(np.quantile(acts, 0.10)), 4),
            "p50": round(float(np.quantile(acts, 0.50)), 4),
            "p90": round(float(np.quantile(acts, 0.90)), 4),
            "counts": avg_counts,
        })

    # 24 assumption redraws (±0.4 log-odds)
    draw_rand = mulberry32((seed ^ 0x5A5A5A5A) & 0xFFFFFFFF)
    assumption_day30 = []
    assumption_verdicts = {}
    for _ in range(24):
        shift = {t: (draw_rand() * 2.0 - 1.0) * 0.4 for t in TRANSITIONS}
        r = simulate_once(coding, seed, n_profiles=rules_profiles, days=days, rate_shift=shift)
        assumption_day30.append(r["day30"])
        v_d, _ = pick_verdict(r["day30"], p90 - p10, r["slope"], rules_profiles)
        assumption_verdicts[v_d] = assumption_verdicts.get(v_d, 0) + 1
    assump_p10 = float(np.quantile(assumption_day30, 0.10))
    assump_p90 = float(np.quantile(assumption_day30, 0.90))

    # Rate tornado (one-at-a-time ±0.4 log-odds)
    rate_tornado = []
    base_single = seed_runs[0]["day30"]
    for t in TRANSITIONS:
        lo_r = simulate_once(coding, seed, n_profiles=rules_profiles, days=days, rate_shift={t: -0.4})["day30"]
        hi_r = simulate_once(coding, seed, n_profiles=rules_profiles, days=days, rate_shift={t: +0.4})["day30"]
        rate_tornado.append({
            "rate": t,
            "low": round(lo_r, 4),
            "high": round(hi_r, 4),
            "swing": round(abs(hi_r - lo_r), 4),
        })
    rate_tornado.sort(key=lambda x: -x["swing"])

    # Driver attribution (first 10 drivers)
    driver_impacts = []
    for d_id, d_label, _, _ in DRIVERS[:10]:
        without = simulate_once(coding, seed, n_profiles=rules_profiles, days=days, disabled_driver=d_id)["day30"]
        driver_impacts.append({
            "id": d_id,
            "label": d_label,
            "impact": round(base_single - without, 4),
        })
    driver_impacts.sort(key=lambda x: -abs(x["impact"]))

    # Single-change lever sweep
    lever_candidates = [
        ("Warm / Referral Channel", {**coding, "channel": "warm"}),
        ("Community Distribution", {**coding, "channel": "community"}),
        ("Easy Switching Flow", {**coding, "switching": "easy"}),
        ("Remove Trust Friction", {**coding, "trustKinds": []}),
        ("High-Urgency Segment", {**coding, "pain": "high"}),
        ("Free Entry Tier", {**coding, "pricing": {"model": "free", "amount": 0}}),
    ]
    lever_sweep = []
    for label, alt_coding in lever_candidates:
        alt_r = simulate_once(alt_coding, seed, n_profiles=rules_profiles, days=days)["day30"]
        lever_sweep.append({
            "lever": label,
            "day30": round(alt_r, 4),
            "delta": round(alt_r - base_single, 4),
        })
    lever_sweep.sort(key=lambda x: -x["delta"])

    # Segment breakdown
    seg_summary = []
    for seg in SEGMENT_MIX:
        vals = [r["segActive"][seg] for r in seed_runs]
        seg_summary.append({
            "segment": seg,
            "share": SEGMENT_MIX[seg][0],
            "day30P50": round(float(np.median(vals)), 4),
        })

    # Cumulative funnel reach
    funnel_reach = {
        stage: round(float(np.median([r["reach"][stage] for r in seed_runs])), 4)
        for stage in ("heard", "trying", "using", "paying")
    }

    # Model B: Adaptive Journey & Surface Study
    model_b = run_model_b_adaptive_journey(brief, surface_map, seed, study_profiles)

    # Model C: Historical Reference Idea Check + Hybrid Domain/Structural Analogs + 200-Draw Bootstrap + Label Hinges
    model_c = run_model_c_reference_check(coding, brief.get("region", ""), brief)
    monte_carlo = run_monte_carlo_40(coding, days)
    validation_suite = compute_validation_suite(coding)
    price_sweep = compute_price_sweep(coding, seed, rules_profiles, days, bool(brief.get("excludePricing")))
    workbench_checks = compute_threshold_and_agreement(verdict, p50, adj_band, med_slope, model_c, assumption_verdicts)

    # Rules Behavior Summary & Daily Net Flow (matching WorkspaceViews.tsx BehaviorComparison + net_flow)
    reached_sh = funnel_reach["heard"]
    tried_sh = funnel_reach["trying"]
    using_pct = float(np.mean([r["finalCounts"]["using"] / rules_profiles for r in seed_runs]))
    paying_pct = float(np.mean([r["finalCounts"]["paying"] / rules_profiles for r in seed_runs]))
    stopped_sh = float(np.mean([(r["finalCounts"]["stopped"] + r["finalCounts"]["left"]) / rules_profiles for r in seed_runs]))
    behavior_summary = {
        "reachedShare": round(reached_sh, 4),
        "triedAmongReached": round(tried_sh / reached_sh, 4) if reached_sh > 0 else 0.0,
        "activeAmongReached": round(p50 / reached_sh, 4) if reached_sh > 0 else 0.0,
        "stoppedAmongTried": round(stopped_sh / tried_sh, 4) if tried_sh > 0 else 0.0,
        "usingPct": round(using_pct, 4),
        "payingPct": round(paying_pct, 4),
    }
    daily_net_flow = [
        {
            "day": d + 1,
            "newActive": round(float(np.mean([r["daily"][d].get("newActive", 0) for r in seed_runs])), 2),
            "newStopped": round(float(np.mean([r["daily"][d].get("newStopped", 0) for r in seed_runs])), 2),
            "womMoves": round(float(np.mean([r["daily"][d].get("womMoves", 0) for r in seed_runs])), 2),
        }
        for d in range(days)
    ]

    # Paired CRN A/B Experiment (when brief.abTest.enabled is true)
    ab_comparison = None
    ab_spec = brief.get("abTest")
    if isinstance(ab_spec, dict) and ab_spec.get("enabled"):
        overrides = ab_spec.get("variantBOverrides") or {}
        coding_b = {**coding}
        for k_ov, v_ov in overrides.items():
            if k_ov == "pricing" and isinstance(v_ov, dict):
                coding_b["pricing"] = {**(coding.get("pricing") or {}), **v_ov}
            else:
                coding_b[k_ov] = v_ov

        seed_runs_b = []
        for i in range(12):
            s_i = (seed + i * 0x9E3779B9) & 0xFFFFFFFF
            seed_runs_b.append(simulate_once(coding_b, s_i, n_profiles=rules_profiles, days=days))

        b_d14_p50 = float(np.quantile(sorted(r["day14"] for r in seed_runs_b), 0.50))
        b_d30_p50 = float(np.quantile(sorted(r["day30"] for r in seed_runs_b), 0.50))
        b_wins = sum(1 for ra, rb in zip(seed_runs, seed_runs_b) if rb["day30"] > ra["day30"])
        daily_b = [
            {"day": d + 1, "p50": round(float(np.quantile([r["daily"][d]["active"] for r in seed_runs_b], 0.50)), 4)}
            for d in range(days)
        ]
        model_b_var = run_model_b_adaptive_journey({**brief, "coding": coding_b}, surface_map, seed, study_profiles)
        ab_comparison = {
            "name": ab_spec.get("name") or "Paired CRN A/B Test",
            "variantALabel": ab_spec.get("variantALabel") or "Variant A (Baseline)",
            "variantBLabel": ab_spec.get("variantBLabel") or "Variant B (Test)",
            "variantADay14P50": round(day14_p50, 4),
            "variantADay30P50": round(p50, 4),
            "variantBDay14P50": round(b_d14_p50, 4),
            "variantBDay30P50": round(b_d30_p50, 4),
            "day14DeltaPts": round((b_d14_p50 - day14_p50) * 100.0, 1),
            "day30DeltaPts": round((b_d30_p50 - p50) * 100.0, 1),
            "bWinsOutOf12": b_wins,
            "studySubmittedA": model_b["repeatability"]["submittedRate"]["p50"],
            "studySubmittedB": model_b_var["repeatability"]["submittedRate"]["p50"],
            "dailyA": [{"day": d["day"], "p50": d["p50"]} for d in daily_series],
            "dailyB": daily_b,
        }

    sim_results = {
        "seed": seed,
        "rulesProfiles": rules_profiles,
        "studyProfiles": study_profiles,
        "days": days,
        "provenance": "SIMULATED",
        "modelA": {
            "seeds": 12,
            "day14P10": round(day14_p10, 4),
            "day14P50": round(day14_p50, 4),
            "day30P10": round(p10, 4),
            "day30P50": round(p50, 4),
            "day30P90": round(p90, 4),
            "assumptionRange": [round(assump_p10, 4), round(assump_p90, 4)],
            "assumptionVerdicts": assumption_verdicts,
            "adjustedBand": round(adj_band, 4),
            "slope": round(med_slope, 5),
            "action": verdict,
            "funnelReach": funnel_reach,
            "behaviorSummary": behavior_summary,
            "dailyNetFlow": daily_net_flow,
            "segments": seg_summary,
            "drivers": driver_impacts,
            "rateTornado": rate_tornado,
            "leverSweep": lever_sweep,
            "daily": daily_series,
            "perSeed": [{"seed": r["seed"], "day14": round(r["day14"], 4), "day30": round(r["day30"], 4)} for r in seed_runs],
        },
        "modelB": model_b,
        "modelC": model_c,
        "monteCarlo": monte_carlo,
        "validationSuite": validation_suite,
        "priceSweep": price_sweep,
        "workbenchChecks": workbench_checks,
        "abComparison": ab_comparison,
    }

    # Write sim_results.json and run.json
    (RUN_DIR / "sim_results.json").write_text(json.dumps(sim_results, indent=2), encoding="utf-8")
    (RUN_DIR / "run.json").write_text(json.dumps({"brief": brief, "simulation": sim_results}, indent=2), encoding="utf-8")

    # Write agent_funnel.csv
    with (RUN_DIR / "agent_funnel.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["stage", "reached_count", "denominator", "rate", "provenance"])
        for st_name, key in [("Landed", "landed"), ("Engaged", "engaged"), ("Submitted / Activated", "submitted"), ("Returned", "returned")]:
            cnt = model_b["primaryCounts"][key]
            denom = model_b["primaryCounts"]["population"]
            w.writerow([st_name, cnt, denom, round(cnt / denom, 4) if denom else 0.0, "SIMULATED"])

    # Write mc_summary.csv
    with (RUN_DIR / "mc_summary.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["seed_index", "seed", "rules_day14", "rules_day30", "study_landed_rate", "study_engaged_rate", "study_submitted_rate", "study_returned_rate"])
        for i in range(12):
            r_a = seed_runs[i]
            r_b = model_b["perSeed"][i]
            w.writerow([
                i + 1, r_a["seed"], round(r_a["day14"], 4), round(r_a["day30"], 4),
                round(r_b["landedRate"], 4), round(r_b["engagedRate"], 4),
                round(r_b["submittedRate"], 4), round(r_b["returnedRate"], 4),
            ])

    # Build base facts.json matching Crucible Fish Fact-ID taxonomy
    facts = {
        "run.title": {"value": brief.get("ideaName", "Untitled Idea"), "provenance": "INPUT"},
        "run.settings": {"value": f"seed={seed}, rulesProfiles={rules_profiles}, studyProfiles={study_profiles}, days={days}", "provenance": "INPUT"},
        "sim.p50": {"value": round(p50 * 100, 1), "unit": "%", "numerator": round(p50 * rules_profiles), "denominator": rules_profiles, "provenance": "SIMULATED"},
        "sim.day14": {"value": round(day14_p50 * 100, 1), "unit": "%", "numerator": round(day14_p50 * rules_profiles), "denominator": rules_profiles, "provenance": "SIMULATED"},
        "sim.action": {"value": verdict, "provenance": "SIMULATED"},
        "sim.range": {"value": f"{round(assump_p10*100,1)}%-{round(assump_p90*100,1)}% (24 assumption draws); {round(p10*100,1)}%-{round(p90*100,1)}% (12-seed luck)", "provenance": "SIMULATED"},
        "study.population": {"value": study_profiles, "provenance": "SIMULATED"},
    }
    for k, rep in model_b["repeatability"].items():
        facts[f"study.metric.{k}"] = {"value": round(rep["primary"] * 100, 1), "unit": "%", "denominator": study_profiles, "provenance": "SIMULATED"}
        facts[f"study.repeat.{k}"] = {"value": f"p10={round(rep['p10']*100,1)}%, p50={round(rep['p50']*100,1)}%, p90={round(rep['p90']*100,1)}%, SE={rep['mcStandardError']}", "provenance": "SIMULATED"}
    for idx_d, d in enumerate(driver_impacts):
        facts[f"driver.{idx_d}"] = {"value": f"{d['label']}: {round(d['impact']*100, 1)} pts", "provenance": "SIMULATED"}
    for idx_s, s in enumerate(seg_summary):
        facts[f"segment.{idx_s}"] = {"value": f"{s['segment']}: {round(s['day30P50']*100, 1)}%", "provenance": "SIMULATED"}
    for idx_l, lv in enumerate(lever_sweep):
        facts[f"lever.{idx_l}"] = {"value": f"{lv['lever']}: {round(lv['day30']*100, 1)}% ({round(lv['delta']*100, 1):+.1f} pts)", "provenance": "SIMULATED"}
    if model_c:
        facts["quant.idea"] = {"value": f"{model_c['verdict']} (p={model_c['probability']}, 90% bootstrap CI {model_c['bootstrap90'][0]}–{model_c['bootstrap90'][1]}, {model_c['bandScaled']}/{model_c['bandCases']} scaled)", "provenance": "FITTED"}
        facts["quant.cal"] = {"value": f"{model_c['cases']} cases, held-out AUC {model_c['heldOutAuc']}, Brier {model_c['heldOutBrier']} vs {model_c['baseRateBrier']} base rate", "provenance": "FITTED"}
        facts["quant.scope"] = {"value": f"{model_c['validationScope']['requested']}: {model_c['validationScope']['eligible']}/{model_c['validationScope']['total']} ({model_c['validationScope']['status']})", "provenance": "MEASURED"}
        for idx_a, an in enumerate(model_c.get("analogs") or []):
            facts[f"analog.{idx_a}"] = {"value": f"{an['name']} ({an['market']}, {an['launch']}) — {an['direction']}, similarity {an['similarity']*100:.0f}%", "provenance": "MEASURED"}
    facts["quant.mc"] = {"value": f"40-draw MC P10={monte_carlo['p10']*100:.1f}%, P50={monte_carlo['p50']*100:.1f}%, P90={monte_carlo['p90']*100:.1f}%, P(>15%)={monte_carlo['probAbove15']*100:.0f}%", "provenance": "SIMULATED"}
    for idx_f, feat in enumerate(model_b.get("featureUsage") or []):
        facts[f"surface.feature.{feat['id']}"] = {
            "value": f"{feat['name']}: {feat['usedCount']:,}/{feat['denominator']:,} ({feat['rate']*100:.1f}%)",
            "numerator": feat["usedCount"],
            "denominator": feat["denominator"],
            "provenance": "SIMULATED",
        }
    if ab_comparison:
        facts["ab.summary"] = {
            "value": f"{ab_comparison['name']}: A={ab_comparison['variantADay30P50']*100:.1f}% vs B={ab_comparison['variantBDay30P50']*100:.1f}% ({ab_comparison['day30DeltaPts']:+.1f} pts, B won {ab_comparison['bWinsOutOf12']}/12 seeds)",
            "provenance": "SIMULATED",
        }

    (RUN_DIR / "facts.json").write_text(json.dumps(facts, indent=2), encoding="utf-8")
    print(f"simulate.py OK | Action={verdict} | Day30 P50={p50*100:.1f}% | Study N={study_profiles} | ModelC={model_c['verdict'] if model_c else 'OMITTED'}")


if __name__ == "__main__":
    main()
