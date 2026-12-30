"""Recalibrate server/engine/reference-model.json from server/engine/reference-cases.json.

Computes:
- Exact L2-regularized Ridge logistic regression (lambda=5.0) on the 11 structural features
- 10-repeat 5-fold stratified cross-validation held-out AUC (+ 500-draw bootstrap 90% CI)
- Out-of-sample held-out Brier score vs base-rate Brier score
- Out-of-sample band scaling rates (<0.4, 0.4-0.6, >=0.6)
- Expanding-window out-of-time AUC (<2013, <2015, <2017, <2019, <2021, <2023)
"""
from __future__ import annotations
import collections
import datetime
import json
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CASES_PATH = ROOT / "server" / "engine" / "reference-cases.json"
MODEL_PATH = ROOT / "server" / "engine" / "reference-model.json"

FEATURES = [
    "pain",
    "unitEconomics",
    "subsidy",
    "competition=strong",
    "buyer=smb",
    "buyer=enterprise",
    "buyer=developer",
    "frequency",
    "free",
    "channel=paid",
    "channel=sales",
]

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


def feature_vector(ci: dict) -> list[float]:
    buyer = str(ci.get("buyer", "consumer")).lower()
    freq = str(ci.get("frequency", "weekly")).lower()
    pain = str(ci.get("pain", "medium")).lower()
    comp = str(ci.get("competition", "weak")).lower()
    ue = str(ci.get("unitEconomics", "unknown")).lower()
    chan = str(ci.get("channel", "unsure")).lower()
    is_free = bool(ci.get("free", False))
    subsidy = bool(ci.get("subsidy", False))
    fmap = {
        "pain": {"low": -1.0, "medium": 0.0, "high": 1.0}.get(pain, 0.0),
        "unitEconomics": {"thin": -1.0, "unknown": 0.0, "good": 1.0}.get(ue, 0.0),
        "subsidy": 1.0 if subsidy else 0.0,
        "competition=strong": 1.0 if comp == "strong" else 0.0,
        "buyer=smb": 1.0 if buyer == "smb" else 0.0,
        "buyer=enterprise": 1.0 if buyer == "enterprise" else 0.0,
        "buyer=developer": 1.0 if buyer == "developer" else 0.0,
        "frequency": {"rarely": 0.0, "monthly": 1.0, "weekly": 2.0, "daily": 3.0}.get(freq, 2.0),
        "free": 1.0 if is_free else 0.0,
        "channel=paid": 1.0 if chan == "paid" else 0.0,
        "channel=sales": 1.0 if chan == "sales" else 0.0,
    }
    return [fmap[f] for f in FEATURES]


def feature_scales(X: np.ndarray, features: list[str] | None = None) -> np.ndarray:
    """Compute Ridge standardization scales without inflating sparse binary indicators.

    Binary 0/1 indicators stay at unit scale (1.0) so rare flags like channel=paid or subsidy
    are not divided by tiny sample SDs (~0.11–0.21) under L2 penalty; ordinal features use
    sample SD floored at 0.5 for fold stability.
    """
    raw_sd = X.std(axis=0)
    if features is not None and len(features) == X.shape[1]:
        is_binary = np.array([f in BINARY_FEATURES for f in features], dtype=bool)
    else:
        is_binary = np.array(
            [bool(np.all((X[:, j] == 0.0) | (X[:, j] == 1.0))) for j in range(X.shape[1])],
            dtype=bool,
        )
    return np.where(is_binary, 1.0, np.maximum(raw_sd, 0.5))


