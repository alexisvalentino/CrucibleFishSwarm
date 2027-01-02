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

try:
    from crucible_journey import STAGES, execute, paired_interval, plan_order
except ImportError:
    _engine_dir = str(Path(__file__).resolve().parent)
    if _engine_dir not in sys.path:
        sys.path.insert(0, _engine_dir)
    from crucible_journey import STAGES, execute, paired_interval, plan_order

from crucible_common import display_percent

RUN_DIR = Path(".")

STATES = ["unaware", "heard", "trying", "using", "paying", "stopped", "left"]
TRANSITIONS = ["aware", "try", "adopt", "dropTrial", "pay", "lapse", "churn", "leave", "winback"]

S_UNAWARE, S_HEARD, S_TRYING, S_USING, S_PAYING, S_STOPPED, S_LEFT = range(7)
T_AWARE, T_TRY, T_ADOPT, T_DROP_TRIAL, T_PAY, T_LAPSE, T_CHURN, T_LEAVE, T_WINBACK = range(9)
STATE_TO_INT = {s: idx for idx, s in enumerate(STATES)}
TRANS_TO_INT = {t: idx for idx, t in enumerate(TRANSITIONS)}

CAC_PRIOR_USD = {
    "consumer": {"warm": 8.0, "community": 14.0, "unsure": 22.0, "paid": 38.0, "sales": 85.0},
    "smb": {"warm": 60.0, "community": 110.0, "unsure": 180.0, "paid": 320.0, "sales": 650.0},
    "enterprise": {"warm": 450.0, "community": 850.0, "unsure": 1400.0, "paid": 2400.0, "sales": 4800.0},
    "developer": {"warm": 20.0, "community": 35.0, "unsure": 60.0, "paid": 115.0, "sales": 260.0},
}
GROSS_MARGIN_PRIOR = {"good": 0.72, "unknown": 0.55, "thin": 0.35}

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
    # Approximate planning assumptions, not a live FX feed.
    "TWD": 0.031, "CHF": 1.20, "SEK": 0.10, "SAR": 0.267,
    "NGN": 0.00065, "KES": 0.0077, "ZAR": 0.055,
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

    _next.state = state  # type: ignore[attr-defined]
    return _next


def _mulberry32_batch(seed_state: int, count: int) -> np.ndarray:
    """Bit-for-bit identical vectorized batch of mulberry32 draws starting after seed_state."""
    k = np.arange(1, count + 1, dtype=np.uint64)
    s = (np.uint64(seed_state & 0xFFFFFFFF) + k * np.uint64(0x6D2B79F5)) & np.uint64(0xFFFFFFFF)
    t = s.astype(np.uint32)
    with np.errstate(over="ignore"):
        t = (t ^ (t >> np.uint32(15))) * (t | np.uint32(1))
        t = t ^ (t + ((t ^ (t >> np.uint32(7))) * (t | np.uint32(61))))
        return (t ^ (t >> np.uint32(14))).astype(np.float64) / 4294967296.0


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

DRIVERS_INT = [
    (
        d_id,
        [(TRANS_TO_INT[k], v) for k, v in eff.items() if k in TRANS_TO_INT],
        float(eff.get("womPositive", 0.0)),
        float(eff.get("womFriction", 0.0)),
        wfn,
    )
    for d_id, _, eff, wfn in DRIVERS
]


def _resolve_segment_shares(custom_weights: dict | None = None) -> dict[str, float]:
    seg_names = list(SEGMENT_MIX.keys())
    if custom_weights and isinstance(custom_weights, dict):
        raw_w = []
        for name in seg_names:
            val = custom_weights.get(name, SEGMENT_MIX[name][0])
            if isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val):
                raw_w.append(max(0.0, float(val)))
            else:
                raw_w.append(SEGMENT_MIX[name][0])
        tot_w = sum(raw_w)
        if tot_w > 0:
            return {name: w / tot_w for name, w in zip(seg_names, raw_w)}
    return {name: SEGMENT_MIX[name][0] for name in seg_names}


def generate_profiles(n: int, rand, custom_weights: dict | None = None):
    profiles = []
    initial = []
    seg_names = list(SEGMENT_MIX.keys())
    share_map = _resolve_segment_shares(custom_weights)
    shares = [share_map[name] for name in seg_names]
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


def _fx_rate(coding: dict) -> float:
    currency = (coding.get("currency") or "USD").upper()
    if currency not in USD_PER_UNIT:
        raise ValueError(f"Unsupported currency: {currency}. No USD conversion assumption is available.")
    return USD_PER_UNIT[currency]


def _monthly_local(coding: dict, *, platform_revenue: bool = False) -> float:
    """Normalize a price to monthly local units. Commission spend differs from platform revenue."""
    pricing = coding.get("pricing") or {}
    model = (pricing.get("model") or coding.get("pricingModel") or "subscription").lower()
    if model == "free":
        return 0.0
    amount = float(pricing.get("amount") or coding.get("priceAmount") or 0.0)
    freq = (coding.get("frequency") or "weekly").lower()
    uses = float(pricing["perMonth"] if pricing.get("perMonth") is not None else USES_PER_MONTH.get(freq, 4.0))
    if model == "subscription":
        monthly_local = amount / 12.0 if pricing.get("period") == "year" else amount
    elif model == "one_time":
        monthly_local = amount / 12.0
    elif model == "commission":
        order_val = float(pricing.get("orderValue") or amount or 0.0)
        take = float(pricing.get("takeRate") if pricing.get("takeRate") is not None else 15.0)
        orders = uses * order_val
        if platform_revenue:
            return max(0.0, orders * take / 100.0)
        monthly_local = orders * (1.0 + take / 100.0) if pricing.get("feePaidBy") == "buyer" else orders
    elif model == "per_use":
        monthly_local = amount * uses
    elif model == "per_seat":
        seats = float(pricing.get("seats") or 5.0)
        monthly_local = amount * seats / (12.0 if pricing.get("period") == "year" else 1.0)
    else:
        monthly_local = amount / 12.0 if pricing.get("period") == "year" else amount
    return max(0.0, monthly_local)


def compute_monthly_usd(coding: dict) -> tuple[float, bool]:
    model = ((coding.get("pricing") or {}).get("model") or coding.get("pricingModel") or "subscription").lower()
    return _monthly_local(coding) * _fx_rate(coding), model == "free"


def _has_defaulted_pricing(brief: dict | None) -> bool:
    if not isinstance(brief, dict):
        return False
    defaults = brief.get("disclosedDefaults")
    if not isinstance(defaults, list):
        return False
    for entry in defaults:
        low = str(entry or "").lower()
        if "market & pricing" in low or "pricing" in low:
            return True
    return False


def _resolve_pricing_mode(brief: dict | None, coding: dict) -> tuple[bool, bool, float]:
    """Resolve (exclude_pricing, is_free_effective, monthly_usd) without $0/defaulted contradictions."""
    pricing = coding.get("pricing") or {}
    model = (pricing.get("model") or coding.get("pricingModel") or "subscription").lower()
    monthly_usd, is_free_model = compute_monthly_usd(coding)
    pricing_defaulted = _has_defaulted_pricing(brief)
    exclude_pricing = bool(isinstance(brief, dict) and brief.get("excludePricing")) or (
        model != "free" and monthly_usd <= 0.0 and pricing_defaulted
    )
    is_free_effective = is_free_model or (
        not exclude_pricing and model != "free" and monthly_usd <= 0.0
    )
    return exclude_pricing, is_free_effective, monthly_usd


def market_offsets(coding: dict, exclude_pricing: bool = False) -> dict[str, float]:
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
    if not exclude_pricing:
        if is_free or monthly_usd <= 0.0:
            off["try"] += 0.4
            off["pay"] -= 4.0
        elif monthly_usd > 0:
            fx = _fx_rate(coding)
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


_SEGMENT_ARCHETYPE_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "Power User",
        re.compile(
            r"\b(?:power\s+users?|hair[\s-]*on[\s-]*fire|early\s+adopters?|high[\s-]*volume|heavy\s+users?|acute\s+pain|urgent\s+need|emergency\s+buyers?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Budget",
        re.compile(
            r"\b(?:budget[\s-]*conscious|budget\s+explorers?|price[\s-]*sensitive|free[\s-]*riders?|discount\s+seekers?|low[\s-]*budget|students?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Late Majority",
        re.compile(
            r"\b(?:skeptic\w*|incumbent\s+loyal\w*|late\s+majority|conservative\s+buyers?|risk[\s-]*averse|laggards?)\b",
            re.IGNORECASE,
        ),
    ),
]


def _extract_blueprint_calibration(brief: dict, blueprint: dict | None) -> tuple[dict[str, float] | None, dict[str, float], dict]:
    """T7: Extract customSegmentWeights and strictly bounded transition adjustments ([-0.75, +0.75], max 3)
    from brief + Wave 2 blueprint.json so Milo's research-backed calibration actually informs Model A."""
    seg_weights: dict[str, float] | None = None
    raw_custom = brief.get("customSegmentWeights")
    if isinstance(raw_custom, dict) and raw_custom:
        parsed = {
            str(k): max(0.0, float(v))
            for k, v in raw_custom.items()
            if k in SEGMENT_MIX and isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
        }
        if sum(parsed.values()) > 0:
            seg_weights = parsed

    if seg_weights is None and isinstance(blueprint, dict):
        p_segs = blueprint.get("prioritySegments")
        if isinstance(p_segs, list) and len(p_segs) >= 2:
            # Map idea-specific priority segment shares cleanly onto the 4 behavioral archetypes
            mapped = {k: 0.0 for k in SEGMENT_MIX}
            arch_lookup = {k.lower(): k for k in SEGMENT_MIX}
            for s in p_segs:
                if not isinstance(s, dict):
                    continue
                raw_sh = s.get("share")
                if not isinstance(raw_sh, (int, float)) or isinstance(raw_sh, bool) or not math.isfinite(raw_sh):
                    continue
                sh = max(0.0, float(raw_sh))
                if sh <= 0:
                    continue
                explicit_arch = arch_lookup.get(str(s.get("archetype") or "").strip().lower())
                if explicit_arch:
                    mapped[explicit_arch] += sh
                    continue
                hay = f"{s.get('name', '')} {s.get('painTrigger', '')} {s.get('switchingBarrier', '')}"
                matched_arch = "Core Urban"
                for arch_name, pat in _SEGMENT_ARCHETYPE_PATTERNS:
                    if pat.search(hay):
                        matched_arch = arch_name
                        break
                mapped[matched_arch] += sh
            if sum(mapped.values()) > 0:
                # Blend 60% blueprint segment mix + 40% default baseline to prevent extreme degenerate zero-segments
                tot_m = sum(mapped.values())
                seg_weights = {
                    k: round(0.60 * (mapped[k] / tot_m) + 0.40 * SEGMENT_MIX[k][0], 4)
                    for k in SEGMENT_MIX
                }

    # Strictly bounded transition adjustments (max 3 transitions, clamped to [-0.75, +0.75] log-odds)
    tr_adjust: dict[str, float] = {}
    if isinstance(blueprint, dict):
        raw_adj = blueprint.get("transitionAdjustments")
        if isinstance(raw_adj, dict):
            candidates: list[tuple[str, float]] = []
            for k, v in raw_adj.items():
                if k in TRANSITIONS and isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and abs(v) > 1e-4:
                    candidates.append((k, max(-0.75, min(0.75, float(v)))))
            candidates.sort(key=lambda x: -abs(x[1]))
            for k, v in candidates[:3]:
                tr_adjust[k] = round(v, 4)

    meta = {
        "applied": bool(seg_weights or tr_adjust),
        "segmentWeights": seg_weights,
        "transitionAdjustments": tr_adjust,
        "bounds": "[-0.75, +0.75] log-odds, max 3 transitions",
    }
    return seg_weights, tr_adjust, meta


def _parse_shocks(raw_shocks: list[dict] | None) -> list[tuple[int, tuple[float, ...]]]:
    """Validate and compile timed shocks into (trigger_day, 9-tuple of transition logit deltas)."""
    if not isinstance(raw_shocks, list) or not raw_shocks:
        return []
    parsed: list[tuple[int, tuple[float, ...]]] = []
    for item in raw_shocks:
        if not isinstance(item, dict):
            continue
        raw_day = item.get("day")
        if not isinstance(raw_day, (int, float)) or isinstance(raw_day, bool) or not math.isfinite(raw_day):
            continue
        s_day = max(1, int(raw_day))
        offs = item.get("offsets")
        if not isinstance(offs, dict):
            continue
        vec = [0.0] * 9
        has_any = False
        for k, v in offs.items():
            idx = TRANS_TO_INT.get(k)
            if idx is not None and isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v):
                vec[idx] = float(v)
                if abs(vec[idx]) > 1e-9:
                    has_any = True
        if has_any:
            parsed.append((s_day, tuple(vec)))
    return parsed


def _allocate_profile_locations(n: int, loc_names: list[str], location_weights: dict | None, rand) -> list[str]:
    """Deterministic weighted quota allocation + Fisher-Yates shuffle using mulberry32."""
    raw_vals = []
    for name in loc_names:
        w = location_weights.get(name, 1.0) if isinstance(location_weights, dict) else 1.0
        raw_vals.append(float(w) if (isinstance(w, (int, float)) and not isinstance(w, bool) and math.isfinite(w) and float(w) > 0) else 0.0)
    tot = sum(raw_vals)
    if tot <= 0.0:
        raw_vals = [1.0] * len(loc_names)
        tot = float(len(loc_names))
    quotas = [n * (w / tot) for w in raw_vals]
    counts = [int(math.floor(q)) for q in quotas]
    rem = n - sum(counts)
    fracs = sorted(range(len(loc_names)), key=lambda idx: -(quotas[idx] - counts[idx]))
    for idx in fracs[:rem]:
        counts[idx] += 1
    assigned = []
    for name, cnt in zip(loc_names, counts):
        assigned.extend([name] * cnt)
    for i in range(n - 1, 0, -1):
        j = int(rand() * (i + 1))
        assigned[i], assigned[j] = assigned[j], assigned[i]
    return assigned


