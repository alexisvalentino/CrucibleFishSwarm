"""Closed-Loop Bayesian Pilot Posterior Updater (Beta-Binomial Conjugate Model).

Combines SIMULATED Crucible priors from sim_results.json with MEASURED live pilot
observations (successes k out of trials n per funnel stage) to compute:
- Conjugate Beta(alpha1, beta1) posteriors with 90% credible intervals
- Uncertainty reduction (%) relative to the simulation prior
- Log-odds shift (deltaLogit) between prior and posterior
- Updated Go / Revise / Stop decision verdict

CLI usage (in run directory):
    python crucible_bayesian.py pilot_input.json
Writes pilot_posterior.json and prints a compact JSON summary.
"""
from __future__ import annotations

import json
import math
import sys
import zlib
from pathlib import Path
from typing import Any

import numpy as np

RUN_DIR = Path(".")

CANONICAL_STAGES = ("landed", "engaged", "submitted", "tried", "activeDay14", "activeDay30", "paid")
DECISION_STAGE_ORDER = ("activeDay30", "activeDay14", "paid", "submitted", "tried", "engaged", "landed")


def _is_finite_number(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v))


def _logit(p: float) -> float:
    clamped = min(1.0 - 1e-6, max(1e-6, float(p)))
    return math.log(clamped / (1.0 - clamped))


def _extract_prior(sim_results: dict, stage: str) -> tuple[float, float]:
    """Return (prior_p50, prior_p90_minus_p10_width) anchored to Model A / Model B."""
    ma = sim_results.get("modelA") or {}
    mb = sim_results.get("modelB") or {}
    rep = mb.get("repeatability") or {}

    if stage == "landed":
        r = rep.get("landedRate") or {}
        p50 = float(r.get("p50", 0.60))
        width = float(r.get("p90", p50 + 0.06)) - float(r.get("p10", max(0.0, p50 - 0.06)))
        return p50, max(0.04, width)

    if stage == "engaged":
        r = rep.get("engagedRate") or {}
        p50 = float(r.get("p50", 0.35))
        width = float(r.get("p90", p50 + 0.06)) - float(r.get("p10", max(0.0, p50 - 0.06)))
        return p50, max(0.04, width)

    if stage == "submitted":
        r = rep.get("submittedRate") or {}
        if _is_finite_number(r.get("p50")):
            p50 = float(r["p50"])
            width = float(r.get("p90", p50 + 0.06)) - float(r.get("p10", max(0.0, p50 - 0.06)))
            return p50, max(0.04, width)
        fr = ma.get("funnelReach") or {}
        p50 = float(fr.get("trying", 0.25))
        return p50, 0.15

    if stage == "tried":
        fr = ma.get("funnelReach") or {}
        if _is_finite_number(fr.get("trying")):
            p50 = float(fr["trying"])
            ar = ma.get("assumptionRange")
            if isinstance(ar, list) and len(ar) == 2 and all(_is_finite_number(x) for x in ar):
                width = abs(float(ar[1]) - float(ar[0]))
            else:
                width = 0.15
            return p50, max(0.05, width)
        r = rep.get("submittedRate") or {}
        p50 = float(r.get("p50", 0.25))
        width = float(r.get("p90", p50 + 0.06)) - float(r.get("p10", max(0.0, p50 - 0.06)))
        return p50, max(0.05, width)

    if stage == "activeDay14":
        p50_raw = ma.get("day14P50")
        p50 = float(p50_raw) if _is_finite_number(p50_raw) else float(ma.get("day30P50", 0.15))
        p10_raw = ma.get("day14P10")
        p90_raw = ma.get("day14P90")
        if _is_finite_number(p10_raw) and _is_finite_number(p90_raw):
            width = max(0.05, float(p90_raw) - float(p10_raw))
        else:
            width = 0.14
        return p50, width

    if stage == "activeDay30":
        p50 = float(ma.get("day30P50", 0.15))
        ar = ma.get("assumptionRange")
        if isinstance(ar, list) and len(ar) == 2 and all(_is_finite_number(x) for x in ar):
            width = float(ar[1]) - float(ar[0])
        else:
            width = float(ma.get("day30P90", p50 + 0.08)) - float(ma.get("day30P10", max(0.0, p50 - 0.08)))
        return p50, max(0.05, width)

    if stage == "paid":
        bs = ma.get("behaviorSummary") or {}
        fr = ma.get("funnelReach") or {}
        if _is_finite_number(ma.get("payingOnlyDay30P50")):
            p50 = float(ma["payingOnlyDay30P50"])
        elif _is_finite_number(bs.get("payingPct")):
            p50 = float(bs["payingPct"])
        else:
            p50 = float(fr.get("paying", 0.05))
        ar = ma.get("assumptionRange")
        if isinstance(ar, list) and len(ar) == 2 and all(_is_finite_number(x) for x in ar):
            width = max(0.08, (float(ar[1]) - float(ar[0])) * 0.75)
        else:
            width = 0.15
        return p50, width

    return 0.20, 0.20