def fit_ridge(
    X: np.ndarray,
    y: np.ndarray,
    lam: float = 5.0,
    features: list[str] | None = FEATURES,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    mean = X.mean(axis=0)
    sd = feature_scales(X, features)
    Xs = (X - mean) / sd
    n, d = Xs.shape
    Xa = np.column_stack([np.ones(n), Xs])
    w = np.zeros(d + 1, dtype=float)
    reg = np.diag([0.0] + [lam] * d)
    for _ in range(18):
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
        if float(np.max(np.abs(step))) < 1e-7:
            break
    return w, mean, sd


def predict_batch(X: np.ndarray, w: np.ndarray, mean: np.ndarray, sd: np.ndarray) -> np.ndarray:
    Xs = (X - mean) / sd
    z = np.clip(w[0] + Xs @ w[1:], -20.0, 20.0)
    return 1.0 / (1.0 + np.exp(-z))


def compute_auc(scores: np.ndarray, labels: np.ndarray) -> float:
    pos = scores[labels == 1]
    neg = scores[labels == 0]
    if len(pos) == 0 or len(neg) == 0:
        return 0.5
    # Vectorized Mann-Whitney U
    diff = pos[:, None] - neg[None, :]
    wins = float(np.sum(diff > 0) + 0.5 * np.sum(diff == 0))
    return wins / (len(pos) * len(neg))


def is_blind_curated_case(c: dict) -> bool:
    if c.get("codingBasis") == "blind_curated":
        return True
    if c.get("codingBasis") == "expanded_analog":
        return False
    # Original 158 blind-coded launches carry a pre-outcome `why` justification object
    return isinstance(c.get("why"), dict) and len(c.get("why") or {}) > 0


def main() -> None:
    cases = json.loads(CASES_PATH.read_text(encoding="utf-8-sig"))
    # Deduplicate cleanly by caseId, annotate codingBasis, and strip expiring Vertex redirect tokens
    seen = set()
    clean_cases = []
    vertex_cleaned = 0
    for c in cases:
        cid = str(c.get("caseId") or "").strip()
        if not cid or cid in seen:
            continue
        seen.add(cid)
        c["codingBasis"] = "blind_curated" if is_blind_curated_case(c) else "expanded_analog"
        src = c.get("outcomeSource")
        if isinstance(src, dict):
            url = str(src.get("url") or "").strip()
            if "vertexaisearch.cloud.google.com" in url:
                src["url"] = ""
                src["urlStatus"] = "citation_only_removed_vertex_redirect"
                vertex_cleaned += 1
            elif url.startswith(("http://", "https://")):
                src.setdefault("urlStatus", "canonical")
        clean_cases.append(c)

    # Persist cleaned & explicitly tagged reference-cases.json only when modified
    new_cases_text = json.dumps(clean_cases, indent=2, ensure_ascii=False) + "\n"
    if new_cases_text != CASES_PATH.read_text(encoding="utf-8-sig"):
        CASES_PATH.write_text(new_cases_text, encoding="utf-8")

    # T12 Option A: Fit Ridge strictly on blind-coded cases (zero hindsight leakage)
    # while keeping all 711 curated cases for hybrid vertical/geographic analog retrieval.
    blind_cases = [c for c in clean_cases if c.get("codingBasis") == "blind_curated"]
    if len(blind_cases) < 50:
        raise ValueError("Insufficient blind-curated cases; refusing to fit on expanded analogs")
    fit_cases = blind_cases

    n_all = len(clean_cases)
    n = len(fit_cases)
    X = np.array([feature_vector(c.get("inputs") or {}) for c in fit_cases], dtype=float)
    y = np.array([1.0 if c.get("direction") == "positive" else 0.0 for c in fit_cases], dtype=float)
    positives = int(y.sum())

    # Full fit for deployed weights (blind-coded only)
    w_full, mean_full, sd_full = fit_ridge(X, y, lam=5.0)

    # 10-repeat 5-fold stratified cross-validation for honest held-out metrics
    rng = np.random.default_rng(20261216)
    pos_idx = np.where(y == 1)[0]
    neg_idx = np.where(y == 0)[0]
    held_sum = np.zeros(n, dtype=float)
    repeats = 10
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
            te = fold_id == k
            wf, mf, sdf = fit_ridge(X[tr], y[tr], lam=5.0)
            held_sum[te] += predict_batch(X[te], wf, mf, sdf)
    held = held_sum / repeats

    held_auc = round(compute_auc(held, y), 3)
    held_brier = round(float(np.mean((held - y) ** 2)), 3)
    base_rate = float(y.mean())
    base_brier = round(base_rate * (1.0 - base_rate), 3)

    # 500-draw bootstrap 90% CI on held-out AUC
    boot_aucs = []
    for _ in range(500):
        idxs = rng.integers(0, n, size=n)
        yb = y[idxs]
        if yb.sum() == 0 or yb.sum() == n:
            continue
        boot_aucs.append(compute_auc(held[idxs], yb))
    auc90 = [round(float(np.quantile(boot_aucs, 0.05)), 3), round(float(np.quantile(boot_aucs, 0.95)), 3)]

    cuts = [0.4, 0.6]
    bands = []
    for lo, hi in [(0.0, cuts[0]), (cuts[0], cuts[1]), (cuts[1], 1.01)]:
        mask = (held >= lo) & (held < hi)
        bands.append({"cases": int(mask.sum()), "good": int(y[mask].sum())})

    model_out = {
        "note": "Generated by scripts/calibrate_reference_model.py (Option A: Ridge fitted strictly on blind-coded cases; full corpus retained for domain/geo analog search). Do not edit by hand.",
        "version": 4,
        "calibrationBasis": "blind_curated_only",
        "fittedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z"),
        "cases": n,
        "fittedCases": n,
        "analogCorpusCases": n_all,
        "positives": positives,
        "heldOutAuc": held_auc,
        "heldOutAuc90": auc90,
        "heldOutBrier": held_brier,
        "baseRateBrier": base_brier,
        "features": FEATURES,
        "b": float(w_full[0]),
        "w": [float(v) for v in w_full[1:]],
        "mean": [float(v) for v in mean_full],
        "sd": [float(v) for v in sd_full],
        "cuts": cuts,
        "bands": bands,
    }
    MODEL_PATH.write_text(json.dumps(model_out, indent=2) + "\n", encoding="utf-8")

    # Diagnostics
    years = [int(str(c.get("launch", ""))[:4]) for c in clean_cases if str(c.get("launch", ""))[:4].isdigit()]
    buyers = collections.Counter(str((c.get("inputs") or {}).get("buyer", "consumer")).lower() for c in clean_cases)
    channels = collections.Counter(str((c.get("inputs") or {}).get("channel", "unsure")).lower() for c in clean_cases)
    domains = collections.Counter(str(c.get("domain") or "other") for c in clean_cases)

    print(f"=== Calibrated reference-model.json (version 4 — Blind-Coded Option A) ===")
    print(f"Blind-coded Ridge fit cases: {n} ({positives} positive / {n - positives} negative)")
    print(f"Full analog corpus cases: {n_all} | Vertex redirects stripped: {vertex_cleaned}")
    print(f"Held-Out 5-Fold CV AUC: {held_auc} (90% CI {auc90[0]}–{auc90[1]})")
    print(f"Held-Out Brier: {held_brier} vs Base Rate Brier: {base_brier}")
    print(f"Bands (<0.4 / 0.4-0.6 / >=0.6): {bands}")
    raw_weights = {f: round(float(w_full[1 + idx_f] / sd_full[idx_f]), 4) for idx_f, f in enumerate(FEATURES)}
    print(f"Raw log-odds (w/sd): {raw_weights}")
    print(f"Years (all {n_all}): {min(years)}–{max(years)} | 2019+: {sum(1 for yr in years if yr >= 2019)} ({sum(1 for yr in years if yr >= 2019)/n_all*100:.1f}%) | 2021+: {sum(1 for yr in years if yr >= 2021)}")
    print(f"Buyers (all): {dict(buyers)}")
    print(f"Channels (all): {dict(channels)}")
    print(f"Top 15 Domains (all): {domains.most_common(15)}")

    # Expanding-window OOT diagnostics on blind-coded fit cases
    print("Out-of-Time AUC (blind-coded):")
    for cut in (2015, 2017, 2019, 2021, 2023):
        tr = [i for i, c in enumerate(fit_cases) if str(c.get("launch", ""))[:4].isdigit() and int(str(c.get("launch", ""))[:4]) < cut]
        te = [i for i, c in enumerate(fit_cases) if str(c.get("launch", ""))[:4].isdigit() and int(str(c.get("launch", ""))[:4]) >= cut]
        if len(tr) >= 25 and len(te) >= 10:
            wt, mt, sdt = fit_ridge(X[tr], y[tr], lam=5.0)
            pt = predict_batch(X[te], wt, mt, sdt)
            print(f"  Train <{cut} (n={len(tr)}) -> Test >={cut} (n={len(te)}): AUC={compute_auc(pt, y[te]):.3f}")


if __name__ == "__main__":
    main()