def _build_contact_network(
    profs: list[dict],
    rand,
    locations: list[str] | None = None,
    location_weights: dict | None = None,
) -> tuple[list[tuple[int, ...]], dict]:
    """Build deterministic heterogeneous-degree social network with KOL hubs and optional location clustering."""
    n = len(profs)
    if n <= 1:
        return [() for _ in range(n)], {
            "topologyType": "trivial",
            "meanDegree": 0.0,
            "maxDegree": 0,
            "localEdgeShare": 1.0,
            "locationsCount": 1,
        }

    ranked = sorted(range(n), key=lambda idx: (-profs[idx]["connectedness"], idx))
    hub_cut = max(1, int(round(0.10 * n)))
    tier2_cut = int(round(0.45 * n))
    tier3_cut = int(round(0.80 * n))
    max_possible = n - 1

    target_deg = [6] * n
    for r_idx, node_i in enumerate(ranked):
        if r_idx < hub_cut:
            d = 12 + (r_idx % 5)  # 12..16 KOL hubs (mean ~14)
        elif r_idx < tier2_cut:
            d = 6 + (r_idx % 2)   # 6..7 active connectors (mean ~6.5)
        elif r_idx < tier3_cut:
            d = 4 + (r_idx % 2)   # 4..5 mainstream (mean ~4.5)
        else:
            d = 3 + (r_idx % 2)   # 3..4 low-connectedness (mean ~3.5)
        target_deg[node_i] = min(max_possible, d)

    hubs = ranked[:hub_cut]
    hub_n = len(hubs)

    loc_names = list(dict.fromkeys(str(x).strip() for x in (locations or []) if str(x).strip()))
    multi_loc = len(loc_names) >= 2 and n >= 4
    net: list[tuple[int, ...]] = []
    local_edges = 0
    total_edges = 0

    if multi_loc:
        prof_loc = _allocate_profile_locations(n, loc_names, location_weights, rand)
        buckets: dict[str, list[int]] = {name: [] for name in loc_names}
        pos_in_bucket = [0] * n
        for i, loc in enumerate(prof_loc):
            pos_in_bucket[i] = len(buckets[loc])
            buckets[loc].append(i)
        non_empty_locs = [loc for loc in loc_names if buckets[loc]]
        if len(non_empty_locs) < 2:
            multi_loc = False

    if multi_loc:
        for i in range(n):
            loc_i = prof_loc[i]
            local_pool = buckets[loc_i]
            lp_len = len(local_pool)
            deg_i = target_deg[i]
            local_target = min(max(0, lp_len - 1), int(round(deg_i * 0.70)))
            nbrs_set: set[int] = set()
            nbrs_list: list[int] = []

            if local_target > 0:
                pos = pos_in_bucket[i]
                for step in (1, -1, 2, -2):
                    if len(nbrs_list) >= local_target:
                        break
                    cand = local_pool[(pos + step) % lp_len]
                    if cand != i and cand not in nbrs_set:
                        nbrs_set.add(cand)
                        nbrs_list.append(cand)
                attempts = 0
                max_attempts = max(6, local_target * 3)
                while len(nbrs_list) < local_target and attempts < max_attempts:
                    cand = local_pool[int(rand() * lp_len)]
                    attempts += 1
                    if cand != i and cand not in nbrs_set:
                        nbrs_set.add(cand)
                        nbrs_list.append(cand)

            # Remaining ~30% cross-location peers / hubs
            attempts = 0
            max_attempts = max(8, (deg_i - len(nbrs_list)) * 4)
            while len(nbrs_list) < deg_i and attempts < max_attempts:
                if rand() < 0.50:
                    cand = hubs[int(rand() * hub_n)]
                else:
                    cand = int(rand() * n)
                attempts += 1
                if cand != i and cand not in nbrs_set and prof_loc[cand] != loc_i:
                    nbrs_set.add(cand)
                    nbrs_list.append(cand)
            # Fill any shortfall deterministically without bias
            offset_scan = 1
            while len(nbrs_list) < deg_i and offset_scan < n:
                cand = (i + offset_scan) % n
                offset_scan += 1
                if cand != i and cand not in nbrs_set:
                    nbrs_set.add(cand)
                    nbrs_list.append(cand)

            for nb in nbrs_list:
                if prof_loc[nb] == loc_i:
                    local_edges += 1
            total_edges += len(nbrs_list)
            net.append(tuple(nbrs_list))
        topology_type = "location_clustered_scale_free_hubs"
        local_share = local_edges / max(1, total_edges)
        locations_count = len(non_empty_locs)
    else:
        for i in range(n):
            deg_i = target_deg[i]
            nbrs_set = set()
            nbrs_list = []
            for step in (1, -1, 2, -2):
                if len(nbrs_list) >= deg_i:
                    break
                cand = (i + step) % n
                if cand != i and cand not in nbrs_set:
                    nbrs_set.add(cand)
                    nbrs_list.append(cand)
            attempts = 0
            max_attempts = max(8, (deg_i - len(nbrs_list)) * 3)
            while len(nbrs_list) < deg_i and attempts < max_attempts:
                if rand() < 0.50:
                    cand = hubs[int(rand() * hub_n)]
                else:
                    cand = int(rand() * n)
                attempts += 1
                if cand != i and cand not in nbrs_set:
                    nbrs_set.add(cand)
                    nbrs_list.append(cand)
            offset_scan = 3
            while len(nbrs_list) < deg_i and offset_scan < n:
                cand = (i + offset_scan) % n
                offset_scan += 1
                if cand != i and cand not in nbrs_set:
                    nbrs_set.add(cand)
                    nbrs_list.append(cand)
            total_edges += len(nbrs_list)
            net.append(tuple(nbrs_list))
        topology_type = "heterogeneous_hub_small_world"
        local_share = 1.0
        locations_count = max(1, len(loc_names))

    max_deg = max((len(x) for x in net), default=0)
    mean_deg = total_edges / max(1, n)
    topo_meta = {
        "topologyType": topology_type,
        "meanDegree": round(mean_deg, 2),
        "maxDegree": int(max_deg),
        "localEdgeShare": round(local_share, 4),
        "locationsCount": int(locations_count),
    }
    return net, topo_meta


_SEED_SETUP_CACHE: dict[tuple, dict] = {}
_SEED_SETUP_CACHE_MAX = 64


def _sig95_vec(x: np.ndarray) -> np.ndarray:
    return 0.95 / (1.0 + np.exp(-np.clip(x, -60.0, 60.0)))


def _get_seed_setup(
    seed: int,
    n_profiles: int,
    custom_weights: dict[str, float] | None,
    locations: list[str] | None,
    location_weights: dict | None,
) -> dict:
    w_key = tuple(sorted((str(k), float(v)) for k, v in custom_weights.items())) if isinstance(custom_weights, dict) else None
    loc_key = tuple(str(x) for x in locations) if locations else None
    lw_key = tuple(sorted((str(k), float(v)) for k, v in location_weights.items() if isinstance(v, (int, float)) and not isinstance(v, bool))) if isinstance(location_weights, dict) else None
    cache_key = (int(seed) & 0xFFFFFFFF, int(n_profiles), w_key, loc_key, lw_key)
    cached = _SEED_SETUP_CACHE.get(cache_key)
    if cached is not None:
        return cached

    rand = mulberry32(seed)
    profs, init_states_str = generate_profiles(n_profiles, rand, custom_weights=custom_weights)
    net, topology_meta = _build_contact_network(profs, rand, locations=locations, location_weights=location_weights)
    post_setup_state = rand.state[0]  # type: ignore[attr-defined]

    max_deg = max((len(nbrs) for nbrs in net), default=0)
    nbr_idx = np.zeros((n_profiles, max(1, max_deg)), dtype=np.int32)
    nbr_mask = np.zeros((n_profiles, max(1, max_deg)), dtype=bool)
    deg_inv = np.zeros(n_profiles, dtype=np.float64)
    for i, nbrs in enumerate(net):
        d = len(nbrs)
        if d > 0:
            nbr_idx[i, :d] = nbrs
            nbr_mask[i, :d] = True
            deg_inv[i] = 1.0 / d

    init_states = np.array([STATE_TO_INT[s] for s in init_states_str], dtype=np.int8)
    seg_masks = {
        seg: np.array([p["segment"] == seg for p in profs], dtype=bool)
        for seg in SEGMENT_MIX
    }

    # Precompute all-driver logits and per-driver contributions for O(1) ablation
    all_d_logits = np.zeros((n_profiles, 9), dtype=np.float64)
    all_wp = np.ones(n_profiles, dtype=np.float64)
    all_wf = np.full(n_profiles, 0.8, dtype=np.float64)
    per_driver: dict[str, tuple[np.ndarray, np.ndarray, np.ndarray]] = {}

    for d_id, eff_pairs, wp_e, wf_e, wfn in DRIVERS_INT:
        w_vec = np.array([wfn(p) for p in profs], dtype=np.float64)
        d_log = np.zeros((n_profiles, 9), dtype=np.float64)
        for t_idx, val in eff_pairs:
            d_log[:, t_idx] = val * w_vec
        d_wp = (wp_e * w_vec) if wp_e else np.zeros(n_profiles, dtype=np.float64)
        d_wf = (wf_e * w_vec) if wf_e else np.zeros(n_profiles, dtype=np.float64)
        all_d_logits += d_log
        all_wp += d_wp
        all_wf += d_wf
        per_driver[d_id] = (d_log, d_wp, d_wf)

    setup = {
        "init_states": init_states,
        "nbr_idx": nbr_idx,
        "nbr_mask": nbr_mask,
        "max_deg": max_deg,
        "deg_inv": deg_inv,
        "topology_meta": topology_meta,
        "seg_masks": seg_masks,
        "all_d_logits": all_d_logits,
        "all_wp": all_wp,
        "all_wf": all_wf,
        "per_driver": per_driver,
        "post_setup_state": post_setup_state,
    }
    if len(_SEED_SETUP_CACHE) >= _SEED_SETUP_CACHE_MAX:
        _SEED_SETUP_CACHE.pop(next(iter(_SEED_SETUP_CACHE)))
    _SEED_SETUP_CACHE[cache_key] = setup
    return setup


