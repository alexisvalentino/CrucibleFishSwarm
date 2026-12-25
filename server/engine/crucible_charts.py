"""Ada + Nico's Print-Ready Editorial 22-Chart CrucibleFish Suite (generate_charts.py).

Light editorial styling matching executive consulting reports:
- Clean white canvas, crisp grids, Navy/Teal/Amber/Crimson palette
- Larger print-legible typography (readable at 100% PDF zoom, zero collisions)
- Plain-English labels for non-technical readers (no raw log-odds / snake_case keys)
- Word-safe truncation (never chops words mid-letter) and thematic friction clustering
Reads strictly from sim_results.json, data_audit.json, and personas.json.
"""
from __future__ import annotations
import json
import re
from collections import Counter, defaultdict
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

RUN_DIR = Path(".")
CHARTS_DIR = RUN_DIR / "charts"
CHARTS_DIR.mkdir(parents=True, exist_ok=True)

# Executive Light-Editorial Palette
BG = "#ffffff"
PANEL = "#f8fafc"
GRID = "#e2e8f0"
SPINE = "#cbd5e1"
NAVY = "#0f253e"
TEXT = "#1e293b"
MUTED = "#64748b"
TEAL = "#1f6e78"
EMERALD = "#15803d"
BLUE = "#2563eb"
SKY = "#0284c7"
AMBER = "#c26a19"
CORAL = "#b91c1c"
VIOLET = "#6d28d9"
SLATE = "#475569"
ACTIVE_ACTS = {"ADOPT_AND_EVANGELIZE", "ADOPT_PASSIVELY", "CONVERT_TO_PAID"}

FRICTION_THEME_RULES: list[tuple[str, tuple[str, ...]]] = [
    ("Payment & Billing Friction", ("cash", "gcash", "maya", "card", "credit", "qr", "bank transfer", "receipt", "bir", "invoice", "payment", "atm", "checkout", "pay ")),
    ("Pricing & Value vs. Alternatives", ("price", "pricier", "cost", "expensive", "overpriced", "double", "goodwork", "discount", "budget", "fee", "markup", "tier", "cheap", "supplies", "equipment", "vacuum", "free", "sub-php", "rate")),
    ("Logistics, Access & Permits", ("gate-pass", "gate pass", "pmo", "admin", "permit", "work permit", "condo", "security", "building", "hoa", "lobby", "clearance", "id ", "ids", "turnaround")),
    ("Supply, Scheduling & Reliability", ("weekend", "saturday", "sunday", "slot", "availab", "schedule", "late", "delay", "waitlist", "reschedul", "agency", "agencies", "pool", "calendar", "capacity", "booking notice", "after-hours", "coverage", "arrival")),
    ("Onboarding, UX & Interface", ("web-based", "viber bot", "voice-note", "interface", "onboard", "sign-up", "signup", "app", "chat", "bot", "export", "log", "tracking", "manual", "faq", "estimator", "clarity", "vague", "scope", "overlap", "confusion", "proof")),
    ("Trust, Safety & Incumbent Habit", ("trust", "vet", "nbi", "police", "insur", "damage", "guarantee", "stranger", "unfamiliar", "suki", "incumbent", "switching", "familiar", "accountability", "credential", "verify", "badge", "supervisor", "broker", "kasambahay", "helper", "botch")),
    ("Repeat Lock-In & Retention Perks", ("repeat", "loyalty", "off-platform", "bypass", "side-deal", "swap viber", "over direct viber", "perk", "bundle", "volume", "recurring", "same crew", "favorite", "lock-in")),
]

RATE_LABELS = {
    "adopt": "Keep Using (Adopt)",
    "try": "Try After Hearing",
    "aware": "Discover / Hear About",
    "dropTrial": "Drop Out During Trial",
    "lapse": "Stop Using (Lapse)",
    "pay": "Convert to Paid",
    "churn": "Cancel Paid Plan",
    "winback": "Return After Stopping",
}

CONTRIB_LABELS = {
    "unitEconomics": "Unit Economics / Margin",
    "pain": "Urgency of Customer Pain",
    "competition=strong": "Strong Competitors",
    "free": "Free Pricing Model",
    "channel=paid": "Paid Ads Acquisition",
    "frequency": "Repeat Usage Frequency",
    "subsidy": "Needs Heavy Subsidy",
    "buyer=smb": "Small Business Buyer",
    "buyer=developer": "Developer Buyer",
    "channel=sales": "Direct Sales Channel",
    "buyer=enterprise": "Enterprise Buyer",
}


def short_label(s: str, max_len: int) -> str:
    txt = re.sub(r"\s+", " ", str(s or "").strip())
    if len(txt) <= max_len:
        return txt
    cut = txt[: max_len - 1].rsplit(" ", 1)[0].rstrip(" ,;:-(")
    if len(cut) < max_len // 2:
        cut = txt[: max_len - 1].rstrip(" ,;:-(")
    return f"{cut}…"


def pretty_arch(raw: str) -> str:
    return {
        "HAIR_ON_FIRE_POWER_USER": "High-Urgency Power User",
        "PRAGMATIC_URBAN_MAINSTREAM": "Pragmatic Mainstream",
        "SKEPTICAL_INCUMBENT_LOYALIST": "Skeptical Loyalist",
        "PRICE_SENSITIVE_FREE_RIDER": "Price-Sensitive Explorer",
        "B2B_SUPPLY_SIDE_PARTNER": "Supply / Trade Partner",
    }.get(str(raw), str(raw).replace("_", " ").title())


def classify_friction_theme(text: str) -> str:
    low = f" {(text or '').lower()} "
    for theme, kws in FRICTION_THEME_RULES:
        if any(k in low for k in kws):
            return theme
    return "Other Operational Friction"