def _parse_stage_observation(raw: Any, stage: str) -> tuple[int, int]:
    if not isinstance(raw, dict):
        raise ValueError(f"Pilot observation for stage '{stage}' must be an object with k and n.")
    k_val = None
    for key in ("k", "observed", "successes", "count", "converted"):
        if key in raw and _is_finite_number(raw[key]) and float(raw[key]).is_integer():
            k_val = int(raw[key])
            break
    n_val = None
    for key in ("n", "total", "trials", "denominator", "exposed"):
        if key in raw and _is_finite_number(raw[key]) and float(raw[key]).is_integer():
            n_val = int(raw[key])
            break
    if k_val is None or n_val is None:
        raise ValueError(f"Pilot observation for stage '{stage}' requires integer 'k' and 'n'.")
    if n_val <= 0 or k_val < 0 or k_val > n_val:
        raise ValueError(f"Invalid pilot observation for stage '{stage}': k={k_val}, n={n_val} (expected 0 <= k <= n and n > 0).")
    return k_val, n_val


def update_pilot_posterior(sim_results: dict, pilot_obs: dict) -> dict:
    """Compute Beta-Binomial conjugate posteriors and updated verdict from pilot observations."""
    if not isinstance(sim_results, dict):
        raise ValueError("sim_results must be a dictionary.")
    if not isinstance(pilot_obs, dict):
        raise ValueError("pilot_obs must be a dictionary.")

    # Unwrap optional nested container
    obs_map = pilot_obs
    for wrapper in ("stages", "observations"):
        if isinstance(pilot_obs.get(wrapper), dict):
            obs_map = pilot_obs[wrapper]
            break

    raw_seed = pilot_obs.get("seed", sim_results.get("seed", 20261204))
    seed = int(raw_seed) if _is_finite_number(raw_seed) else 20261204
    ma = sim_results.get("modelA") or {}
    prior_action = str(ma.get("action") or "TEST FIRST")

    stage_results: dict[str, dict] = {}
    for stage in CANONICAL_STAGES:
        if stage not in obs_map or obs_map[stage] is None:
            continue
        if stage == "activeDay30" and (sim_results.get("days") != 30 or not _is_finite_number(ma.get("day30P50"))):
            raise ValueError("Day-30 pilot activity requires a 30-day simulation prior.")
        if stage == "activeDay14" and ((sim_results.get("days") or 0) < 14 or not _is_finite_number(ma.get("day14P50"))):
            raise ValueError("Day-14 pilot activity requires a measured Day-14 simulation prior.")
        k, n = _parse_stage_observation(obs_map[stage], stage)
        prior_p50_raw, prior_width = _extract_prior(sim_results, stage)
        p0 = max(0.005, min(0.995, prior_p50_raw))
        # Effective prior sample size N0 inversely proportional to simulation P90-P10 width, clamped [10, 40]
        n0 = max(10.0, min(40.0, 4.0 / max(0.02, prior_width)))
        alpha0 = max(0.5, p0 * n0)
        beta0 = max(0.5, (1.0 - p0) * n0)
        alpha1 = alpha0 + float(k)
        beta1 = beta0 + float(n - k)

        rng = np.random.default_rng([seed & 0xFFFFFFFF, zlib.crc32(stage.encode("utf-8"))])
        prior_draws = rng.beta(alpha0, beta0, size=4000)
        post_draws = rng.beta(alpha1, beta1, size=4000)

        prior_q05, prior_q95 = (float(x) for x in np.quantile(prior_draws, (0.05, 0.95)))
        post_q05, post_med, post_q95 = (float(x) for x in np.quantile(post_draws, (0.05, 0.50, 0.95)))
        post_mean = alpha1 / (alpha1 + beta1)

        prior_w90 = max(1e-6, prior_q95 - prior_q05)
        post_w90 = max(0.0, post_q95 - post_q05)
        reduction_pct = round((1.0 - post_w90 / prior_w90) * 100.0, 1)
        prior_mean = alpha0 / (alpha0 + beta0)
        delta_logit = round(_logit(post_mean) - _logit(prior_mean), 4)

        stage_results[stage] = {
            "stage": stage,
            "observedK": k,
            "observedN": n,
            "observedRate": round(k / n, 4),
            "priorP50": round(prior_p50_raw, 4),
            "priorMean": round(prior_mean, 4),
            "priorStrengthN0": round(alpha0 + beta0, 2),
            "alpha0": round(alpha0, 3),
            "beta0": round(beta0, 3),
            "alpha1": round(alpha1, 3),
            "beta1": round(beta1, 3),
            "priorCI90": [round(prior_q05, 4), round(prior_q95, 4)],
            "posteriorMean": round(post_mean, 4),
            "posteriorMedian": round(post_med, 4),
            "posteriorCI90": [round(post_q05, 4), round(post_q95, 4)],
            "uncertaintyReductionPct": reduction_pct,
            "deltaLogit": delta_logit,
        }

    if not stage_results:
        raise ValueError(
            f"No recognized pilot stages found. Expected at least one of: {', '.join(CANONICAL_STAGES)}."
        )

    decision_stage = next((s for s in DECISION_STAGE_ORDER if s in stage_results), next(iter(stage_results)))
    ds = stage_results[decision_stage]
    med = ds["posteriorMedian"]
    lo, hi = ds["posteriorCI90"]
    w90 = hi - lo

    if decision_stage in ("activeDay30", "activeDay14"):
        if med >= 0.25 and (w90 <= 0.16 or lo >= 0.20):
            updated_verdict = "GO"
            updated_action = "PROTOTYPE"
            rationale = (
                f"Posterior {decision_stage} median is {med*100:.1f}% (90% CI {lo*100:.1f}%–{hi*100:.1f}%), "
                f"clearing the 25% GO threshold. Change in interval width: {-ds['uncertaintyReductionPct']:+.1f}%."
            )
        elif med < 0.10 and hi < 0.16:
            updated_verdict = "STOP"
            updated_action = "TRIM"
            rationale = (
                f"Posterior {decision_stage} median is {med*100:.1f}% (90% CI {lo*100:.1f}%–{hi*100:.1f}%), "
                f"median below the 10% viability floor and upper credible bound below 16%."
            )
        else:
            updated_verdict = "REVISE"
            updated_action = "HOLD" if w90 <= 0.16 else "TEST FIRST"
            rationale = (
                f"Posterior {decision_stage} median is {med*100:.1f}% (90% CI {lo*100:.1f}%–{hi*100:.1f}%): "
                f"intermediate traction or residual uncertainty warrants targeted product/channel iteration."
            )
    elif decision_stage == "paid":
        if med >= 0.10 and (w90 <= 0.12 or lo >= 0.07):
            updated_verdict = "GO"
            updated_action = "PROTOTYPE"
            rationale = f"Posterior paid conversion is {med*100:.1f}% (90% CI {lo*100:.1f}%–{hi*100:.1f}%), supporting commercialization."
        elif med < 0.03 and hi < 0.06:
            updated_verdict = "STOP"
            updated_action = "TRIM"
            rationale = f"Posterior paid conversion is {med*100:.1f}% (90% CI {lo*100:.1f}%–{hi*100:.1f}%), below monetization viability."
        else:
            updated_verdict = "REVISE"
            updated_action = "HOLD" if w90 <= 0.12 else "TEST FIRST"
            rationale = f"Posterior paid conversion is {med*100:.1f}% (90% CI {lo*100:.1f}%–{hi*100:.1f}%): refine pricing or value proof."
    else:
        if med < 0.08 and hi < 0.14:
            updated_verdict = "STOP"
            updated_action = "TRIM"
            rationale = f"Posterior {decision_stage} rate is {med*100:.1f}% (90% CI {lo*100:.1f}%–{hi*100:.1f}%), signaling severe funnel drop-off."
        else:
            updated_verdict = "REVISE"
            updated_action = "HOLD" if w90 <= 0.16 else "TEST FIRST"
            rationale = f"Posterior {decision_stage} rate is {med*100:.1f}% (90% CI {lo*100:.1f}%–{hi*100:.1f}%): iterate and gather follow-on retention data."

    overall_red = round(
        float(np.mean([st["uncertaintyReductionPct"] for st in stage_results.values()])),
        1,
    )

    return {
        "provenance": "HYBRID_BAYESIAN_UPDATE",
        "seed": seed,
        "priorAction": prior_action,
        "updatedVerdict": updated_verdict,
        "updatedAction": updated_action,
        "decisionStage": decision_stage,
        "decisionRationale": rationale,
        "overallUncertaintyReductionPct": overall_red,
        "stages": stage_results,
        "caveat": (
            "Conjugate Beta-Binomial update combining SIMULATED Crucible priors (nominal strength 10–40, with a 0.5 floor per Beta parameter) "
            "with MEASURED pilot observations. Assumes pilot sample is representative of the target launch cohort."
        ),
    }