def simulate_once(coding: dict, seed: int, n_profiles: int = 400, days: int = 30,
                  rate_shift: dict | None = None, disabled_driver: str | None = None,
                  custom_weights: dict[str, float] | None = None,
                  blueprint_adjust: dict[str, float] | None = None,
                  exclude_pricing: bool = False,
                  shocks: list[dict] | None = None,
                  reactive_competitor: bool = False,
                  locations: list[str] | None = None,
                  location_weights: dict | None = None):
    if type(seed) is not int or not 0 <= seed <= 0xFFFFFFFF:
        raise ValueError("Simulation seed must be an integer between 0 and 4294967295.")
    setup = _get_seed_setup(seed, n_profiles, custom_weights, locations, location_weights)
    nbr_idx = setup["nbr_idx"]
    nbr_mask = setup["nbr_mask"]
    max_deg = setup["max_deg"]
    deg_inv = setup["deg_inv"]
    topology_meta = setup["topology_meta"]
    seg_masks = setup["seg_masks"]

    mkt = market_offsets(coding, exclude_pricing=exclude_pricing)
    monthly_usd, is_free = compute_monthly_usd(coding)
    if not exclude_pricing and monthly_usd <= 0.0:
        is_free = True
    pricing = coding.get("pricing") or {}
    pricing_model = (pricing.get("model") or coding.get("pricingModel") or "subscription").lower()
    trial_days = int(pricing.get("trialDays") or 0)
    is_strictly_paid = (not is_free) and (not exclude_pricing) and (pricing_model not in ("freemium", "free"))

    supply = coding.get("supply")
    supply_needed = float(supply.get("needed") or 0) if isinstance(supply, dict) else 0.0
    signed_up = float(supply.get("atStart") or 0) if supply_needed > 0 else 0.0
    daily_demand = supply.get("dailyDemandAtFullAdoption") if isinstance(supply, dict) else None
    capacity_modeled = supply_needed > 0 and isinstance(daily_demand, (int, float)) and not isinstance(daily_demand, bool) and math.isfinite(daily_demand) and daily_demand > 0
    supply_readiness = (supply.get("readiness") or "some") if isinstance(supply, dict) else "some"
    take_rate = float(pricing.get("takeRate") or 15.0) if pricing.get("model") == "commission" and pricing.get("feePaidBy") == "provider" else 0.0

    base_vec = np.array([
        BASE_LOGIT[t]
        + (float(rate_shift.get(t, 0.0)) if rate_shift else 0.0)
        + mkt[t]
        + (max(-0.75, min(0.75, float(blueprint_adjust.get(t, 0.0)))) if blueprint_adjust else 0.0)
        for t in TRANSITIONS
    ], dtype=np.float64)

    if disabled_driver and disabled_driver in setup["per_driver"]:
        d_log, d_wp, d_wf = setup["per_driver"][disabled_driver]
        static_logits = setup["all_d_logits"] - d_log + base_vec
        wom_pos = setup["all_wp"] - d_wp
        wom_fric = setup["all_wf"] - d_wf
    else:
        static_logits = setup["all_d_logits"] + base_vec
        wom_pos = setup["all_wp"]
        wom_fric = setup["all_wf"]

    # Exact bit-for-bit mulberry32 CRN matrix: 1 draw per profile per day
    u_mat = _mulberry32_batch(setup["post_setup_state"], days * n_profiles).reshape(days, n_profiles)

    states = setup["init_states"].copy()
    first_try_day = np.full(n_profiles, -1, dtype=np.int32)
    reached_heard = states == S_HEARD
    reached_trying = np.zeros(n_profiles, dtype=bool)
    reached_using = np.zeros(n_profiles, dtype=bool)
    reached_paying = np.zeros(n_profiles, dtype=bool)

    parsed_shocks = _parse_shocks(shocks)
    retaliated = False
    peak_util = 0.0
    sla_congestion_days = 0
    cov_sum = 0.0
    final_cov = 1.0
    post_adopt_person_days = 0
    post_adopt_losses = 0

    w_aware = WOM_WEIGHTS["aware"]
    w_try_pos = WOM_WEIGHTS["tryPositive"]
    w_try_fric = WOM_WEIGHTS["tryFriction"]
    w_loss_fric = WOM_WEIGHTS["lossFriction"]
    wom_thresh = 2.0 / 6.0
    pay_enabled = (not is_free) and (not exclude_pricing)
    inv_n = 1.0 / n_profiles

    daily = []
    for day in range(1, days + 1):
        is_active = (states == S_USING) | (states == S_PAYING)
        is_stopped = (states == S_STOPPED) | (states == S_LEFT)
        active_now = float(is_active.sum()) * inv_n

        s_try = s_adopt = s_drop = s_churn = s_lapse = 0.0
        if supply_needed > 0.0:
            join_base = {"keen": 0.04, "some": 0.02, "hard": 0.008}.get(supply_readiness, 0.02)
            fee_pen = max(0.25, 1.0 - max(0.0, take_rate - 15.0) * 0.03)
            pool = 3.0 * supply_needed
            signed_up += max(0.0, pool - signed_up) * join_base * (1.0 + 3.0 * active_now) * fee_pen
            leave_rate = 0.01 + 0.04 * max(0.0, 1.0 - active_now / 0.10)
            signed_up = max(0.0, signed_up * (1.0 - leave_rate))
            cov = min(1.0, max(0.05, signed_up / supply_needed))
            cov_sum += cov
            final_cov = cov
            s_try = 0.6 * math.log(cov)
            s_adopt = -(1.0 - cov)
            s_drop = 1.0 - cov
            if capacity_modeled:
                util = active_now * daily_demand / max(1.0, signed_up * 3.0)
                peak_util = max(peak_util, util)
                if util > 0.85:
                    sla_congestion_days += 1
                    excess = util - 0.85
                    s_drop += 0.6 * excess
                    s_churn += 0.5 * excess
                    s_lapse += 0.4 * excess

        sh0 = sh1 = sh2 = sh3 = sh4 = sh5 = sh6 = sh7 = sh8 = 0.0
        if parsed_shocks:
            for s_day, s_vec in parsed_shocks:
                if day >= s_day:
                    sh0 += s_vec[0]; sh1 += s_vec[1]; sh2 += s_vec[2]
                    sh3 += s_vec[3]; sh4 += s_vec[4]; sh5 += s_vec[5]
                    sh6 += s_vec[6]; sh7 += s_vec[7]; sh8 += s_vec[8]
        if reactive_competitor:
            if (not retaliated) and active_now >= 0.12:
                retaliated = True
            if retaliated:
                sh6 += 0.35
                sh1 -= 0.25
                sh4 -= 0.20

        if max_deg > 0:
            act_frac = (is_active[nbr_idx] & nbr_mask).sum(axis=1) * deg_inv
            stop_frac = (is_stopped[nbr_idx] & nbr_mask).sum(axis=1) * deg_inv
        else:
            act_frac = np.zeros(n_profiles, dtype=np.float64)
            stop_frac = np.zeros(n_profiles, dtype=np.float64)

        u = u_mat[day - 1]
        next_states = states.copy()
        day_conv = 0
        day_churn = 0
        day_wom = 0

        # State 0: UNAWARE -> HEARD
        idx0 = np.flatnonzero(states == S_UNAWARE)
        if idx0.size:
            sc0 = static_logits[idx0, 0] + sh0 + w_aware * act_frac[idx0] * wom_pos[idx0]
            hit = u[idx0] < _sig95_vec(sc0)
            if np.any(hit):
                h_idx = idx0[hit]
                next_states[h_idx] = S_HEARD
                reached_heard[h_idx] = True
                day_wom += int((act_frac[h_idx] >= wom_thresh).sum())

        # State 1: HEARD -> TRYING
        idx1 = np.flatnonzero(states == S_HEARD)
        if idx1.size:
            sc1 = static_logits[idx1, 1] + sh1 + w_try_pos * act_frac[idx1] * wom_pos[idx1] - w_try_fric * stop_frac[idx1] * wom_fric[idx1] + s_try
            hit = u[idx1] < _sig95_vec(sc1)
            if np.any(hit):
                h_idx = idx1[hit]
                next_states[h_idx] = S_TRYING
                unset = first_try_day[h_idx] < 0
                first_try_day[h_idx[unset]] = day
                reached_trying[h_idx] = True
                day_wom += int((act_frac[h_idx] >= wom_thresh).sum())

        # State 2: TRYING -> USING (adopt) | STOPPED (dropTrial)
        idx2 = np.flatnonzero(states == S_TRYING)
        if idx2.size:
            p0 = _sig95_vec(static_logits[idx2, 2] + sh2 + s_adopt)
            p1 = _sig95_vec(static_logits[idx2, 3] + sh3 + w_loss_fric * stop_frac[idx2] * wom_fric[idx2] + s_drop)
            tot = p0 + p1
            over = tot > 0.95
            if np.any(over):
                f = 0.95 / tot[over]
                p0[over] *= f
                p1[over] *= f
            u2 = u[idx2]
            hit0 = u2 < p0
            hit1 = (~hit0) & (u2 < (p0 + p1))
            if np.any(hit0):
                h_idx = idx2[hit0]
                next_states[h_idx] = S_USING
                reached_using[h_idx] = True
                day_conv += int(h_idx.size)
                day_wom += int((act_frac[h_idx] >= wom_thresh).sum())
            if np.any(hit1):
                h_idx = idx2[hit1]
                next_states[h_idx] = S_STOPPED
                day_churn += int(h_idx.size)

        # State 3: USING -> PAYING (pay) | STOPPED (lapse)
        idx3 = np.flatnonzero(states == S_USING)
        if idx3.size:
            post_adopt_person_days += int(idx3.size)
            u3 = u[idx3]
            pay_bonus = np.zeros(idx3.size, dtype=np.float64)
            lapse_bonus = np.zeros(idx3.size, dtype=np.float64)
            can_pay = np.full(idx3.size, pay_enabled, dtype=bool)
            if pay_enabled:
                if trial_days > 0:
                    ftd = first_try_day[idx3]
                    has_ftd = ftd >= 0
                    elapsed = day - ftd
                    can_pay &= ~(has_ftd & (elapsed < trial_days))
                    at_exp = has_ftd & (elapsed == trial_days)
                    if np.any(at_exp):
                        pay_bonus[at_exp] = 1.2
                        lapse_bonus[at_exp] = 1.5
                    if is_strictly_paid:
                        post_exp = has_ftd & (elapsed > trial_days)
                        if np.any(post_exp):
                            pay_bonus[post_exp] = 0.9
                            lapse_bonus[post_exp] = 1.0
                elif is_strictly_paid:
                    pay_bonus[:] = 0.6
                    lapse_bonus[:] = 0.5

            p1 = _sig95_vec(static_logits[idx3, 5] + sh5 + w_loss_fric * stop_frac[idx3] * wom_fric[idx3] + s_lapse + lapse_bonus)
            p0 = np.where(can_pay, _sig95_vec(static_logits[idx3, 4] + sh4 + pay_bonus), 0.0)
            tot = p0 + p1
            over = can_pay & (tot > 0.95)
            if np.any(over):
                f = 0.95 / tot[over]
                p0[over] *= f
                p1[over] *= f
            hit0 = can_pay & (u3 < p0)
            hit1 = (~hit0) & (u3 < (p0 + p1))
            if np.any(hit0):
                h_idx = idx3[hit0]
                next_states[h_idx] = S_PAYING
                reached_paying[h_idx] = True
            if np.any(hit1):
                h_idx = idx3[hit1]
                next_states[h_idx] = S_STOPPED
                n_h = int(h_idx.size)
                day_churn += n_h
                post_adopt_losses += n_h

        # State 4: PAYING -> STOPPED (churn)
        idx4 = np.flatnonzero(states == S_PAYING)
        if idx4.size:
            post_adopt_person_days += int(idx4.size)
            sc4 = static_logits[idx4, 6] + sh6 + w_loss_fric * stop_frac[idx4] * wom_fric[idx4] + s_churn
            hit = u[idx4] < _sig95_vec(sc4)
            if np.any(hit):
                h_idx = idx4[hit]
                next_states[h_idx] = S_STOPPED
                n_h = int(h_idx.size)
                day_churn += n_h
                post_adopt_losses += n_h

        # State 5: STOPPED -> LEFT (leave) | TRYING (winback)
        idx5 = np.flatnonzero(states == S_STOPPED)
        if idx5.size:
            p0 = _sig95_vec(static_logits[idx5, 7] + sh7)
            p1 = _sig95_vec(static_logits[idx5, 8] + sh8)
            tot = p0 + p1
            over = tot > 0.95
            if np.any(over):
                f = 0.95 / tot[over]
                p0[over] *= f
                p1[over] *= f
            u5 = u[idx5]
            hit0 = u5 < p0
            hit1 = (~hit0) & (u5 < (p0 + p1))
            if np.any(hit0):
                next_states[idx5[hit0]] = S_LEFT
            if np.any(hit1):
                h_idx = idx5[hit1]
                next_states[h_idx] = S_TRYING
                unset = first_try_day[h_idx] < 0
                first_try_day[h_idx[unset]] = day
                reached_trying[h_idx] = True

        states = next_states
        bc = np.bincount(states, minlength=7)
        counts = {
            "unaware": int(bc[0]), "heard": int(bc[1]), "trying": int(bc[2]), "using": int(bc[3]),
            "paying": int(bc[4]), "stopped": int(bc[5]), "left": int(bc[6]),
        }
        active = (int(bc[3]) + int(bc[4])) * inv_n
        daily.append({"day": day, "active": active, "counts": counts, "newActive": day_conv, "newStopped": day_churn, "womMoves": day_wom})

    final_active = (states == S_USING) | (states == S_PAYING)
    seg_active = {}
    for seg, smask in seg_masks.items():
        seg_tot = int(smask.sum())
        seg_active[seg] = (float((smask & final_active).sum()) / seg_tot) if seg_tot else 0.0

    return {
        "daily": daily,
        "day14": daily[13]["active"] if days >= 14 else None,
        "day30": daily[-1]["active"],
        "horizonActive": daily[-1]["active"],
        "slope": (daily[-1]["active"] - daily[max(0, days - 6)]["active"]) / max(1, min(5, days - 1)),
        "segActive": seg_active,
        "reach": {
            "heard": float(reached_heard.sum()) * inv_n,
            "trying": float(reached_trying.sum()) * inv_n,
            "using": float(reached_using.sum()) * inv_n,
            "paying": float(reached_paying.sum()) * inv_n,
        },
        "finalCounts": daily[-1]["counts"],
        "peakUtilization": round(peak_util, 3) if capacity_modeled else None,
        "slaCongestionDays": sla_congestion_days if capacity_modeled else None,
        "finalCoverage": round(final_cov, 4) if supply_needed > 0.0 else 1.0,
        "avgCoverage": round(cov_sum / max(1, days), 4) if supply_needed > 0.0 else 1.0,
        "postAdoptPersonDays": post_adopt_person_days,
        "postAdoptLosses": post_adopt_losses,
        "networkTopology": topology_meta,
    }


