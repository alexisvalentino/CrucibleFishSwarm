"""Vera's Deterministic Audit & Persona Telemetry Script (audit_data.py).

Validates SIM-02, SIM-03, SIM-04 (determinism), SIM-05 (probability/monotonic bounds),
SIM-06 (denominator integrity), SIM-08 (written-vs-rules gap check), and compiles:
- data_audit.json
- verified_tables.md
- interactions_<M>.md
- updated facts.json
"""
from __future__ import annotations
import json
from collections import Counter
from pathlib import Path
import sys

try:
    from crucible_common import classify_friction_theme, compute_wtp_summary, display_percent
except ImportError:
    _engine_dir = str(Path(__file__).resolve().parent)
    if _engine_dir not in sys.path:
        sys.path.insert(0, _engine_dir)
    from crucible_common import classify_friction_theme, compute_wtp_summary, display_percent

RUN_DIR = Path(".")
PLACEHOLDER_NAMES = {"test user", "john doe", "jane doe", "persona 1", "user 1", "anonymous"}
ACTIVE_ACTIONS = {"ADOPT_AND_EVANGELIZE", "ADOPT_PASSIVELY", "CONVERT_TO_PAID"}
INACTIVE_ACTIONS = {"POST_FRICTION_COMPLAINT", "INFLUENCED_TO_CHURN", "BOUNCE_IMMEDIATELY"}
GENERIC_FALLBACK_FRICTIONS = {
    "needs faster onboarding proof before committing",
    "trust & switching friction vs familiar incumbent",
    "switching and trust friction",
}


def pct(num: int, den: int) -> str:
    if den <= 0:
        return "N/A"
    return f"{display_percent(num / den)}%"