def get_clustered_friction(audit: dict, personas: list) -> list[tuple[str, int]]:
    """Return thematic friction counts (uses audit.frictionThemes or clusters personas on the fly)."""
    ws = audit.get("writtenSummary") or {}
    themes = ws.get("frictionThemes") or []
    if themes:
        return [(str(t["theme"]), int(t["count"])) for t in themes[:6]]
    if personas:
        tc = Counter()
        for p in personas:
            raw = str(p.get("mostHatedFeature") or "").strip()
            if raw:
                tc[classify_friction_theme(raw)] += 1
        if tc:
            return tc.most_common(6)
    return [(str(x[0]), int(x[1])) for x in (ws.get("topFriction") or [])[:6]]


def style_ax(ax, title: str, subtitle: str = ""):
    ax.set_facecolor(PANEL)
    ax.grid(True, color=GRID, linestyle="--", linewidth=0.7, alpha=0.95)
    ax.set_axisbelow(True)
    for spine in ("top", "right"):
        ax.spines[spine].set_visible(False)
    for spine in ("bottom", "left"):
        ax.spines[spine].set_color(SPINE)
        ax.spines[spine].set_linewidth(0.8)
    ax.tick_params(colors=SLATE, labelsize=9.0)
    ax.set_title(title, color=NAVY, fontsize=11.6, fontweight="bold", loc="left", pad=18)
    if subtitle:
        ax.text(0.0, 1.02, subtitle, transform=ax.transAxes, color=MUTED, fontsize=8.6, va="bottom")


def save_fig(fig, name: str):
    fig.tight_layout(pad=1.35)
    fig.savefig(CHARTS_DIR / name, facecolor=BG, bbox_inches="tight", dpi=190)
    plt.close(fig)


