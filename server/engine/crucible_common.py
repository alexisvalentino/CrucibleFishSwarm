"""Shared deterministic helpers for CrucibleFishSwarm Python engine modules.

Single source of truth for:
- Word-boundary, domain-agnostic friction theme classification (T4 / T23)
- Written-persona Willingness-to-Pay (WTP) distribution aggregation (T13)
"""
from __future__ import annotations

import math
import re
from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP


def display_percent(rate: float) -> str:
    """Format the same binary percentage as JavaScript (rate * 100).toFixed(1)."""
    return str(Decimal.from_float(float(rate) * 100).quantize(Decimal('0.1'), rounding=ROUND_HALF_UP))

# Word-boundary regex patterns: domain-agnostic across SaaS, consumer apps, marketplaces, services, and B2B.
# Prevents substring collisions like "rate" in "strategy", "fee" in "feedback", or "app" in "appliance".
FRICTION_THEME_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "Payment & Billing Friction",
        re.compile(
            r"\b(?:cash|credit\s+card|debit\s+card|card\s+only|bank\s+transfer|wire\s+transfer|qr\s+pay|wallet|"
            r"e-?wallet|invoice|invoicing|receipt|billing|checkout|payment\s+method|payment\s+flow|payment|payout|"
            r"escrow|upfront\s+payment|autopay|refund|chargeback|currency|vat|tax\s+receipt)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Pricing & Value vs. Alternatives",
        re.compile(
            r"\b(?:price|pricing|pricier|overpriced|expensive|cost|costly|costs|budget|discount|markup|commission|"
            r"take[\s-]*rate|subscription\s+fee|service\s+fee|platform\s+fee|booking\s+fee|hidden\s+fees?|"
            r"fees?|pricing\s+tier|paid\s+tier|paywall|cheaper|cheap|roi|value\s+for\s+money|not\s+worth|"
            r"hourly\s+rate|flat\s+rate|nightly\s+rate|rate\s+card|free\s+alternative|free\s+tier)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Access, Compliance & Setup",
        re.compile(
            r"\b(?:permit|permits|clearance|gate[\s-]*pass|building\s+access|building\s+admin|security\s+desk|"
            r"hoa|condo\s+rules|compliance|soc\s*2|hipaa|gdpr|iso\s*27001|legal\s+review|procurement|"
            r"security\s+review|it\s+approval|sso|saml|data\s+residency|licensing|license|regulatory|audit\s+log|"
            r"admin\s+approval|id\s+verification|kyc)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Supply, Scheduling & Reliability",
        re.compile(
            r"\b(?:weekend|saturday|sunday|time\s+slot|slots|availability|unavailable|schedule|scheduling|"
            r"late\s+arrival|delayed|delay|delays|waitlist|wait\s+time|reschedul\w*|no[\s-]*show|cancel\w*|"
            r"capacity|inventory|out\s+of\s+stock|coverage|supply|provider\s+shortage|response\s+time|"
            r"turnaround|sla|downtime|outage|reliability|unreliable|lead\s+time|after[\s-]*hours)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Fulfillment, Delivery & Live Support",
        re.compile(
            r"\b(?:live\s+bookings?|(?<!direct\s)bookings?|dispatch(?:er|ers|ing|ed)?|hand[\s-]*offs?|"
            r"fulfill?ment|deliver(?:y|ies)|shipping|shipments?|pick[\s-]*ups?|drop[\s-]*offs?|"
            r"human\s+agents?|live\s+agents?|live\s+support|live\s+human|human\s+support|"
            r"customer\s+support|support\s+agents?|call[\s-]*backs?|hotlines?|"
            r"preview\s+mode|preview\s+only|not\s+live|no\s+live|delegat(?:ion|e|ing)|"
            r"order\s+tracking|post[\s-]*purchase|after[\s-]*sales|service\s+execution|"
            r"technicians?|provider\s+dispatch)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Onboarding, UX & Interface",
        re.compile(
            r"\b(?:onboard\w*|sign[\s-]*up|signup|registration|login\s+wall|interface|ui|ux|navigation|"
            r"mobile\s+app|web\s+app|dashboard|workflow|setup\s+time|learning\s+curve|confusing|confusion|"
            r"clunky|complex|vague|unclear|clarity|manual\s+entry|manual\s+steps|form\s+length|export|import|"
            r"integration|api\s+docs|documentation|chatbot|chat\s+flow|estimator|search\s+filter|notifications?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Trust, Safety & Switching Friction",
        re.compile(
            r"\b(?:trust|untrusted|vetting|vetted|background\s+check|credential\w*|verified|verification|"
            r"safety|insurance|insured|damage|guarantee|warranty|accountability|privacy|data\s+leak|"
            r"hallucinat\w*|accuracy|inaccurate|stranger|unfamiliar|incumbent|switching\s+cost|switching|"
            r"migration|migrate|familiar\s+tool|existing\s+tool|status\s+quo|lock[\s-]*in|vendor\s+risk|"
            r"quality\s+control|reputation|reviews?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Repeat Usage & Retention",
        re.compile(
            r"\b(?:repeat|retention|churn|loyalty|off[\s-]*platform|disintermediat\w*|bypass|side[\s-]*deal|"
            r"direct\s+booking|recurring|habit|frequency|infrequent|one[\s-]*off|bundle|perk|perks|"
            r"volume\s+discount|renewal|stickiness)\b",
            re.IGNORECASE,
        ),
    ),
]


def classify_friction_theme(text: str) -> str:
    raw = str(text or "").strip()
    if not raw:
        return "Other Operational Friction"
    for theme, pattern in FRICTION_THEME_PATTERNS:
        if pattern.search(raw):
            return theme
    return "Other Operational Friction"


def _quantile(sorted_vals: list[float], q: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return float(sorted_vals[0])
    pos = (len(sorted_vals) - 1) * q
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    if lo == hi:
        return float(sorted_vals[lo])
    return float(sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (pos - lo))


def compute_wtp_summary(personas: list[dict], proposed_monthly_usd: float | None = None) -> dict:
    """Aggregate stated Day-14 and Day-30 monthly WTP (USD) across written personas (provenance: WRITTEN)."""
    d14: list[float] = []
    d30: list[float] = []
    by_arch: dict[str, list[float]] = defaultdict(list)

    for p in personas:
        if not isinstance(p, dict):
            continue
        v14 = p.get("willingnessToPayMonthlyUsdDay14")
        v30 = p.get("willingnessToPayMonthlyUsdDay30")
        if isinstance(v14, (int, float)) and not isinstance(v14, bool) and math.isfinite(v14) and v14 >= 0:
            d14.append(float(v14))
        if isinstance(v30, (int, float)) and not isinstance(v30, bool) and math.isfinite(v30) and v30 >= 0:
            val30 = float(v30)
            d30.append(val30)
            arch = str(p.get("archetype") or "UNKNOWN")
            by_arch[arch].append(val30)

    d14_s = sorted(d14)
    d30_s = sorted(d30)
    n30 = len(d30_s)
    zero_cnt = sum(1 for v in d30_s if v <= 0.0)
    prop = (
        float(proposed_monthly_usd)
        if (
            isinstance(proposed_monthly_usd, (int, float))
            and not isinstance(proposed_monthly_usd, bool)
            and math.isfinite(proposed_monthly_usd)
            and proposed_monthly_usd > 0
        )
        else None
    )
    at_or_above = sum(1 for v in d30_s if prop is not None and v >= prop) if prop is not None else None

    arch_medians = {
        arch: round(_quantile(sorted(vals), 0.50), 2)
        for arch, vals in sorted(by_arch.items())
        if vals
    }

    return {
        "provenance": "WRITTEN",
        "count": n30,
        "day14P10": round(_quantile(d14_s, 0.10), 2) if d14_s else 0.0,
        "day14P50": round(_quantile(d14_s, 0.50), 2) if d14_s else 0.0,
        "day14P90": round(_quantile(d14_s, 0.90), 2) if d14_s else 0.0,
        "day30P10": round(_quantile(d30_s, 0.10), 2) if n30 else 0.0,
        "day30P50": round(_quantile(d30_s, 0.50), 2) if n30 else 0.0,
        "day30P90": round(_quantile(d30_s, 0.90), 2) if n30 else 0.0,
        "day30Mean": round(sum(d30_s) / n30, 2) if n30 else 0.0,
        "zeroWtpCount": zero_cnt,
        "zeroWtpShare": round(zero_cnt / n30, 4) if n30 else 0.0,
        "proposedMonthlyUsd": round(prop, 2) if prop is not None else None,
        "willingAtOrAbovePriceCount": at_or_above,
        "willingAtOrAbovePriceShare": round(at_or_above / n30, 4) if (at_or_above is not None and n30) else None,
        "byArchetypeMedianDay30": arch_medians,
        "caveat": "Stated synthetic persona WTP (WRITTEN provenance); use for relative segment price sensitivity, not empirical demand.",
    }