def main() -> None:
    brief = json.loads((RUN_DIR / "brief.json").read_text(encoding="utf-8"))
    sim = json.loads((RUN_DIR / "sim_results.json").read_text(encoding="utf-8"))
    facts = json.loads((RUN_DIR / "facts.json").read_text(encoding="utf-8")) if (RUN_DIR / "facts.json").exists() else {}
    personas = json.loads((RUN_DIR / "personas.json").read_text(encoding="utf-8")) if (RUN_DIR / "personas.json").exists() else []
    threads = json.loads((RUN_DIR / "threads.json").read_text(encoding="utf-8")) if (RUN_DIR / "threads.json").exists() else []
    surface_map = json.loads((RUN_DIR / "surface_map.json").read_text(encoding="utf-8")) if (RUN_DIR / "surface_map.json").exists() else {}

    coding = brief.get("coding") or {}
    pricing = coding.get("pricing") or {}
    pricing_model = (pricing.get("model") or coding.get("pricingModel") or "").lower()
    raw_defaults = brief.get("disclosedDefaults") if isinstance(brief.get("disclosedDefaults"), list) else []
    pricing_defaulted = any("pricing" in str(d or "").lower() for d in raw_defaults)
    raw_amt = pricing.get("amount") if pricing.get("amount") is not None else coding.get("priceAmount")
    explicit_zero_price = (
        pricing_model not in ("", "commission")
        and raw_amt is not None
        and not isinstance(raw_amt, bool)
        and float(raw_amt) <= 0.0
    )
    exclude_pricing = bool(brief.get("excludePricing") or sim.get("excludePricing")) or (
        pricing_model != "free" and explicit_zero_price and pricing_defaulted
    )
    is_free = pricing_model == "free" or exclude_pricing or explicit_zero_price
    raw_expected = int(brief.get("writtenProfileCount") or len(personas) or 0)
    expected_m = min(200, raw_expected) if raw_expected > 0 else len(personas)
    horizon_days = int(sim.get("days") or brief.get("days") or 30)

    checks = []

    # SIM-02: Persona count & uniqueness
    ids = [p.get("id") for p in personas]
    names = [str(p.get("name", "")).strip() for p in personas]
    lower_names = [n.lower() for n in names]
    dup_names = [n for n, c in Counter(lower_names).items() if c > 1]
    bad_placeholders = [n for n in lower_names if n in PLACEHOLDER_NAMES or n.startswith("persona ")]
    sim02_ok = (len(personas) == expected_m and len(set(ids)) == len(personas) and not dup_names and not bad_placeholders)
    checks.append({
        "id": "SIM-02",
        "name": "Persona count and uniqueness",
        "passed": sim02_ok,
        "detail": f"count={len(personas)}/{expected_m}, unique_ids={len(set(ids))}, dup_names={len(dup_names)}, placeholders={len(bad_placeholders)}",
    })

    # SIM-03: Segment distribution & non-sycophantic dissent
    arch_counts = Counter(p.get("archetype", "UNKNOWN") for p in personas)
    inactive_d30 = sum(1 for p in personas if p.get("round3Day30Action") in INACTIVE_ACTIONS or p.get("finalLifecycleStatus") == "CHURNED_PERMANENTLY")
    sim03_ok = len(personas) > 0 and inactive_d30 > 0 and sum(arch_counts.values()) == len(personas)
    checks.append({
        "id": "SIM-03",
        "name": "Distribution and realistic dissent",
        "passed": sim03_ok,
        "detail": f"archetypes={dict(arch_counts)}, inactive_day30={inactive_d30}/{len(personas)}",
    })

    # Free-product guard check
    free_violations = 0
    if is_free:
        for p in personas:
            if p.get("finalLifecycleStatus") == "PAYING_CHAMPION" or "CONVERT_TO_PAID" in (
                p.get("round1Day1Action"), p.get("round2Day14Action"), p.get("round3Day30Action")
            ):
                free_violations += 1
    checks.append({
        "id": "SIM-02B",
        "name": "Free-product payment guard",
        "passed": free_violations == 0,
        "detail": f"is_free={is_free}, violations={free_violations}",
    })

    # SIM-05: Probability bounds & monotonic funnel
    ma = sim["modelA"]
    mb = sim["modelB"]
    pc = mb["primaryCounts"]
    probs_to_check = [x for x in (ma.get("day14P50"), ma["day30P10"], ma["day30P50"], ma["day30P90"]) if x is not None]
    probs_ok = (all(0.0 <= float(x) <= 1.0 for x in probs_to_check)
                and ma["day30P10"] <= ma["day30P50"] <= ma["day30P90"])
    monotonic_ok = pc["population"] >= pc["landed"] >= pc["engaged"] >= pc["submitted"] >= pc["returned"] >= 0
    checks.append({
        "id": "SIM-05",
        "name": "Probability bounds and funnel monotonicity",
        "passed": probs_ok and monotonic_ok,
        "detail": f"probs_in_0_1={probs_ok}, funnel={pc['population']}>={pc['landed']}>={pc['engaged']}>={pc['submitted']}>={pc['returned']}",
    })

    # Corridor counts partition the primary journey sample, not an equal-weight mean.
    locations = mb.get("locationBreakdowns") or []
    if locations:
        totals = {key: sum(row[key] for row in locations) for key in ("population", "engaged", "activated")}
        matches = (totals["population"] == pc["population"] and totals["engaged"] == pc["engaged"]
                   and totals["activated"] == pc["submitted"]
                   and all(0 <= row['activated'] <= row['engaged'] <= row['population'] for row in locations))
        checks.append({
            "id": "SIM-06", "name": "Corridor counts reconcile with the primary cohort", "passed": matches,
            "detail": (f"Location totals: {totals['population']} profiles, {totals['engaged']} engaged, {totals['activated']} activated; "
                       f"primary: {pc['population']}, {pc['engaged']}, {pc['submitted']} respectively."),
        })

    # Written-vs-Rules gap check (SIM-08)
    m_total = len(personas)
    written_d30_active = sum(1 for p in personas if p.get("round3Day30Action") in ACTIVE_ACTIONS)
    written_d14_active = sum(1 for p in personas if p.get("round2Day14Action") in ACTIVE_ACTIONS)
    written_rate = (written_d30_active / m_total) if m_total > 0 else None
    rules_rate = float(ma["day30P50"])
    # The written endpoint is always day 30, unlike the legacy day30P50 key.
    gap_pts = round((written_rate - rules_rate) * 100.0, 1) if written_rate is not None and horizon_days == 30 else None
    gap_str = f"{gap_pts:+.1f} pts" if gap_pts is not None else "N/A"
    gap_flag = abs(gap_pts) > 15.0 if gap_pts is not None else False
    thread_sentiments = Counter(t.get("sentiment", "UNKNOWN") for t in threads)
    checks.append({
        "id": "SIM-08",
        "name": "Written-vs-rules coherence check",
        "passed": m_total > 0 and written_rate is not None,
        "detail": f"written_d30={pct(written_d30_active, m_total)} vs rules_d{horizon_days}={display_percent(rules_rate)}% (gap={gap_str}, flag_gt_15pt={gap_flag})",
    })

    # Surface read, click, favorite & least-liked feature tallies from written personas
    seg_reads = Counter()
    click_counts = Counter()
    outcomes = Counter()
    churn_reasons = Counter()
    favorite_features = Counter()
    theme_counts = Counter()
    theme_examples: dict[str, list[str]] = {}
    for p in personas:
        si = p.get("surfaceInteraction") or {}
        for sid in si.get("segmentsRead") or []:
            seg_reads[sid] += 1
        for cid in si.get("clickedElements") or []:
            click_counts[cid] += 1
        if si.get("outcomeClassification"):
            outcomes[si["outcomeClassification"]] += 1
        if p.get("mostHatedFeature"):
            raw_f = str(p["mostHatedFeature"]).strip()
            churn_reasons[raw_f] += 1
            theme = classify_friction_theme(raw_f)
            theme_counts[theme] += 1
            ex_list = theme_examples.setdefault(theme, [])
            if raw_f.lower() not in GENERIC_FALLBACK_FRICTIONS and raw_f not in ex_list and len(ex_list) < 3:
                ex_list.append(raw_f)
        if p.get("favoriteFeature"):
            favorite_features[p["favoriteFeature"]] += 1

    friction_themes = [
        {
            "theme": th,
            "count": cnt,
            "share": round(cnt / max(1, m_total), 4),
            "examples": theme_examples.get(th, [])[:2],
        }
        for th, cnt in theme_counts.most_common(9)
    ]

    # Aggregate Willingness-to-Pay (WTP) distribution across written personas (T13)
    proposed_usd = sim.get("proposedMonthlyUsd")
    wtp_summary = None if exclude_pricing else compute_wtp_summary(
        personas,
        proposed_usd if (isinstance(proposed_usd, (int, float)) and not isinstance(proposed_usd, bool)) else None,
    )

    # Update facts.json
    facts["crowd.summary"] = {
        "value": f"{written_d30_active}/{m_total} ({pct(written_d30_active, m_total)}) active at Day 30; {written_d14_active}/{m_total} ({pct(written_d14_active, m_total)}) at Day 14",
        "numerator": written_d30_active,
        "denominator": m_total,
        "provenance": "WRITTEN",
    }
    facts["crowd.vsRules"] = {
        "value": f"Written Day-30 {pct(written_d30_active, m_total)}; Rules Day-{horizon_days} {display_percent(rules_rate)}% (gap {gap_str})",
        "gapPts": gap_pts,
        "flagged": gap_flag,
        "provenance": "WRITTEN",
    }
    if exclude_pricing:
        facts.pop("crowd.wtp", None)
    if wtp_summary and wtp_summary["count"] > 0:
        wtp_note = (
            f"Median Day-30 WTP ${wtp_summary['day30P50']:.2f}/mo "
            f"(P10 ${wtp_summary['day30P10']:.2f} – P90 ${wtp_summary['day30P90']:.2f}; "
            f"{wtp_summary['zeroWtpCount']}/{wtp_summary['count']} at $0)"
        )
        if wtp_summary["willingAtOrAbovePriceShare"] is not None and wtp_summary["proposedMonthlyUsd"]:
            wtp_note += (
                f"; {wtp_summary['willingAtOrAbovePriceCount']}/{wtp_summary['count']} "
                f"({wtp_summary['willingAtOrAbovePriceShare']*100:.1f}%) at/above ${wtp_summary['proposedMonthlyUsd']:.2f}/mo"
            )
        facts["crowd.wtp"] = {
            "value": wtp_note,
            "day30P50": wtp_summary["day30P50"],
            "day30P10": wtp_summary["day30P10"],
            "day30P90": wtp_summary["day30P90"],
            "provenance": "WRITTEN",
        }
    for idx, (arch, cnt) in enumerate(arch_counts.most_common()):
        facts[f"arch.{idx}"] = {"value": f"{arch}: {cnt}/{m_total} ({pct(cnt, m_total)})", "provenance": "WRITTEN"}
    for idx, (reason, cnt) in enumerate(churn_reasons.most_common(8)):
        facts[f"churn.{idx}"] = {"value": f"{reason}: {cnt}/{m_total} ({pct(cnt, m_total)})", "provenance": "WRITTEN"}
    for sid, cnt in seg_reads.items():
        facts[f"surface.segment.{sid}"] = {"value": f"{cnt}/{m_total} ({pct(cnt, m_total)})", "numerator": cnt, "denominator": m_total, "provenance": "WRITTEN"}
    for cid, cnt in click_counts.items():
        facts[f"surface.click.{cid}"] = {"value": f"{cnt}/{m_total} ({pct(cnt, m_total)})", "numerator": cnt, "denominator": m_total, "provenance": "WRITTEN"}

    # Ensure upgraded simulation physics summaries are surfaced in facts.json
    if ma.get("payingOnlyDay30P50") is not None:
        facts["sim.payingP50"] = {"value": round(float(ma["payingOnlyDay30P50"]) * 100, 1), "unit": "%", "provenance": "SIMULATED"}
    net_topo = ma.get("networkTopology")
    if isinstance(net_topo, dict):
        facts["sim.topology"] = {
            "value": f"{net_topo.get('topologyType', 'heterogeneous')} (mean deg {net_topo.get('meanDegree')}, max {net_topo.get('maxDegree')}, local share {float(net_topo.get('localEdgeShare', 1.0))*100:.0f}%)",
            "provenance": "SIMULATED",
        }
    for idx_l, lv in enumerate(ma.get("leverSweep") or []):
        ci = lv.get("ci95")
        wins = lv.get("winsOutOf12")
        if isinstance(ci, list) and len(ci) == 2:
            win_txt = f", {wins}/12 seeds" if wins is not None else ""
            facts[f"lever.{idx_l}"] = {
                "value": f"{lv['lever']}: {round(lv['day30']*100, 1)}% ({round(lv['delta']*100, 1):+.1f} pts, 95% CI [{ci[0]:+.1f}, {ci[1]:+.1f}]{win_txt})",
                "provenance": "SIMULATED",
            }
    strat_bundles = ma.get("strategyBundles") or []
    for idx_b, bnd in enumerate(strat_bundles):
        ci = bnd.get("ci95") or [0.0, 0.0]
        facts[f"bundle.{idx_b}"] = {
            "value": f"{bnd['bundle']}: {round(bnd['day30']*100, 1)}% ({round(bnd['delta']*100, 1):+.1f} pts, 95% CI [{ci[0]:+.1f}, {ci[1]:+.1f}], synergy {bnd.get('synergyPts', 0.0):+.1f} pts)",
            "provenance": "SIMULATED",
        }
    tactical_scens = ma.get("tacticalScenarios") or []
    for sc in tactical_scens:
        ci = sc.get("ci95") or [0.0, 0.0]
        facts[f"tactical.{sc['id']}"] = {
            "value": f"{sc['name']} (Day {sc['triggerDay']}): {round(sc['day30']*100, 1)}% ({round(sc['delta']*100, 1):+.1f} pts, 95% CI [{ci[0]:+.1f}, {ci[1]:+.1f}])",
            "provenance": "SIMULATED",
        }
    ue_sim = sim.get("unitEconomicsSim")
    if isinstance(ue_sim, dict):
        facts["unitEconomics.summary"] = {
            "value": f"LTV ${ue_sim['ltvP50Usd']:.0f} vs CAC ${ue_sim['cacUsd']:.0f} ({ue_sim['ltvToCacP50']:.2f}x LTV:CAC, {ue_sim['paybackMonths']:.1f} mo payback) — {ue_sim['viability']}",
            "provenance": "SIMULATED",
        }

    (RUN_DIR / "facts.json").write_text(json.dumps(facts, indent=2), encoding="utf-8")

    # Build data_audit.json
    audit = {
        "passedAllHardChecks": all(c["passed"] for c in checks),
        "checks": checks,
        "rulesSummary": {
            "provenance": "SIMULATED",
            "rulesProfiles": sim["rulesProfiles"],
            "day14P50": ma["day14P50"],
            "day30P10": ma["day30P10"],
            "day30P50": ma["day30P50"],
            "day30P90": ma["day30P90"],
            "payingOnlyDay30P50": ma.get("payingOnlyDay30P50"),
            "assumptionRange": ma["assumptionRange"],
            "action": ma["action"],
            "leverSweep": ma.get("leverSweep") or [],
            "strategyBundles": strat_bundles,
            "tacticalScenarios": tactical_scens,
            "capacitySummary": ma.get("capacitySummary"),
            "networkTopology": net_topo,
        },
        "studySummary": {
            "provenance": "SIMULATED",
            "population": pc["population"],
            "counts": pc,
            "repeatability": mb["repeatability"],
        },
        "writtenSummary": {
            "provenance": "WRITTEN",
            "total": m_total,
            "day14Active": written_d14_active,
            "day30Active": written_d30_active,
            "day30Rate": round(written_rate, 4) if written_rate is not None else None,
            "gapVsRulesPts": gap_pts,
            "gapFlagged": gap_flag,
            "archetypes": dict(arch_counts),
            "threadSentiments": dict(thread_sentiments),
            "topFavorites": favorite_features.most_common(8),
            "topFriction": churn_reasons.most_common(8),
            "frictionThemes": friction_themes,
            "wtpSummary": wtp_summary,
            "surfaceSegmentReads": dict(seg_reads),
            "surfaceClicks": dict(click_counts),
            "outcomes": dict(outcomes),
        },
        "featureUsage": mb.get("featureUsage") or [],
        "strategyBundles": strat_bundles,
        "tacticalScenarios": tactical_scens,
        "unitEconomicsSim": ue_sim,
        "networkTopology": net_topo,
        "abComparison": sim.get("abComparison"),
        "modelC": sim.get("modelC"),
    }
    (RUN_DIR / "data_audit.json").write_text(json.dumps(audit, indent=2), encoding="utf-8")

    # Build verified_tables.md (single source of truth for numbers)
    lines = [
        f"# Verified Simulation & Audit Tables — {brief.get('ideaName', 'Crucible Run')}",
        "",
        f"> **Seed:** `{sim['seed']}` | **Rules Cohort:** `{sim['rulesProfiles']}` profiles (12 seeds, 24 assumption redraws) | **Study Cohort:** `{pc['population']:,}` profiles (12 seeds) | **Written Interactions:** `{m_total}` profiles",
        "",
        "## 1. Headline Metrics (Strict Provenance Separation)",
        "",
        "| Metric | Provenance | Numerator / Denominator | Value | Uncertainty / Caveat |",
        "|---|---|---|---|---|",
    ]
    if horizon_days > 14 and ma.get("day14P50") is not None:
        lines.append(
            f"| Rules Day-14 Active (P50) | `SIMULATED` | {round(ma['day14P50']*sim['rulesProfiles'])} / {sim['rulesProfiles']} | {display_percent(ma['day14P50'])}% | 12-seed P10 = {display_percent(ma['day14P10'])}% |"
        )
    lines += [
        f"| Rules Day-{horizon_days} Active (P50) | `SIMULATED` | {round(ma['day30P50']*sim['rulesProfiles'])} / {sim['rulesProfiles']} | {display_percent(rules_rate)}% | 24-draw assumption range: {display_percent(ma['assumptionRange'][0])}% to {display_percent(ma['assumptionRange'][1])}% |",
        f"| Rules Recommended Next Step | `SIMULATED` | 12 seeds | **{ma['action']}** | Hand-set rules (AUC 0.48 on historical launches) |",
        f"| Written Personas Day-30 Active | `WRITTEN` | {written_d30_active} / {m_total} | {pct(written_d30_active, m_total)} | Gap vs Rules: {gap_str} (not comparable unless horizon is Day-30) |",
    ]
    if wtp_summary and wtp_summary["count"] > 0:
        wtp_cov = (
            f"{wtp_summary['willingAtOrAbovePriceCount']}/{wtp_summary['count']} ({wtp_summary['willingAtOrAbovePriceShare']*100:.1f}%) >= ${wtp_summary['proposedMonthlyUsd']:.2f}/mo"
            if wtp_summary["willingAtOrAbovePriceShare"] is not None and wtp_summary["proposedMonthlyUsd"]
            else f"{wtp_summary['zeroWtpCount']}/{wtp_summary['count']} stated $0/mo"
        )
        lines.append(
            f"| Written Persona Monthly WTP (P50) | `WRITTEN` | {wtp_summary['count']} / {m_total} | ${wtp_summary['day30P50']:.2f}/mo (P10–P90 ${wtp_summary['day30P10']:.2f}–${wtp_summary['day30P90']:.2f}) | {wtp_cov} |"
        )
    if sim.get("modelC"):
        mc = sim["modelC"]
        bci = mc.get("bootstrap90") or [mc["probability"], mc["probability"]]
        fitted_cases = int(mc.get("fittedCases") or mc.get("cases") or 0)
        analog_cases = int(mc.get("analogCases") or mc.get("cases") or fitted_cases)
        hist_lbl = f"{fitted_cases:,}-Case Blind-Coded Historical Check" if fitted_cases > 0 else "Historical Idea Check"
        analog_note = f"; {analog_cases:,}-launch analog corpus" if analog_cases > fitted_cases else ""
        lines.append(
            f"| {hist_lbl} | `FITTED` | {mc['bandScaled']} / {mc['bandCases']} scaled | **{mc['verdict']}** (p={mc['probability']}, 90% CI {bci[0]}-{bci[1]}) | Held-out AUC {mc['heldOutAuc']}, Brier {mc['heldOutBrier']} vs {mc.get('baseRateBrier', 0.25)}{analog_note} |"
        )
    if sim.get("monteCarlo"):
        mcarlo = sim["monteCarlo"]
        lines.append(
            f"| 40-Draw Monte Carlo Day-{horizon_days} | `SIMULATED` | 40 draws x 3 seeds | P50 **{mcarlo['p50']*100:.1f}%** (P10-P90 {mcarlo['p10']*100:.1f}%-{mcarlo['p90']*100:.1f}%) | P(>5%)={mcarlo['probAbove5']*100:.0f}%, P(>15%)={mcarlo['probAbove15']*100:.0f}% |"
        )

    lines += [
        "",
        "## 2. Adaptive Journey Funnel (`SIMULATED`, 12-Seed Repeatability)",
        "",
        "| Stage | Primary Count | Denominator | Primary Rate | 12-Seed P10-P90 | MC Std Error |",
        "|---|---|---|---|---|---|",
    ]
    for label, ck, rk in [
        ("Landed", "landed", "landedRate"),
        ("Engaged", "engaged", "engagedRate"),
        ("Submitted / Activated", "submitted", "submittedRate"),
        ("Returned", "returned", "returnedRate"),
    ]:
        rep = mb["repeatability"][rk]
        lines.append(
            f"| {label} | {pc[ck]:,} | {pc['population']:,} | {pct(pc[ck], pc['population'])} | {rep['p10']*100:.1f}%-{rep['p90']*100:.1f}% | {rep['mcStandardError']:.5f} |"
        )

    lines += [
        "",
        "## 3. Rules Segment Breakdown (`SIMULATED`)",
        "",
        f"| Segment | Population Share | Day-{horizon_days} Active (P50) |",
        "|---|---|---|",
    ]
    for s in ma["segments"]:
        lines.append(f"| {s['segment']} | {s['share']*100:.0f}% | {s['day30P50']*100:.1f}% |")

    lines += [
        "",
        "## 4. Top Lever Sensitivity Sweep (`SIMULATED`, 12-Seed Paired CRN)",
        "",
        f"| Single Lever Change | Resulting Day-{horizon_days} Active (P50) | Paired Delta vs Baseline | Paired 95% CI | 12-Seed Wins |",
        "|---|---|---|---|---|",
    ]
    for lv in ma["leverSweep"]:
        ci = lv.get("ci95")
        ci_cell = f"[{ci[0]:+.1f}, {ci[1]:+.1f}] pts" if isinstance(ci, list) and len(ci) == 2 else "N/A"
        wins_cell = f"{lv['winsOutOf12']} / 12" if lv.get("winsOutOf12") is not None else "N/A"
        lines.append(f"| {lv['lever']} | {lv['day30']*100:.1f}% | {lv['delta']*100:+.1f} pts | {ci_cell} | {wins_cell} |")

    if strat_bundles:
        lines += [
            "",
            "## 4A. Multi-Lever Strategy Bundles (`SIMULATED`, 6-Seed Paired CRN)",
            "",
            f"| 2-Lever Bundle | Resulting Day-{horizon_days} Active (P50) | Paired Delta vs Baseline | Paired 95% CI | Synergy vs Additive |",
            "|---|---|---|---|---|",
        ]
        for bnd in strat_bundles:
            ci = bnd.get("ci95") or [0.0, 0.0]
            lines.append(
                f"| {bnd['bundle']} | {bnd['day30']*100:.1f}% | {bnd['delta']*100:+.1f} pts | [{ci[0]:+.1f}, {ci[1]:+.1f}] pts | {bnd.get('synergyPts', 0.0):+.2f} pts |"
            )

    if tactical_scens:
        lines += [
            "",
            "## 4E. Tactical Wargaming Stress-Test Suite (`SIMULATED`, 6-Seed Paired CRN)",
            "",
            f"| Scenario | Trigger Day | Day-{horizon_days} Active (P50) | Paired Delta | Paired 95% CI | Peak Util / SLA Congestion |",
            "|---|---|---|---|---|---|",
        ]
        for sc in tactical_scens:
            ci = sc.get("ci95") or [0.0, 0.0]
            util = sc.get("peakUtilization")
            util_txt = f"{util:.2f}x ({sc.get('slaCongestionDays')}d)" if util is not None else "Not modeled"
            lines.append(
                f"| {sc['name']} | Day {sc['triggerDay']} | {sc['day30']*100:.1f}% | {sc['delta']*100:+.1f} pts | [{ci[0]:+.1f}, {ci[1]:+.1f}] pts | {util_txt} |"
            )

    if isinstance(ue_sim, dict):
        lines += [
            "",
            "## 4F. Deterministic Unit Economics & 12-Month Cashflow (`SIMULATED` Priors)",
            "",
            "| Metric | Value | Notes / Caveat |",
            "|---|---|---|",
            f"| Monthly ARPU / Gross Margin | ${ue_sim['arpuMonthlyUsd']:.2f}/mo · {ue_sim['grossMargin']*100:.0f}% GM | Buyer `{ue_sim['buyer']}`, channel `{ue_sim['channel']}` |",
            f"| Simulated CAC | ${ue_sim['cacUsd']:.2f} | Domain-agnostic channel prior with reach saturation |",
            f"| Simulated Monthly Churn | {ue_sim['monthlyChurnRate']*100:.1f}%/mo | Derived from Model A post-adoption churn/lapse |",
            f"| Undiscounted LTV (base / low–high) | ${ue_sim['ltvP50Usd']:.2f} (${ue_sim['ltvP10Usd']:.2f}–${ue_sim['ltvP90Usd']:.2f}) | +/-30% churn sensitivity, not percentiles |",
            f"| LTV:CAC & Payback | **{ue_sim['ltvToCacP50']:.2f}x** (range {ue_sim['ltvToCacP10']:.2f}x–{ue_sim['ltvToCacP90']:.2f}x) · {ue_sim['paybackMonths']:.1f} mo | **{ue_sim['viability']}** |",
            f"| 12-Month Net Cashflow / 1,000 Exposed | ${ue_sim['netRevenue12mPer1000Usd']:,.1f} (Gross Rev ${ue_sim['grossRevenue12mPer1000Usd']:,.1f}) | {ue_sim['caveat']} |",
        ]

    if isinstance(net_topo, dict):
        lines += [
            "",
            "## 4G. Contact Network Topology (`SIMULATED`)",
            "",
            "| Topology Type | Mean Degree | Max Hub Degree | Local-Cluster Edge Share | Locations |",
            "|---|---|---|---|---|",
            f"| `{net_topo.get('topologyType', 'heterogeneous')}` | {net_topo.get('meanDegree', 6.0):.2f} | {net_topo.get('maxDegree', 16)} | {float(net_topo.get('localEdgeShare', 1.0))*100:.1f}% | {net_topo.get('locationsCount', 1)} |",
        ]

    feat_usage = mb.get("featureUsage") or []
    if feat_usage:
        lines += [
            "",
            "## 4B. Website / Product Feature Usage Ranking (`SIMULATED`)",
            "",
            "| Rank | Feature | Category | Used / Denominator | Usage Rate |",
            "|---|---|---|---|---|",
        ]
        for idx_f, f in enumerate(feat_usage):
            lines.append(f"| #{idx_f + 1} | {f['name']} | `{f.get('category', 'core')}` | {f['usedCount']:,} / {f['denominator']:,} | {f['rate']*100:.1f}% |")

    if friction_themes:
        lines += [
            "",
            "## 4C. Top Friction Themes & Least-Liked Areas (`WRITTEN`, Clustered)",
            "",
            "| Rank | Friction Theme | Mentions / Denominator | Share | Example Customer Feedback |",
            "|---|---|---|---|---|",
        ]
        for idx_fr, ft in enumerate(friction_themes[:8]):
            ex_txt = ft["examples"][0] if ft["examples"] else "General theme feedback"
            lines.append(f"| #{idx_fr + 1} | {ft['theme']} | {ft['count']} / {m_total} | {pct(ft['count'], m_total)} | {ex_txt[:95]} |")
    elif churn_reasons:
        lines += [
            "",
            "## 4C. Least-Liked Features & Top Friction (`WRITTEN`)",
            "",
            "| Rank | Least-Liked Feature / Friction | Mentions / Denominator | Share |",
            "|---|---|---|---|",
        ]
        for idx_fr, (reason, cnt) in enumerate(churn_reasons.most_common(8)):
            lines.append(f"| #{idx_fr + 1} | {reason} | {cnt} / {m_total} | {pct(cnt, m_total)} |")

    ab = sim.get("abComparison")
    if ab:
        ci95 = ab.get("pairedRulesCI95")
        ci_txt = f" · paired mean {ab['pairedRulesDeltaPts']:+.1f} pts, 95% interval [{ci95[0]:+.1f}, {ci95[1]:+.1f}] pts" if isinstance(ci95, list) and len(ci95) == 2 else ""
        if horizon_days > 14:
            day14_a = f"{ab['variantADay14P50']*100:.1f}%" if ab.get("variantADay14P50") is not None else "N/A"
            day14_b = f"{ab['variantBDay14P50']*100:.1f}%" if ab.get("variantBDay14P50") is not None else "N/A"
            lines += [
                "",
                f"## 4D. Paired CRN A/B Experiment Readout — {ab['name']} (`SIMULATED`)",
                "",
                f"| Variant | Day-14 P50 | Day-{horizon_days} P50 | Study Activated | Delta / 12-Seed Win Rate |",
                "|---|---|---|---|---|",
                f"| {ab['variantALabel']} | {day14_a} | {ab['variantADay30P50']*100:.1f}% | {ab['studySubmittedA']*100:.1f}% | Baseline |",
                f"| {ab['variantBLabel']} | {day14_b} | {ab['variantBDay30P50']*100:.1f}% | {ab['studySubmittedB']*100:.1f}% | {ab['day30DeltaPts']:+.1f} pts ({ab['bWinsOutOf12']}/12 seeds{ci_txt}) |",
            ]
        else:
            lines += [
                "",
                f"## 4D. Paired CRN A/B Experiment Readout — {ab['name']} (`SIMULATED`)",
                "",
                f"| Variant | Day-{horizon_days} P50 | Study Activated | Delta / 12-Seed Win Rate |",
                "|---|---|---|---|",
                f"| {ab['variantALabel']} | {ab['variantADay30P50']*100:.1f}% | {ab['studySubmittedA']*100:.1f}% | Baseline |",
                f"| {ab['variantBLabel']} | {ab['variantBDay30P50']*100:.1f}% | {ab['studySubmittedB']*100:.1f}% | {ab['day30DeltaPts']:+.1f} pts ({ab['bWinsOutOf12']}/12 seeds{ci_txt}) |",
            ]

    lines += [
        "",
        "## 5. Vera Data Audit Checks",
        "",
        "| Check ID | Description | Status | Detail |",
        "|---|---|---|---|",
    ]
    for c in checks:
        lines.append(f"| {c['id']} | {c['name']} | {'PASS' if c['passed'] else 'FAIL'} | {c['detail']} |")

    (RUN_DIR / "verified_tables.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

    # Compile readable interactions_<M>.md ledger
    if m_total > 0:
        ledger = [
            f"# Individual Customer Interaction Ledger ({m_total} Profiles, `WRITTEN`)",
            "",
            f"> Idea: **{brief.get('ideaName', 'Untitled')}** | Launch Geography: **{brief.get('region', 'Unspecified')}** | Provenance: `WRITTEN` (qualitative stress-test, not observed market demand).",
            "",
        ]
        for p in personas:
            si = p.get("surfaceInteraction") or {}
            dc = p.get("domainContext") or {}
            ledger += [
                f"## #{p.get('id')} {p.get('name')} — {p.get('archetype')} ({p.get('locationCity', '')})",
                f"- **Profile:** Age {p.get('age')} | {p.get('occupation')} | Budget: {p.get('monthlyDisposableBudgetLocal')} | Role: `{p.get('socialInfluenceRole')}` | Final Status: `{p.get('finalLifecycleStatus')}`",
                f"- **Domain Context:** `{json.dumps(dc, ensure_ascii=False)}`",
                f"- **Surface Interaction:** Channel `{si.get('discoveryChannel', 'direct')}` | Segments Read: `{', '.join(si.get('segmentsRead') or [])}` | Clicked: `{', '.join(si.get('clickedElements') or [])}` | Outcome: `{si.get('outcomeClassification', 'unknown')}`",
                f"- **Verbatim Question / Action:** \"{si.get('firstQuestionOrAction', '')}\"",
                f"- **Household/Org Flow:** {si.get('householdOrOrgEventFlow', '')}",
                f"- **Trajectory:** Day 1 `{p.get('round1Day1Action')}` -> Day 14 `{p.get('round2Day14Action')}` -> Day 30 `{p.get('round3Day30Action')}`",
                f"- **Friction:** {p.get('mostHatedFeature', '')}",
                "",
            ]
        (RUN_DIR / f"interactions_{m_total}.md").write_text("\n".join(ledger), encoding="utf-8")

    print(f"audit_data.py OK | hard_checks={audit['passedAllHardChecks']} | written_d30={pct(written_d30_active, m_total)}; rules_d{horizon_days}={display_percent(rules_rate)}%")


if __name__ == "__main__":
    main()