def main(argv: list[str] | None = None) -> dict:
    args = list(sys.argv[1:] if argv is None else argv)
    sim_path = RUN_DIR / "sim_results.json"
    if not sim_path.exists():
        raise FileNotFoundError(f"Missing simulation baseline: {sim_path}")
    if args:
        cand = Path(args[0])
        obs_path = cand if cand.exists() else (RUN_DIR / cand)
    else:
        obs_path = RUN_DIR / "pilot_input.json"
    if not obs_path.exists():
        raise FileNotFoundError(f"Missing pilot observation input: {obs_path}")

    sim_results = json.loads(sim_path.read_text(encoding="utf-8"))
    pilot_obs = json.loads(obs_path.read_text(encoding="utf-8"))
    posterior = update_pilot_posterior(sim_results, pilot_obs)
    out_path = RUN_DIR / "pilot_posterior.json"
    out_path.write_text(json.dumps(posterior, indent=2), encoding="utf-8")

    summary = {
        "updatedVerdict": posterior["updatedVerdict"],
        "updatedAction": posterior["updatedAction"],
        "decisionStage": posterior["decisionStage"],
        "overallUncertaintyReductionPct": posterior["overallUncertaintyReductionPct"],
        "stagesUpdated": list(posterior["stages"].keys()),
        "outputPath": str(out_path),
    }
    print(json.dumps(summary))
    return posterior


if __name__ == "__main__":
    main()