def main() -> None:
    sim = json.loads((RUN_DIR / "sim_results.json").read_text(encoding="utf-8"))
    audit = json.loads((RUN_DIR / "data_audit.json").read_text(encoding="utf-8")) if (RUN_DIR / "data_audit.json").exists() else {}
    personas = json.loads((RUN_DIR / "personas.json").read_text(encoding="utf-8")) if (RUN_DIR / "personas.json").exists() else []
    brief = json.loads((RUN_DIR / "brief.json").read_text(encoding="utf-8")) if (RUN_DIR / "brief.json").exists() else {}
    ma = sim["modelA"]
    mb = sim["modelB"]
    mc = sim.get("modelC")
    mcarlo = sim.get("monteCarlo")

    days = [d["day"] for d in ma["daily"]]

    # 1. fan.png — 30-Day Active Share
    fig, ax = plt.subplots(figsize=(6.8, 3.8))
    fig.patch.set_facecolor(BG)
    p10 = [d["p10"] * 100 for d in ma["daily"]]
    p50 = [d["p50"] * 100 for d in ma["daily"]]
    p90 = [d["p90"] * 100 for d in ma["daily"]]
    ax.fill_between(days, p10, p90, color=TEAL, alpha=0.16, label="Typical range across 12 runs")
    ax.plot(days, p50, color=TEAL, linewidth=2.6, label="Median active users (%)")
    ar = ma["assumptionRange"]
    ax.errorbar(
        [days[-1]], [p50[-1]],
        yerr=[[max(0, p50[-1] - ar[0] * 100)], [max(0, ar[1] * 100 - p50[-1])]],
        fmt="o", color=AMBER, capsize=5, linewidth=2.0, markersize=6.0,
        label="If assumptions are ~1.5× off",
    )
    ax.annotate(
        f"Day 30: {p50[-1]:.1f}%",
        xy=(days[-1], p50[-1]),
        xytext=(max(18, days[-1] - 9), min(max(44, max(p90) * 1.24, ar[1] * 116) - 4, p50[-1] + 5.5)),
        fontsize=9.0, fontweight="bold", color=NAVY,
        arrowprops=dict(arrowstyle="->", color=SLATE, lw=0.9),
    )
    style_ax(ax, "30-Day Modeled Active Users", f"Day-14: {ma['day14P50']*100:.1f}%  |  Day-30: {ma['day30P50']*100:.1f}%  |  Range: {ar[0]*100:.1f}%–{ar[1]*100:.1f}%")
    ax.set_xlabel("Days Since Launch", color=SLATE, fontsize=9.0)
    ax.set_ylabel("Active Users (%)", color=SLATE, fontsize=9.0)
    ax.set_ylim(0, max(45, max(p90) * 1.32, ar[1] * 122))
    ax.legend(facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=8.4, loc="upper left")
    save_fig(fig, "fan.png")

    # 2. states_area.png — Daily 7-State Mix
    fig, ax = plt.subplots(figsize=(6.8, 3.8))
    fig.patch.set_facecolor(BG)
    order = ["paying", "using", "trying", "heard", "unaware", "stopped", "left"]
    colors_s = [EMERALD, TEAL, BLUE, "#6366f1", "#cbd5e1", AMBER, CORAL]
    series = [[d["counts"][s] / sim["rulesProfiles"] * 100 for d in ma["daily"]] for s in order]
    ax.stackplot(days, series, labels=[s.title() for s in order], colors=colors_s, alpha=0.88)
    style_ax(ax, "Daily Customer Lifecycle Mix", "Share of cohort in each stage over 30 days")
    ax.set_xlabel("Days Since Launch", color=SLATE, fontsize=9.0)
    ax.set_ylabel("Cohort Share (%)", color=SLATE, fontsize=9.0)
    ax.set_ylim(0, 100)
    ax.legend(facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=7.8, ncol=4, loc="upper right")
    save_fig(fig, "states_area.png")

    # 3. rate_tornado.png — One-at-a-Time Rate Tornado
    fig, ax = plt.subplots(figsize=(7.0, 3.9))
    fig.patch.set_facecolor(BG)
    torn = ma["rateTornado"][:8][::-1]
    base_d30 = ma["day30P50"] * 100
    y_pos = np.arange(len(torn))
    lo_d = [t["low"] * 100 - base_d30 for t in torn]
    hi_d = [t["high"] * 100 - base_d30 for t in torn]
    ax.barh(y_pos, lo_d, color=CORAL, height=0.56, label="Weaker assumption")
    ax.barh(y_pos, hi_d, color=TEAL, height=0.56, label="Stronger assumption")
    ax.axvline(0, color=NAVY, linewidth=0.9)
    ax.set_yticks(y_pos)
    ax.set_yticklabels([RATE_LABELS.get(t["rate"], t["rate"]) for t in torn])
    max_abs = max(4.0, max(abs(v) for v in lo_d + hi_d) * 1.25)
    ax.set_xlim(-max_abs, max_abs)
    style_ax(ax, "Which Assumption Shifts Day-30 Most", "Sensitivity when each conversion rate is ~1.5× stronger or weaker")
    ax.set_xlabel("Impact on Day-30 Active (percentage points)", color=SLATE, fontsize=8.8)
    ax.legend(facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=8.2, loc="lower right")
    save_fig(fig, "rate_tornado.png")

    # 4. lever_bars.png — Single-Change Lever Sweep (zero negative-label collisions!)
    fig, ax = plt.subplots(figsize=(7.2, 3.8))
    fig.patch.set_facecolor(BG)
    levers = ma["leverSweep"][::-1]
    labels = [short_label(lv["lever"], 28) for lv in levers]
    deltas = [lv["delta"] * 100 for lv in levers]
    ax.barh(labels, deltas, color=[TEAL if d >= 0 else CORAL for d in deltas], height=0.56)
    ax.axvline(0, color=NAVY, linewidth=1.0)
    min_d = min(deltas) if deltas else 0.0
    max_d = max(deltas) if deltas else 4.0
    span = max(6.0, max_d - min(0.0, min_d))
    lo_x = (min_d - span * 0.28) if min_d < -0.05 else -span * 0.04
    hi_x = max(4.0, max_d + span * 0.24)
    ax.set_xlim(lo_x, hi_x)
    pad = (hi_x - lo_x) * 0.02
    for idx, d in enumerate(deltas):
        ax.text(
            d + (pad if d >= 0 else -pad),
            idx,
            f"{d:+.1f} pts",
            color=NAVY,
            va="center",
            ha="left" if d >= 0 else "right",
            fontsize=8.8,
            fontweight="bold",
        )
    style_ax(ax, "What Moves Adoption Most (Single Changes)", "Modeled Day-30 lift when improving one factor at a time")
    ax.set_xlabel("Change in Day-30 Active (percentage points)", color=SLATE, fontsize=9.0)
    save_fig(fig, "lever_bars.png")

    # 5. driver_bars.png — Behavioral Driver Attribution
    fig, ax = plt.subplots(figsize=(7.0, 3.8))
    fig.patch.set_facecolor(BG)
    drvs = ma["drivers"][:8][::-1]
    d_lbl = [short_label(d["label"], 26) for d in drvs]
    d_val = [d["impact"] * 100 for d in drvs]
    ax.barh(d_lbl, d_val, color=[SKY if v >= 0 else AMBER for v in d_val], height=0.56)
    ax.axvline(0, color=NAVY, linewidth=1.0)
    min_v = min(d_val) if d_val else -3.0
    max_v = max(d_val) if d_val else 3.0
    span_d = max(6.0, max_v - min_v)
    lo_x = min(-3.0, min_v - span_d * 0.24)
    hi_x = max(3.0, max_v + span_d * 0.24)
    ax.set_xlim(lo_x, hi_x)
    pad = (hi_x - lo_x) * 0.02
    for idx, v in enumerate(d_val):
        ax.text(v + (pad if v >= 0 else -pad), idx, f"{v:+.1f} pts", color=NAVY, va="center", ha="left" if v >= 0 else "right", fontsize=8.6, fontweight="bold")
    style_ax(ax, "What Helps vs. Holds Back Adoption", "Estimated Day-30 impact of each behavioral driver")
    ax.set_xlabel("Impact on Day-30 Active (percentage points)", color=SLATE, fontsize=9.0)
    save_fig(fig, "driver_bars.png")

    # 6. segment_bars.png — 4 Rules Segments
    fig, ax = plt.subplots(figsize=(6.6, 3.8))
    fig.patch.set_facecolor(BG)
    segs = ma["segments"]
    s_lbl = [f"{s['segment']}\n({int(s['share']*100)}% of market)" for s in segs]
    s_val = [s["day30P50"] * 100 for s in segs]
    bars = ax.bar(s_lbl, s_val, color=[NAVY, TEAL, AMBER, VIOLET], width=0.52)
    ymax = max(42.0, max(s_val) * 1.28)
    ax.set_ylim(0, ymax)
    for b, v in zip(bars, s_val):
        ax.text(b.get_x() + b.get_width() / 2, v + ymax * 0.025, f"{v:.1f}%", color=NAVY, ha="center", fontsize=9.5, fontweight="bold")
    style_ax(ax, "Who Adopts Best (Day-30 Active by Segment)", "Target high-urgency segments first before broad rollout")
    ax.set_ylabel("Day-30 Active (%)", color=SLATE, fontsize=9.0)
    save_fig(fig, "segment_bars.png")

    # 7. surface_clicks.png — Top Surface Segments & Top 10 Clicks (ZERO pileups!)
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10.2, 4.3))
    fig.patch.set_facecolor(BG)
    s_reads = (mb.get("surfaceSegmentReads") or [])[:9]
    s_rates = [s["rate"] * 100 for s in s_reads][::-1]
    ax1.barh([short_label(s["title"], 28) for s in s_reads][::-1], s_rates, color=NAVY, height=0.58)
    max_sr = max(s_rates or [10])
    ax1.set_xlim(0, max(30, max_sr * 1.30))
    for i, r in enumerate(s_rates):
        ax1.text(r + max(0.8, max_sr * 0.025), i, f"{r:.1f}%", color=NAVY, va="center", fontsize=8.6, fontweight="bold")
    style_ax(ax1, "Page Sections Reached (%)", f"Scroll depth across {mb['profileSize']:,} simulated visits")
    ax1.set_xlabel("% of Visitors", color=SLATE, fontsize=9.0)

    all_clicks = sorted(mb.get("surfaceClicks") or [], key=lambda x: -float(x.get("rate", 0)))
    top_clicks = all_clicks[:10]
    c_rates = [c["rate"] * 100 for c in top_clicks][::-1]
    ax2.barh([short_label(c["label"], 28) for c in top_clicks][::-1], c_rates, color=TEAL, height=0.58)
    max_cr = max(c_rates or [10])
    ax2.set_xlim(0, max(12, max_cr * 1.35))
    for i, r in enumerate(c_rates):
        ax2.text(r + max(0.25, max_cr * 0.03), i, f"{r:.1f}%", color=NAVY, va="center", fontsize=8.6, fontweight="bold")
    style_ax(ax2, "Top 10 Most-Clicked Elements (%)", f"Showing top {len(top_clicks)} of {len(all_clicks)} tracked items")
    ax2.set_xlabel("% of Visitors", color=SLATE, fontsize=9.0)
    save_fig(fig, "surface_clicks.png")

    # 8. archetype_retention.png — Written Persona Retention by Archetype (WRITTEN)
    if personas:
        fig, ax = plt.subplots(figsize=(6.8, 3.8))
        fig.patch.set_facecolor(BG)
        buckets = defaultdict(list)
        for p in personas:
            buckets[p.get("archetype", "OTHER")].append(p)
        arch_names = list(buckets.keys())
        short_names = [
            f"{pretty_arch(a).replace(' ', chr(10), 1)}\n(n={len(buckets[a])})"
            if len(arch_names) >= 4 else f"{pretty_arch(a)}\n(n={len(buckets[a])})"
            for a in arch_names
        ]
        x = np.arange(len(arch_names))
        w = 0.25
        d1 = [sum(1 for p in buckets[a] if p.get("round1Day1Action") in ACTIVE_ACTS) / len(buckets[a]) * 100 for a in arch_names]
        d14 = [sum(1 for p in buckets[a] if p.get("round2Day14Action") in ACTIVE_ACTS) / len(buckets[a]) * 100 for a in arch_names]
        d30 = [sum(1 for p in buckets[a] if p.get("round3Day30Action") in ACTIVE_ACTS) / len(buckets[a]) * 100 for a in arch_names]
        ax.bar(x - w, d1, width=w, label="Day 1", color=SKY)
        ax.bar(x, d14, width=w, label="Day 14", color=VIOLET)
        ax.bar(x + w, d30, width=w, label="Day 30", color=TEAL)
        ax.set_xticks(x)
        ax.set_xticklabels(short_names, rotation=0, ha="center", fontsize=7.6 if len(arch_names) >= 4 else 8.4)
        style_ax(ax, "Written Customer Retention by Buyer Type", f"Based on {len(personas)} authored customer stories")
        ax.set_ylabel("Active Share (%)", color=SLATE, fontsize=9.0)
        ax.set_ylim(0, 110)
        ax.legend(facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=8.4)
        save_fig(fig, "archetype_retention.png")

    # 9. crowd_vs_rules.png — Written vs Rules Coherence Check
    ws = audit.get("writtenSummary") or {}
    if ws.get("total", 0) > 0:
        fig, ax = plt.subplots(figsize=(6.8, 3.8))
        fig.patch.set_facecolor(BG)
        pc = mb["primaryCounts"]
        ret_primary = (pc["returned"] / max(1, pc["population"])) * 100
        cats = ["Rules Simulation\n(Day-30 Active)", "Written Stories\n(Day-30 Active)", "Journey Funnel\n(Returned)"]
        vals = [ma["day30P50"] * 100, (ws.get("day30Rate") or 0) * 100, ret_primary]
        bars = ax.bar(cats, vals, color=[TEAL, VIOLET, NAVY], width=0.46)
        ax.axhspan(42, 49, color=AMBER, alpha=0.14, label="Typical AI story optimism band (42–49%)")
        ymax = max(58, max(vals) * 1.28)
        ax.set_ylim(0, ymax)
        for b, v in zip(bars, vals):
            ax.text(b.get_x() + b.get_width() / 2, v + ymax * 0.025, f"{v:.1f}%", color=NAVY, ha="center", fontsize=9.5, fontweight="bold")
        style_ax(ax, "Reality Check: Stories vs. Simulation", f"Gap: {ws.get('gapVsRulesPts', 0):+.1f} pts — read written stories for objections, not rates")
        ax.set_ylabel("Active / Returned (%)", color=SLATE, fontsize=9.0)
        ax.legend(facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=8.2, loc="upper right")
        save_fig(fig, "crowd_vs_rules.png")

    # 10. idea_weights.png — Curated Historical Feature Contributions (FITTED)
    n_hist = int((mc or {}).get("cases") or 158)
    if mc and mc.get("contributions"):
        fig, ax = plt.subplots(figsize=(7.0, 4.0))
        fig.patch.set_facecolor(BG)
        contribs = sorted(mc["contributions"], key=lambda c: c["contribution"])
        c_lbl = [CONTRIB_LABELS.get(c["feature"], c["feature"]) for c in contribs]
        c_val = [c["contribution"] for c in contribs]
        ax.barh(c_lbl, c_val, color=[EMERALD if v >= 0 else CORAL for v in c_val], height=0.58)
        ax.axvline(0, color=NAVY, linewidth=0.9)
        style_ax(ax, f"What Helped vs. Hurt in {n_hist:,} Past Launches", f"Historical rating: {mc['verdict']} ({mc['bandScaled']} of {mc['bandCases']} similar launches scaled)")
        ax.set_xlabel("Relative Impact on Historical Score (Negative = Headwind)", color=SLATE, fontsize=8.8)
        save_fig(fig, "idea_weights.png")

    # 11. analog_bars.png — Nearest Historical Launch Analogs (MEASURED)
    if mc and mc.get("analogs"):
        fig, ax = plt.subplots(figsize=(7.2, 3.8))
        fig.patch.set_facecolor(BG)
        an = mc["analogs"][::-1]
        a_lbl = [f"{short_label(a['name'], 28)} ({short_label(a['market'], 12)})" for a in an]
        a_sim = [a["similarity"] * 100 for a in an]
        a_col = [EMERALD if a["direction"] == "positive" else CORAL for a in an]
        ax.barh(a_lbl, a_sim, color=a_col, height=0.55)
        for idx, (s_v, item) in enumerate(zip(a_sim, an)):
            tag = "SCALED" if item["direction"] == "positive" else "FAILED"
            scope_tag = "Domain" if item.get("matchScope") == "domain_and_model" else "Model"
            ax.text(s_v + 1.8, idx, f"{s_v:.0f}% ({scope_tag}) · {tag}", color=NAVY, va="center", fontsize=8.2, fontweight="bold")
        dom_cnt = sum(1 for item in an if item.get("matchScope") == "domain_and_model")
        style_ax(ax, f"5 Most Similar Past Startups ({n_hist:,}-Case History)", f"{mc['analogPositiveCount']} of {len(an)} scaled · {dom_cnt}/{len(an)} same-domain matches")
        ax.set_xlabel("Hybrid Domain + Business-Model Match (%)", color=SLATE, fontsize=9.0)
        ax.set_xlim(0, 145)
        save_fig(fig, "analog_bars.png")

    # 12. mc_hist.png — 40-Draw Monte Carlo Seed Distribution (SIMULATED)
    if mcarlo and mcarlo.get("samples"):
        fig, ax = plt.subplots(figsize=(6.8, 3.8))
        fig.patch.set_facecolor(BG)
        samps = [s * 100 for s in mcarlo["samples"]]
        ax.hist(samps, bins=12, color=NAVY, edgecolor=BG, alpha=0.86)
        ax.axvline(mcarlo["p50"] * 100, color=TEAL, linewidth=2.2, linestyle="--", label=f"Median: {mcarlo['p50']*100:.1f}%")
        ax.axvline(15.0, color=AMBER, linewidth=1.7, linestyle=":", label=f"15% benchmark ({mcarlo['probAbove15']*100:.0f}% of runs above)")
        style_ax(ax, "40-Run Stability Distribution", f"Middle 80% of runs land between {mcarlo['p10']*100:.1f}% and {mcarlo['p90']*100:.1f}%")
        ax.set_xlabel("Day-30 Active Users (%)", color=SLATE, fontsize=9.0)
        ax.set_ylabel("Runs (of 40)", color=SLATE, fontsize=9.0)
        ax.legend(facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=8.2)
        save_fig(fig, "mc_hist.png")

    # 13. feature_usage_and_friction.png — Most-Used Features vs Clustered Friction Themes
    feat_usage = mb.get("featureUsage") or []
    clustered_fr = get_clustered_friction(audit, personas)
    if feat_usage or clustered_fr:
        fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10.2, 4.1))
        fig.patch.set_facecolor(BG)
        if feat_usage:
            top_f = feat_usage[:6][::-1]
            rates_f = [f["rate"] * 100 for f in top_f]
            max_rf = max(rates_f or [10])
            ax1.barh([short_label(f["name"], 28) for f in top_f], rates_f, color=TEAL, height=0.56)
            ax1.set_xlim(0, max(16, max_rf * 1.34))
            for idx, r in enumerate(rates_f):
                ax1.text(r + max(0.35, max_rf * 0.03), idx, f"{r:.1f}%", color=NAVY, va="center", fontsize=8.8, fontweight="bold")
            style_ax(ax1, "Most-Used Features (Simulated)", f"Share of {mb['profileSize']:,} modeled visitors")
            ax1.set_xlabel("Visitor Usage Share (%)", color=SLATE, fontsize=9.0)
        else:
            ax1.set_visible(False)

        if clustered_fr:
            w_tot = max(1, (audit.get("writtenSummary") or {}).get("total", len(personas) or 1))
            top_ll = clustered_fr[:6][::-1]
            pcts_ll = [(x[1] / w_tot) * 100 for x in top_ll]
            max_ll = max(pcts_ll or [10])
            ax2.barh([short_label(str(x[0]), 26) for x in top_ll], pcts_ll, color=CORAL, height=0.56)
            ax2.set_xlim(0, max(20, max_ll * 1.38))
            for idx, (x, pv) in enumerate(zip(top_ll, pcts_ll)):
                ax2.text(pv + max(0.5, max_ll * 0.03), idx, f"{pv:.0f}% ({x[1]})", color=NAVY, va="center", fontsize=8.8, fontweight="bold")
            style_ax(ax2, "Top Customer Friction Themes (Written)", f"Grouped across {w_tot} written customer profiles")
            ax2.set_xlabel("Share Mentioning Theme (%)", color=SLATE, fontsize=9.0)
        else:
            ax2.set_visible(False)

        save_fig(fig, "feature_usage_and_friction.png")

    # 14. ab_comparison.png — Paired CRN A/B Experiment
    ab = sim.get("abComparison")
    if ab and ab.get("dailyA") and ab.get("dailyB"):
        fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(9.8, 3.9))
        fig.patch.set_facecolor(BG)
        d_x = [p["day"] for p in ab["dailyA"]]
        ax1.plot(d_x, [p["p50"] * 100 for p in ab["dailyA"]], color=NAVY, linewidth=2.3, label=short_label(ab["variantALabel"], 26))
        ax1.plot(d_x, [p["p50"] * 100 for p in ab["dailyB"]], color=TEAL, linewidth=2.3, linestyle="--", label=short_label(ab["variantBLabel"], 26))
        style_ax(ax1, f"A/B Test: {short_label(ab['name'], 28)}", f"Variant B beat A in {ab['bWinsOutOf12']} of 12 paired runs")
        ax1.set_xlabel("Days Since Launch", color=SLATE, fontsize=9.0)
        ax1.set_ylabel("Active Users (%)", color=SLATE, fontsize=9.0)
        ax1.legend(facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=8.2)

        bars_x = ["Day 14", "Day 30"]
        x_pos = np.arange(2)
        w = 0.32
        ax2.bar(x_pos - w / 2, [ab["variantADay14P50"] * 100, ab["variantADay30P50"] * 100], width=w, color=NAVY, label="Variant A")
        ax2.bar(x_pos + w / 2, [ab["variantBDay14P50"] * 100, ab["variantBDay30P50"] * 100], width=w, color=TEAL, label="Variant B")
        ax2.set_xticks(x_pos)
        ax2.set_xticklabels(bars_x)
        style_ax(ax2, "Variant A vs. Variant B Lift", f"Day-30 difference: {ab['day30DeltaPts']:+.1f} percentage points")
        ax2.set_ylabel("Active Users (%)", color=SLATE, fontsize=9.0)
        ax2.legend(facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=8.2)
        save_fig(fig, "ab_comparison.png")

    # 15. net_flow.png — Daily New Active vs Stopped Net Flow
    nf = ma.get("dailyNetFlow") or []
    if nf:
        fig, ax = plt.subplots(figsize=(6.8, 3.8))
        fig.patch.set_facecolor(BG)
        d_nf = [r["day"] for r in nf]
        n_act = [r["newActive"] for r in nf]
        n_stp = [-r["newStopped"] for r in nf]
        ax.bar(d_nf, n_act, color=TEAL, alpha=0.85, label="New active / day")
        ax.bar(d_nf, n_stp, color=CORAL, alpha=0.82, label="Dropped off / day")
        ax.axhline(0, color=NAVY, linewidth=0.9)
        style_ax(ax, "Daily Additions vs. Drop-Offs", "When modeled customers start using vs. stop")
        ax.set_xlabel("Days Since Launch", color=SLATE, fontsize=9.0)
        ax.set_ylabel("Customers / Day", color=SLATE, fontsize=9.0)
        ax.legend(facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=8.4)
        save_fig(fig, "net_flow.png")

    # 16. state_funnel.png — Cumulative Lifecycle Funnel
    fr = ma.get("funnelReach") or {}
    if fr:
        fig, ax = plt.subplots(figsize=(6.8, 3.8))
        fig.patch.set_facecolor(BG)
        f_lbls = ["Ever Heard", "Ever Tried", "Ever Used", "Ever Paid"]
        f_vals = [fr.get("heard", 0) * 100, fr.get("trying", 0) * 100, fr.get("using", 0) * 100, fr.get("paying", 0) * 100]
        ax.barh(f_lbls[::-1], f_vals[::-1], color=[EMERALD, TEAL, BLUE, NAVY], height=0.55)
        max_fv = max(f_vals or [30])
        ax.set_xlim(0, max(35, max_fv * 1.24))
        for i, v in enumerate(f_vals[::-1]):
            ax.text(v + 1.4, i, f"{v:.1f}%", color=NAVY, va="center", fontsize=9.2, fontweight="bold")
        style_ax(ax, "30-Day Cumulative Reach Funnel", "Share of cohort that ever reached each stage")
        ax.set_xlabel("% of Cohort", color=SLATE, fontsize=9.0)
        save_fig(fig, "state_funnel.png")

    # 17. price_sweep.png — 7-Price Elasticity & Revenue-Per-1,000 Curve
    ps = sim.get("priceSweep") or []
    if len(ps) >= 2:
        fig, ax1 = plt.subplots(figsize=(8.4, 3.9))
        fig.patch.set_facecolor(BG)
        px_lbl = [r["label"] for r in ps]
        x_idx = np.arange(len(ps))
        act_y = [r["activeShare"] * 100 for r in ps]
        rev_y = [r["revenuePer1000"] for r in ps]
        l1 = ax1.plot(x_idx, act_y, marker="o", color=TEAL, linewidth=2.4, label="Day-30 Active (%)")
        ax1.set_xticks(x_idx)
        ax1.set_xticklabels(px_lbl, rotation=16, ha="right", fontsize=8.6)
        ax1.set_ylabel("Day-30 Active (%)", color=TEAL, fontsize=9.0)
        curr = (brief.get("coding") or {}).get("currency") or ""
        style_ax(ax1, "Price Sensitivity & Revenue Check", "How price changes active users vs. 30-day revenue per 1,000 buyers")
        ax2 = ax1.twinx()
        b2 = ax2.bar(x_idx, rev_y, alpha=0.22, color=NAVY, width=0.46, label=f"Revenue / 1,000 buyers ({curr})".strip())
        ax2.set_ylabel(f"30-Day Revenue / 1,000 ({curr})".strip(), color=NAVY, fontsize=9.0)
        ax2.spines["top"].set_visible(False)
        handles = l1 + [b2]
        for i, r in enumerate(ps):
            if r.get("isCurrent"):
                vl = ax1.axvline(i, color=AMBER, linestyle="--", linewidth=1.6, label="Current Price")
                handles.append(vl)
        labels_leg = [h.get_label() for h in handles]
        ax1.legend(handles, labels_leg, facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=8.2, loc="upper right")
        save_fig(fig, "price_sweep.png")

    # 18. dot_grid.png — Written Customer Dot Matrix
    if personas:
        fig, ax = plt.subplots(figsize=(6.8, 3.9))
        fig.patch.set_facecolor(BG)
        n_p = len(personas)
        cols_g = 10 if n_p >= 20 else 5
        rows_g = (n_p + cols_g - 1) // cols_g
        status_col = {
            "PAYING_CHAMPION": EMERALD,
            "FREE_ACTIVE_DATA_CONTRIBUTOR": TEAL,
            "CHURNED_PERMANENTLY": CORAL,
        }
        sorted_p = sorted(personas, key=lambda p: (p.get("finalLifecycleStatus", ""), p.get("archetype", "")))
        for idx_p, p in enumerate(sorted_p):
            r, c = divmod(idx_p, cols_g)
            col = status_col.get(p.get("finalLifecycleStatus", ""), SLATE)
            ax.scatter(c, rows_g - 1 - r, s=125 if n_p <= 100 else 55, color=col, edgecolors=BG, linewidth=0.6)
        n_pay = sum(1 for p in personas if p.get("finalLifecycleStatus") == "PAYING_CHAMPION")
        n_act = sum(1 for p in personas if p.get("finalLifecycleStatus") == "FREE_ACTIVE_DATA_CONTRIBUTOR")
        n_chu = sum(1 for p in personas if p.get("finalLifecycleStatus") == "CHURNED_PERMANENTLY")
        for lbl, col in [(f"Paying ({n_pay})", EMERALD), (f"Active ({n_act})", TEAL), (f"Dropped Off ({n_chu})", CORAL)]:
            ax.scatter([], [], s=85, color=col, label=lbl)
        ax.set_xlim(-0.8, cols_g - 0.2)
        ax.set_ylim(-0.8, rows_g - 0.2)
        ax.set_xticks([])
        ax.set_yticks([])
        for sp in ax.spines.values():
            sp.set_visible(False)
        ax.set_facecolor(PANEL)
        ax.set_title(f"{n_p} Written Customers — Day-30 Outcomes", color=NAVY, fontsize=11.6, fontweight="bold", loc="left", pad=14)
        ax.legend(facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=8.4, ncol=3, loc="lower center", bbox_to_anchor=(0.5, -0.15))
        save_fig(fig, "dot_grid.png")

    # 19. churn_heatmap.png — Archetype x Clustered Friction Theme Heatmap (FIXED contrast!)
    if personas:
        top_themes = [t for t, _ in get_clustered_friction(audit, personas)[:5]]
        archs = sorted(set(p.get("archetype", "OTHER") for p in personas))
        if top_themes and archs:
            mat = np.zeros((len(archs), len(top_themes)), dtype=float)
            for r_i, a in enumerate(archs):
                sub_p = [p for p in personas if p.get("archetype") == a]
                for c_i, th_name in enumerate(top_themes):
                    cnt = sum(1 for p in sub_p if classify_friction_theme(str(p.get("mostHatedFeature", ""))) == th_name)
                    mat[r_i, c_i] = (cnt / max(1, len(sub_p))) * 100.0
            fig, ax = plt.subplots(figsize=(7.6, 3.8))
            fig.patch.set_facecolor(BG)
            vmax = max(25.0, float(mat.max()))
            ax.imshow(mat, cmap="YlOrRd", aspect="auto", vmin=0, vmax=vmax)
            ax.set_xticks(np.arange(len(top_themes)))
            ax.set_xticklabels([short_label(t, 18) for t in top_themes], rotation=14, ha="right", fontsize=8.4)
            ax.set_yticks(np.arange(len(archs)))
            ax.set_yticklabels([pretty_arch(a) for a in archs], fontsize=8.6)
            for r_i in range(len(archs)):
                for c_i in range(len(top_themes)):
                    v = mat[r_i, c_i]
                    txt_col = BG if v >= vmax * 0.55 else NAVY
                    ax.text(c_i, r_i, f"{v:.0f}%", ha="center", va="center", color=txt_col, fontsize=8.8, fontweight="bold")
            ax.set_title("Top Friction Themes by Buyer Type (Written)", color=NAVY, fontsize=11.6, fontweight="bold", loc="left", pad=12)
            save_fig(fig, "churn_heatmap.png")

    # 20-22. Full Historical Statistical Validation Charts (kept generated for artifacts & verify.ts)
    vs = sim.get("validationSuite")
    if vs:
        # 20. roc_and_reliability.png
        fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(9.6, 3.9))
        fig.patch.set_facecolor(BG)
        roc_pts = vs.get("roc") or []
        if roc_pts:
            ax1.plot([p[0] for p in roc_pts], [p[1] for p in roc_pts], color=NAVY, linewidth=2.2, label=f"5-fold CV (AUC {vs.get('cvAuc', 0.67)})")
            ax1.plot([0, 1], [0, 1], color=MUTED, linestyle="--", linewidth=1.1, label="50/50 Coin Flip")
            ax1.fill_between([p[0] for p in roc_pts], [p[1] for p in roc_pts], [p[0] for p in roc_pts], color=TEAL, alpha=0.14)
        style_ax(ax1, f"{n_hist:,}-Case ROC Curve (Technical)", "Better than coin flip on unseen launches")
        ax1.set_xlabel("False Positive Rate", color=SLATE, fontsize=8.6)
        ax1.set_ylabel("True Positive Rate", color=SLATE, fontsize=8.6)
        ax1.legend(facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=8.2, loc="lower right")

        rel = [r for r in (vs.get("reliability") or []) if r["meanPredicted"] is not None]
        if rel:
            ax2.plot([0, 100], [0, 100], color=MUTED, linestyle="--", linewidth=1.1, label="Perfect calibration")
            ax2.plot([r["meanPredicted"] * 100 for r in rel], [r["shareGood"] * 100 for r in rel], marker="o", color=TEAL, linewidth=2.2, label="Observed scaling share")
        style_ax(ax2, "Calibration Curve (Technical)", "Model score vs. actual scaling share")
        ax2.set_xlabel("Model Score (%)", color=SLATE, fontsize=8.6)
        ax2.set_ylabel("Actual % That Scaled", color=SLATE, fontsize=8.6)
        ax2.set_xlim(0, 100)
        ax2.set_ylim(0, 100)
        ax2.legend(facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=8.2, loc="upper left")
        save_fig(fig, "roc_and_reliability.png")

        # 21. case_map.png — 2D PCA Landscape of Curated Real Launches
        pm = vs.get("pcaMap") or {}
        pts = pm.get("points") or []
        if pts:
            fig, ax = plt.subplots(figsize=(7.0, 3.9))
            fig.patch.set_facecolor(BG)
            pos_x = [p["x"] for p in pts if p["direction"] == "positive"]
            pos_y = [p["y"] for p in pts if p["direction"] == "positive"]
            neg_x = [p["x"] for p in pts if p["direction"] != "positive"]
            neg_y = [p["y"] for p in pts if p["direction"] != "positive"]
            ax.scatter(pos_x, pos_y, s=38, color=EMERALD, alpha=0.65, label=f"Scaled ({len(pos_x)})")
            ax.scatter(neg_x, neg_y, s=38, color=CORAL, alpha=0.65, marker="x", label=f"Failed ({len(neg_x)})")
            tx, ty = pm.get("thisIdea", [0, 0])
            ax.scatter([tx], [ty], s=230, color=BLUE, edgecolors=NAVY, linewidth=1.4, marker="*", zorder=6, label="THIS IDEA")
            var_s = pm.get("varianceShare", [0.2, 0.15])
            style_ax(ax, f"Where This Idea Sits Among {n_hist:,} Launches", f"2D similarity map ({(var_s[0]+var_s[1])*100:.0f}% structural variance)")
            ax.set_xlabel(f"Pattern Axis 1 ({var_s[0]*100:.0f}%)", color=SLATE, fontsize=8.6)
            ax.set_ylabel(f"Pattern Axis 2 ({var_s[1]*100:.0f}%)", color=SLATE, fontsize=8.6)
            ax.legend(facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=8.2)
            save_fig(fig, "case_map.png")

        # 22. oot_and_domain_auc.png — Out-of-Time Backtest & Domain AUC
        oot = vs.get("outOfTime") or []
        doms = [d for d in (vs.get("byDomain") or []) if d.get("auc") is not None][:6]
        if oot or doms:
            fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(9.6, 3.9))
            fig.patch.set_facecolor(BG)
            if oot:
                olbl = [f"<{o['trainBefore']}\n(n={o['test']})" for o in oot]
                oval = [o["auc"] or 0.5 for o in oot]
                bars1 = ax1.bar(olbl, oval, color=NAVY, width=0.52)
                ax1.axhline(0.5, color=CORAL, linestyle="--", linewidth=1.2, label="Coin flip (0.50)")
                ax1.set_ylim(0, 1.0)
                ax1.tick_params(axis="x", labelsize=8.0)
                for b, v in zip(bars1, oval):
                    ax1.text(b.get_x() + b.get_width() / 2, v + 0.03, f"{v:.2f}", color=NAVY, ha="center", fontsize=8.4, fontweight="bold")
                style_ax(ax1, "Out-of-Time Backtest (Technical)", "Train before year, test on later launches")
                ax1.set_ylabel("Held-Out Accuracy (AUC)", color=SLATE, fontsize=8.6)
                ax1.legend(facecolor=BG, edgecolor=GRID, labelcolor=TEXT, fontsize=8.2)
            if doms:
                dlbl = [f"{d['domain']} (n={d['n']})" for d in doms][::-1]
                dval = [d["auc"] for d in doms][::-1]
                ax2.barh(dlbl, dval, color=[TEAL if v >= 0.6 else AMBER for v in dval], height=0.55)
                ax2.axvline(0.5, color=CORAL, linestyle="--", linewidth=1.2)
                ax2.set_xlim(0, 1.10)
                for idx_d, v in enumerate(dval):
                    ax2.text(v + 0.02, idx_d, f"{v:.2f}", color=NAVY, va="center", fontsize=8.6, fontweight="bold")
                style_ax(ax2, "Accuracy by Business Domain (Technical)", f"Where the {n_hist:,}-case check is strong vs. weak")
                ax2.set_xlabel("Held-Out Accuracy (AUC)", color=SLATE, fontsize=8.6)
            save_fig(fig, "oot_and_domain_auc.png")

    print(f"generate_charts.py OK | rendered {len(list(CHARTS_DIR.glob('*.png')))} editorial light-theme charts")


if __name__ == "__main__":
    main()