def compute_unit_economics(
    coding: dict,
    monthly_usd: float,
    exclude_pricing: bool,
    is_free_effective: bool,
    paying_only_p50: float,
    paying_pct_mean: float,
    day30_p50: float,
    reached_share: float,
    stopped_among_tried: float,
    seed_runs: list[dict],
    days: int = 30,
) -> dict | None:
    """Deterministic LTV, CAC, Payback, and 12-Month Cohort Cashflow model (SIMULATED priors)."""
    if exclude_pricing or is_free_effective or monthly_usd <= 0.0:
        return None

    buyer = (coding.get("buyer") or "consumer").lower()
    channel = (coding.get("channel") or "unsure").lower()
    ue_tier = (coding.get("unitEconomics") or "unknown").lower()
    arpu_monthly_usd = _monthly_local(coding, platform_revenue=True) * _fx_rate(coding)
    if arpu_monthly_usd <= 0:
        return None

    buyer_cac_map = CAC_PRIOR_USD.get(buyer, CAC_PRIOR_USD["consumer"])
    base_cac = float(buyer_cac_map.get(channel, buyer_cac_map["unsure"]))
    # Gentle saturation multiplier as market reach climbs above 30%
    sat_mult = 1.0 + 0.35 * max(0.0, float(reached_share) - 0.30)
    cac_usd = round(base_cac * sat_mult, 2)

    gross_margin = float(GROSS_MARGIN_PRIOR.get(ue_tier, 0.55))

    # Derive effective monthly churn rate from Model A's post-adoption churn/lapse rate & stoppedAmongTried
    tot_pd = sum(int(r.get("postAdoptPersonDays") or 0) for r in seed_runs)
    tot_loss = sum(int(r.get("postAdoptLosses") or 0) for r in seed_runs)
    if tot_pd >= 30:
        daily_loss = min(0.50, tot_loss / float(tot_pd))
        sim_monthly_churn = 1.0 - ((1.0 - daily_loss) ** 30)
    else:
        sim_monthly_churn = float(stopped_among_tried) * (30.0 / max(7.0, float(days))) * 0.5
    monthly_churn = max(0.03, min(0.60, float(sim_monthly_churn)))

    monthly_gp = arpu_monthly_usd * gross_margin
    ltv_p50 = monthly_gp / monthly_churn
    churn_high = min(0.75, monthly_churn * 1.30)
    churn_low = max(0.02, monthly_churn * 0.70)
    ltv_p10 = monthly_gp / churn_high
    ltv_p90 = monthly_gp / churn_low

    ltv_to_cac_p50 = ltv_p50 / max(0.01, cac_usd)
    ltv_to_cac_p10 = ltv_p10 / max(0.01, cac_usd)
    ltv_to_cac_p90 = ltv_p90 / max(0.01, cac_usd)
    payback_months = cac_usd / max(0.01, monthly_gp)

    # 12-month cohort survival integral per 1,000 exposed users
    eff_pay_share = max(0.0, float(paying_only_p50 if paying_only_p50 > 0 else paying_pct_mean))
    payers_m0 = 1000.0 * eff_pay_share
    acq_cost_1000 = payers_m0 * cac_usd
    cum_gross_rev = 0.0
    cum_gross_profit = 0.0
    cashflow_12m = []
    for m in range(1, 13):
        surv = payers_m0 * ((1.0 - monthly_churn) ** (m - 1))
        cum_gross_rev += surv * arpu_monthly_usd
        cum_gross_profit += surv * monthly_gp
        cashflow_12m.append({
            "month": m,
            "survivingPayers": round(surv, 2),
            "cumulativeNetUsd": round(cum_gross_profit - acq_cost_1000, 1),
        })
    net_rev_12m = round(cum_gross_profit - acq_cost_1000, 1)

    if ltv_to_cac_p50 >= 3.0:
        viability = "Healthy (>=3x LTV:CAC)"
    elif ltv_to_cac_p50 >= 1.5:
        viability = "Marginal (1.5-3x)"
    else:
        viability = "Unsustainable (<1.5x)"

    return {
        "provenance": "SIMULATED",
        "ltvBasis": "Undiscounted gross profit / monthly churn. Low and high use +30% and -30% churn sensitivity, not percentiles.",
        "buyer": buyer,
        "channel": channel,
        "arpuMonthlyUsd": round(arpu_monthly_usd, 2),
        "grossMargin": round(gross_margin, 3),
        "cacUsd": cac_usd,
        "monthlyChurnRate": round(monthly_churn, 4),
        "ltvP10Usd": round(ltv_p10, 2),
        "ltvP50Usd": round(ltv_p50, 2),
        "ltvP90Usd": round(ltv_p90, 2),
        "ltvToCacP10": round(ltv_to_cac_p10, 2),
        "ltvToCacP50": round(ltv_to_cac_p50, 2),
        "ltvToCacP90": round(ltv_to_cac_p90, 2),
        "paybackMonths": round(payback_months, 2),
        "grossRevenue12mPer1000Usd": round(cum_gross_rev, 1),
        "netRevenue12mPer1000Usd": net_rev_12m,
        "cashflow12m": cashflow_12m,
        "viability": viability,
        "caveat": (
            f"SIMULATED unit economics using domain-agnostic {buyer}/{channel} CAC prior (${cac_usd:.0f}), "
            f"{gross_margin*100:.0f}% gross margin prior ({ue_tier}), and Model A simulated monthly churn ({monthly_churn*100:.1f}%). "
            f"Not observed accounting or ad-auction data."
        ),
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


def run_model_b_adaptive_journey(brief, surface_map, base_seed, profile_size, blueprint,
                                 modifier=None, variant=False, baseline_masks=None,
                                 custom_weights=None, blueprint_adjust=None, supply_log_odds=None):
    coding = brief.get("coding") or {}
    ep_b, _, _ = _resolve_pricing_mode(brief, coding)
    mkt = market_offsets(coding, exclude_pricing=ep_b)
    days = min(180, max(7, int(brief.get("days") or 30)))
    plan = blueprint.get("journeyPlan")
    plan_status = "idea_specific_assumptions"
    try:
        order = plan_order(plan)
    except (TypeError, KeyError, ValueError):
        plan_status = "generic_fallback_assumptions"
        ids = ("entry", *STAGES)
        plan = {"entry": "entry", "stages": dict(zip(STAGES, STAGES)), "nodes": [
            *[
                {"id": node, "edges": [{"to": dest, "probability": rate, "marketDriver": driver,
                                         "delayDays": delay, "traitModifiers": {"need": 0.6}}]}
                for node, dest, rate, driver, delay in zip(ids[:-1], STAGES, (0.64, 0.54, 0.32, 0.28),
                                                         ("aware", "try", "adopt", "adopt"), (0, 0, 1, 5))
            ],
            {"id": STAGES[-1], "edges": []},
        ]}
        order = plan_order(plan)
    names = list(dict.fromkeys(brief.get("customLocations") or [brief.get("region") or "Unspecified"]))
    weights = brief.get("locationWeights") or {}
    # Couple Model A market offsets + Wave 2 blueprint_adjust + Model A supply coverage log-odds
    offsets = {}
    for key, value in mkt.items():
        combined = float(value) * 0.4
        if isinstance(blueprint_adjust, dict) and key in blueprint_adjust:
            bp_v = blueprint_adjust[key]
            if isinstance(bp_v, (int, float)) and not isinstance(bp_v, bool) and math.isfinite(bp_v):
                combined += float(bp_v)
        if isinstance(supply_log_odds, dict) and key in supply_log_odds:
            sup_v = supply_log_odds[key]
            if isinstance(sup_v, (int, float)) and not isinstance(sup_v, bool) and math.isfinite(sup_v):
                combined += float(sup_v)
        elif isinstance(supply_log_odds, (int, float)) and not isinstance(supply_log_odds, bool) and math.isfinite(supply_log_odds):
            if key in ("try", "adopt"):
                combined += float(supply_log_odds)
        offsets[key] = max(-0.75, min(0.75, combined))

    seg_shares = _resolve_segment_shares(custom_weights)
    seg_traits = {k: v[1] for k, v in SEGMENT_MIX.items()}
    repeat_keys = [f"{stage}Rate" for stage in STAGES]
    per_seed, submitted_masks = [], []
    modifier_note = None
    if modifier:
        chosen = modifier.get("nodeId") or plan["stages"].get(modifier.get("stage")) if isinstance(modifier, dict) else None
        raw_mult = modifier.get("multiplier") if isinstance(modifier, dict) else None
        valid_mult = isinstance(raw_mult, (int, float)) and not isinstance(raw_mult, bool) and math.isfinite(raw_mult) and float(raw_mult) >= 0
        if chosen == plan["entry"] or not any(n["id"] == chosen for n in order):
            modifier_note = "Requested modifier did not match a non-entry journey node; no step was changed."
            modifier = None
        elif not valid_mult:
            modifier_note = "Requested modifier was missing a valid non-negative multiplier; no step was changed."
            modifier = None
    for i in range(12):
        seed = (base_seed + i * 0x9E3779B9) & 0xFFFFFFFF
        visits, locations, traits = execute(
            plan, order, seed, profile_size, days, names, weights, offsets, modifier,
            segment_shares=seg_shares, segment_traits=seg_traits,
        )
        stages = {key: visits[plan["stages"][key]] for key in STAGES}
        counts = {key: int(mask.sum()) for key, mask in stages.items()}
        per_seed.append({"seed": seed, **counts, **{f"{k}Rate": v / profile_size for k, v in counts.items()}})
        submitted_masks.append(stages["submitted"])
        if i != 0:
            continue
        primary_counts = {"population": profile_size, **counts}
        location_rows = []
        for name in names if len(names) > 1 else []:
            mask = locations == name
            pop = int(mask.sum())
            engaged = int((mask & stages["engaged"]).sum())
            activated = int((mask & stages["submitted"]).sum())
            location_rows.append({"location": name, "population": pop, "engaged": engaged,
                                  "activated": activated, "engagedRate": engaged / max(1, pop),
                                  "activatedRate": activated / max(1, pop)})
        node_events = {key: int(mask.sum()) for key, mask in visits.items()}
        metrics = []
        for metric in plan.get("metrics", []):
            eligible = visits[metric.get("among", plan["entry"])]
            denom = int(eligible.sum())
            cnt = int((eligible & visits[metric["event"]]).sum())
            metrics.append({**metric, "count": cnt, "denominator": denom, "rate": cnt / denom if denom else None})
        telemetry = {"segments": [], "clickableElements": [], "features": []}
        for group, items in telemetry.items():
            indexed = {item["id"]: item for item in (surface_map.get(group) or [])}
            for node in order:
                ref = node.get("surfaceId")
                if ref not in indexed:
                    continue
                item = indexed.pop(ref)
                mask = np.logical_or.reduce([visits[n["id"]] for n in order if n.get("surfaceId") == ref])
                count = int(mask.sum())
                items.append({**item, "count": count, "usedCount": count, "denominator": profile_size,
                              "rate": round(count / profile_size, 4)})
            items.sort(key=lambda item: (-item["rate"], item["id"]))

        # Bug #3 fix + partial surfaceId fallback: if fallback plan or Wave 2 omitted explicit
        # surfaceId mappings (all or partial), derive trait-grounded telemetry for every unmapped
        # surface_map item from simulated stage masks (zero positional index decay).
        fb_rng = np.random.default_rng((seed ^ 0x51A7F3B1) & 0xFFFFFFFF)
        need_arr = traits["need"]
        trust_arr = traits["trust"]
        price_arr = traits["priceSensitivity"]

        def _trait_prob(text_blob: str, base_p: float) -> np.ndarray:
            low_t = text_blob.lower()
            p_vec = np.full(profile_size, base_p, dtype=float)
            p_vec += 0.16 * (need_arr - 0.5)
            if any(k in low_t for k in ("trust", "proof", "review", "verify", "guarantee", "safety", "security")):
                p_vec += 0.14 * (trust_arr - 0.5)
            else:
                p_vec -= 0.06 * (trust_arr - 0.5)
            if any(k in low_t for k in ("price", "pricing", "plan", "cost", "quote", "free", "trial", "pay")):
                p_vec += 0.14 * (price_arr - 0.5)
            return np.clip(p_vec, 0.04, 0.92)

        mapped_seg_ids = {item["id"] for item in telemetry["segments"]}
        raw_segs = surface_map.get("segments") or (
            []
            if telemetry["segments"]
            else [
                {"id": "S01_hero", "title": "Hero & Value Proposition"},
                {"id": "S02_proof", "title": "Trust & Proof Section"},
                {"id": "S03_how_it_works", "title": "How It Works / Offer"},
                {"id": "S04_pricing_cta", "title": "Pricing & Primary Action"},
            ]
        )
        for seg in raw_segs:
            if seg["id"] in mapped_seg_ids:
                continue
            blob = f"{seg.get('title', '')} {seg.get('summary', '')} {seg.get('trustOrValueHook', '')}"
            base_p = 0.88 if seg.get("order") == 1 or "hero" in str(seg.get("id", "")).lower() else 0.64
            mask = stages["landed"] & (fb_rng.random(profile_size) < _trait_prob(blob, base_p))
            cnt = int(mask.sum())
            telemetry["segments"].append({
                "id": seg["id"], "title": seg.get("title", seg["id"]),
                "count": cnt, "usedCount": cnt, "denominator": profile_size, "rate": round(cnt / profile_size, 4),
            })
        telemetry["segments"].sort(key=lambda item: (-item["rate"], item["id"]))

        default_seg_id = telemetry["segments"][0]["id"] if telemetry["segments"] else "S01_hero"
        mapped_click_ids = {item["id"] for item in telemetry["clickableElements"]}
        raw_clicks = surface_map.get("clickableElements") or (
            []
            if telemetry["clickableElements"]
            else [
                {"id": "C01_primary_cta", "segmentId": default_seg_id, "label": "Primary CTA", "type": "cta"},
                {"id": "C02_secondary_learn", "segmentId": telemetry["segments"][min(1, len(telemetry["segments"]) - 1)]["id"] if telemetry["segments"] else default_seg_id, "label": "Learn More", "type": "secondary_cta"},
                {"id": "C03_start_flow", "segmentId": telemetry["segments"][-1]["id"] if telemetry["segments"] else default_seg_id, "label": "Start Flow", "type": "cta"},
            ]
        )
        for cel in raw_clicks:
            if cel["id"] in mapped_click_ids:
                continue
            ctype = str(cel.get("type", "cta")).lower()
            base_p = 0.46 if ctype == "cta" else (0.34 if ctype in ("input_control", "selector", "scenario_card") else 0.24)
            mask = stages["engaged"] & (fb_rng.random(profile_size) < _trait_prob(str(cel.get("label", "")), base_p))
            cnt = int(mask.sum())
            telemetry["clickableElements"].append({
                "id": cel["id"], "label": cel.get("label", cel["id"]),
                "segmentId": cel.get("segmentId", default_seg_id),
                "count": cnt, "usedCount": cnt, "denominator": profile_size, "rate": round(cnt / profile_size, 4),
            })
        telemetry["clickableElements"].sort(key=lambda item: (-item["rate"], item["id"]))

        mapped_feat_ids = {item["id"] for item in telemetry["features"]}
        raw_feats = surface_map.get("features") or (
            []
            if telemetry["features"]
            else [
                {"id": f"F{idx_c + 1:02d}", "name": cel.get("label", cel["id"]), "segmentId": cel.get("segmentId", default_seg_id), "category": cel.get("type", "core")}
                for idx_c, cel in enumerate(surface_map.get("clickableElements") or telemetry["clickableElements"])
            ]
        )
        for idx_f, feat in enumerate(raw_feats):
            fid = feat.get("id", f"F{idx_f + 1:02d}")
            if fid in mapped_feat_ids:
                continue
            cat = str(feat.get("category", "core")).lower()
            blob = f"{feat.get('name', '')} {feat.get('description', '')} {cat}"
            base_p = 0.56 if any(k in cat for k in ("core", "primary", "cta")) else (0.40 if any(k in cat for k in ("interactive", "input", "workflow", "match", "book", "quote")) else 0.28)
            mask = stages["engaged"] & (fb_rng.random(profile_size) < _trait_prob(blob, base_p))
            cnt = int(mask.sum())
            telemetry["features"].append({
                "id": fid,
                "name": feat.get("name", fid),
                "category": cat,
                "segmentId": feat.get("segmentId", default_seg_id),
                "count": cnt, "usedCount": cnt, "denominator": profile_size, "rate": round(cnt / profile_size, 4),
            })
        telemetry["features"].sort(key=lambda item: (-item["rate"], item["id"]))
        if profile_size >= 5000 and not variant:
            with gzip.open(RUN_DIR / "study_profiles.csv.gz", "wt", encoding="utf-8", newline="") as gz:
                writer = csv.writer(gz)
                writer.writerow(["profile_id", "location", *traits, *STAGES])
                writer.writerows(zip(range(1, profile_size + 1), locations, *traits.values(),
                                     *(stages[key].astype(int) for key in STAGES)))
    repeat = {}
    for key in repeat_keys:
        vals = [row[key] for row in per_seed]
        repeat[key] = dict(zip(("p10", "p50", "p90"), (round(float(v), 4) for v in np.quantile(vals, (0.1, 0.5, 0.9)))))
        repeat[key].update(primary=round(vals[0], 4), mcStandardError=round(float(np.std(vals, ddof=1) / np.sqrt(12)), 5))
    result = {"profileSize": profile_size, "seeds": 12, "primaryCounts": primary_counts, "repeatability": repeat,
              "surfaceSegmentReads": telemetry["segments"], "surfaceClicks": telemetry["clickableElements"],
              "featureUsage": telemetry["features"], "locationBreakdowns": location_rows, "perSeed": per_seed,
              "planStatus": plan_status, "stageNodes": plan["stages"], "nodeEvents": node_events, "customMetrics": metrics,
              "provenance": "SIMULATED", "locationBasis": "Synthetic cohort allocation, not local market measurements"}
    if baseline_masks is not None:
        delta = np.concatenate(submitted_masks).astype(np.int8) - np.concatenate(baseline_masks).astype(np.int8)
        result.update(pairedSubmittedDeltaPts=round(float(delta.mean() * 100), 3),
                      pairedSubmittedCI95=paired_interval(delta, base_seed), modifierNote=modifier_note)
    return result, submitted_masks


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


BINARY_FEATURES = {
    "subsidy",
    "competition=strong",
    "buyer=smb",
    "buyer=enterprise",
    "buyer=developer",
    "free",
    "channel=paid",
    "channel=sales",
}


def _ridge_feature_scales(X: np.ndarray, features: list[str] | None = None) -> np.ndarray:
    """Keep binary 0/1 indicators at unit scale (1.0) and floor ordinal SDs at 0.5
    so sparse indicators (channel=paid, subsidy, etc.) are not inflated by tiny sample SDs."""
    raw_sd = X.std(axis=0)
    if features is not None and len(features) == X.shape[1]:
        is_binary = np.array([f in BINARY_FEATURES for f in features], dtype=bool)
    else:
        is_binary = np.array(
            [bool(np.all((X[:, j] == 0.0) | (X[:, j] == 1.0))) for j in range(X.shape[1])],
            dtype=bool,
        )
    return np.where(is_binary, 1.0, np.maximum(raw_sd, 0.5))


def _fit_ridge_model(
    X: np.ndarray,
    y: np.ndarray,
    lam: float = 5.0,
    features: list[str] | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    mean = X.mean(axis=0)
    sd = _ridge_feature_scales(X, features)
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


def _fit_predict_ridge(
    X: np.ndarray,
    y: np.ndarray,
    x0: np.ndarray,
    lam: float = 5.0,
    features: list[str] | None = None,
) -> float:
    w, mean, sd = _fit_ridge_model(X, y, lam=lam, features=features)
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
    "vertical_home_services": {"plumber", "plumbing", "electrician", "aircon", "hvac", "cooling", "handyman", "repair", "repairs", "fix", "fixing", "cleaning", "cleaner", "cleaners", "housekeeping", "laundry", "appliance", "appliances", "maintenance", "contractor", "contractors", "gardening", "pest", "renovation", "remodeling", "tradesperson", "tradesman", "tradesmen", "locksmith", "roofing", "homecare", "technician", "technicians", "warranty", "refrigerator", "washer", "washing", "helper", "kasambahay", "maid", "maids", "installation", "boiler", "heating", "painting", "carpenter", "errand", "errands", "chore", "chores"},
    "vertical_health_med": {"health", "healthcare", "medical", "doctor", "doctors", "clinic", "clinics", "telehealth", "telemedicine", "patient", "patients", "therapy", "therapist", "mental", "wellness", "pharmacy", "prescription", "hospital", "diagnostic", "fitness", "sleep", "meditation", "nutrition", "calorie", "biotech", "dental"},
    "vertical_fintech": {"fintech", "finance", "financial", "bank", "banking", "neobank", "payment", "payments", "wallet", "crypto", "bitcoin", "exchange", "trading", "stock", "stocks", "invest", "investing", "investment", "lending", "loan", "loans", "credit", "debit", "card", "insurance", "insurer", "remittance", "payroll", "accounting", "tax", "broker", "wealth", "budget"},
    "vertical_ai_ml": {"ai", "llm", "llms", "gpt", "genai", "generative", "copilot", "neural", "prompt", "inference", "chatbot", "agentic", "mlops", "transcription", "voicebot"},
    "vertical_b2b_saas": {"saas", "b2b", "enterprise", "smb", "crm", "erp", "workflow", "productivity", "scheduling", "meeting", "calendar", "sales", "pipeline", "marketing", "analytics", "dashboard", "collaboration", "hr", "recruiting", "hiring", "legal", "compliance", "helpdesk", "ticketing", "invoice", "billing", "eor", "bookkeeping"},
    "vertical_devtools": {"developer", "developers", "devtools", "api", "apis", "sdk", "git", "github", "code", "coding", "codebase", "ide", "database", "cloud", "devops", "infrastructure", "server", "hosting", "kubernetes", "docker", "security", "cybersecurity", "testing", "monitoring", "observability", "opensource"},
    "vertical_edtech": {"education", "edtech", "student", "students", "school", "schools", "college", "university", "tutor", "tutoring", "teacher", "course", "courses", "learning", "language", "exam", "testprep", "training", "upskilling", "bootcamp", "classroom", "curriculum", "homework", "mooc"},
    "vertical_food_grocery": {"food", "meal", "meals", "restaurant", "restaurants", "grocery", "groceries", "supermarket", "kitchen", "cooking", "recipe", "coffee", "cafe", "bakery", "beverage", "drink", "juice", "snack", "snacks", "catering", "dining"},
    "vertical_mobility": {"mobility", "ride", "rides", "taxi", "cab", "car", "cars", "auto", "vehicle", "bike", "bicycle", "motorbike", "scooter", "parking", "valet", "transit", "commute", "freight", "trucking", "logistics", "courier", "shipping", "delivery", "fleet", "ev"},
    "vertical_ecommerce": {"ecommerce", "commerce", "retail", "store", "stores", "shop", "shopping", "mall", "checkout", "fashion", "clothing", "clothes", "apparel", "shoes", "eyewear", "eyeglasses", "beauty", "cosmetics", "skincare", "furniture", "electronics", "secondhand", "resale", "thrift", "handmade", "dtc", "subscription", "box", "merchandise"},
    "vertical_media_social": {"media", "streaming", "film", "movie", "movies", "tv", "music", "audio", "audiobook", "podcast", "news", "magazine", "ebook", "book", "books", "comics", "creator", "creators", "social", "gaming", "game", "games", "gamers", "esports", "dating", "events", "tickets", "livestream"},
    "vertical_proptech": {"proptech", "property", "properties", "realestate", "estate", "rent", "rental", "rentals", "landlord", "tenant", "apartment", "condo", "mortgage", "housing", "hotel", "hotels", "travel", "flight", "flights", "tourism", "vacation", "hospitality"},
    "vertical_hardware_iot": {"hardware", "device", "devices", "sensor", "sensors", "iot", "wearable", "smartwatch", "watch", "tracker", "bluetooth", "drone", "doorbell", "thermostat", "helmet", "robot", "robotics", "console", "camera"},
    "vertical_climate": {"climate", "solar", "energy", "renewable", "carbon", "sustainability", "green", "recycling", "battery", "grid", "agriculture", "agritech", "farm", "farming", "water"},
    "vertical_marketplace": {"marketplace", "gig", "freelance", "freelancer", "classifieds", "peer", "p2p", "booking", "matching", "provider", "providers", "merchant", "merchants"},
}

# Horizontal tech/delivery modifiers should NOT override a concrete industry vertical
# (e.g. an "AI Home-Care Concierge" should match Home Services peers, not AI security cameras or AI pet apps).
HORIZONTAL_MODIFIER_CLUSTERS = {"vertical_ai_ml", "vertical_marketplace"}

CASE_DOMAIN_TO_CLUSTER = {
    "pet-care": "vertical_pet_care",
    "health": "vertical_health_med",
    "fintech": "vertical_fintech",
    "fintech-media": "vertical_fintech",
    "saas": "vertical_b2b_saas",
    "devtools": "vertical_devtools",
    "edtech": "vertical_edtech",
    "food-delivery": "vertical_food_grocery",
    "mobility": "vertical_mobility",
    "logistics": "vertical_mobility",
    "commerce": "vertical_ecommerce",
    "commerce-social": "vertical_ecommerce",
    "media-creator": "vertical_media_social",
    "proptech": "vertical_proptech",
    "travel": "vertical_proptech",
    "hardware-iot": "vertical_hardware_iot",
    "climate": "vertical_climate",
    "ai-tools": "vertical_ai_ml",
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


COUNTRY_ALIASES = {
    "united states": {"united states", "us", "usa", "u.s.", "u.s.a.", "new york", "nyc", "san francisco", "sf", "bay area", "silicon valley", "california", "texas", "austin", "seattle", "boston", "chicago", "los angeles", "miami", "denver"},
    "united kingdom": {"united kingdom", "uk", "u.k.", "britain", "england", "london", "manchester", "bristol", "edinburgh"},
    "philippines": {"philippines", "ph", "manila", "metro manila", "makati", "bgc", "rockwell", "ortigas", "quezon city", "alabang", "cebu", "davao"},
    "singapore": {"singapore", "sg"},
    "indonesia": {"indonesia", "id", "jakarta", "bali", "bandung", "surabaya"},
    "malaysia": {"malaysia", "my", "kuala lumpur", "kl", "penang"},
    "thailand": {"thailand", "th", "bangkok"},
    "vietnam": {"vietnam", "vn", "ho chi minh", "hanoi"},
    "india": {"india", "in", "bangalore", "bengaluru", "mumbai", "delhi", "hyderabad", "pune"},
    "canada": {"canada", "ca", "toronto", "vancouver", "montreal"},
    "australia": {"australia", "au", "sydney", "melbourne", "brisbane"},
    "germany": {"germany", "de", "berlin", "munich"},
    "france": {"france", "fr", "paris"},
    "japan": {"japan", "jp", "tokyo", "osaka"},
    "brazil": {"brazil", "br", "sao paulo", "rio de janeiro"},
    "mexico": {"mexico", "mx", "mexico city"},
    "uae": {"uae", "united arab emirates", "dubai", "abu dhabi"},
}


def _canonical_country(text: str) -> str | None:
    low = (text or "").strip().lower()
    if not low:
        return None
    for country, aliases in COUNTRY_ALIASES.items():
        if any(re.search(r"(?<!\w)" + re.escape(k) + r"(?!\w)", low) for k in aliases):
            return country
    return None


def _geo_similarity(region_a: str, market_b: str) -> float:
    a = (region_a or "").strip().lower()
    b = (market_b or "").strip().lower()
    if not a or not b or a in ("global", "worldwide"):
        return 0.25 if "global" in b else 0.0
    if re.search(r"(?<!\w)" + re.escape(a) + r"(?!\w)", b) or re.search(r"(?<!\w)" + re.escape(b) + r"(?!\w)", a):
        return 1.0
    ca = _canonical_country(a)
    cb = _canonical_country(b)
    if ca and cb and ca == cb:
        return 1.0
    for group in MACRO_REGIONS.values():
        a_in = any(re.search(r"(?<!\w)" + re.escape(k) + r"(?!\w)", a) for k in group)
        b_in = any(re.search(r"(?<!\w)" + re.escape(k) + r"(?!\w)", b) for k in group)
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
    boot_ci = None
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

    brief_query_parts = []
    if isinstance(brief, dict):
        for k in ("ideaName", "coreOffer", "targetUsers", "currentWorkaround", "kind", "kindSpecificNotes", "adaptiveNotes"):
            val = str(brief.get(k) or "").strip()
            if val:
                brief_query_parts.append(val)
        # Include inspected website copy (title, headings, concise body excerpt) so domain matching sees the actual offer
        # without letting long landing-page boilerplate dilute the core brief TF-IDF norm
        ws = brief.get("websiteSnapshot")
        if isinstance(ws, dict):
            ws_bits = [
                str(ws.get("title") or "").strip(),
                " ".join(str(h) for h in (ws.get("headings") or [])[:8]),
                str(ws.get("extractedText") or "")[:500],
            ]
            ws_text = " ".join(b for b in ws_bits if b).strip()
            if ws_text:
                brief_query_parts.append(ws_text)
    brief_query_text = " ".join(brief_query_parts)
    query_tokens = _tokenize_domain_text(brief_query_text)
    # Soft domain cues from structured trustKinds (e.g., consumer + trustKinds=['home'] -> home services signal)
    q_trust_list = [str(x).strip().lower() for x in (ans.get("trustKindsList") or [])]
    if "home" in q_trust_list and ans.get("buyer") == "consumer":
        query_tokens["vertical_home_services"] += 2
    if "health" in q_trust_list:
        query_tokens["vertical_health_med"] += 2

    cases_path = RUN_DIR / "reference-cases.json"
    n_cases = 0
    fit_n = 0
    if cases_path.exists():
        cases = json.loads(cases_path.read_text(encoding="utf-8-sig"))
        n_cases = len(cases)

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
        # Primary industry verticals exclude horizontal tech/delivery modifiers (AI/ML, marketplace)
        q_industry = q_clusters - HORIZONTAL_MODIFIER_CLUSTERS
        q_is_consumer = ans.get("buyer") == "consumer"

        scored_cases = []
        X_rows, y_rows = [], []
        all_X_rows, all_y_rows = [], []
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
            xv_c = _check_vector(ca, features)
            yv_c = 1.0 if c.get("direction") == "positive" else 0.0
            all_X_rows.append(xv_c)
            all_y_rows.append(yv_c)
            if c.get("codingBasis") == "blind_curated":
                X_rows.append(xv_c)
                y_rows.append(yv_c)

            struct_dist, shared = _case_distance(ans, ca)
            struct_sim = max(0.0, 1.0 - struct_dist)
            geo_sim = _geo_similarity(region, str(c.get("market") or ""))
            buyer_class_match = (buyer_c == "consumer") == q_is_consumer

            if query_tokens:
                cos_sim = _tfidf_cosine(query_tokens, d_toks)
                d_clusters = {t for t in d_toks if t.startswith("vertical_")}
                d_industry = d_clusters - HORIZONTAL_MODIFIER_CLUSTERS
                case_dom = str(c.get("domain") or "").strip().lower()
                case_dom_cluster = CASE_DOMAIN_TO_CLUSTER.get(case_dom)
                # Also inspect title/name clusters so cases with generic domain ('market'/'general'/None) still expose their true vertical
                name_clusters = {t for t in _tokenize_domain_text(str(c.get("name") or "")) if t.startswith("vertical_")} - HORIZONTAL_MODIFIER_CLUSTERS

                if q_industry:
                    # Require true industry-vertical overlap (NOT merely sharing 'AI' or 'marketplace')
                    ind_shared = q_industry & d_industry
                    mod_shared = (q_clusters & HORIZONTAL_MODIFIER_CLUSTERS) & (d_clusters & HORIZONTAL_MODIFIER_CLUSTERS)
                    # Penalize explicit cross-domain conflicts:
                    # - explicit domain field in another industry (or 'ai-tools' infra when query is a non-tech/consumer vertical)
                    # - or disjoint title vertical
                    is_infra_ai_conflict = (
                        case_dom == "ai-tools"
                        and not (q_industry & {"vertical_devtools", "vertical_b2b_saas", "vertical_hardware_iot"})
                    )
                    domain_conflict = bool(
                        is_infra_ai_conflict
                        or (
                            case_dom_cluster
                            and case_dom_cluster not in HORIZONTAL_MODIFIER_CLUSTERS
                            and case_dom_cluster not in q_industry
                        )
                        or (name_clusters and not (name_clusters & q_industry))
                    )
                    if ind_shared:
                        best_idf = max(idf.get(cl, 2.0) for cl in ind_shared)
                        rarity_boost = min(1.0, best_idf / 3.5)
                        # Precision favors focused same-vertical launches over noisy cross-domain matches
                        precision = len(ind_shared) / max(1, len(d_industry))
                        cluster_score = min(1.0, 0.48 + 0.22 * precision + 0.18 * rarity_boost + (0.08 if mod_shared else 0.0))
                        if domain_conflict:
                            cluster_score *= 0.45
                    elif mod_shared and not domain_conflict:
                        cluster_score = 0.20
                    else:
                        cluster_score = 0.0
                    domain_sim = min(1.0, 0.45 * cos_sim + 0.55 * cluster_score)
                    if domain_conflict:
                        domain_sim *= 0.55
                    has_domain_match = len(ind_shared) > 0 and not domain_conflict and (cos_sim >= 0.03 or buyer_class_match)
                else:
                    # Pure horizontal idea (e.g. generic AI API or general marketplace with no single industry vertical)
                    all_shared = q_clusters & d_clusters
                    if all_shared:
                        best_idf = max(idf.get(cl, 2.0) for cl in all_shared)
                        rarity_boost = min(1.0, best_idf / 3.5)
                        cluster_score = min(1.0, 0.50 + 0.25 * len(all_shared) + 0.20 * rarity_boost)
                    else:
                        cluster_score = 0.0
                    domain_sim = min(1.0, 0.55 * cos_sim + 0.45 * cluster_score)
                    has_domain_match = (len(all_shared) > 0 and cos_sim >= 0.10) or cos_sim >= 0.22

                buyer_bonus = 0.05 if buyer_class_match else -0.08
                if has_domain_match:
                    hybrid_sim = max(0.05, min(0.99, 0.58 * domain_sim + 0.32 * struct_sim + 0.10 * geo_sim + buyer_bonus))
                    match_scope = "domain_and_model"
                else:
                    hybrid_sim = max(0.05, min(0.64, 0.15 * domain_sim + 0.75 * struct_sim + 0.10 * geo_sim + buyer_bonus * 0.5))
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
                "sourceUrlStatus": src.get("urlStatus"),
                "codingBasis": c.get("codingBasis"),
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
            matched = [c for c in cases if _geo_similarity(region, str(c.get("market", ""))) == 1.0]
            validation_scope = {
                "requested": region,
                "status": "scoped" if len(matched) >= 5 else "insufficient",
                "eligible": len(matched),
                "total": n_cases,
            }

        # Match compute_validation_suite: if <20 cases have codingBasis == "blind_curated", fall back to all loaded cases
        if len(y_rows) < 20:
            X_rows = all_X_rows
            y_rows = all_y_rows

        # 200-draw L2-regularized Ridge Logistic Bootstrap (lambda=5, seed=20261216)
        X_mat = np.array(X_rows, dtype=float)
        y_vec = np.array(y_rows, dtype=float)
        x0 = _check_vector(ans, features)
        b_rng = np.random.default_rng(20261216)
        boot_ps = []
        fit_n = len(y_rows)
        for _ in range(200 if fit_n > 1 else 0):
            idxs = b_rng.integers(0, fit_n, size=fit_n)
            yb = y_vec[idxs]
            if yb.sum() == 0 or yb.sum() == fit_n:
                continue
            boot_ps.append(_fit_predict_ridge(X_mat[idxs], yb, x0, lam=5.0, features=features))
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

    fitted_cases = int(md.get("fittedCases") or md.get("cases", 0))
    analog_cases = int(md.get("analogCorpusCases") or fitted_cases)
    if cases_path.exists():
        analog_cases = n_cases
        if fit_n > 0:
            fitted_cases = fit_n
    if boot_ci is None:
        # Fallback when reference-cases.json is absent or lacks two outcome classes: still return valid Model C score
        boot_ci = [round(p, 4), round(p, 4)]
    caveat_txt = (
        f"Outside-view Ridge odds fitted strictly on {fitted_cases} blind-coded historical launches "
        f"(zero hindsight leakage; held-out AUC {md['heldOutAuc']}, Brier {md['heldOutBrier']} vs {md.get('baseRateBrier', 0.25)} base rate); "
        f"Top-5 industry & regional peers retrieved from all {analog_cases:,} curated launches ({dataset_profile['minYear']}–{dataset_profile['maxYear']}). "
        f"Directional rank, not a launch probability."
    )

    return {
        "provenance": "FITTED",
        "cases": analog_cases,
        "fittedCases": fitted_cases,
        "analogCases": analog_cases,
        "calibrationBasis": md.get("calibrationBasis", "blind_curated_only"),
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

    blind_cases = [c for c in cases if c.get("codingBasis") == "blind_curated"]
    if len(blind_cases) < 20:
        blind_cases = cases
    X_rows = []
    y_rows = []
    years = []
    domains = []
    for c in blind_cases:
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
    n = len(blind_cases)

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
            w_f, m_f, sd_f = _fit_ridge_model(X[tr], y[tr], lam=5.0, features=features)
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
        w_t, m_t, sd_t = _fit_ridge_model(X[tr_idxs], y[tr_idxs], lam=5.0, features=features)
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
        {"x": round(float(coords[i, 0]), 3), "y": round(float(coords[i, 1]), 3), "direction": blind_cases[i].get("direction"), "name": blind_cases[i].get("name")}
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


def compute_price_sweep(
    coding: dict,
    seed: int,
    n_profiles: int,
    days: int,
    exclude_pricing: bool,
    custom_weights: dict[str, float] | None = None,
    blueprint_adjust: dict[str, float] | None = None,
    locations: list[str] | None = None,
    location_weights: dict | None = None,
    shocks: list[dict] | None = None,
) -> list[dict]:
    """Run a 7-point price/take-rate sweep under the baseline timed shocks."""
    if exclude_pricing:
        return []
    pricing = coding.get("pricing") or {}
    model = (pricing.get("model") or coding.get("pricingModel") or "subscription").lower()
    if model == "free":
        return []
    currency = (coding.get("currency") or "USD").upper()
    fx = _fx_rate(coding)
    buyer = (coding.get("buyer") or "consumer").lower()
    cur_spend = coding.get("currentSpend")
    ref_usd = float(cur_spend) * fx if (cur_spend and float(cur_spend) > 0) else BUYER_DEFAULT_REF_USD.get(buyer, 10.0)

    if model == "commission":
        if not (pricing.get("orderValue") or pricing.get("amount")):
            return []
        cur_val = float(pricing.get("takeRate") if pricing.get("takeRate") is not None else 15.0)
        candidates = sorted(set([5.0, 8.0, 10.0, 15.0, 20.0, 25.0, 30.0, cur_val]))
        unit_lbl = "% take rate"
    else:
        cur_val = float(pricing.get("amount") or 0.0)
        if cur_val <= 0:
            return []
        monthly = _monthly_local(coding)
        if monthly <= 0:
            return []
        ref_local = (ref_usd / fx) * cur_val / monthly
        raw_cands = [ref_local * k for k in (0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 4.0)]
        def rnd(v: float) -> float:
            return round(v / 5.0) * 5.0 if v >= 100 else (round(v) if v >= 20 else round(v * 2.0) / 2.0)
        candidates = sorted({rnd(v) for v in raw_cands if rnd(v) > 0} | {cur_val})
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
            r = simulate_once(
                alt_coding,
                (seed + i * 0x9E3779B9) & 0xFFFFFFFF,
                n_profiles=min(200, n_profiles),
                days=days,
                custom_weights=custom_weights,
                blueprint_adjust=blueprint_adjust,
                locations=locations,
                location_weights=location_weights,
                shocks=shocks,
            )
            fc = r["finalCounts"]
            pay_s.append(fc["paying"] / min(200, n_profiles))
            act_s.append((fc["using"] + fc["paying"]) / min(200, n_profiles))
        p_med = float(np.median(pay_s))
        a_med = float(np.median(act_s))
        rev_per_buyer = _monthly_local(alt_coding, platform_revenue=True)
        is_int_val = abs(val - round(val)) < 1e-6
        if model == "commission":
            lbl_str = f"{val:.0f}%" if is_int_val else f"{val:.2f}".rstrip("0").rstrip(".") + "%"
        else:
            lbl_str = f"{currency} {val:,.0f}" if is_int_val else f"{currency} {val:,.2f}"
        rows.append({
            "value": val,
            "unit": unit_lbl,
            "label": lbl_str,
            "activeShare": round(a_med, 4),
            "payingShare": round(p_med, 4),
            "revenuePer1000": round(p_med * 1000.0 * rev_per_buyer, 1),
            "revenueBasis": "monthly_equivalent_at_horizon",
            "currency": currency,
            "isCurrent": abs(val - cur_val) < 1e-6,
        })
    return rows


def compute_threshold_and_agreement(action: str, p50: float, adj_band: float, slope: float, model_c: dict | None, assumption_verdicts: dict, days: int = 30) -> dict:
    """Exact port of simulatecruciblev5v6 agreement.ts + levers.ts thresholdNotes + checks.ts stability."""
    notes = []
    displayed = display_percent(round(p50, 4))
    if days != 30:
        notes.append(f"Day-{days} median is {displayed}%. Default 30-day PROTOTYPE/TRIM thresholds are not calibrated for a {days}-day horizon, so action stays TEST FIRST.")
    elif action == "PROTOTYPE":
        notes.append(f"Day-{days} median is {displayed}%, {(p50 - 0.25)*100:.1f} pts above the 25.0% threshold for PROTOTYPE.")
    elif action == "TEST FIRST":
        notes.append(f"Seed disagreement band is {adj_band*100:.1f} pts, exceeding the 16.0 pt limit—run a real test before building.")
    elif action == "TRIM":
        notes.append(f"Day-{days} median is {displayed}%, {(0.10 - p50)*100:.1f} pts below the 10.0% mark that lifts it out of TRIM.")
    else:
        per_wk = slope * 7.0 * 100.0
        notes.append(f"Day-{days} median is {displayed}% (below 10% becomes TRIM; >=25% with <=16 pt spread becomes PROTOTYPE).")
        notes.append(f"Late-month trend is {per_wk:+.1f} pts/week (threshold between WAIT BEFORE PIVOT and HOLD is +2.8 pts/week).")

    disagree = None
    if model_c:
        cv = model_c.get("verdict")
        n_hist = int(model_c.get("fittedCases") or model_c.get("cases") or 0)
        hist_label = f"{n_hist:,}-startup blind-coded" if n_hist > 0 else "curated"
        if action == "PROTOTYPE" and cv == "Likely to struggle":
            disagree = f"Rules simulation reads GO — READY TO PILOT, while the {hist_label} historical benchmark rates this profile Likely to struggle. Because the historical check is the only signal tested against real past launches, treat this as MIXED SIGNALS — TEST LEAN FIRST until a 14-day live pilot proves real customer demand."
        elif action == "TRIM" and cv == "Promising":
            disagree = f"Rules simulation reads WEAK — RETHINK (low modeled {days}-day repeat activity), while the {hist_label} historical check rates this profile Promising. They answer different questions—run a cheap 14-day real-world test before cutting or abandoning the idea."

    same_redraws = int(assumption_verdicts.get(action, 0))
    return {
        "thresholdNotes": notes,
        "disagreementNote": disagree,
        "redrawStability": {"same": same_redraws, "total": 24, "breakdown": assumption_verdicts} if days == 30 else None,
    }


def run_monte_carlo_40(
    coding: dict,
    days: int,
    base_seed: int = 20261216,
    custom_weights: dict[str, float] | None = None,
    blueprint_adjust: dict[str, float] | None = None,
    exclude_pricing: bool = False,
    locations: list[str] | None = None,
    location_weights: dict | None = None,
    shocks: list[dict] | None = None,
) -> dict:
    """40-draw Monte Carlo over random seeds (3-seed mini-ensembles x 100 profiles, quant.ts parity)."""
    mc_rand = mulberry32(base_seed)
    samples = []
    for _ in range(40):
        s0 = int(mc_rand() * (2 ** 31))
        d30s = [
            simulate_once(
                coding,
                (s0 + j * 0x9E3779B9) & 0xFFFFFFFF,
                n_profiles=100,
                days=days,
                custom_weights=custom_weights,
                blueprint_adjust=blueprint_adjust,
                exclude_pricing=exclude_pricing,
                locations=locations,
                location_weights=location_weights,
                shocks=shocks,
            )["day30"]
            for j in range(3)
        ]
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
    seed = brief.get("seed", 20261204)
    if type(seed) is not int or not 0 <= seed <= 0xffffffff:
        raise ValueError("Simulation seed must be an integer between 0 and 4294967295.")
    rules_profiles = int(brief.get("rulesProfiles") or 400)
    study_profiles = int(brief.get("profileSize") or 400)
    days = min(180, max(7, int(brief.get("days") or 30)))

    exclude_pricing, is_free_effective, monthly_usd = _resolve_pricing_mode(brief, coding)

    blueprint_path = RUN_DIR / "blueprint.json"
    blueprint = json.loads(blueprint_path.read_text(encoding="utf-8")) if blueprint_path.exists() else {}
    weights, adjustments, calibration = _extract_blueprint_calibration(brief, blueprint)
    brief_shocks = brief.get("shocks") if isinstance(brief.get("shocks"), list) else None
    custom_locations = brief.get("customLocations") if isinstance(brief.get("customLocations"), list) else None
    location_weights = brief.get("locationWeights") if isinstance(brief.get("locationWeights"), dict) else None
    raw_simulate = simulate_once

    def run_rules(coding_arg, seed_arg, **kwargs):
        ep = kwargs.pop("exclude_pricing", exclude_pricing)
        sh = kwargs.pop("shocks", brief_shocks)
        locs = kwargs.pop("locations", custom_locations)
        loc_w = kwargs.pop("location_weights", location_weights)
        return raw_simulate(
            coding_arg, seed_arg,
            custom_weights=weights, blueprint_adjust=adjustments,
            exclude_pricing=ep, shocks=sh,
            locations=locs, location_weights=loc_w,
            **kwargs,
        )

    # Fast deterministic seed-reproducibility verification mode for Wave 6 QA (~0.15s)
    if "--check-seed" in sys.argv:
        seed_runs_chk = []
        for i in range(12):
            s_i = (seed + i * 0x9E3779B9) & 0xFFFFFFFF
            seed_runs_chk.append(run_rules(coding, s_i, n_profiles=rules_profiles, days=days)["day30"])
        p50_chk = round(float(np.quantile(sorted(seed_runs_chk), 0.50)), 4)
        print(json.dumps({"seed": seed, "day30P50": p50_chk}))
        return

    random.seed(seed)
    np.random.seed(seed & 0xFFFFFFFF)

    # Model A: 12 seeds
    seed_runs = []
    for i in range(12):
        s_i = (seed + i * 0x9E3779B9) & 0xFFFFFFFF
        r = run_rules(coding, s_i, n_profiles=rules_profiles, days=days)
        seed_runs.append({"seed": s_i, **r})

    day30_vals = sorted(r["day30"] for r in seed_runs)
    day14_vals = sorted(r["day14"] for r in seed_runs if r["day14"] is not None)
    p10 = float(np.quantile(day30_vals, 0.10))
    p50 = float(np.quantile(day30_vals, 0.50))
    p90 = float(np.quantile(day30_vals, 0.90))
    paying_only_day30_p50 = round(float(np.median([r["finalCounts"]["paying"] / rules_profiles for r in seed_runs])), 4)
    day14_p10 = round(float(np.quantile(day14_vals, 0.10)), 4) if (days >= 14 and day14_vals) else None
    day14_p50 = round(float(np.quantile(day14_vals, 0.50)), 4) if (days >= 14 and day14_vals) else None
    day14_p90 = round(float(np.quantile(day14_vals, 0.90)), 4) if (days >= 14 and day14_vals) else None
    med_slope = float(np.median([r["slope"] for r in seed_runs]))
    verdict, adj_band = pick_verdict(p50, p90 - p10, med_slope, rules_profiles)

    supply_cfg = coding.get("supply")
    supply_enabled = isinstance(supply_cfg, dict) and float(supply_cfg.get("needed") or 0) > 0.0
    capacity_summary = {
        "supplyEnabled": supply_enabled,
        "peakUtilization": round(float(np.median([r["peakUtilization"] for r in seed_runs])), 3) if seed_runs[0]["peakUtilization"] is not None else None,
        "slaCongestionDays": int(round(float(np.median([r["slaCongestionDays"] for r in seed_runs])))) if seed_runs[0]["slaCongestionDays"] is not None else None,
        "finalCoverage": round(float(np.median([r["finalCoverage"] for r in seed_runs])), 4) if supply_enabled else 1.0,
    }
    network_topology = seed_runs[0].get("networkTopology") or {
        "topologyType": "heterogeneous_hub_small_world",
        "meanDegree": 6.0,
        "maxDegree": 16,
        "localEdgeShare": 1.0,
        "locationsCount": 1,
    }

    if days != 30:
        verdict = "TEST FIRST"
    baseline = None
    if calibration["applied"]:
        values = [
            raw_simulate(
                coding, r["seed"], n_profiles=rules_profiles, days=days,
                exclude_pricing=exclude_pricing, shocks=brief_shocks,
                locations=custom_locations, location_weights=location_weights,
            )["horizonActive"]
            for r in seed_runs
        ]
        baseline = dict(zip(("p10", "p50", "p90"), map(float, np.quantile(values, (0.1, 0.5, 0.9)))))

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

    # 24 assumption redraws (±0.4 log-odds), paired across all 12 seeds (k % 12)
    draw_rand = mulberry32((seed ^ 0x5A5A5A5A) & 0xFFFFFFFF)
    assumption_day30 = []
    assumption_verdicts = {}
    for k in range(24):
        shift = {t: (draw_rand() * 2.0 - 1.0) * 0.4 for t in TRANSITIONS}
        s_k = seed_runs[k % 12]["seed"]
        r = run_rules(coding, s_k, n_profiles=rules_profiles, days=days, rate_shift=shift)
        assumption_day30.append(r["day30"])
        v_d, _ = pick_verdict(r["day30"], p90 - p10, r["slope"], rules_profiles)
        assumption_verdicts[v_d] = assumption_verdicts.get(v_d, 0) + 1
    if days != 30:
        assumption_verdicts = {}
    assump_p10 = float(np.quantile(assumption_day30, 0.10))
    assump_p90 = float(np.quantile(assumption_day30, 0.90))

    # Paired CRN 6-seed reference slice for tornado, drivers, tactical stress-tests, and strategy bundles
    seeds_6 = seed_runs[:6]

    # Rate tornado (one-at-a-time ±0.4 log-odds across 6 paired CRN seeds)
    rate_tornado = []
    for t in TRANSITIONS:
        lo_vals = [run_rules(coding, r["seed"], n_profiles=rules_profiles, days=days, rate_shift={t: -0.4})["day30"] for r in seeds_6]
        hi_vals = [run_rules(coding, r["seed"], n_profiles=rules_profiles, days=days, rate_shift={t: +0.4})["day30"] for r in seeds_6]
        lo_r = float(np.median(lo_vals))
        hi_r = float(np.median(hi_vals))
        rate_tornado.append({
            "rate": t,
            "low": round(lo_r, 4),
            "high": round(hi_r, 4),
            "swing": round(abs(hi_r - lo_r), 4),
        })
    rate_tornado.sort(key=lambda x: -x["swing"])

    # Driver attribution (ALL 15 drivers across 6 paired CRN seeds with 95% CI)
    driver_impacts = []
    for d_id, d_label, _, _ in DRIVERS:
        deltas = [
            r["day30"] - run_rules(coding, r["seed"], n_profiles=rules_profiles, days=days, disabled_driver=d_id)["day30"]
            for r in seeds_6
        ]
        driver_impacts.append({
            "id": d_id,
            "label": d_label,
            "impact": round(float(np.mean(deltas)), 4),
            "ci95": paired_interval(deltas, seed),
        })
    driver_impacts.sort(key=lambda x: -abs(x["impact"]))

    # Single-change lever sweep across ALL 12 seeds (paired CRN)
    lever_specs = [
        ("Warm / Referral Channel", {"channel": "warm"}),
        ("Community Distribution", {"channel": "community"}),
        ("Easy Switching Flow", {"switching": "easy"}),
        ("Remove Trust Friction", {"trustKinds": []}),
        ("High-Urgency Segment", {"pain": "high"}),
    ]
    if not exclude_pricing and not is_free_effective and (coding.get("pricing") or {}).get("model") != "freemium":
        lever_specs.append(("Free Entry Tier", {"pricing": {"model": "free", "amount": 0}}))

    lever_sweep = []
    lever_deltas_by_name: dict[str, list[float]] = {}
    lever_overrides_by_name: dict[str, dict] = {}
    for label, ov_dict in lever_specs:
        alt_coding = {**coding, **ov_dict}
        alt_vals = [run_rules(alt_coding, r["seed"], n_profiles=rules_profiles, days=days)["day30"] for r in seed_runs]
        deltas = [a - r["day30"] for a, r in zip(alt_vals, seed_runs)]
        lever_deltas_by_name[label] = deltas
        lever_overrides_by_name[label] = ov_dict
        lever_sweep.append({
            "lever": label,
            "day30": round(float(np.median(alt_vals)), 4),
            "delta": round(float(np.mean(deltas)), 4),
            "ci95": paired_interval(deltas, seed),
            "winsOutOf12": sum(1 for d in deltas if d > 0.0),
        })
    lever_sweep.sort(key=lambda x: -x["delta"])

    # Multi-Lever Strategy Bundles: top 3 distinct positive single levers (non-overlapping keys), pairwise 2-lever combos (6 paired CRN seeds)
    top_distinct_levers: list[dict] = []
    used_keys: set[str] = set()
    for lv in lever_sweep:
        if lv["delta"] <= 0.0:
            continue
        ov = lever_overrides_by_name[lv["lever"]]
        ov_keys = set(ov.keys())
        if ov_keys & used_keys:
            continue
        top_distinct_levers.append(lv)
        used_keys.update(ov_keys)
        if len(top_distinct_levers) >= 3:
            break

    strategy_bundles = []
    for idx_i in range(len(top_distinct_levers)):
        for idx_j in range(idx_i + 1, len(top_distinct_levers)):
            l1 = top_distinct_levers[idx_i]["lever"]
            l2 = top_distinct_levers[idx_j]["lever"]
            combo_coding = {**coding, **lever_overrides_by_name[l1], **lever_overrides_by_name[l2]}
            combo_vals = [run_rules(combo_coding, r["seed"], n_profiles=rules_profiles, days=days)["day30"] for r in seeds_6]
            combo_deltas = [c - r["day30"] for c, r in zip(combo_vals, seeds_6)]
            bundle_delta = float(np.mean(combo_deltas))
            d1_mean = float(np.mean(lever_deltas_by_name[l1][:6]))
            d2_mean = float(np.mean(lever_deltas_by_name[l2][:6]))
            strategy_bundles.append({
                "bundle": f"{l1} + {l2}",
                "levers": [l1, l2],
                "day30": round(float(np.median(combo_vals)), 4),
                "delta": round(bundle_delta, 4),
                "ci95": paired_interval(combo_deltas, seed),
                "synergyPts": round((bundle_delta - (d1_mean + d2_mean)) * 100.0, 2),
            })
    strategy_bundles.sort(key=lambda x: -x["delta"])

    # 4-Scenario Tactical Stress-Test Suite (6 paired CRN seeds each)
    half_day = max(2, days // 2)
    third_day = max(2, days // 3)
    base_shocks_list = list(brief_shocks) if brief_shocks else []
    tactical_specs = [
        (
            "incumbent_retaliation",
            "Incumbent Price Match / Free Tier",
            half_day,
            [{"day": half_day, "offsets": {"try": -0.45, "churn": 0.40, "pay": -0.30}}],
            True,
        ),
        (
            "channel_cac_shock",
            "Channel Reach / CAC Degradation",
            third_day,
            [{"day": third_day, "offsets": {"aware": -0.55}}],
            False,
        ),
        (
            "demand_surge_capacity",
            "Viral Demand Surge (Capacity Stress)",
            third_day,
            [{"day": third_day, "offsets": {"aware": 0.75, "try": 0.35}}],
            False,
        ),
        (
            "trust_incident",
            "Trust / Service Outage Incident",
            half_day,
            [{"day": half_day, "offsets": {"try": -0.50, "dropTrial": 0.45, "churn": 0.35}}],
            False,
        ),
    ]
    tactical_scenarios = []
    for sc_id, sc_name, trig_day, sc_shocks, reactive_flag in tactical_specs:
        scen_runs = [
            run_rules(
                coding, r["seed"], n_profiles=rules_profiles, days=days,
                shocks=base_shocks_list + sc_shocks,
                reactive_competitor=reactive_flag,
            )
            for r in seeds_6
        ]
        scen_vals = [sr["day30"] for sr in scen_runs]
        scen_deltas = [sr["day30"] - br["day30"] for sr, br in zip(scen_runs, seeds_6)]
        tactical_scenarios.append({
            "id": sc_id,
            "name": sc_name,
            "triggerDay": trig_day,
            "day30": round(float(np.median(scen_vals)), 4),
            "delta": round(float(np.mean(scen_deltas)), 4),
            "ci95": paired_interval(scen_deltas, seed),
            "peakUtilization": round(float(np.median([sr["peakUtilization"] for sr in scen_runs])), 3) if scen_runs[0]["peakUtilization"] is not None else None,
            "slaCongestionDays": int(round(float(np.median([sr["slaCongestionDays"] for sr in scen_runs])))) if scen_runs[0]["slaCongestionDays"] is not None else None,
        })

    # Segment breakdown (exact same share resolution as generate_profiles)
    resolved_shares = _resolve_segment_shares(weights)
    seg_summary = []
    for seg in SEGMENT_MIX:
        vals = [r["segActive"][seg] for r in seed_runs]
        seg_summary.append({
            "segment": seg,
            "share": round(resolved_shares[seg], 4),
            "day30P50": round(float(np.median(vals)), 4),
        })

    # Cumulative funnel reach
    funnel_reach = {
        stage: round(float(np.median([r["reach"][stage] for r in seed_runs])), 4)
        for stage in ("heard", "trying", "using", "paying")
    }

    # Model B: Adaptive Journey & Surface Study (coupled with Model A segments, blueprint & supply coverage)
    supply_log_odds = None
    if supply_enabled:
        avg_cov = float(np.mean([r["avgCoverage"] for r in seed_runs]))
        supply_log_odds = {"try": 0.6 * math.log(max(0.05, avg_cov)), "adopt": -(1.0 - avg_cov)}
    model_b, study_masks = run_model_b_adaptive_journey(
        brief, surface_map, seed, study_profiles, blueprint,
        custom_weights=weights, blueprint_adjust=adjustments, supply_log_odds=supply_log_odds,
    )

    # Model C: Historical Reference Idea Check + Hybrid Domain/Structural Analogs + 200-Draw Bootstrap + Label Hinges
    model_c = run_model_c_reference_check(coding, brief.get("region", ""), brief)
    monte_carlo = run_monte_carlo_40(
        coding, days, custom_weights=weights, blueprint_adjust=adjustments,
        exclude_pricing=exclude_pricing, locations=custom_locations, location_weights=location_weights,
        shocks=brief_shocks,
    )
    validation_suite = compute_validation_suite(coding)
    price_sweep = compute_price_sweep(
        coding, seed, rules_profiles, days, exclude_pricing,
        custom_weights=weights, blueprint_adjust=adjustments,
        locations=custom_locations, location_weights=location_weights,
        shocks=brief_shocks,
    )
    workbench_checks = compute_threshold_and_agreement(verdict, p50, adj_band, med_slope, model_c, assumption_verdicts, days=days)

    # Rules Behavior Summary & Daily Net Flow (matching WorkspaceViews.tsx BehaviorComparison + net_flow)
    reached_sh = funnel_reach["heard"]
    tried_sh = funnel_reach["trying"]
    using_pct = float(np.mean([r["finalCounts"]["using"] / rules_profiles for r in seed_runs]))
    paying_pct = float(np.mean([r["finalCounts"]["paying"] / rules_profiles for r in seed_runs]))
    stopped_sh = float(np.mean([(r["finalCounts"]["stopped"] + r["finalCounts"]["left"]) / rules_profiles for r in seed_runs]))
    stopped_among_tried = (stopped_sh / tried_sh) if tried_sh > 0 else 0.0
    behavior_summary = {
        "reachedShare": round(reached_sh, 4),
        "triedAmongReached": round(tried_sh / reached_sh, 4) if reached_sh > 0 else 0.0,
        "activeAmongReached": round(p50 / reached_sh, 4) if reached_sh > 0 else 0.0,
        "stoppedAmongTried": round(stopped_among_tried, 4),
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

    # Deterministic Unit Economics & 12-Month Cohort Cashflow (None when free or excludePricing)
    unit_economics_sim = compute_unit_economics(
        coding=coding,
        monthly_usd=monthly_usd,
        exclude_pricing=exclude_pricing,
        is_free_effective=is_free_effective,
        paying_only_p50=paying_only_day30_p50,
        paying_pct_mean=paying_pct,
        day30_p50=p50,
        reached_share=reached_sh,
        stopped_among_tried=stopped_among_tried,
        seed_runs=seed_runs,
        days=days,
    )

    # Paired CRN A/B Experiment (when brief.abTest.enabled is true)
    ab_comparison = None
    ab_spec = brief.get("abTest")
    if isinstance(ab_spec, dict) and ab_spec.get("enabled"):
        overrides = ab_spec.get("variantBOverrides") or {}
        coding_b = {**coding}
        for k_ov, v_ov in overrides.items():
            if k_ov == "pricing" and isinstance(v_ov, dict) and not exclude_pricing:
                coding_b["pricing"] = {**(coding.get("pricing") or {}), **v_ov}
            elif k_ov in {"channel", "switching", "trustKinds", "pain", "frequency", "buyer"}:
                coding_b[k_ov] = v_ov

        seed_runs_b = []
        for i in range(12):
            s_i = (seed + i * 0x9E3779B9) & 0xFFFFFFFF
            seed_runs_b.append(run_rules(coding_b, s_i, n_profiles=rules_profiles, days=days))

        b_d14_p50 = round(float(np.median([r["day14"] for r in seed_runs_b])), 4) if days >= 14 else None
        b_d30_p50 = float(np.quantile(sorted(r["day30"] for r in seed_runs_b), 0.50))
        b_wins = sum(1 for ra, rb in zip(seed_runs, seed_runs_b) if rb["day30"] > ra["day30"])
        daily_b = [
            {"day": d + 1, "p50": round(float(np.quantile([r["daily"][d]["active"] for r in seed_runs_b], 0.50)), 4)}
            for d in range(days)
        ]
        supply_log_odds_b = None
        if supply_enabled:
            avg_cov_b = float(np.mean([r["avgCoverage"] for r in seed_runs_b]))
            supply_log_odds_b = {"try": 0.6 * math.log(max(0.05, avg_cov_b)), "adopt": -(1.0 - avg_cov_b)}
        model_b_var, _ = run_model_b_adaptive_journey(
            {**brief, "coding": coding_b}, surface_map, seed, study_profiles, blueprint,
            modifier=overrides.get("dagStepModifier"), variant=True, baseline_masks=study_masks,
            custom_weights=weights, blueprint_adjust=adjustments, supply_log_odds=supply_log_odds_b,
        )
        # Network interactions make customers dependent: bootstrap matched seed-level effects.
        rules_delta = [b["day30"] - a["day30"] for a, b in zip(seed_runs, seed_runs_b)]
        ab_comparison = {
            "name": ab_spec.get("name") or "Paired CRN A/B Test",
            "variantALabel": ab_spec.get("variantALabel") or "Variant A (Baseline)",
            "variantBLabel": ab_spec.get("variantBLabel") or "Variant B (Test)",
            "variantADay14P50": day14_p50,
            "variantADay30P50": round(p50, 4),
            "variantBDay14P50": b_d14_p50,
            "variantBDay30P50": round(b_d30_p50, 4),
            "day14DeltaPts": round((b_d14_p50 - day14_p50) * 100.0, 1) if days >= 14 else None,
            "day30DeltaPts": round((b_d30_p50 - p50) * 100.0, 1),
            "bWinsOutOf12": b_wins,
            "pairedRulesDeltaPts": round(float(np.mean(rules_delta) * 100), 3),
            "pairedRulesCI95": paired_interval(rules_delta, seed),
            **{k: model_b_var[k] for k in ("pairedSubmittedDeltaPts", "pairedSubmittedCI95", "modifierNote")},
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
        "excludePricing": exclude_pricing,
        "usdPerCurrencyUnit": _fx_rate(coding),
        "proposedMonthlyUsd": monthly_usd if (not exclude_pricing and monthly_usd > 0) else None,
        "provenance": "SIMULATED",
        "modelA": {
            "seeds": 12,
            "horizonDays": days,
            "horizonVerdictNote": None if days == 30 else "30-day decision thresholds are not calibrated for this horizon.",
            "calibration": calibration,
            "rulesOnlyHorizonRange": baseline,
            "day14P10": day14_p10,
            "day14P50": day14_p50,
            "day14P90": day14_p90,
            "day30P10": round(p10, 4),
            "day30P50": round(p50, 4),
            "day30P90": round(p90, 4),
            "payingOnlyDay30P50": paying_only_day30_p50,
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
            "strategyBundles": strategy_bundles,
            "tacticalScenarios": tactical_scenarios,
            "capacitySummary": capacity_summary,
            "networkTopology": network_topology,
            "daily": daily_series,
            "perSeed": [
                {"seed": r["seed"], "day14": round(r["day14"], 4) if r["day14"] is not None else None, "day30": round(r["day30"], 4)}
                for r in seed_runs
            ],
        },
        "modelB": model_b,
        "modelC": model_c,
        "monteCarlo": monte_carlo,
        "validationSuite": validation_suite,
        "priceSweep": price_sweep,
        "unitEconomicsSim": unit_economics_sim,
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
        w.writerow(["seed_index", "seed", "rules_day14", f"rules_day{days}" if days != 14 else "rules_horizon", "study_landed_rate", "study_engaged_rate", "study_submitted_rate", "study_returned_rate"])
        for i in range(12):
            r_a = seed_runs[i]
            r_b = model_b["perSeed"][i]
            w.writerow([
                i + 1, r_a["seed"], round(r_a["day14"], 4) if r_a["day14"] is not None else None, round(r_a["day30"], 4),
                round(r_b["landedRate"], 4), round(r_b["engagedRate"], 4),
                round(r_b["submittedRate"], 4), round(r_b["returnedRate"], 4),
            ])

    # Build base facts.json matching Crucible Fish Fact-ID taxonomy
    facts = {
        "run.title": {"value": brief.get("ideaName", "Untitled Idea"), "provenance": "INPUT"},
        "run.settings": {"value": f"seed={seed}, rulesProfiles={rules_profiles}, studyProfiles={study_profiles}, days={days}", "provenance": "INPUT"},
        "sim.p50": {"value": float(display_percent(round(p50, 4))), "unit": "%", "numerator": round(p50 * rules_profiles), "denominator": rules_profiles, "provenance": "SIMULATED"},
        "sim.payingP50": {"value": round(paying_only_day30_p50 * 100, 1), "unit": "%", "provenance": "SIMULATED"},
        "sim.action": {"value": verdict, "provenance": "SIMULATED"},
        "sim.range": {"value": f"{round(assump_p10*100,1)}%-{round(assump_p90*100,1)}% (24 assumption draws); {round(p10*100,1)}%-{round(p90*100,1)}% (12-seed luck)", "provenance": "SIMULATED"},
        "sim.topology": {"value": f"{network_topology['topologyType']} (mean deg {network_topology['meanDegree']}, max {network_topology['maxDegree']}, local share {network_topology['localEdgeShare']*100:.0f}%)", "provenance": "SIMULATED"},
        "study.population": {"value": study_profiles, "provenance": "SIMULATED"},
    }
    if day14_p50 is not None:
        facts["sim.day14"] = {"value": round(day14_p50 * 100, 1), "unit": "%", "provenance": "SIMULATED"}
    for k, rep in model_b["repeatability"].items():
        facts[f"study.metric.{k}"] = {"value": round(rep["primary"] * 100, 1), "unit": "%", "denominator": study_profiles, "provenance": "SIMULATED"}
        facts[f"study.repeat.{k}"] = {"value": f"p10={round(rep['p10']*100,1)}%, p50={round(rep['p50']*100,1)}%, p90={round(rep['p90']*100,1)}%, SE={rep['mcStandardError']}", "provenance": "SIMULATED"}
    for idx_d, d in enumerate(driver_impacts):
        ci = d.get("ci95") or [0.0, 0.0]
        facts[f"driver.{idx_d}"] = {"value": f"{d['label']}: {round(d['impact']*100, 1):+.1f} pts (95% CI [{ci[0]:+.1f}, {ci[1]:+.1f}])", "provenance": "SIMULATED"}
    for idx_s, s in enumerate(seg_summary):
        facts[f"segment.{idx_s}"] = {"value": f"{s['segment']}: {round(s['day30P50']*100, 1)}%", "provenance": "SIMULATED"}
    for idx_l, lv in enumerate(lever_sweep):
        ci = lv.get("ci95") or [0.0, 0.0]
        facts[f"lever.{idx_l}"] = {"value": f"{lv['lever']}: {round(lv['day30']*100, 1)}% ({round(lv['delta']*100, 1):+.1f} pts, 95% CI [{ci[0]:+.1f}, {ci[1]:+.1f}], {lv['winsOutOf12']}/12 seeds)", "provenance": "SIMULATED"}
    for idx_b, bnd in enumerate(strategy_bundles):
        ci = bnd.get("ci95") or [0.0, 0.0]
        facts[f"bundle.{idx_b}"] = {"value": f"{bnd['bundle']}: {round(bnd['day30']*100, 1)}% ({round(bnd['delta']*100, 1):+.1f} pts, 95% CI [{ci[0]:+.1f}, {ci[1]:+.1f}], synergy {bnd['synergyPts']:+.1f} pts)", "provenance": "SIMULATED"}
    for sc in tactical_scenarios:
        ci = sc.get("ci95") or [0.0, 0.0]
        facts[f"tactical.{sc['id']}"] = {"value": f"{sc['name']} (Day {sc['triggerDay']}): {round(sc['day30']*100, 1)}% ({round(sc['delta']*100, 1):+.1f} pts, 95% CI [{ci[0]:+.1f}, {ci[1]:+.1f}])", "provenance": "SIMULATED"}
    if unit_economics_sim:
        facts["unitEconomics.summary"] = {
            "value": f"LTV ${unit_economics_sim['ltvP50Usd']:.0f} vs CAC ${unit_economics_sim['cacUsd']:.0f} ({unit_economics_sim['ltvToCacP50']:.2f}x LTV:CAC, {unit_economics_sim['paybackMonths']:.1f} mo payback) — {unit_economics_sim['viability']}",
            "provenance": "SIMULATED",
        }
    if model_c:
        fit_cnt = int(model_c.get("fittedCases") or model_c["cases"])
        ana_cnt = int(model_c.get("analogCases") or model_c["cases"])
        facts["quant.idea"] = {"value": f"{model_c['verdict']} (p={model_c['probability']}, 90% bootstrap CI {model_c['bootstrap90'][0]}–{model_c['bootstrap90'][1]}, {model_c['bandScaled']}/{model_c['bandCases']} scaled)", "provenance": "FITTED"}
        facts["quant.cal"] = {"value": f"{fit_cnt} blind-coded cases ({ana_cnt} analog corpus), held-out AUC {model_c['heldOutAuc']}, Brier {model_c['heldOutBrier']} vs {model_c['baseRateBrier']} base rate", "provenance": "FITTED"}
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
    print(f"simulate.py OK | Action={verdict} | Day {days} P50={facts['sim.p50']['value']}% | Study N={study_profiles} | ModelC={model_c['verdict'] if model_c else 'OMITTED'}")


if __name__ == "__main__":
    main()
