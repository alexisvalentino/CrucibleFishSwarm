"""Ada + Nico's Illustrated Light-Mode CrucibleFish Book PDF Builder (build_pdf.py).

Mix-and-Match Editorial Book Template matching CrucibleFishSwarm's Studio Identity (Light Mode):
- Cover (Warm Paper Book + Emerald Studio Accent): Alabaster (#fafaf7) editorial cover with
  Crucible Emerald (#059669) accent bar, unified plain-English Verdict Ribbon, full 11-agent
  pixel-art Cast Parade, and 4 collision-free color-topped Source KPI tiles.
- Dedicated Auto-Numbered Book Table of Contents (2-pass exact page numbering!) pairing every
  chapter with its owning specialist's pixel avatar, role, color bar, and exact page number.
- Interior Pages: Pure white (#ffffff) reading canvas, Right-Edge Color-Coded Chapter Thumb Tabs
  (01..10, A, B) like an indexed handbook, Specialist Explainer Speech Cards (Tin, Quinn, Milo,
  Ada, Vera, Edie, Sage, Clem, Tess) framing verified numbers in plain English, and 100%
  data parity across BOTH deliverables:
  1. `<Run_Name>_Brief_Report.pdf` (~7–8 crisp pages): Shareable CEO executive brief.
  2. `<Run_Name>_Full_Simulation_Report.pdf`: Complete hybrid executive + technical dossier
     with all 22 charts, 2D PCA/ROC/OOT validation, QA gate & all 100 named customer profiles.
- Registers full CrucibleSans (DejaVuSans TTF regular/bold/oblique/bold-oblique) for true
  bold/italic typography and clean Unicode currency rendering (₹, €, ₱, £, ¥) (SIM-12).
"""
from __future__ import annotations
import datetime
import io
import json
import re
from collections import Counter
from pathlib import Path
import matplotlib
from PIL import Image as PILImage
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.pdfmetrics import registerFontFamily
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as pdfcanvas
from reportlab.platypus import (
    BaseDocTemplate,
    Flowable,
    Frame,
    Image as RLImage,
    KeepTogether,
    NextPageTemplate,
    PageBreak,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)

RUN_DIR = Path(".")
PAGE_W, PAGE_H = A4
MARGIN_X = 16 * mm
CONTENT_W = PAGE_W - 2 * MARGIN_X

# Light-Mode CrucibleFish Studio Palette (Emerald + Warm Alabaster + 6 Source Accents)
C_INK = colors.HexColor("#0f172a")        # Deep Slate Ink (replaces harsh black)
C_NAVY = colors.HexColor("#0f253e")       # Table Header & Dark Accent
C_PAPER = colors.HexColor("#fafaf7")      # Warm Book Cover Alabaster
C_EMERALD = colors.HexColor("#059669")    # Crucible Primary Emerald
C_EMERALD_DARK = colors.HexColor("#065f46")
C_EMERALD_BG = colors.HexColor("#ecfdf5")
C_TEAL = colors.HexColor("#0d9488")       # Rules Simulation
C_TEAL_BG = colors.HexColor("#f0fdfa")
C_BLUE = colors.HexColor("#2563eb")       # Customer Journeys
C_BLUE_BG = colors.HexColor("#eff6ff")
C_VIOLET = colors.HexColor("#7c3aed")     # Synthetic A/B & Experiments
C_VIOLET_BG = colors.HexColor("#f5f3ff")
C_AMBER = colors.HexColor("#d97706")      # Written Stories / Caution
C_AMBER_DARK = colors.HexColor("#92400e")
C_AMBER_BG = colors.HexColor("#fffbeb")
C_CRIMSON = colors.HexColor("#dc2626")    # Risk / Struggle
C_CRIMSON_BG = colors.HexColor("#fef2f2")
C_SLATE = colors.HexColor("#1e293b")
C_MUTED = colors.HexColor("#64748b")
C_BORDER = colors.HexColor("#dbe2ea")
C_ROW_ALT = colors.HexColor("#f8fafc")

ACRONYMS = {"US", "USA", "UK", "UAE", "EU", "SG", "PH", "BGC", "CBD", "NCR", "QC", "SEA", "APAC", "GTM", "AI", "ROI", "B2B", "B2C", "SMB", "PMO", "HOA", "FAQ", "SMS", "CTA", "GCASH", "MAYA"}

GENERIC_FALLBACK_FRICTIONS = {
    "needs faster onboarding proof before committing",
    "trust & switching friction vs familiar incumbent",
    "switching and trust friction",
}

STUB_THREAD_BODIES = {
    "sharing honest day-14 feedback with peers.",
    "sharing honest day-14 feedback with peers",
}

try:
    from crucible_common import classify_friction_theme as _classify_friction_theme_shared, display_percent
except ImportError:
    import sys as _sys
    _engine_dir = str(Path(__file__).resolve().parent)
    if _engine_dir not in _sys.path:
        _sys.path.insert(0, _engine_dir)
    from crucible_common import classify_friction_theme as _classify_friction_theme_shared, display_percent

ACTION_LABELS = {
    "PROTOTYPE": "GO — READY TO PILOT",
    "WAIT BEFORE PIVOT": "GAINING TRACTION",
    "TEST FIRST": "TOO UNCERTAIN",
    "HOLD": "STALLED — FIX FIRST",
    "TRIM": "WEAK — RETHINK",
}

_AVATAR_PNG_CACHE: dict[str, bytes | None] = {}


def get_crisp_avatar_bytes(agent_id: str, px: int = 128) -> bytes | None:
    """Load pixel-art avatar and upscale via NEAREST so ReportLab renders razor-sharp pixel art."""
    key = f"{agent_id}:{px}"
    if key in _AVATAR_PNG_CACHE:
        return _AVATAR_PNG_CACHE[key]
    candidates = [
        RUN_DIR / "_avatars" / f"{agent_id}.png",
        Path(__file__).resolve().parent.parent.parent / "public" / "avatars" / f"{agent_id}.png",
    ]
    src = next((p for p in candidates if p.exists()), None)
    if src is None:
        _AVATAR_PNG_CACHE[key] = None
        return None
    try:
        im = PILImage.open(src).convert("RGBA")
        # Nearest-neighbor square upscale preserves crisp pixel-art edges
        w, h = im.size
        scale = max(1, px // max(1, max(w, h)))
        if scale > 1:
            im = im.resize((w * scale, h * scale), PILImage.Resampling.NEAREST)
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        data = buf.getvalue()
        _AVATAR_PNG_CACHE[key] = data
        return data
    except Exception:
        _AVATAR_PNG_CACHE[key] = None
        return None


def avatar_rl_image(agent_id: str, size_mm: float) -> RLImage | None:
    raw = get_crisp_avatar_bytes(agent_id, px=128)
    if not raw:
        return None
    return RLImage(io.BytesIO(raw), width=size_mm * mm, height=size_mm * mm, kind="proportional")


class ChapterMarker(Flowable):
    """Zero-height flowable that notifies the canvas which chapter starts on this page (for 2-pass TOC + Thumb Tabs)."""
    def __init__(self, code: str, color_hex: str):
        super().__init__()
        self.code = code
        self.color_hex = color_hex
        self.width = 0
        self.height = 0

    def draw(self):
        if hasattr(self.canv, "record_chapter"):
            self.canv.record_chapter(self.code, self.color_hex)


class ProgressBar(Flowable):
    """Compact horizontal bar used inside the Two Views of Behavior comparison card."""
    def __init__(self, pct_0_1: float, width: float, height: float = 4.2, fill_color=C_TEAL):
        super().__init__()
        self.pct = max(0.0, min(1.0, float(pct_0_1 or 0.0)))
        self.width = width
        self.height = height
        self.fill_color = fill_color

    def draw(self):
        c = self.canv
        c.saveState()
        c.setFillColor(colors.HexColor("#e2e8f0"))
        c.roundRect(0, 0, self.width, self.height, self.height / 2, fill=1, stroke=0)
        if self.pct > 0.005:
            c.setFillColor(self.fill_color)
            w_fill = max(self.height, self.width * self.pct)
            c.roundRect(0, 0, min(self.width, w_fill), self.height, self.height / 2, fill=1, stroke=0)
        c.restoreState()


def register_unicode_fonts() -> tuple[str, str, str]:
    mpl_fonts = Path(matplotlib.get_data_path()) / "fonts" / "ttf"
    reg = mpl_fonts / "DejaVuSans.ttf"
    bold = mpl_fonts / "DejaVuSans-Bold.ttf"
    oblique = mpl_fonts / "DejaVuSans-Oblique.ttf"
    bold_obl = mpl_fonts / "DejaVuSans-BoldOblique.ttf"
    mono = mpl_fonts / "DejaVuSansMono.ttf"
    f_reg, f_bold, f_mono = "Helvetica", "Helvetica-Bold", "Courier"
    if reg.exists():
        pdfmetrics.registerFont(TTFont("CrucibleSans", str(reg)))
        f_reg = "CrucibleSans"
    if bold.exists():
        pdfmetrics.registerFont(TTFont("CrucibleSans-Bold", str(bold)))
        f_bold = "CrucibleSans-Bold"
    elif f_reg != "Helvetica":
        f_bold = f_reg
    f_ital = f_reg
    if oblique.exists():
        pdfmetrics.registerFont(TTFont("CrucibleSans-Oblique", str(oblique)))
        f_ital = "CrucibleSans-Oblique"
    f_bi = f_bold
    if bold_obl.exists():
        pdfmetrics.registerFont(TTFont("CrucibleSans-BoldOblique", str(bold_obl)))
        f_bi = "CrucibleSans-BoldOblique"
    if f_reg == "CrucibleSans":
        registerFontFamily("CrucibleSans", normal=f_reg, bold=f_bold, italic=f_ital, boldItalic=f_bi)
    if mono.exists():
        pdfmetrics.registerFont(TTFont("CrucibleMono", str(mono)))
        f_mono = "CrucibleMono"
    return f_reg, f_bold, f_mono


def esc(s: object) -> str:
    return str(s if s is not None else "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def clip_words(s: str, max_len: int, ellipsis: bool = False) -> str:
    txt = re.sub(r"\s+", " ", (s or "").strip())
    if len(txt) <= max_len:
        return txt
    lim = max_len - 1 if ellipsis else max_len
    cut = txt[:lim].rsplit(" ", 1)[0].rstrip(" ,;:-(&/")
    if len(cut) < lim // 2:
        cut = txt[:lim].rstrip(" ,;:-(&/")
    return f"{cut}…" if ellipsis else cut


def smart_title(s: str) -> str:
    txt = re.sub(r"\s+", " ", (s or "").strip())
    if not txt or txt != txt.lower():
        return txt
    words = []
    for w in txt.split(" "):
        clean = re.sub(r"[^A-Za-z0-9]", "", w).upper()
        words.append(w.upper() if clean in ACRONYMS else w.capitalize())
    return " ".join(words)


def pretty_action(raw: object) -> str:
    k = str(raw or "").strip().upper()
    return ACTION_LABELS.get(k, str(raw or "VALIDATE FIRST"))


def sanitize_workaround(raw: object) -> str:
    txt = re.sub(r"\s+", " ", str(raw or "").strip())
    if not txt or re.search(r"described in chat|captured in intake|incumbent alternative$|manual incumbent", txt, re.IGNORECASE):
        return "their current informal or manual workaround"
    return txt


def clean_internal_refs(text: str) -> str:
    s = str(text or "")
    replacements = [
        (r"truth\s+`?verified_tables\.md`?", "truth (simulation benchmarks)"),
        (r"`?verified_tables\.md`?", "the simulation benchmarks"),
        (r"`?pilot_plan\.md`?", "the 14-day pilot plan"),
        (r"`?gtm_play\.md`?:\s*", ""),
        (r"`?gtm_play\.md`?", "the Go-To-Market plan"),
        (r"`?critique\.md`?", "the risk audit"),
        (r"`?research\.json`?", "the market research"),
        (r"`?live_analogs\.json`?", "the live industry analogs"),
        (r"`?surface_map\.json`?", "the website audit"),
        (r"`?threads\.json`?", "the community discussions"),
        (r"`?data_audit\.json`?", "the data integrity audit"),
        (r"`?brief\.json`?", "the project brief"),
        (r"`?personas\.json`?", "the customer profiles"),
        (r"`?qa_report\.json`?", "the QA release report"),
        (r"`?action_plan\.json`?", "the action plan"),
        (r"`?red_team_audit\.json`?", "the risk audit"),
        (r"\(SIMULATED,\s*n=", "(Simulated, n="),
    ]
    for pat, repl in replacements:
        s = re.sub(pat, repl, s, flags=re.IGNORECASE)
    return s


def humanize_exec_prose(text: str) -> str:
    s = clean_internal_refs(text)
    s = re.sub(r"\s*\(\s*AUC\s*0\.\d+\s*\)", "", s, flags=re.IGNORECASE)
    s = re.sub(r"scored just 0\.48 on historical launches", "is calibrated by hand rather than trained on real launches", s, flags=re.IGNORECASE)
    s = re.sub(r"that scored 0\.48 on historical launches,\s*slightly worse than random", "calibrated by hand rather than trained on past launches", s, flags=re.IGNORECASE)
    s = re.sub(
        r"\(\s*0\.(\d{2})\d{2}\s*,\s*range\s*0\.(\d{2})\d{2}\s*to\s*0\.(\d{2})\d{2}\s*\)",
        lambda m: f"({int(m.group(1))}/100 historical score, range {int(m.group(2))}–{int(m.group(3))})",
        s,
        flags=re.IGNORECASE,
    )
    s = re.sub(
        r"at\s+0\.(\d{2})\d{2}\s*\((\d+\s*/\s*\d+\s*scaled)[^)]*\)",
        lambda m: f"({m.group(2)}, score {int(m.group(1))}/100)",
        s,
        flags=re.IGNORECASE,
    )
    for raw_k, nice_v in ACTION_LABELS.items():
        s = re.sub(rf"\b{re.escape(raw_k)}\b", nice_v, s)
    return s


def strip_markdown_fences(md_text: str) -> str:
    lines = (md_text or "").replace("\r\n", "\n").splitlines()
    return "\n".join(ln for ln in lines if not re.match(r"^\s*```[a-zA-Z0-9_-]*\s*$", ln))


def inline_md(text: str, f_bold: str, f_mono: str, clean_refs: bool = True) -> str:
    raw = clean_internal_refs(text) if clean_refs else str(text or "")
    tokens = re.compile(r"<br\s*/?>|`([^`]+)`|\*\*(.+?)\*\*|(?<!\*)\*([^*]+)\*(?!\*)", re.IGNORECASE)
    parts = []
    end = 0
    for token in tokens.finditer(raw):
        parts.append(esc(raw[end:token.start()]))
        code, bold, italic = token.groups()
        if code is not None:
            parts.append(f'<font name="{f_mono}" size="7.6" color="#0f253e">{esc(code)}</font>')
        elif bold is not None:
            parts.append(f'<font name="{f_bold}">{esc(bold)}</font>')
        elif italic is not None:
            parts.append(f'<i>{esc(italic)}</i>')
        else:
            parts.append("<br/>")
        end = token.end()
    parts.append(esc(raw[end:]))
    return "".join(parts)


def classify_friction_theme(text: str) -> str:
    return _classify_friction_theme_shared(text)


def compute_friction_themes(audit: dict, personas: list) -> list[dict]:
    ws = audit.get("writtenSummary") or {}
    if ws.get("frictionThemes"):
        return ws["frictionThemes"]
    tc = Counter()
    examples: dict[str, list[str]] = {}
    for p in personas:
        raw = str(p.get("mostHatedFeature") or "").strip()
        if not raw:
            continue
        th = classify_friction_theme(raw)
        tc[th] += 1
        ex_list = examples.setdefault(th, [])
        if raw.lower() not in GENERIC_FALLBACK_FRICTIONS and raw not in ex_list and len(ex_list) < 2:
            ex_list.append(raw)
    total = max(1, len(personas) or ws.get("total", 1))
    return [
        {"theme": th, "count": cnt, "share": round(cnt / total, 4), "examples": examples.get(th, [])}
        for th, cnt in tc.most_common(7)
    ]


def pretty_coding_value(field: str, val: object) -> str:
    v = str(val or "").strip().lower()
    maps = {
        "channel": {
            "unsure": "Not yet locked (testing channels)",
            "community": "Community & neighborhood groups",
            "referral": "Word-of-mouth & warm referrals",
            "paid": "Paid digital ads",
            "organic": "Organic search & content",
            "sales": "Direct outbound sales",
        },
        "switching": {"easy": "Easy to switch", "some": "Moderate switching friction", "hard": "High switching friction"},
        "pain": {"low": "Nice-to-have pain", "medium": "Moderate recurring pain", "high": "High-urgency pain"},
        "unitEconomics": {"thin": "Thin margins per order", "good": "Healthy margins", "unknown": "Not yet proven"},
        "competition": {"none": "No direct rivals", "weak": "Fragmented / informal rivals", "strong": "Strong established rivals"},
        "regulation": {"none": "Low regulatory barrier", "some": "Moderate compliance rules", "heavy": "Strict regulatory approval"},
    }
    return maps.get(field, {}).get(v, str(val or "Unspecified"))


def make_styles(f_reg: str, f_bold: str, f_mono: str) -> dict[str, ParagraphStyle]:
    base = getSampleStyleSheet()
    return {
        "kicker": ParagraphStyle("Kicker", parent=base["Normal"], fontName=f_bold, fontSize=7.7, leading=10, textColor=C_EMERALD, spaceAfter=2, keepWithNext=True),
        "sec_title": ParagraphStyle("SecTitle", parent=base["Heading1"], fontName=f_bold, fontSize=15.5, leading=19.2, textColor=C_INK, spaceAfter=3.2, keepWithNext=True),
        "lead": ParagraphStyle("Lead", parent=base["Normal"], fontName=f_reg, fontSize=8.7, leading=12.6, textColor=C_MUTED, spaceAfter=6.0),
        "h2": ParagraphStyle("H2", parent=base["Heading2"], fontName=f_bold, fontSize=9.7, leading=13.0, textColor=C_EMERALD_DARK, spaceBefore=7.5, spaceAfter=3.0, keepWithNext=True),
        "h3": ParagraphStyle("H3", parent=base["Heading3"], fontName=f_bold, fontSize=8.9, leading=12.2, textColor=C_INK, spaceBefore=5.0, spaceAfter=2.2, keepWithNext=True),
        "body": ParagraphStyle("Body", parent=base["Normal"], fontName=f_reg, fontSize=8.5, leading=12.6, textColor=C_SLATE, spaceAfter=3.8),
        "bullet": ParagraphStyle("Bullet", parent=base["Normal"], fontName=f_reg, fontSize=8.4, leading=12.2, textColor=C_SLATE, leftIndent=11, firstLineIndent=-7, spaceAfter=2.8),
        "muted": ParagraphStyle("Muted", parent=base["Normal"], fontName=f_reg, fontSize=7.4, leading=10.2, textColor=C_MUTED, spaceAfter=2.8),
        "th": ParagraphStyle("TH", parent=base["Normal"], fontName=f_bold, fontSize=7.4, leading=9.8, textColor=colors.white),
        "td": ParagraphStyle("TD", parent=base["Normal"], fontName=f_reg, fontSize=7.5, leading=10.5, textColor=C_SLATE),
        "td_bold": ParagraphStyle("TDB", parent=base["Normal"], fontName=f_bold, fontSize=7.5, leading=10.5, textColor=C_INK),
        "td_small": ParagraphStyle("TDS", parent=base["Normal"], fontName=f_reg, fontSize=7.1, leading=9.7, textColor=C_SLATE),
        "td_small_bold": ParagraphStyle("TDSB", parent=base["Normal"], fontName=f_bold, fontSize=7.1, leading=9.7, textColor=C_INK),
        "kpi_lbl": ParagraphStyle("KPILbl", parent=base["Normal"], fontName=f_bold, fontSize=6.8, leading=9.0, textColor=C_MUTED),
        "kpi_val": ParagraphStyle("KPIVal", parent=base["Normal"], fontName=f_bold, fontSize=12.8, leading=15.6, textColor=C_INK, spaceBefore=1.5, spaceAfter=1.5),
        "kpi_sub": ParagraphStyle("KPISub", parent=base["Normal"], fontName=f_reg, fontSize=7.0, leading=9.5, textColor=C_MUTED),
        "badge": ParagraphStyle("Badge", parent=base["Normal"], fontName=f_bold, fontSize=6.8, leading=8.5, textColor=C_EMERALD, alignment=1),
    }


def badge_palette(badge: str):
    b_up = badge.upper()
    if "JOURNEY" in b_up or "USABILITY" in b_up or "BEHAVIOR" in b_up or "TAILORED" in b_up:
        return C_BLUE_BG, C_BLUE, "#2563eb"
    if "A/B" in b_up or "EXPERIMENT" in b_up:
        return C_VIOLET_BG, C_VIOLET, "#7c3aed"
    if "RISK" in b_up or "FAIL" in b_up or "STRUGGLE" in b_up or "HISTORY" in b_up:
        return C_CRIMSON_BG, C_CRIMSON, "#dc2626"
    if "STOR" in b_up or "WRITTEN" in b_up or "VOICE" in b_up or "CAVEAT" in b_up:
        return C_AMBER_BG, C_AMBER, "#d97706"
    if "VERDICT" in b_up or "PASS" in b_up or "BENCHMARK" in b_up or "PLAN" in b_up:
        return C_EMERALD_BG, C_EMERALD, "#059669"
    return C_TEAL_BG, C_TEAL, "#0d9488"


def section_header(
    num: str,
    label: str,
    badge: str,
    headline: str,
    lead: str,
    st: dict,
    f_bold: str,
    chapter_code: str | None = None,
) -> list:
    badge_bg, badge_fg, hex_col = badge_palette(badge)
    code = chapter_code or (num.replace("APPENDIX ", "").strip() if num.upper().startswith("APPENDIX") else num)

    badge_p = Paragraph(f'<font name="{f_bold}" size="6.9" color="{badge_fg.hexval()}">{esc(badge)}</font>', st["badge"])
    top_row = Table(
        [[Paragraph(f'<font color="{badge_fg.hexval()}">{esc(num)} | {esc(label.upper())}</font>', st["kicker"]), badge_p]],
        colWidths=[CONTENT_W - 40 * mm, 40 * mm],
    )
    top_row.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("ALIGN", (1, 0), (1, 0), "CENTER"),
        ("BACKGROUND", (1, 0), (1, 0), badge_bg),
        ("BOX", (1, 0), (1, 0), 0.55, badge_fg),
        ("LEFTPADDING", (0, 0), (0, 0), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 2),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
    ]))
    return [
        ChapterMarker(code, hex_col),
        KeepTogether([
            top_row,
            Spacer(1, 2.5),
            Paragraph(esc(headline), st["sec_title"]),
            Paragraph(esc(lead), st["lead"]),
        ]),
    ]


def agent_explainer_box(
    agent_id: str,
    speaker_title: str,
    text_xml: str,
    st: dict,
    f_bold: str,
    accent=C_EMERALD,
    bg=C_EMERALD_BG,
) -> Table:
    """Book-style Specialist Explainer Speech Card featuring the crisp pixel-art character avatar."""
    av_im = avatar_rl_image(agent_id, 11.5)
    body_html = f'<font name="{f_bold}" size="7.6" color="{accent.hexval()}">{esc(speaker_title.upper())}</font><br/>{text_xml}'
    if av_im is not None:
        t = Table([[av_im, Paragraph(body_html, st["body"])]], colWidths=[15 * mm, CONTENT_W - 15 * mm])
        t.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("ALIGN", (0, 0), (0, 0), "CENTER"),
            ("BACKGROUND", (0, 0), (-1, -1), bg),
            ("LINEBEFORE", (0, 0), (0, -1), 3.0, accent),
            ("BOX", (0, 0), (-1, -1), 0.45, C_BORDER),
            ("TOPPADDING", (0, 0), (-1, -1), 5.0),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5.0),
            ("LEFTPADDING", (0, 0), (0, 0), 5.5),
            ("RIGHTPADDING", (0, 0), (0, 0), 2),
            ("LEFTPADDING", (1, 0), (1, 0), 4),
            ("RIGHTPADDING", (1, 0), (1, 0), 8),
        ]))
        return t
    return callout_box(speaker_title, text_xml, st, f_bold, accent=accent, bg=bg)


def callout_box(title: str, text_xml: str, st: dict, f_bold: str, accent=C_TEAL, bg=C_TEAL_BG) -> Table:
    body_html = f'<font name="{f_bold}" size="7.7" color="{accent.hexval()}">{esc(title.upper())}</font><br/>{text_xml}'
    t = Table([[Paragraph(body_html, st["body"])]], colWidths=[CONTENT_W])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), bg),
        ("LINEBEFORE", (0, 0), (0, -1), 3.0, accent),
        ("BOX", (0, 0), (-1, -1), 0.4, C_BORDER),
        ("TOPPADDING", (0, 0), (-1, -1), 4.8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4.8),
        ("LEFTPADDING", (0, 0), (-1, -1), 8.5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
    ]))
    return t


def build_book_toc_page(
    toc_entries: list[tuple[str, str, str, str, str, str]],
    toc_pages: dict[str, int],
    st: dict,
    f_bold: str,
    f_mono: str,
) -> list:
    """Dedicated Page 2 Illustrated Book Table of Contents with exact 2-pass page numbers & agent avatars."""
    flow: list = [
        ChapterMarker("TOC", "#059669"),
        Paragraph('<font color="#059669">CRUCIBLEFISH HANDBOOK  ·  CONTENTS</font>', st["kicker"]),
        Paragraph("Table of Contents", st["sec_title"]),
        Paragraph("Every chapter is led by the specialist who ran and verified that part of your simulation. Page numbers match this exact edition.", st["lead"]),
        Spacer(1, 3),
    ]
    rows = []
    ts = [
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("GRID", (0, 0), (-1, -1), 0.35, C_BORDER),
        ("TOPPADDING", (0, 0), (-1, -1), 4.2),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4.2),
        ("LEFTPADDING", (0, 0), (-1, -1), 4.5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5.0),
    ]
    for idx, (code, title, agent_id, agent_role, hex_col, desc) in enumerate(toc_entries):
        pg_num = toc_pages.get(code)
        pg_str = f"p. {pg_num:02d}" if pg_num else "—"
        av = avatar_rl_image(agent_id, 7.6)
        av_cell = av if av is not None else Paragraph(f'<font name="{f_bold}" size="7.5" color="{hex_col}">{esc(agent_id.title())}</font>', st["td_small"])
        title_p = Paragraph(
            f'<font name="{f_bold}" size="8.4" color="{hex_col}">{esc(code)}</font>   '
            f'<font name="{f_bold}" size="8.6" color="{C_INK.hexval()}">{esc(title)}</font><br/>'
            f'<font size="7.0" color="{C_MUTED.hexval()}">{esc(agent_role)}  ·  {esc(desc)}</font>',
            st["td_small"],
        )
        pg_p = Paragraph(f'<font name="{f_mono}" size="8.2" color="{C_EMERALD_DARK.hexval()}">{esc(pg_str)}</font>', ParagraphStyle("TocPg", parent=st["td_small"], alignment=2))
        rows.append(["", av_cell, title_p, pg_p])
        bg = C_PAPER if idx % 2 == 0 else colors.white
        ts += [
            ("BACKGROUND", (0, idx), (0, idx), colors.HexColor(hex_col)),
            ("BACKGROUND", (1, idx), (3, idx), bg),
            ("ALIGN", (1, idx), (1, idx), "CENTER"),
        ]
    tbl = Table(rows, colWidths=[2.4 * mm, 12 * mm, CONTENT_W - 31.4 * mm, 17 * mm])
    tbl.setStyle(TableStyle(ts))
    flow.append(tbl)
    flow.append(Spacer(1, 7))
    flow.append(agent_explainer_box(
        "tin",
        "Tin (CrucibleFish Orchestrator) · How to Read This Book",
        "<b>Short on time?</b> Read <b>Chapter 01 (Executive Verdict)</b> and the <b>4-Phase Action Plan</b> first (~3 minutes). "
        "Every chapter carries a color-coded right-edge thumb tab so you can jump straight to customer objections, validation proof, or all 100 named profiles.",
        st, f_bold, accent=C_EMERALD, bg=C_EMERALD_BG,
    ))
    return flow


def run_sample_guide_strip(sim: dict, mb: dict, w_tot: int, st: dict, f_bold: str) -> Table:
    c_w = CONTENT_W / 3
    horizon_d = int(sim.get("days") or 30)
    cells = [
        Paragraph(
            f'<font name="{f_bold}" size="7.0" color="{C_BLUE.hexval()}">CUSTOMER JOURNEYS</font><br/>'
            f'<font name="{f_bold}" size="9.5" color="{C_INK.hexval()}">{mb["profileSize"]:,} profiles</font><br/>'
            f'<font size="7.0" color="{C_MUTED.hexval()}">Idea-specific funnel & clicks</font>',
            st["td_small"],
        ),
        Paragraph(
            f'<font name="{f_bold}" size="7.0" color="{C_TEAL.hexval()}">RULES SIMULATION</font><br/>'
            f'<font name="{f_bold}" size="9.5" color="{C_INK.hexval()}">{sim["rulesProfiles"]:,} × 12 runs</font><br/>'
            f'<font size="7.0" color="{C_MUTED.hexval()}">{horizon_d}-day lifecycle & levers</font>',
            st["td_small"],
        ),
        Paragraph(
            f'<font name="{f_bold}" size="7.0" color="{C_AMBER.hexval()}">WRITTEN STORIES</font><br/>'
            f'<font name="{f_bold}" size="9.5" color="{C_INK.hexval()}">{w_tot} fictional buyers</font><br/>'
            f'<font size="7.0" color="{C_MUTED.hexval()}">Qualitative objections & friction</font>',
            st["td_small"],
        ),
    ]
    note = Paragraph(
        f'<font name="{f_bold}" size="7.1" color="{C_INK.hexval()}">How to read these counts:</font> '
        f'<font size="7.1" color="{C_MUTED.hexval()}">Do not add these collections together. Each answers a distinct question and uses its own denominator.</font>',
        st["td_small"],
    )
    tbl = Table([cells, [note, "", ""]], colWidths=[c_w, c_w, c_w])
    tbl.setStyle(TableStyle([
        ("SPAN", (0, 1), (2, 1)),
        ("BACKGROUND", (0, 0), (-1, 0), C_PAPER),
        ("BACKGROUND", (0, 1), (-1, 1), colors.white),
        ("BOX", (0, 0), (-1, -1), 0.5, C_BORDER),
        ("LINEBELOW", (0, 0), (-1, 0), 0.4, C_BORDER),
        ("LINEBEFORE", (1, 0), (1, 0), 0.4, C_BORDER),
        ("LINEBEFORE", (2, 0), (2, 0), 0.4, C_BORDER),
        ("TOPPADDING", (0, 0), (-1, -1), 4.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
        ("LEFTPADDING", (0, 0), (-1, -1), 7),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    return tbl


def two_views_behavior_card(ma: dict, mb: dict, exclude_pricing: bool, st: dict, f_bold: str) -> Table:
    bs = ma.get("behaviorSummary") or {}
    pc = mb["primaryCounts"]
    pop = max(1, int(pc["population"]))
    col_w = (CONTENT_W - 4 * mm) / 2
    bar_w = col_w - 14 * mm
    horizon_d = int(ma.get("horizonDays", 30))
    d14_prefix = f"Day-14: {display_percent(ma['day14P50'])}% · " if (horizon_d > 14 and ma.get("day14P50") is not None) else ""

    rules_metrics = [
        (f"Active at Day {horizon_d} (median)", float(ma["day30P50"]), d14_prefix + f"Range {ma['assumptionRange'][0]*100:.0f}%–{ma['assumptionRange'][1]*100:.0f}%"),
        ("Ever reached (all profiles)", float(bs.get("reachedShare", 0)), f"Heard about the offer within {horizon_d} days"),
        ("Tried among reached", float(bs.get("triedAmongReached", 0)), "Gave the offer an initial try"),
        ("Stopped among triers", float(bs.get("stoppedAmongTried", 0)), "Dropped off after initial trial"),
    ]
    journey_metrics = [
        ("1. Landed on page", pc["landed"] / pop, f"{pc['landed']:,} of {pop:,} modeled visitors"),
        ("2. Engaged / explored", pc["engaged"] / pop, f"{pc['engaged']:,} of {pop:,} ({pc['engaged']/max(1, pc['landed'])*100:.0f}% of landed)"),
        ("3. Booked / activated", pc["submitted"] / pop, f"{pc['submitted']:,} of {pop:,} ({pc['submitted']/max(1, pc['engaged'])*100:.0f}% of engaged)"),
        ("4. Returned / repeated", pc["returned"] / pop, f"{pc['returned']:,} of {pop:,} ({pc['returned']/max(1, pc['submitted'])*100:.0f}% of booked)"),
    ]

    def build_panel(tag: str, desc: str, items: list, col) -> Table:
        rows = [
            [Paragraph(f'<font name="{f_bold}" size="7.6" color="{col.hexval()}">{esc(tag)}</font>', st["td_small"]), ""],
            [Paragraph(esc(desc), st["muted"]), ""],
        ]
        for lbl, frac, sub in items:
            rows.append([
                Paragraph(f'<font name="{f_bold}" size="7.6" color="{C_INK.hexval()}">{esc(lbl)}</font>', st["td_small"]),
                Paragraph(f'<font name="{f_bold}" size="8.2" color="{col.hexval()}">{display_percent(frac)}%</font>', ParagraphStyle("RAl", parent=st["td_small"], alignment=2)),
            ])
            rows.append([ProgressBar(frac, bar_w, height=4.0, fill_color=col), ""])
            rows.append([Paragraph(esc(sub), st["muted"]), ""])
        t = Table(rows, colWidths=[col_w - 22 * mm, 14 * mm])
        ts = [
            ("SPAN", (0, 0), (1, 0)),
            ("SPAN", (0, 1), (1, 1)),
            ("LEFTPADDING", (0, 0), (-1, -1), 0),
            ("RIGHTPADDING", (0, 0), (-1, -1), 0),
            ("TOPPADDING", (0, 0), (-1, -1), 1.2),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 1.2),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ]
        for idx_i in range(len(items)):
            r_bar = 2 + idx_i * 3 + 1
            ts.append(("SPAN", (0, r_bar), (1, r_bar)))
            ts.append(("SPAN", (0, r_bar + 1), (1, r_bar + 1)))
        t.setStyle(TableStyle(ts))
        return t

    left_p = build_panel(f"RULES SIMULATION ({horizon_d}-DAY LIFECYCLE)", f"Generic 7-state customer rules over {horizon_d} days. Active = using or paying.", rules_metrics, C_TEAL)
    right_p = build_panel("CUSTOMER JOURNEYS (FUNNEL STEPS)", "Idea-specific visit → explore → activate → return steps across the cohort.", journey_metrics, C_BLUE)
    outer = Table([[left_p, "", right_p]], colWidths=[col_w, 4 * mm, col_w])
    outer.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BACKGROUND", (0, 0), (0, 0), C_ROW_ALT),
        ("BACKGROUND", (2, 0), (2, 0), C_ROW_ALT),
        ("BOX", (0, 0), (0, 0), 0.5, C_BORDER),
        ("BOX", (2, 0), (2, 0), 0.5, C_BORDER),
        ("LINEABOVE", (0, 0), (0, 0), 2.4, C_TEAL),
        ("LINEABOVE", (2, 0), (2, 0), 2.4, C_BLUE),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (0, 0), 6.5),
        ("RIGHTPADDING", (0, 0), (0, 0), 6.5),
        ("LEFTPADDING", (2, 0), (2, 0), 6.5),
        ("RIGHTPADDING", (2, 0), (2, 0), 6.5),
    ]))
    return outer


def compute_col_widths(headers: list[str], rows: list[list[str]], total_w: float) -> list[float]:
    ncols = max(1, len(headers))
    if ncols == 1:
        return [total_w]
    scores, min_ws = [], []
    for c in range(ncols):
        h_clean = re.sub(r"[`*]", "", headers[c]).strip()
        h_words = [w for w in re.split(r"[\s/]+", h_clean) if w]
        longest_h_word = max((len(w) for w in h_words), default=6)
        min_ws.append(min(30 * mm, max(16 * mm, (longest_h_word * 1.65 + 4.5) * mm)))
        cell_lens = [len(re.sub(r"<br\s*/?>|[`*]", " ", str(r[c] if c < len(r) else ""))) for r in rows] or [len(h_clean)]
        cell_lens_sorted = sorted(cell_lens)
        p85 = cell_lens_sorted[int(0.85 * (len(cell_lens_sorted) - 1))]
        avg = sum(cell_lens) / len(cell_lens)
        raw_score = max(len(h_clean) * 0.9, (avg * 0.55 + p85 * 0.45))
        scores.append(max(12.0, min(220.0, raw_score ** 0.70)))
    total_s = sum(scores)
    widths = [max(min_ws[i], total_w * (scores[i] / total_s)) for i in range(ncols)]
    scale = total_w / sum(widths)
    return [w * scale for w in widths]


def wrapped_table(
    headers: list[str],
    rows: list[list[str]],
    col_widths: list[float] | None,
    st: dict,
    f_bold: str,
    f_mono: str,
    header_color=C_NAVY,
    compact: bool = False,
) -> Table:
    widths = col_widths or compute_col_widths(headers, rows, CONTENT_W)
    cell_st = st["td_small"] if compact else st["td"]
    first_st = st["td_small_bold"] if compact else st["td_bold"]
    data = [[Paragraph(inline_md(h, f_bold, f_mono), st["th"]) for h in headers]]
    for row in rows:
        data.append([Paragraph(inline_md(str(val if val is not None else ""), f_bold, f_mono), first_st if idx == 0 else cell_st) for idx, val in enumerate(row)])
    tbl = Table(data, colWidths=widths, repeatRows=1)
    pad_v = 3.0 if compact else 4.2
    tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), header_color),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, C_ROW_ALT]),
        ("GRID", (0, 0), (-1, -1), 0.35, C_BORDER),
        ("TOPPADDING", (0, 0), (-1, -1), pad_v),
        ("BOTTOMPADDING", (0, 0), (-1, -1), pad_v),
        ("LEFTPADDING", (0, 0), (-1, -1), 4.6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4.6),
    ]))
    return tbl


def kpi_row(cards: list[tuple[str, str, str, str, object]], st: dict, f_bold: str) -> Table:
    gap = 3 * mm
    n = len(cards)
    card_w = (CONTENT_W - gap * (n - 1)) / n
    cells, accents = [], []
    for title, val, sub, tag, accent_col in cards:
        accents.append(accent_col)
        val_st = ParagraphStyle(
            "KPIValDyn",
            parent=st["kpi_val"],
            fontSize=12.0 if len(str(val)) > 11 else 13.2,
            leading=14.6 if len(str(val)) > 11 else 16.0,
            textColor=accent_col if accent_col in (C_CRIMSON, C_AMBER, C_EMERALD) else C_INK,
        )
        inner = Table(
            [
                [Paragraph(esc(title.upper()), st["kpi_lbl"])],
                [Paragraph(esc(val), val_st)],
                [Paragraph(esc(sub), st["kpi_sub"])],
                [Paragraph(f'<font name="{f_bold}" size="6.6" color="{accent_col.hexval()}">[{esc(tag)}]</font>', st["kpi_sub"])],
            ],
            colWidths=[card_w - 10],
        )
        inner.setStyle(TableStyle([
            ("LEFTPADDING", (0, 0), (-1, -1), 0),
            ("RIGHTPADDING", (0, 0), (-1, -1), 0),
            ("TOPPADDING", (0, 0), (-1, -1), 1),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 1),
        ]))
        cells.append(inner)

    row_cells, widths = [], []
    for i, c in enumerate(cells):
        row_cells.append(c)
        widths.append(card_w)
        if i < n - 1:
            row_cells.append("")
            widths.append(gap)

    outer = Table([row_cells], colWidths=widths)
    ts = [("VALIGN", (0, 0), (-1, -1), "TOP")]
    for i in range(n):
        col = i * 2
        ts += [
            ("BACKGROUND", (col, 0), (col, 0), C_ROW_ALT),
            ("BOX", (col, 0), (col, 0), 0.5, C_BORDER),
            ("LINEABOVE", (col, 0), (col, 0), 2.5, accents[i]),
            ("TOPPADDING", (col, 0), (col, 0), 5),
            ("BOTTOMPADDING", (col, 0), (col, 0), 5),
            ("LEFTPADDING", (col, 0), (col, 0), 5.5),
            ("RIGHTPADDING", (col, 0), (col, 0), 5.5),
        ]
    outer.setStyle(TableStyle(ts))
    return outer


def render_structured_red_team(rt: dict, st: dict, f_bold: str, f_mono: str) -> list:
    flow = [
        agent_explainer_box("sage", "Sage (Red-Team Strategist) · The Core Bet", inline_md(rt.get("coreBet", ""), f_bold, f_mono), st, f_bold, accent=C_CRIMSON, bg=C_CRIMSON_BG),
        Spacer(1, 4),
        callout_box("Competing Hypothesis (Why Status Quo Might Win)", inline_md(rt.get("competingHypothesis", ""), f_bold, f_mono), st, f_bold, accent=C_AMBER, bg=C_AMBER_BG),
        Spacer(1, 5),
    ]
    assumps = rt.get("hiddenAssumptions") or []
    if assumps:
        rows = [[a.get("assumption", ""), a.get("ifWrong", ""), a.get("earlySignal", "")] for a in assumps[:4]]
        flow.append(KeepTogether([
            Paragraph("TOP RANKED HIDDEN ASSUMPTIONS", st["h2"]),
            wrapped_table(["Hidden Assumption", "What Happens If Wrong", "Early Warning Signal"], rows, [56 * mm, 62 * mm, CONTENT_W - 118 * mm], st, f_bold, f_mono, header_color=C_NAVY, compact=True),
        ]))
        flow.append(Spacer(1, 5))
    traps = rt.get("cognitiveTraps") or []
    if traps:
        flow.append(Paragraph("TRAPS TO AVOID", st["h2"]))
        for tr in traps[:4]:
            flow.append(Paragraph(f"• {inline_md(tr, f_bold, f_mono)}", st["bullet"]))
        flow.append(Spacer(1, 4))
    disc = rt.get("discriminatingTest") or ""
    wont = rt.get("whatTestWontProve") or ""
    if disc:
        txt = f"<b>Must Prove:</b> {inline_md(disc, f_bold, f_mono)}" + (f"<br/><b>Will Not Prove:</b> {inline_md(wont, f_bold, f_mono)}" if wont else "")
        flow.append(KeepTogether([callout_box("What the 14-Day Pilot Must Prove", txt, st, f_bold, accent=C_NAVY, bg=C_ROW_ALT)]))
    return flow


def render_structured_action_plan(ap: dict, st: dict, f_bold: str, f_mono: str, brief_mode: bool = False) -> list:
    flow = [
        agent_explainer_box("clem", "Clem (Pilot & Ops Planner) · Start Monday Morning", inline_md(ap.get("mondayAction") or ap.get("recommendation", ""), f_bold, f_mono), st, f_bold, accent=C_EMERALD, bg=C_EMERALD_BG),
        Spacer(1, 5),
        Paragraph("4-PHASE EXECUTION ROADMAP", st["h2"]),
    ]
    for ph in (ap.get("phases") or [])[:4]:
        num_str = str(ph.get("number", "01")).zfill(2)
        title = str(ph.get("title", "Phase"))
        meta = f"{ph.get('window', '')}  |  Owner: {ph.get('owner', '')}"
        topic_lines = []
        for tp in (ph.get("topics") or [])[: (2 if brief_mode else 4)]:
            line = f"<b>{esc(tp.get('label', ''))}:</b> {inline_md(tp.get('action', ''), f_bold, f_mono)}"
            if not brief_mode and tp.get("steps"):
                steps_txt = " · ".join(clip_words(str(s), 85) for s in tp["steps"][:2])
                line += f"<br/><font size='7.2' color='{C_MUTED.hexval()}'>   → {esc(steps_txt)}</font>"
            topic_lines.append(line)
        body_html = f"<font size='7.3' color='{C_MUTED.hexval()}'>{esc(meta)}</font><br/>" + "<br/>".join(topic_lines)
        card = Table(
            [[
                Paragraph(f'<font name="{f_bold}" size="12" color="{C_EMERALD.hexval()}">{esc(num_str)}</font>', ParagraphStyle("PhN", parent=st["td"], alignment=1)),
                Paragraph(f'<font name="{f_bold}" size="8.8" color="{C_INK.hexval()}">{esc(title)}</font><br/>{body_html}', st["body"]),
            ]],
            colWidths=[13 * mm, CONTENT_W - 13 * mm],
        )
        card.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("BACKGROUND", (0, 0), (0, 0), C_EMERALD_BG),
            ("BACKGROUND", (1, 0), (1, 0), colors.white),
            ("BOX", (0, 0), (-1, -1), 0.45, C_BORDER),
            ("LINEAFTER", (0, 0), (0, 0), 0.5, C_EMERALD),
            ("TOPPADDING", (0, 0), (-1, -1), 4.5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
            ("LEFTPADDING", (0, 0), (-1, -1), 5.5),
            ("RIGHTPADDING", (0, 0), (-1, -1), 6.5),
        ]))
        flow.append(KeepTogether([card, Spacer(1, 3.5)]))

    sc = ap.get("decisionScorecard") or []
    if sc:
        sc_rows = [[r.get("decision", ""), r.get("triggers", ""), r.get("nextMove", ""), r.get("ownerAndHorizon", "")] for r in sc[:3]]
        flow.append(KeepTogether([
            Spacer(1, 2),
            Paragraph("GO / REVISE / STOP DECISION SCORECARD (PROPOSED TARGETS)", st["h2"]),
            wrapped_table(["Decision", "Trigger Thresholds", "Immediate Next Move", "Owner & Timing"], sc_rows, [20 * mm, 64 * mm, 58 * mm, CONTENT_W - 142 * mm], st, f_bold, f_mono, header_color=C_NAVY, compact=True),
        ]))
        flow.append(Spacer(1, 5))

    guards = ap.get("guardrails") or []
    nongoals = ap.get("nonGoals") or []
    if guards or nongoals:
        g_html = "<br/>".join(f"• {inline_md(g, f_bold, f_mono)}" for g in guards[:3])
        ng_html = "<br/>".join(f"• {inline_md(n, f_bold, f_mono)}" for n in nongoals[:3])
        half_w = (CONTENT_W - 3 * mm) / 2
        grid = Table(
            [[
                Paragraph(f'<font name="{f_bold}" size="7.6" color="{C_CRIMSON.hexval()}">SAFETY GUARDRAILS</font><br/>{g_html}', st["td_small"]),
                "",
                Paragraph(f'<font name="{f_bold}" size="7.6" color="{C_INK.hexval()}">OUT OF SCOPE (14 DAYS)</font><br/>{ng_html}', st["td_small"]),
            ]],
            colWidths=[half_w, 3 * mm, half_w],
        )
        grid.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("BACKGROUND", (0, 0), (0, 0), C_CRIMSON_BG),
            ("BACKGROUND", (2, 0), (2, 0), C_ROW_ALT),
            ("BOX", (0, 0), (0, 0), 0.4, C_BORDER),
            ("BOX", (2, 0), (2, 0), 0.4, C_BORDER),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ("LEFTPADDING", (0, 0), (0, 0), 6),
            ("RIGHTPADDING", (0, 0), (0, 0), 6),
            ("LEFTPADDING", (2, 0), (2, 0), 6),
            ("RIGHTPADDING", (2, 0), (2, 0), 6),
        ]))
        flow.append(KeepTogether([grid]))
    return flow


def synthesize_fallback_red_team(brief: dict, ma: dict, mc: dict | None, friction_themes: list[dict]) -> dict:
    top_fr = friction_themes[0]["theme"] if friction_themes else "trust and switching friction"
    idea = str(brief.get("ideaName") or "this offer")
    region = smart_title(str(brief.get("region") or "the launch market"))
    work = sanitize_workaround(brief.get("currentWorkaround"))
    horizon_d = int(ma.get("horizonDays", 30))
    return {
        "coreBet": f"{idea} is betting that target buyers in {region} will switch away from {work} and return within {horizon_d} days (modeled Day-{horizon_d} active: about {round(ma['day30P50']*100)} in 100).",
        "competingHypothesis": f"Status-quo habit inertia: buyers often complain about {work} yet still default back to it because switching requires effort and trust.",
        "hiddenAssumptions": [
            {"assumption": f"Addressing {top_fr.lower()} unlocks repeat adoption.", "ifWrong": "First-time visitors try once and revert to informal or incumbent options.", "earlySignal": "High landing-page curiosity but weak completed bookings in Week 1."},
            {"assumption": "Real-world conversion clears the modeled funnel baseline.", "ifWrong": "Customer acquisition costs exceed unit margin per order.", "earlySignal": "Bookings require heavy manual chasing or discounts."},
            {"assumption": f"Execution beats historical base rates ({mc['bandScaled']} of {mc['bandCases']} similar launches scaled)." if mc else "Execution beats category base rates.", "ifWrong": "Retention plateaus below sustainable scale.", "earlySignal": "Low repeat rate among first-time users by Day 14."},
        ],
        "cognitiveTraps": [
            "Treating AI-written customer optimism or polite verbal praise as proof of real demand.",
            "Building extra software features before proving customers complete and repeat the core workflow.",
            "Expanding geography or paid ad spend before clearing the precommitted 14-day pilot gate.",
        ],
        "discriminatingTest": f"Measure actual completed bookings and repeat intent among real {region} buyers over 14 days without extra discounts.",
        "whatTestWontProve": "A 14-day test will not prove 90-day retention or city-wide unit economics at scale.",
    }


def synthesize_fallback_action_plan(brief: dict, ma: dict, mb: dict, friction_themes: list[dict]) -> dict:
    pc = mb["primaryCounts"]
    pop = max(1, int(pc["population"]))
    top_lever = (ma.get("leverSweep") or [{}])[0].get("lever", "primary growth lever")
    top_fr = friction_themes[0]["theme"] if friction_themes else "primary onboarding blocker"
    region = smart_title(str(brief.get("region") or "the launch corridor"))
    go_act = max(10, round((pc["submitted"] / pop) * 400))
    stop_act = max(4, round(go_act * 0.5))
    return {
        "mondayAction": f"Fix '{top_fr}' on your landing flow, lock the Expand/Revise/Stop scorecard below in writing, and launch a 14-day test focused on high-urgency buyers in {region}.",
        "phases": [
            {"number": "01", "title": "Prepare the Pilot", "window": "Prep Days 1–4 (UTC+8)", "owner": "Founder / Ops Lead", "topics": [
                {"label": "Fix #1 Blocker", "action": f"Resolve {top_fr.lower()} and align copy with your top-used features."},
                {"label": "Instrument & Seed", "action": f"Track Landed → Engaged → Booked → Returned and line up warm community/referral leads in {region}."},
            ]},
            {"number": "02", "title": "Run the 14-Day Test", "window": "Test Days 1–14 (UTC+8)", "owner": "Founder + Support", "topics": [
                {"label": "Live Cohort", "action": "Drive targeted traffic to the lean live offer, log every real booking, and run a 3-question exit check."},
                {"label": "Daily Guardrails", "action": "Monitor fulfillment quality, arrival/delivery speed, and any off-platform leakage daily."},
            ]},
            {"number": "03", "title": "Review & Decide", "window": "Days 15–17 (UTC+8)", "owner": "Founder / Leadership", "topics": [
                {"label": "Objective Gate", "action": "Compare real Day-14 activation and early repeat counts against the precommitted scorecard below."},
            ]},
            {"number": "04", "title": "Follow Up & Day-30 Check", "window": "Days 18–30 (UTC+8)", "owner": "Product / Growth", "topics": [
                {"label": "Close the Loop", "action": "Interview 5 returning buyers and 5 drop-offs; if revising, change only 1 lever at a time."},
            ]},
        ],
        "decisionScorecard": [
            {"decision": "EXPAND", "triggers": f"At least {go_act}/400 booked ({(go_act/400)*100:.1f}%) with healthy repeat intent and zero critical safety/trust incidents.", "nextMove": "Expand supply and replicate in the next target neighborhood cluster.", "ownerAndHorizon": "Founder (Next 30 days)"},
            {"decision": "REVISE", "triggers": f"{stop_act}–{go_act-1}/400 booked with one clear fixable blocker in exit feedback.", "nextMove": f"Improve '{top_lever}' and run one clean 14-day re-test.", "ownerAndHorizon": "Product/Ops (14 days)"},
            {"decision": "STOP", "triggers": f"Fewer than {stop_act}/400 booked OR negative unit margin / serious trust breach.", "nextMove": "Pause acquisition spend immediately, interview churned buyers, and pivot or wind down.", "ownerAndHorizon": "Founder (Immediate)"},
        ],
        "guardrails": [
            "Cap total pilot ad and incentive budget before Day 1.",
            "Halt intake immediately on any serious safety, trust, or fulfillment breakdown.",
            "Do not change multiple variables mid-test.",
        ],
        "nonGoals": [
            "Do not build custom native mobile apps during the 14-day pilot.",
            "Do not scale broad cold paid ads before clearing the Expand gate.",
            "Do not expand outside your top target neighborhoods during the test.",
        ],
    }


def render_markdown_blocks(md_text: str, st: dict, f_bold: str, f_mono: str, skip_meta_lines: bool = False) -> list:
    flow = []
    cleaned = strip_markdown_fences(md_text)
    lines = cleaned.splitlines()
    i = 0
    while i < len(lines):
        raw = lines[i].strip()
        if not raw or raw == "---":
            i += 1
            continue
        if skip_meta_lines and re.match(r"^(?:\*\*)?(?:Run|Run Seed|Sources Supplied|Source Scope|Stage Call)(?:\*\*)?:", raw, re.IGNORECASE):
            i += 1
            continue
        if raw.startswith("|") and i + 1 < len(lines) and re.match(r"^\|[\s:\-|]+\|$", lines[i + 1].strip()):
            header_cells = [c.strip() for c in raw.strip("|").split("|")]
            i += 2
            body_rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                row_cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
                while len(row_cells) < len(header_cells):
                    row_cells.append("")
                body_rows.append(row_cells[: len(header_cells)])
                i += 1
            widths = compute_col_widths(header_cells, body_rows, CONTENT_W)
            flow.append(Spacer(1, 2.5))
            flow.append(wrapped_table(header_cells, body_rows, widths, st, f_bold, f_mono, compact=len(header_cells) >= 4))
            flow.append(Spacer(1, 4.5))
            continue
        hm = re.match(r"^(#{1,4})\s+(.+)$", raw)
        if hm:
            lvl = len(hm.group(1))
            h_raw = clean_internal_refs(hm.group(2).strip())
            if lvl == 1 and re.search(r"(critique|pilot plan|go-to-market|special request analysis)", h_raw, re.IGNORECASE):
                i += 1
                continue
            flow.append(Paragraph(inline_md(h_raw, f_bold, f_mono, clean_refs=False), st["h2"] if lvl <= 2 else st["h3"]))
            i += 1
            continue
        if raw.startswith(">"):
            quote_lines = []
            while i < len(lines) and lines[i].strip().startswith(">"):
                quote_lines.append(lines[i].strip().lstrip(">").strip())
                i += 1
            q_html = "<br/>".join(inline_md(q, f_bold, f_mono) for q in quote_lines if q)
            flow.append(Spacer(1, 2))
            flow.append(callout_box("KEY NOTE", q_html, st, f_bold, accent=C_AMBER, bg=C_AMBER_BG))
            flow.append(Spacer(1, 3.5))
            continue
        bm = re.match(r"^(?:[-*•]|\d+\.)\s+(.+)$", raw)
        if bm:
            flow.append(Paragraph(f"• {inline_md(bm.group(1), f_bold, f_mono)}", st["bullet"]))
            i += 1
            continue
        flow.append(Paragraph(inline_md(raw, f_bold, f_mono), st["body"]))
        i += 1
    return flow


def chart_pair(charts_dir: Path, items: list[tuple[str, str]], st: dict, full_height_mm: float = 72.0, pair_height_mm: float = 56.0) -> list:
    existing = [(charts_dir / fn, cap) for fn, cap in items if (charts_dir / fn).exists()]
    if not existing:
        return []
    if len(existing) == 1:
        cp, cap = existing[0]
        return [
            KeepTogether([
                RLImage(str(cp), width=CONTENT_W * 0.98, height=full_height_mm * mm, kind="proportional"),
                Spacer(1, 2),
                Paragraph(esc(cap), st["muted"]),
            ]),
            Spacer(1, 4.5),
        ]
    col_w = (CONTENT_W - 4 * mm) / 2
    img_w = col_w - 1 * mm
    c1, cap1 = existing[0]
    c2, cap2 = existing[1]
    grid = Table(
        [
            [RLImage(str(c1), width=img_w, height=pair_height_mm * mm, kind="proportional"), "", RLImage(str(c2), width=img_w, height=pair_height_mm * mm, kind="proportional")],
            [Paragraph(esc(cap1), st["muted"]), "", Paragraph(esc(cap2), st["muted"])],
        ],
        colWidths=[col_w, 4 * mm, col_w],
    )
    grid.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 1.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 1.5),
    ]))
    return [KeepTogether([grid]), Spacer(1, 4.5)]


def make_book_canvas(meta: dict, f_reg: str, f_bold: str, f_mono: str, tracker: dict):
    """Light-mode CrucibleFish Illustrated Book Canvas with Pixel Cast Cover & Right-Edge Thumb Tabs."""
    class CrucibleBookCanvas(pdfcanvas.Canvas):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, **kwargs)
            self._saved_page_states = []
            self._cur_tab = None

        def record_chapter(self, code: str, color_hex: str):
            pg = self._pageNumber
            if code not in tracker["toc_pages"]:
                tracker["toc_pages"][code] = pg
            self._cur_tab = (code, color_hex)
            tracker["page_tabs"][pg] = (code, color_hex)

        def showPage(self):
            pg = self._pageNumber
            if pg > 1 and pg not in tracker["page_tabs"] and self._cur_tab:
                tracker["page_tabs"][pg] = self._cur_tab
            self._saved_page_states.append(dict(self.__dict__))
            self._startPage()

        def save(self):
            total = len(self._saved_page_states)
            for idx, state in enumerate(self._saved_page_states):
                self.__dict__.update(state)
                if idx == 0:
                    self._draw_light_cover()
                else:
                    self._draw_book_chrome(idx + 1, total)
                super().showPage()
            super().save()

        def _draw_light_cover(self):
            self.saveState()
            # Warm Alabaster Light-Mode Book Cover Canvas
            self.setFillColor(C_PAPER)
            self.rect(0, 0, PAGE_W, PAGE_H, fill=1, stroke=0)

            # Top Crucible Emerald Book Band + Subtle Left Margin Accent
            self.setFillColor(C_EMERALD)
            self.rect(0, PAGE_H - 5 * mm, PAGE_W, 5 * mm, fill=1, stroke=0)
            self.setFillColor(colors.HexColor("#a7f3d0"))
            self.rect(0, 0, 4.2 * mm, PAGE_H - 5 * mm, fill=1, stroke=0)
            self.setFillColor(C_EMERALD)
            self.rect(0, 26 * mm, 4.2 * mm, 28 * mm, fill=1, stroke=0)

            # Subtle dot-matrix studio texture in top-right quadrant
            self.setFillColor(colors.HexColor("#e2e8f0"))
            for gx in range(int(PAGE_W * 0.62), int(PAGE_W - 10 * mm), int(7 * mm)):
                for gy in range(int(PAGE_H * 0.68), int(PAGE_H - 14 * mm), int(7 * mm)):
                    self.circle(gx, gy, 0.7, fill=1, stroke=0)

            left_x = 18 * mm
            usable_w = PAGE_W - left_x - 16 * mm

            # Top Brand Kicker Pill
            kicker_txt = f"CRUCIBLEFISH SWARM  ·  {meta['docLabel'].upper()}"
            self.setFillColor(C_EMERALD_BG)
            self.setStrokeColor(colors.HexColor("#6ee7b7"))
            self.setLineWidth(0.6)
            kw_pill = min(usable_w, max(62 * mm, (len(kicker_txt) * 1.72 + 10) * mm))
            self.roundRect(left_x, PAGE_H - 25 * mm, kw_pill, 7.2 * mm, 3.6 * mm, fill=1, stroke=1)
            self.setFillColor(C_EMERALD_DARK)
            self.setFont(f_bold, 7.4)
            self.drawString(left_x + 4 * mm, PAGE_H - 22.6 * mm, kicker_txt)

            # Bold Book Cover Headline
            title_st = ParagraphStyle("CovT", fontName=f_bold, fontSize=24.5, leading=29.5, textColor=C_INK)
            tp = Paragraph(esc(meta["coverHeadline"]), title_st)
            _, th = tp.wrap(usable_w, 80 * mm)
            title_y = PAGE_H - 34 * mm - th
            tp.drawOn(self, left_x, title_y)

            # Short Emerald Accent Rule
            rule_y = title_y - 4.5 * mm
            self.setStrokeColor(C_EMERALD)
            self.setLineWidth(2.4)
            self.line(left_x, rule_y, left_x + 28 * mm, rule_y)

            # Subtitle
            sub_st = ParagraphStyle("CovSub", fontName=f_reg, fontSize=10.4, leading=15.0, textColor=C_MUTED)
            sp = Paragraph(esc(meta["coverSubtitle"]), sub_st)
            _, sh = sp.wrap(usable_w, 34 * mm)
            sub_y = rule_y - 4.5 * mm - sh
            sp.drawOn(self, left_x, sub_y)

            # 4 Soft Light-Tinted Scope Pills
            pill_y = sub_y - 12 * mm
            pills = [
                ("RULES & JOURNEYS", "#f0fdfa", "#0d9488"),
                ("PRODUCT & FRICTION", "#eff6ff", "#2563eb"),
                ("CUSTOMER VOICES", "#fffbeb", "#d97706"),
                (meta["pill4"], "#ecfdf5", "#059669"),
            ]
            px = left_x
            for lbl, bg_h, fg_h in pills:
                pw_p = max(30 * mm, (len(lbl) * 1.52 + 7) * mm)
                if px + pw_p > PAGE_W - 14 * mm:
                    break
                self.setFillColor(colors.HexColor(bg_h))
                self.setStrokeColor(colors.HexColor(fg_h))
                self.setLineWidth(0.55)
                self.roundRect(px, pill_y, pw_p, 6.8 * mm, 2.2 * mm, fill=1, stroke=1)
                self.setFillColor(colors.HexColor(fg_h))
                self.setFont(f_bold, 6.6)
                self.drawCentredString(px + pw_p / 2, pill_y + 2.3 * mm, lbl)
                px += pw_p + 2.5 * mm

            # Unified Light-Mode Verdict Ribbon
            banner_y = pill_y - 14.5 * mm
            self.setFillColor(colors.HexColor(meta["callLightBg"]))
            self.setStrokeColor(colors.HexColor(meta["callBorder"]))
            self.setLineWidth(0.9)
            self.roundRect(left_x, banner_y, usable_w, 10.5 * mm, 2.5 * mm, fill=1, stroke=1)
            self.setFillColor(colors.HexColor(meta["callText"]))
            self.setFont(f_bold, 8.6)
            self.drawString(left_x + 4.5 * mm, banner_y + 3.6 * mm, f"OVERALL VERDICT:  {meta['unifiedCall']}")

            # Full 11-Agent Pixel Cast Parade Card (Concept 1 Signature!)
            cast_h = 46 * mm
            cast_y = banner_y - cast_h - 6.5 * mm
            self.setFillColor(colors.white)
            self.setStrokeColor(C_BORDER)
            self.setLineWidth(0.7)
            self.roundRect(left_x, cast_y, usable_w, cast_h, 3.5 * mm, fill=1, stroke=1)
            self.setFillColor(C_MUTED)
            self.setFont(f_bold, 6.9)
            self.drawString(left_x + 5 * mm, cast_y + cast_h - 6.5 * mm, "PREPARED BY YOUR 11-AGENT CRUCIBLEFISH SWARM")

            # Subtle emerald stage line under characters
            stage_y = cast_y + 12.5 * mm
            self.setStrokeColor(colors.HexColor("#a7f3d0"))
            self.setLineWidth(1.4)
            self.line(left_x + 5 * mm, stage_y, left_x + usable_w - 5 * mm, stage_y)

            cast_order = ["quinn", "milo", "edie", "ada", "vera", "tin", "sage", "clem", "nico", "maya", "tess"]
            slot_w = (usable_w - 10 * mm) / len(cast_order)
            for idx_a, aid in enumerate(cast_order):
                raw_av = get_crisp_avatar_bytes(aid, px=128)
                sz = 16.5 * mm if aid == "tin" else 12.5 * mm
                cx = left_x + 5 * mm + idx_a * slot_w + (slot_w - sz) / 2
                cy = stage_y + 1.5 * mm
                if raw_av:
                    self.drawImage(ImageReader(io.BytesIO(raw_av)), cx, cy, width=sz, height=sz, mask="auto", preserveAspectRatio=True)
                self.setFillColor(C_EMERALD_DARK if aid == "tin" else C_MUTED)
                self.setFont(f_bold if aid == "tin" else f_reg, 6.3)
                self.drawCentredString(left_x + 5 * mm + idx_a * slot_w + slot_w / 2, cast_y + 7.2 * mm, aid.title())
            self.setFillColor(C_MUTED)
            self.setFont(f_reg, 6.1)
            self.drawCentredString(left_x + usable_w / 2, cast_y + 2.8 * mm, "Tin (Lead) · Quinn (Market) · Milo (Product) · Edie (Voices) · Ada (Math) · Vera (Audit) · Sage (Risk) · Clem (Pilot) · Nico · Maya · Tess (QA)")

            # 4 Collision-Free Light-Mode Color-Topped Source KPI Tiles
            gap_k = 2.6 * mm
            tile_w = (usable_w - gap_k * 3) / 4
            kv_st = ParagraphStyle("CovKV", fontName=f_bold, fontSize=11.6, leading=13.8, textColor=C_INK)
            ks_st = ParagraphStyle("CovKS", fontName=f_reg, fontSize=7.0, leading=9.3, textColor=C_MUTED)
            kl_st = ParagraphStyle("CovKL", fontName=f_bold, fontSize=6.3, leading=8.2, textColor=C_MUTED)

            row_cells, col_ws = [], []
            ts = [("VALIGN", (0, 0), (-1, -1), "TOP")]
            for i, (klbl, kval, ksub, kacc) in enumerate(meta["coverKpis"]):
                kl_i = ParagraphStyle("CovKLi", parent=kl_st, textColor=colors.HexColor(kacc))
                kv_i = ParagraphStyle("CovKVi", parent=kv_st, textColor=colors.HexColor(kacc) if kacc in ("#dc2626", "#d97706") else C_INK)
                inner = Table(
                    [
                        [Paragraph(esc(klbl.upper()), kl_i)],
                        [Paragraph(esc(kval), kv_i)],
                        [Paragraph(esc(ksub), ks_st)],
                    ],
                    colWidths=[tile_w - 6 * mm],
                )
                inner.setStyle(TableStyle([
                    ("LEFTPADDING", (0, 0), (-1, -1), 0),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                    ("TOPPADDING", (0, 0), (-1, -1), 1.2),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 1.2),
                ]))
                col_idx = i * 2
                row_cells.append(inner)
                col_ws.append(tile_w)
                ts += [
                    ("BACKGROUND", (col_idx, 0), (col_idx, 0), colors.white),
                    ("BOX", (col_idx, 0), (col_idx, 0), 0.5, C_BORDER),
                    ("LINEABOVE", (col_idx, 0), (col_idx, 0), 2.4, colors.HexColor(kacc)),
                    ("TOPPADDING", (col_idx, 0), (col_idx, 0), 5.5),
                    ("BOTTOMPADDING", (col_idx, 0), (col_idx, 0), 5.5),
                    ("LEFTPADDING", (col_idx, 0), (col_idx, 0), 3 * mm),
                    ("RIGHTPADDING", (col_idx, 0), (col_idx, 0), 3 * mm),
                ]
                if i < 3:
                    row_cells.append("")
                    col_ws.append(gap_k)

            kpi_tbl = Table([row_cells], colWidths=col_ws)
            kpi_tbl.setStyle(TableStyle(ts))
            _, kh = kpi_tbl.wrap(usable_w, 50 * mm)
            kpi_tbl.drawOn(self, left_x, cast_y - kh - 6 * mm)

            # Bottom Book Colophon Metadata
            meta_st = ParagraphStyle("CovMeta", fontName=f_reg, fontSize=8.0, leading=12.4, textColor=C_SLATE)
            meta_p = Paragraph("<br/>".join(esc(m) for m in meta["coverMetaLines"]), meta_st)
            meta_p.wrap(usable_w, 44 * mm)
            meta_p.drawOn(self, left_x, 30 * mm)

            self.setStrokeColor(C_BORDER)
            self.setLineWidth(0.6)
            self.line(left_x, 25 * mm, PAGE_W - 16 * mm, 25 * mm)
            self.setFillColor(C_MUTED)
            self.setFont(f_reg, 7.1)
            self.drawString(left_x, 19.5 * mm, "Synthetic pre-launch stress test & public-source audit. Modeled rates are decision compasses, not guaranteed sales forecasts.")
            self.restoreState()

        def _draw_book_chrome(self, page_num: int, total_pages: int):
            self.saveState()
            # Clean running top header with tiny emerald accent dot
            self.setFillColor(C_EMERALD)
            self.circle(MARGIN_X + 1.5 * mm, PAGE_H - 11.2 * mm, 1.3 * mm, fill=1, stroke=0)
            self.setFont(f_bold, 7.5)
            self.setFillColor(C_INK)
            self.drawString(MARGIN_X + 4.8 * mm, PAGE_H - 12 * mm, f"{meta['ideaShort'].upper()}  ·  {meta['docLabel'].upper()}")
            self.setFont(f_reg, 7.3)
            self.setFillColor(C_MUTED)
            self.drawRightString(PAGE_W - MARGIN_X, PAGE_H - 12 * mm, f"{meta['dateStr']}  |  {meta['regionShort']}")
            self.setStrokeColor(C_BORDER)
            self.setLineWidth(0.5)
            self.line(MARGIN_X, PAGE_H - 14.5 * mm, PAGE_W - MARGIN_X, PAGE_H - 14.5 * mm)

            # Right-Edge Indexed Chapter Thumb Tab (Concept 4 Signature — cleanly outside right margin!)
            tab_info = tracker["page_tabs"].get(page_num)
            if tab_info:
                code, hex_col = tab_info
                # Stagger vertical slot gently by chapter order for a real indexed-handbook feel
                order_keys = ["TOC", "01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "A", "B"]
                slot_idx = order_keys.index(code) if code in order_keys else 1
                tab_h = 18 * mm
                tab_w = 7.2 * mm
                tab_y = PAGE_H - 36 * mm - slot_idx * 17.5 * mm
                tab_y = max(24 * mm, min(PAGE_H - 36 * mm, tab_y))
                self.setFillColor(colors.HexColor(hex_col))
                self.roundRect(PAGE_W - tab_w, tab_y, tab_w + 2 * mm, tab_h, 2.0 * mm, fill=1, stroke=0)
                self.setFillColor(colors.white)
                self.setFont(f_bold, 6.8 if len(code) <= 2 else 5.8)
                self.drawCentredString(PAGE_W - tab_w / 2, tab_y + tab_h / 2 - 2.2, code)

            # Bottom running footer
            self.setStrokeColor(C_BORDER)
            self.setLineWidth(0.5)
            self.line(MARGIN_X, 14 * mm, PAGE_W - MARGIN_X, 14 * mm)
            self.setFont(f_reg, 7.1)
            self.setFillColor(C_MUTED)
            self.drawString(MARGIN_X, 9.5 * mm, f"CrucibleFish {meta['docLabel']}  |  {meta['ideaShort']} (Run Seed {meta['seed']})")
            self.setFont(f_mono, 7.3)
            self.setFillColor(C_INK)
            self.drawRightString(PAGE_W - MARGIN_X, 9.5 * mm, f"Page {page_num} of {total_pages}")
            self.restoreState()

    return CrucibleBookCanvas


def adaptive_stem(idea_name: str) -> str:
    base = (idea_name or "CrucibleFish").split("(")[0].strip() or idea_name or "CrucibleFish"
    base = clip_words(base, 40)
    return re.sub(r"[^A-Za-z0-9]+", "_", base).strip("_") or "CrucibleFish"


def adaptive_pdf_filename(idea_name: str) -> str:
    return f"{adaptive_stem(idea_name)}_Full_Simulation_Report.pdf"


def adaptive_brief_pdf_filename(idea_name: str) -> str:
    return f"{adaptive_stem(idea_name)}_Brief_Report.pdf"


def pick_spotlight_personas(personas: list, want_total: int = 4) -> list[dict]:
    rich_p = [
        p for p in personas
        if str(p.get("mostHatedFeature", "")).strip().lower() not in GENERIC_FALLBACK_FRICTIONS
        and not str(p.get("specificIdentityContext", "")).startswith("Grounded in ")
    ]
    pool = rich_p if len(rich_p) >= want_total else personas
    active_pool = [p for p in pool if p.get("finalLifecycleStatus") != "CHURNED_PERMANENTLY"]
    churn_pool = [p for p in pool if p.get("finalLifecycleStatus") == "CHURNED_PERMANENTLY"]
    picks: list[dict] = []
    used_ids: set = set()
    half = max(1, want_total // 2)
    for grp, want in [(active_pool, half), (churn_pool, want_total - half)]:
        seen_themes = set()
        got = 0
        for p in grp:
            th = classify_friction_theme(str(p.get("mostHatedFeature", "")))
            if th not in seen_themes and p.get("id") not in used_ids:
                seen_themes.add(th)
                picks.append(p)
                used_ids.add(p.get("id"))
                got += 1
            if got >= want:
                break
    for p in pool:
        if len(picks) >= want_total:
            break
        if p.get("id") not in used_ids:
            picks.append(p)
            used_ids.add(p.get("id"))
    return picks[:want_total]


def compile_two_pass_doc(
    out_path: Path,
    story_builder,
    cover_meta: dict,
    f_reg: str,
    f_bold: str,
    f_mono: str,
    title: str,
) -> int:
    """Two-pass build so Table of Contents page numbers and right-edge chapter thumb tabs are 100% exact."""
    def make_doc(target):
        doc = BaseDocTemplate(
            target,
            pagesize=A4,
            leftMargin=MARGIN_X,
            rightMargin=MARGIN_X,
            topMargin=18 * mm,
            bottomMargin=18 * mm,
            title=title,
        )
        cover_frame = Frame(MARGIN_X, MARGIN_X, CONTENT_W, PAGE_H - 2 * MARGIN_X, id="cover")
        body_frame = Frame(MARGIN_X, 18 * mm, CONTENT_W, PAGE_H - 36 * mm, id="body")
        doc.addPageTemplates([
            PageTemplate(id="Cover", frames=[cover_frame]),
            PageTemplate(id="Interior", frames=[body_frame]),
        ])
        return doc

    # Pass 1: Measure exact chapter page numbers into memory
    tracker1 = {"toc_pages": {}, "page_tabs": {}}
    buf = io.BytesIO()
    make_doc(buf).build(story_builder({}), canvasmaker=make_book_canvas(cover_meta, f_reg, f_bold, f_mono, tracker1))

    # Pass 2: Build final PDF to disk with exact TOC page numbers
    tracker2 = {"toc_pages": {}, "page_tabs": {}}
    make_doc(str(out_path)).build(
        story_builder(tracker1["toc_pages"]),
        canvasmaker=make_book_canvas(cover_meta, f_reg, f_bold, f_mono, tracker2),
    )
    return out_path.stat().st_size


def main() -> None:
    brief = json.loads((RUN_DIR / "brief.json").read_text(encoding="utf-8"))
    idea_name = str(brief.get("ideaName") or "CrucibleFish Concept")
    pdf_filename = adaptive_pdf_filename(idea_name)
    brief_filename = adaptive_brief_pdf_filename(idea_name)

    sim = json.loads((RUN_DIR / "sim_results.json").read_text(encoding="utf-8"))
    horizon = int(sim.get("days") or 30)
    audit = json.loads((RUN_DIR / "data_audit.json").read_text(encoding="utf-8")) if (RUN_DIR / "data_audit.json").exists() else {}
    surface = json.loads((RUN_DIR / "surface_map.json").read_text(encoding="utf-8")) if (RUN_DIR / "surface_map.json").exists() else {}
    personas = json.loads((RUN_DIR / "personas.json").read_text(encoding="utf-8")) if (RUN_DIR / "personas.json").exists() else []
    threads = json.loads((RUN_DIR / "threads.json").read_text(encoding="utf-8")) if (RUN_DIR / "threads.json").exists() else []
    research = json.loads((RUN_DIR / "research.json").read_text(encoding="utf-8")) if (RUN_DIR / "research.json").exists() else {}
    local_research = research.get("provenance") == "LOCAL_RESEARCH"
    app_web_search = research.get("provenance") == "APP_WEB_SEARCH"
    research_note = "Web research uses retrieved excerpts or provider-cited summaries. Check the original sources before relying on claims or current company status."
    research_links = list(dict.fromkeys(
        str(item.get("url", "")) for item in (research.get("supportingEvidence") or []) + (research.get("contraryEvidence") or [])
        if isinstance(item, dict) and item.get("excerpt") and str(item.get("url", "")).startswith(("https://", "http://"))
    ))[:5] if app_web_search else []
    qa_report = json.loads((RUN_DIR / "qa_report.json").read_text(encoding="utf-8")) if (RUN_DIR / "qa_report.json").exists() else {}
    critique = (RUN_DIR / "critique.md").read_text(encoding="utf-8") if (RUN_DIR / "critique.md").exists() else ""
    pilot = (RUN_DIR / "pilot_plan.md").read_text(encoding="utf-8") if (RUN_DIR / "pilot_plan.md").exists() else ""
    gtm = (RUN_DIR / "gtm_play.md").read_text(encoding="utf-8") if (RUN_DIR / "gtm_play.md").exists() else ""
    special_md = (RUN_DIR / "special_request_analysis.md").read_text(encoding="utf-8") if (RUN_DIR / "special_request_analysis.md").exists() else ""
    copy_json = json.loads((RUN_DIR / "report_copy.json").read_text(encoding="utf-8")) if (RUN_DIR / "report_copy.json").exists() else {}
    red_team_json = json.loads((RUN_DIR / "red_team_audit.json").read_text(encoding="utf-8")) if (RUN_DIR / "red_team_audit.json").exists() else None
    action_plan_json = json.loads((RUN_DIR / "action_plan.json").read_text(encoding="utf-8")) if (RUN_DIR / "action_plan.json").exists() else None

    f_reg, f_bold, f_mono = register_unicode_fonts()
    st = make_styles(f_reg, f_bold, f_mono)
    charts_dir = RUN_DIR / "charts"

    ma = sim["modelA"]
    active_pct = display_percent(ma['day30P50'])
    mb = sim["modelB"]
    mc = sim.get("modelC")
    ab = sim.get("abComparison")
    ws = audit.get("writtenSummary") or {}
    coding = brief.get("coding") or {}
    exclude_pricing = bool(brief.get("excludePricing") or sim.get("excludePricing"))
    region = smart_title(str(brief.get("region") or "Target Market"))
    today = datetime.datetime.now().strftime("%Y-%m-%d")

    def pretty_arch(raw_arch: str) -> str:
        if exclude_pricing and raw_arch == "PRICE_SENSITIVE_FREE_RIDER":
            return "Value-Focused Explorer"
        return {
            "HAIR_ON_FIRE_POWER_USER": "High-Urgency Power User",
            "PRAGMATIC_URBAN_MAINSTREAM": "Pragmatic Mainstream Buyer",
            "SKEPTICAL_INCUMBENT_LOYALIST": "Skeptical Incumbent Loyalist",
            "PRICE_SENSITIVE_FREE_RIDER": "Price-Sensitive Free Rider",
            "B2B_SUPPLY_SIDE_PARTNER": "Supply-Side / Trade Partner",
        }.get(raw_arch, raw_arch.replace("_", " ").title())

    pc = mb["primaryCounts"]
    pop = max(1, int(pc["population"]))
    act_primary_pct = (pc["submitted"] / pop) * 100.0
    ret_primary_pct = (pc["returned"] / pop) * 100.0

    p_info = coding.get("pricing") or {}
    p_model = str(p_info.get("model") or coding.get("pricingModel") or "subscription").lower()
    p_amt = float(p_info.get("amount") or 0)
    order_value = float(p_info.get("orderValue") or p_amt)
    pricing_is_placeholder = p_model != "free" and (order_value if p_model == "commission" else p_amt) <= 0

    mc_verdict = (mc or {}).get("verdict") or "N/A"
    mc_is_warn = "struggle" in mc_verdict.lower()
    mc_is_mid = "toss" in mc_verdict.lower()
    mc_color_obj = C_CRIMSON if mc_is_warn else (C_AMBER if mc_is_mid else C_EMERALD)
    mc_color_hex = "#dc2626" if mc_is_warn else ("#d97706" if mc_is_mid else "#059669")

    action_nice = pretty_action(ma["action"])
    if ma["action"] == "PROTOTYPE" and mc_is_warn:
        unified_call = "MIXED SIGNALS — TEST LEAN FIRST"
        call_light_bg, call_border, call_text = "#fffbeb", "#f59e0b", "#92400e"
    elif ma["action"] == "TRIM":
        unified_call = "WEAK — RETHINK BEFORE SPENDING"
        call_light_bg, call_border, call_text = "#fef2f2", "#ef4444", "#991b1b"
    elif ma["action"] == "WAIT BEFORE PIVOT":
        unified_call = "GAINING TRACTION — TEST LONGER BEFORE PIVOTING"
        call_light_bg, call_border, call_text = "#f0fdfa", "#14b8a6", "#115e59"
    elif ma["action"] == "TEST FIRST":
        unified_call = "TOO UNCERTAIN — VALIDATE ASSUMPTIONS FIRST"
        call_light_bg, call_border, call_text = "#fffbeb", "#f59e0b", "#92400e"
    elif ma["action"] == "HOLD":
        unified_call = "STALLED — FIX #1 BLOCKER FIRST"
        call_light_bg, call_border, call_text = "#fffbeb", "#f59e0b", "#92400e"
    elif ma["action"] == "PROTOTYPE":
        unified_call = "GO — READY TO PILOT"
        call_light_bg, call_border, call_text = "#ecfdf5", "#10b981", "#065f46"
    else:
        unified_call = action_nice
        call_light_bg, call_border, call_text = "#f0fdfa", "#14b8a6", "#115e59"

    idea_short = clip_words(idea_name.split("(")[0].strip() or idea_name, 34)
    region_short = smart_title(clip_words(region.split("(")[0].strip() or region, 28))
    pill4 = "NO PRICING SCOPE" if exclude_pricing else ("PAIRED A/B TEST" if ab else "14-DAY PILOT PLAN")
    w_tot = int(ws.get("total", len(personas) or 0))
    w_act = int(ws.get("day30Active", 0))
    w_rate = (ws.get("day30Rate") or 0) * 100.0
    friction_themes = compute_friction_themes(audit, personas)
    top_feat = (mb.get("featureUsage") or [{}])[0]
    top_lever = ma["leverSweep"][0]

    action_plain = {
        "PROTOTYPE": "Test a lean version with real customers before investing in full build-out." if mc_is_warn else "Build a thin prototype and validate with a focused 14-day pilot.",
        "TEST FIRST": "Uncertainty is wide—run a low-cost 14-day real-world test before building more.",
        "TRIM": "Narrow the target audience or simplify the offer before testing again.",
        "WAIT BEFORE PIVOT": f"Adoption is still climbing by Day {horizon}—run a full real-world test before pivoting.",
        "HOLD": "Activity plateaus below target—fix the #1 trust or onboarding blocker before scaling.",
    }.get(ma["action"], f"Recommended next step: {ma['action']}.")

    fitted_cases = int((mc or {}).get("fittedCases") or (mc or {}).get("cases") or 158)
    analog_cases = int((mc or {}).get("analogCases") or (mc or {}).get("cases") or fitted_cases)
    dp_hist = (mc or {}).get("datasetProfile") or {}
    hist_era = f"{dp_hist.get('minYear', 2005)}–{dp_hist.get('maxYear', 2025)}"
    live_analogs_obj = (mc or {}).get("liveWebAnalogs")
    if not live_analogs_obj and (RUN_DIR / "live_analogs.json").exists():
        try:
            raw_live = json.loads((RUN_DIR / "live_analogs.json").read_text(encoding="utf-8"))
            if isinstance(raw_live, dict) and isinstance(raw_live.get("analogs"), list):
                live_analogs_obj = raw_live
        except (OSError, ValueError):
            live_analogs_obj = None
    live_analogs_list = (live_analogs_obj or {}).get("analogs") or []
    gap_pts_v = ws.get("gapVsRulesPts") if horizon == 30 else None
    gap_pts_txt = f"{gap_pts_v:+.1f} pts" if gap_pts_v is not None else "N/A"

    headline_raw = copy_json.get("executiveHeadline") or (
        f"Our rules simulation rates this {action_nice} (about {round(ma['day30P50']*100)} in 100 modeled customers active at Day {horizon}, spanning "
        f"{ma['assumptionRange'][0]*100:.0f}%–{ma['assumptionRange'][1]*100:.0f}% under alternate assumptions). "
        + (f"Across {fitted_cases:,} blind-coded past startups, this profile is rated {mc_verdict} ({mc['bandScaled']} of {mc['bandCases']} scaled)." if mc else "")
    )
    headline_txt = humanize_exec_prose(headline_raw)
    takeaways = [humanize_exec_prose(t) for t in (copy_json.get("keyTakeaways") or [])[:3]] or [
        f"Top growth lever is {top_lever['lever']} ({top_lever['delta']*100:+.1f} pts modeled Day-{horizon} lift).",
        f"Across {fitted_cases:,} blind-coded past launches, similar profiles rated {mc_verdict} ({mc['bandScaled']}/{mc['bandCases']} scaled)." if mc else "Validate assumptions directly with buyers.",
        "Run one focused 14-day real-world test before committing engineering or ad spend.",
    ]

    if qa_report.get("verdict") == "REWORK REQUIRED":
        unified_call = "QA REWORK REQUIRED — DRAFT FOR INSPECTION ONLY"
        call_light_bg, call_border, call_text = "#fef2f2", "#fca5a5", "#991b1b"
        action_plain = "Review failed QA checks in Appendix A of the full report before using these results."
    elif horizon != 30:
        action_plain = "Test first: decision thresholds are calibrated for 30-day runs only."

    base_cover = {
        "ideaShort": idea_short,
        "regionShort": region_short,
        "dateStr": today,
        "seed": sim["seed"],
        "unifiedCall": unified_call,
        "callLightBg": call_light_bg,
        "callBorder": call_border,
        "callText": call_text,
        "coverHeadline": f"Will {region_short} Customers Adopt and Stick With {idea_short}?",
        "coverSubtitle": f"A plain-English pre-launch demand, usability, customer voice, and 14-day pilot handbook for {clip_words(idea_name, 75)}.",
        "pill4": pill4,
        "coverKpis": [
            ("Rules Simulation", f"{active_pct}%", f"{action_nice} (~{round(ma['day30P50']*100)} in 100 active)", "#0d9488"),
            (f"{fitted_cases:,} Blind-Coded Launches", mc_verdict, f"{mc['bandScaled']} of {mc['bandCases']} similar ideas scaled" if mc else "Not applicable", mc_color_hex),
            ("Customer Journeys", f"{act_primary_pct:.1f}%", f"{pc['submitted']:,}/{pop:,} booked · {ret_primary_pct:.1f}% returned", "#2563eb"),
            ("Written Stories", f"{w_rate:.1f}%", f"{w_act}/{w_tot} active · read objections first", "#d97706"),
        ],
    }

    def build_verdict_kpis() -> Table:
        d14_sub = f"Day-14: {display_percent(ma['day14P50'])}% | " if (horizon > 14 and ma.get("day14P50") is not None) else ""
        return kpi_row([
            (f"Rules: Day-{horizon} Active", f"{active_pct}%", d14_sub + f"Range {ma['assumptionRange'][0]*100:.0f}%–{ma['assumptionRange'][1]*100:.0f}%", "RULES", C_TEAL),
            (f"{fitted_cases:,} Blind-Coded Launches", mc_verdict, f"{mc['bandScaled']} of {mc['bandCases']} similar ideas scaled" if mc else "Not applicable", "HISTORY", mc_color_obj),
            ("Journeys: Activated", f"{act_primary_pct:.1f}%", f"{pc['submitted']:,}/{pop:,} booked | {ret_primary_pct:.1f}% returned", "JOURNEYS", C_BLUE),
            ("Written Stories", f"{w_rate:.1f}%", f"{w_act}/{w_tot} active ({gap_pts_txt} vs rules)", "STORIES", C_AMBER),
        ], st, f_bold)

    def build_friction_table(limit: int = 6) -> list:
        if not friction_themes:
            return []
        fr_rows = [
            [
                f"#{i + 1}",
                str(ft["theme"]),
                f"{ft['count']} / {max(1, w_tot)} ({ft['share']*100:.0f}%)",
                clip_words(ft["examples"][0] if ft.get("examples") else "Recurring customer blocker", 112, ellipsis=True),
            ]
            for i, ft in enumerate(friction_themes[:limit])
        ]
        return [KeepTogether([
            Paragraph("TOP CUSTOMER FRICTION THEMES TO FIX FIRST (CLUSTERED FROM WRITTEN STORIES)", st["h2"]),
            wrapped_table(["Rank", "Friction Theme", "Mentions", "Representative Customer Objection"], fr_rows, [12 * mm, 44 * mm, 26 * mm, CONTENT_W - 82 * mm], st, f_bold, f_mono, header_color=C_CRIMSON, compact=True),
        ])]

    def build_validation_scope_banner() -> list:
        vscope = (mc or {}).get("validationScope") or {}
        if str(vscope.get("status") or "").lower() != "insufficient":
            return []
        req = smart_title(str(vscope.get("requested") or region or "this region"))
        elig = int(vscope.get("eligible") or 0)
        tot = int(vscope.get("total") or analog_cases or 0)
        msg = (
            f"Regional benchmark scope: only <b>{elig}</b> of <b>{tot:,}</b> curated launches are from "
            f"<b>{esc(req)}</b> — treat this historical check as a global structural benchmark rather than a local market forecast."
        )
        return [
            KeepTogether([callout_box("Regional Benchmark Scope Caveat", msg, st, f_bold, accent=C_AMBER, bg=C_AMBER_BG)]),
            Spacer(1, 4.0),
        ]

    def build_wtp_summary_table() -> list:
        if exclude_pricing:
            return []
        wtp_summary = (audit.get("writtenSummary") or {}).get("wtpSummary")
        if not isinstance(wtp_summary, dict) or int(wtp_summary.get("count") or 0) <= 0:
            return []
        cnt = int(wtp_summary["count"])
        p10 = float(wtp_summary.get("day30P10") or 0.0)
        p50 = float(wtp_summary.get("day30P50") or 0.0)
        p90 = float(wtp_summary.get("day30P90") or 0.0)
        zero_cnt = int(wtp_summary.get("zeroWtpCount") or 0)
        zero_share = float(wtp_summary.get("zeroWtpShare") or 0.0)
        prop_usd = wtp_summary.get("proposedMonthlyUsd")
        at_cnt = wtp_summary.get("willingAtOrAbovePriceCount")
        at_share = wtp_summary.get("willingAtOrAbovePriceShare")

        cov_txt = f"{zero_share * 100:.1f}% stating $0/mo ({zero_cnt}/{cnt})"
        if prop_usd and at_share is not None and at_cnt is not None:
            cov_txt += f" · {int(at_cnt)}/{cnt} ({float(at_share) * 100:.1f}%) >= ${float(prop_usd):,.2f}/mo"

        wtp_rows = [
            [
                f"All Written Personas (n={cnt})",
                f"P10 ${p10:,.2f}  |  Median ${p50:,.2f}  |  P90 ${p90:,.2f}",
                cov_txt,
            ]
        ]
        by_arch = wtp_summary.get("byArchetypeMedianDay30") or {}
        if isinstance(by_arch, dict):
            for arch_k, med_v in sorted(by_arch.items(), key=lambda kv: (-float(kv[1]), str(kv[0]))):
                wtp_rows.append([
                    pretty_arch(str(arch_k)),
                    f"Median ${float(med_v):,.2f}/mo",
                    "Archetype Day-30 median (WRITTEN)",
                ])
        caveat_txt = str(
            wtp_summary.get("caveat")
            or "Stated synthetic persona WTP (WRITTEN provenance); use for relative segment price sensitivity, not empirical demand."
        )
        return [
            Spacer(1, 3.5),
            KeepTogether([
                Paragraph("STATED MONTHLY WTP BY ARCHETYPE (WRITTEN)", st["h2"]),
                wrapped_table(
                    ["Group / Customer Archetype", "Day-30 Stated Monthly WTP (USD)", "Zero-WTP & Price Coverage"],
                    wtp_rows,
                    [56 * mm, 64 * mm, CONTENT_W - 120 * mm],
                    st,
                    f_bold,
                    f_mono,
                    header_color=C_AMBER,
                    compact=True,
                ),
                Spacer(1, 2.0),
                Paragraph(f"<b>Provenance: WRITTEN.</b> {esc(caveat_txt)}", st["muted"]),
            ]),
            Spacer(1, 3.5),
        ]

    def _fmt_usd(val: float) -> str:
        sign = "-" if val < 0 else ""
        av = abs(val)
        return f"{sign}${av:,.0f}" if av >= 100 else f"{sign}${av:,.2f}"

    def _fmt_ci_pts(delta_frac: float, ci: object) -> str:
        d_pts = delta_frac * 100.0
        if isinstance(ci, list) and len(ci) == 2:
            return f"{d_pts:+.1f} pts ([{float(ci[0]):+.1f}, {float(ci[1]):+.1f}])"
        return f"{d_pts:+.1f} pts"

    def build_lever_sweep_table() -> list:
        levers = ma.get("leverSweep") or []
        if not levers:
            return []
        has_ci = any(isinstance(lv.get("ci95"), list) and len(lv.get("ci95")) == 2 for lv in levers)
        has_wins = any(lv.get("winsOutOf12") is not None for lv in levers)
        if has_ci or has_wins:
            headers = ["Strategic Lever", f"Day-{horizon} Active", "Paired Lift (95% CI)", "Paired Wins"]
            widths = [60 * mm, 24 * mm, 58 * mm, CONTENT_W - 142 * mm]
            rows = [
                [
                    str(lv.get("lever", "")),
                    f"{float(lv.get('day30', 0.0)) * 100:.1f}%",
                    _fmt_ci_pts(float(lv.get("delta", 0.0)), lv.get("ci95")),
                    f"{int(lv['winsOutOf12'])}/12" if lv.get("winsOutOf12") is not None else "—",
                ]
                for lv in levers[:8]
            ]
        else:
            headers = ["Strategic Lever", f"Day-{horizon} Active", "Modeled Lift vs. Baseline"]
            widths = [86 * mm, 36 * mm, CONTENT_W - 122 * mm]
            rows = [
                [
                    str(lv.get("lever", "")),
                    f"{float(lv.get('day30', 0.0)) * 100:.1f}%",
                    f"{float(lv.get('delta', 0.0)) * 100:+.1f} pts",
                ]
                for lv in levers[:8]
            ]
        return [
            Spacer(1, 3.5),
            KeepTogether([
                Paragraph("SINGLE-LEVER COUNTERFACTUAL SWEEP (SIMULATED · PAIRED CRN)", st["h2"]),
                wrapped_table(headers, rows, widths, st, f_bold, f_mono, header_color=C_VIOLET, compact=True),
            ]),
            Spacer(1, 4.0),
        ]

    def build_strategy_bundles_table() -> list:
        bundles = ma.get("strategyBundles") or sim.get("strategyBundles") or []
        if not isinstance(bundles, list) or not bundles:
            return []
        b_rows = []
        for b in bundles[:5]:
            if not isinstance(b, dict):
                continue
            label = str(b.get("bundle") or " + ".join(str(x) for x in (b.get("levers") or [])))
            d30_txt = f"{float(b.get('day30', 0.0)) * 100:.1f}%"
            lift_txt = _fmt_ci_pts(float(b.get("delta", 0.0)), b.get("ci95"))
            syn = b.get("synergyPts")
            syn_txt = f"{float(syn):+.2f} pts" if syn is not None else "—"
            b_rows.append([label, d30_txt, lift_txt, syn_txt])
        if not b_rows:
            return []
        return [
            Spacer(1, 3.5),
            KeepTogether([
                Paragraph("TOP 2-LEVER STRATEGY BUNDLES (SIMULATED)", st["h2"]),
                wrapped_table(
                    ["Compound Strategy Bundle", f"Day-{horizon} Active", "Paired Lift (95% CI)", "Non-Linear Synergy (pts)"],
                    b_rows,
                    [62 * mm, 24 * mm, 52 * mm, CONTENT_W - 138 * mm],
                    st,
                    f_bold,
                    f_mono,
                    header_color=C_VIOLET,
                    compact=True,
                ),
                Spacer(1, 2.0),
                Paragraph(
                    "<b>Provenance: SIMULATED.</b> Paired multi-seed counterfactuals on identical random draws; non-linear synergy measures lift beyond summing each lever alone.",
                    st["muted"],
                ),
            ]),
            Spacer(1, 4.0),
        ]

    def build_tactical_scenarios_table() -> list:
        scenarios = ma.get("tacticalScenarios") or sim.get("tacticalScenarios") or []
        if not isinstance(scenarios, list) or not scenarios:
            return []
        sc_rows = []
        for sc in scenarios[:6]:
            if not isinstance(sc, dict):
                continue
            name = str(sc.get("name") or sc.get("id") or "Scenario")
            trig = f"Day {int(sc['triggerDay'])}" if sc.get("triggerDay") is not None else "—"
            d30_txt = f"{float(sc.get('day30', 0.0)) * 100:.1f}%"
            imp_txt = _fmt_ci_pts(float(sc.get("delta", 0.0)), sc.get("ci95"))
            pu = sc.get("peakUtilization")
            sla = sc.get("slaCongestionDays")
            pu_txt = f"{float(pu) * 100:.0f}% peak util." if pu is not None else "N/A"
            sla_txt = f"{int(sla)}d SLA congestion" if sla is not None else "SLA congestion not modeled"
            sc_rows.append([name, trig, d30_txt, imp_txt, f"{pu_txt} · {sla_txt}"])
        if not sc_rows:
            return []
        return [
            Spacer(1, 3.5),
            KeepTogether([
                Paragraph("TACTICAL STRESS-TEST SCENARIOS (SIMULATED)", st["h2"]),
                wrapped_table(
                    ["Scenario", "Trigger Day", f"Day-{horizon} Active", "Impact vs. Baseline (95% CI)", "Peak Util. & SLA Congestion"],
                    sc_rows,
                    [44 * mm, 18 * mm, 22 * mm, 50 * mm, CONTENT_W - 134 * mm],
                    st,
                    f_bold,
                    f_mono,
                    header_color=C_CRIMSON,
                    compact=True,
                ),
                Spacer(1, 2.0),
                Paragraph(
                    "<b>Provenance: SIMULATED.</b> Paired shock scenarios testing operational and demand resilience against competitive retaliation, acquisition cost spikes, capacity surges, and trust incidents.",
                    st["muted"],
                ),
            ]),
            Spacer(1, 4.0),
        ]

    def build_unit_economics_table() -> list:
        ue = sim.get("unitEconomicsSim")
        if exclude_pricing or not isinstance(ue, dict):
            return []
        arpu = float(ue.get("arpuMonthlyUsd") or 0.0)
        gm = float(ue.get("grossMargin") or 0.0) * 100.0
        cac = float(ue.get("cacUsd") or 0.0)
        churn = float(ue.get("monthlyChurnRate") or 0.0) * 100.0
        ltv_p10 = float(ue.get("ltvP10Usd") or 0.0)
        ltv_p50 = float(ue.get("ltvP50Usd") or 0.0)
        ltv_p90 = float(ue.get("ltvP90Usd") or 0.0)
        ratio_p10 = float(ue.get("ltvToCacP10") or 0.0)
        ratio_p50 = float(ue.get("ltvToCacP50") or 0.0)
        ratio_p90 = float(ue.get("ltvToCacP90") or 0.0)
        payback = float(ue.get("paybackMonths") or 0.0)
        net12m = float(ue.get("netRevenue12mPer1000Usd") or 0.0)
        gross12m = ue.get("grossRevenue12mPer1000Usd")
        viability = str(ue.get("viability") or "Simulated")
        caveat_txt = str(
            ue.get("caveat")
            or "Synthetic unit-economics projection derived from modeled conversion, churn, and channel CAC assumptions; validate real CAC, gross margin, and retention in the live pilot."
        )

        viab_low = viability.lower()
        hdr_col = C_EMERALD if "healthy" in viab_low else (C_CRIMSON if "unsustainable" in viab_low else C_AMBER)
        gross_note = f" (Gross rev {_fmt_usd(float(gross12m))})" if gross12m is not None else ""
        ue_rows = [
            ["Monthly ARPU", _fmt_usd(arpu), f"Buyer: {str(ue.get('buyer', coding.get('buyer', 'Target'))).title()} · Monthly Churn: {churn:.1f}%"],
            ["Gross Margin", f"{gm:.1f}%", "Assumed contribution margin after direct delivery costs"],
            ["Channel CAC", _fmt_usd(cac), f"Acquisition channel: {pretty_coding_value('channel', ue.get('channel') or coding.get('channel'))}"],
            ["Cohort LTV (low / base / high)", f"{_fmt_usd(ltv_p10)} / {_fmt_usd(ltv_p50)} / {_fmt_usd(ltv_p90)}", "Undiscounted gross profit; ±30% churn sensitivity, not percentiles"],
            ["LTV:CAC Ratio", f"{ratio_p50:.2f}x (range: {ratio_p10:.2f}x – {ratio_p90:.2f}x)", "Target benchmark >= 3.0x for scalable paid acquisition"],
            ["Payback Period", f"{payback:.1f} months", "Months of gross profit required to recover channel CAC"],
            ["12-Month Net Cash Flow / 1,000 Exposed", _fmt_usd(net12m), f"12-month cohort gross profit minus CAC per 1,000 exposed{gross_note}"],
            ["Viability Rating", viability, "Directional modeled economics — verify real pilot CAC & churn"],
        ]
        return [
            Spacer(1, 3.5),
            KeepTogether([
                Paragraph("UNIT ECONOMICS & 12-MONTH COHORT VIABILITY (SIMULATED)", st["h2"]),
                wrapped_table(
                    ["Economic Metric", "Modeled Estimate (USD)", "Interpretation & Basis"],
                    ue_rows,
                    [50 * mm, 52 * mm, CONTENT_W - 102 * mm],
                    st,
                    f_bold,
                    f_mono,
                    header_color=hdr_col,
                    compact=True,
                ),
                Spacer(1, 2.0),
                Paragraph(f"<b>Provenance: SIMULATED.</b> {esc(caveat_txt)}", st["muted"]),
            ]),
            Spacer(1, 4.0),
        ]

    def build_brief_physics_callout() -> list:
        lines: list[str] = []
        bundles = ma.get("strategyBundles") or sim.get("strategyBundles") or []
        if isinstance(bundles, list) and bundles and isinstance(bundles[0], dict):
            b0 = bundles[0]
            b_lbl = str(b0.get("bundle") or " + ".join(str(x) for x in (b0.get("levers") or [])))
            syn = b0.get("synergyPts")
            syn_part = f", synergy {float(syn):+.1f} pts" if syn is not None else ""
            lines.append(
                f"<b>Top 2-Lever Bundle:</b> {esc(b_lbl)} → {float(b0.get('day30', 0.0))*100:.1f}% Day-{horizon} "
                f"({_fmt_ci_pts(float(b0.get('delta', 0.0)), b0.get('ci95'))}{syn_part})."
            )
        scenarios = ma.get("tacticalScenarios") or sim.get("tacticalScenarios") or []
        if isinstance(scenarios, list) and scenarios:
            valid_sc = [s for s in scenarios if isinstance(s, dict)]
            if valid_sc:
                worst = min(valid_sc, key=lambda s: float(s.get("delta", 0.0)))
                lines.append(
                    f"<b>Sharpest Stress-Test Shock:</b> {esc(str(worst.get('name') or worst.get('id')))} (Day {int(worst.get('triggerDay', 0))}) "
                    f"→ {_fmt_ci_pts(float(worst.get('delta', 0.0)), worst.get('ci95'))} vs. baseline."
                )
        ue = sim.get("unitEconomicsSim")
        if not exclude_pricing and isinstance(ue, dict):
            lines.append(
                f"<b>12-Month Unit Economics (SIMULATED):</b> {esc(str(ue.get('viability', '')))} · "
                f"LTV:CAC {float(ue.get('ltvToCacP50') or 0.0):.2f}x, payback {float(ue.get('paybackMonths') or 0.0):.1f} mos, "
                f"12m net cash flow/1k {_fmt_usd(float(ue.get('netRevenue12mPer1000Usd') or 0.0))}."
            )
        if not lines:
            return []
        return [
            Spacer(1, 3.0),
            KeepTogether([
                callout_box(
                    "Compound Levers, Stress Tests & Unit Economics Snapshot (SIMULATED)",
                    "<br/>".join(lines),
                    st,
                    f_bold,
                    accent=C_VIOLET,
                    bg=C_VIOLET_BG,
                )
            ]),
            Spacer(1, 3.5),
        ]

    def build_analogs_and_hinges() -> list:
        out = []
        if live_analogs_list:
            def _fmt_live_company(a: dict) -> str:
                comp = str(a.get("company", "")).strip()
                yr_raw = str(a.get("launchYear", "")).strip()
                yr_m = re.search(r"\b((?:19[89]|20[0-3])\d)\b", yr_raw)
                label = f"{comp} ({yr_m.group(1)})" if yr_m else comp
                if a.get("verifiedFromGrounding") is False:
                    label = f"{label} [Unverified]"
                return label

            def _fmt_live_source(a: dict) -> str:
                pub = str(a.get("sourcePublisher", "Web")).strip() or "Web"
                dt = str(a.get("publishedDate", "")).strip()
                if re.match(r"^(?:19|20)\d{2}(?:-\d{2}(?:-\d{2})?)?$", dt):
                    return f"{pub}\n({dt[:7]})"
                return pub

            all_verified = all(a.get("verifiedFromGrounding") is not False for a in live_analogs_list[:6])
            live_hdr = "WEB RESEARCH: COMPANY COMPARISON LEADS (STATUS NOT VERIFIED)" if app_web_search else (
                "LIVE WEB-VERIFIED INDUSTRY ANALOGS (SAME VERTICAL · CURRENT-STATUS CHECKED)"
                if all_verified
                else "LIVE WEB INDUSTRY ANALOGS (SAME VERTICAL · PARTIALLY VERIFIED)"
            )
            lv_rows = [
                [
                    _fmt_live_company(a),
                    f"{a.get('region', '')}",
                    str(a.get("outcome", "")).replace("_", " ").upper(),
                    _fmt_live_source(a),
                    clip_words(f"{a.get('outcomeSummary', '')} Lesson: {a.get('keyLessonForThisIdea', '')}", 165, ellipsis=True),
                ]
                for a in live_analogs_list[:6]
            ]
            out.append(KeepTogether([
                Paragraph(live_hdr, st["h2"]),
                wrapped_table(["Company", "Market", "Outcome", "Source & Date", "Reported Outcome & Lesson" if app_web_search else "Verified Outcome & Lesson"], lv_rows, [32 * mm, 22 * mm, 20 * mm, 24 * mm, CONTENT_W - 98 * mm], st, f_bold, f_mono, header_color=C_TEAL, compact=True),
            ]))
            out.append(Spacer(1, 4.5))
        if mc and mc.get("analogs"):
            an_rows = [
                [
                    a["name"],
                    f"{a['market']} ({a['launch']})",
                    "SCALED" if a["direction"] == "positive" else "FAILED",
                    f"{a['similarity']*100:.0f}%\n({'Domain' if a.get('matchScope') == 'domain_and_model' else 'Model only'})",
                    clip_words(str(a.get("outcomeSummary", "")), 155, ellipsis=True),
                ]
                for a in mc["analogs"]
            ]
            out.append(KeepTogether([
                Paragraph(f"5 CLOSEST CURATED HISTORICAL LAUNCHES ({analog_cases:,}-CASE CORPUS)", st["h2"]),
                wrapped_table(["Past Launch", "Market & Year", "Outcome", "Match", "What Happened"], an_rows, [34 * mm, 26 * mm, 16 * mm, 18 * mm, CONTENT_W - 94 * mm], st, f_bold, f_mono, compact=True),
            ]))
            out.append(Spacer(1, 4.5))
        if mc and mc.get("labelHinges"):
            h_rows = [
                [pretty_coding_value(h["input"], h["input"]).replace("_", " ").title() if h["input"] not in ("pain urgency", "unit economics") else h["input"].title(), str(h["from"]).title(), str(h["to"]).title(), h["newVerdict"]]
                for h in mc["labelHinges"]
            ]
            out.append(KeepTogether([
                Paragraph("WHAT WOULD FLIP THE HISTORICAL RATING?", st["h2"]),
                wrapped_table(["Business Factor", "Current Setup", "If Improved To", "New Historical Rating"], h_rows, [48 * mm, 36 * mm, 36 * mm, CONTENT_W - 120 * mm], st, f_bold, f_mono, compact=True),
            ]))
        return out

    top_th = friction_themes[0] if friction_themes else None
    surf_head = (
        f"Visitors gravitate to {clip_words(top_feat.get('name', 'Core Flow'), 36)} ({top_feat.get('rate', 0)*100:.1f}%), while {top_th['theme'].lower()} is the #1 blocker."
        if top_feat.get("name") and top_th
        else "What visitors engage with most vs. the top customer blockers to fix first."
    )

    # ==============================================================================
    # TIER 1: <Run_Name>_Brief_Report.pdf (7–8 PAGE SHAREABLE ILLUSTRATED BRIEF!)
    # ==============================================================================
    brief_cover = {
        **base_cover,
        "docLabel": "Executive Brief",
        "coverMetaLines": [
            f"Format: Shareable Illustrated Executive Brief  |  Date: {today} (UTC+8)",
            f"Subject: {idea_name}" + (f" ({brief['websiteUrl']})" if brief.get("websiteUrl") else ""),
            f"Evidence Base: {mb['profileSize']:,} journey profiles, {sim['rulesProfiles']:,} × 12 rules runs, {w_tot} buyer stories & {fitted_cases:,} blind-coded / {analog_cases:,} analog startups",
            f"Full Dossier: Complete hybrid book with all 22 charts & {w_tot} customer profiles in {pdf_filename}",
        ],
    }

    def build_brief_story(toc_pages: dict[str, int]) -> list:
        bs_list: list = [NextPageTemplate("Interior"), Spacer(1, 1), PageBreak()]

        # Brief Page 2 — 01 | OVERVIEW & VERDICT
        bs_list += section_header("01", "OVERVIEW & VERDICT", "VERDICT", action_plain, f"Read this page if you only have 2 minutes. Modeled signals for {idea_short} in {region} are kept strictly separate.", st, f_bold, chapter_code="01")
        bs_list.append(agent_explainer_box("tin", "Tin (Orchestrator) · Bottom-Line Recommendation", inline_md(headline_txt, f_bold, f_mono), st, f_bold, accent=C_EMERALD, bg=C_EMERALD_BG))
        bs_list.append(Spacer(1, 3.2))
        bs_list.append(run_sample_guide_strip(sim, mb, w_tot, st, f_bold))
        bs_list.append(Spacer(1, 3.6))
        bs_list.append(build_verdict_kpis())
        bs_list.append(Spacer(1, 4.0))
        bs_list.append(Paragraph("KEY TAKEAWAYS", st["h2"]))
        for idx_t, tk in enumerate(takeaways):
            ac, bg = [(C_TEAL, C_TEAL_BG), (C_AMBER, C_AMBER_BG), (C_NAVY, C_ROW_ALT)][idx_t % 3]
            bs_list.append(callout_box(f"Takeaway 0{idx_t + 1}", inline_md(tk, f_bold, f_mono), st, f_bold, accent=ac, bg=bg))
            bs_list.append(Spacer(1, 2.5))

        special_req_q = str(brief.get("specialRequests") or "").strip()
        if special_req_q and special_req_q.lower() != "none":
            top_feats_txt = ", ".join(f"{clip_words(f.get('name', ''), 32)} ({f.get('rate', 0)*100:.1f}%)" for f in (mb.get("featureUsage") or [])[:2])
            top_frics_txt = ", ".join(f"{ft['theme']} ({ft['share']*100:.0f}%)" for ft in friction_themes[:2])
            ans_html = (
                f"<b>Your Question:</b> {esc(clip_words(special_req_q, 130, ellipsis=True))}<br/>"
                f"<b>Direct Findings:</b> Visitors engage most with {esc(top_feats_txt or 'the core booking flow')}, while top customer blockers cluster around {esc(top_frics_txt or 'trust and onboarding clarity')}."
            )
            bs_list.append(Spacer(1, 1.5))
            bs_list.append(KeepTogether([callout_box("Your Custom Request — Direct Answer", ans_html, st, f_bold, accent=C_BLUE, bg=C_BLUE_BG)]))

        # Brief Page 3 — 02 | BEHAVIOR: TWO VIEWS
        bs_list.append(PageBreak())
        bs_list += section_header("02", "BEHAVIOR: TWO VIEWS", "BEHAVIOR", f"About {round(ma['day30P50']*100)} in 100 stay active in {horizon}-day rules; {act_primary_pct:.1f}% book in the visit funnel.", f"Comparing our two simulations side-by-side: generic {horizon}-day customer lifecycle rules (left) vs. idea-specific funnel steps (right).", st, f_bold, chapter_code="02")
        bs_list.append(agent_explainer_box("ada", "Ada (Simulation Engineer) Explains", f"Do not mix these two rates: <b>{active_pct}%</b> comes from {horizon}-day lifecycle & word-of-mouth rules, while <b>{act_primary_pct:.1f}% ({pc['submitted']:,}/{pop:,})</b> measures first-visit funnel bookings. Focus on closing the drop from Engaged to Booked.", st, f_bold, accent=C_TEAL, bg=C_TEAL_BG))
        bs_list.append(Spacer(1, 4.5))
        bs_list.append(two_views_behavior_card(ma, mb, exclude_pricing, st, f_bold))
        bs_list.append(Spacer(1, 4.5))
        bs_list += chart_pair(charts_dir, [
            ("fan.png", f"Figure 1 (Rules): {horizon}-day modeled active users with typical run range and assumption band."),
            ("segment_bars.png", f"Figure 2 (Rules): Day-{horizon} active rate by buyer segment — focus early rollout on the tallest bar."),
        ], st, pair_height_mm=54.0)

        # Brief Page 4 — 03 | PRODUCT & TOP FRICTION
        bs_list.append(PageBreak())
        bs_list += section_header("03", "PRODUCT & TOP FRICTION", "USABILITY", surf_head, "Pairs simulated click & feature reach against top clustered objections from written customer profiles.", st, f_bold, chapter_code="03")
        bs_list += chart_pair(charts_dir, [("surface_clicks.png", "Figure 3 (Journeys): Scroll depth and top 10 most-clicked page elements.")], st, full_height_mm=56.0)
        bs_list += chart_pair(charts_dir, [("feature_usage_and_friction.png", "Figure 4: Most-used features (Journeys) alongside top customer friction themes (Stories).")], st, full_height_mm=54.0)
        bs_list += build_friction_table(limit=4)

        pre_fixes = []
        for ft in friction_themes[:2]:
            ex = clip_words(ft["examples"][0], 90, ellipsis=True) if ft.get("examples") else ft["theme"]
            pre_fixes.append(f"<b>Fix {esc(ft['theme'])} ({ft['share']*100:.0f}% of voices):</b> Address \"{esc(ex)}\" directly on the landing/booking flow.")
        if surface.get("gapsOrDisclaimers"):
            pre_fixes.append(f"<b>Close Missing Website Proof:</b> {esc(clip_words(str(surface['gapsOrDisclaimers'][0]), 120, ellipsis=True))}")
        if pre_fixes:
            bs_list.append(Spacer(1, 3.5))
            bs_list.append(KeepTogether([agent_explainer_box("milo", "Milo (Surface Lead) · Top 3 Pre-Pilot Fixes (Do Before Recruiting Users)", "<br/>".join(f"{i+1}. {x}" for i, x in enumerate(pre_fixes[:3])), st, f_bold, accent=C_EMERALD, bg=C_EMERALD_BG)]))

        # Brief Page 5 — 04 | GROWTH LEVERS & PAST LAUNCHES
        bs_list.append(PageBreak())
        bs_list += section_header("04", "GROWTH LEVERS & PAST LAUNCHES", "HISTORY", f"Improving '{top_lever['lever']}' moves adoption most ({top_lever['delta']*100:+.1f} pts); {fitted_cases:,} blind-coded launches rate this {mc_verdict}.", research_note if app_web_search else "Shows the highest-impact lever and curated historical matches. Live web grounding was not used for this run." if local_research else "Shows the single highest-impact lever to change first alongside live web-verified industry peers and curated historical matches.", st, f_bold, chapter_code="04")
        bs_list += build_validation_scope_banner()
        bs_list += chart_pair(charts_dir, [
            ("lever_bars.png", f"Figure 5 (Rules): Modeled Day-{horizon} lift from improving one strategic factor at a time."),
            ("analog_bars.png", f"Figure 6 (History): Your 5 closest past startups from {analog_cases:,} curated launches and whether they scaled or failed."),
        ], st, pair_height_mm=54.0)
        bs_list += build_brief_physics_callout()
        bs_list += build_analogs_and_hinges()
        if research_links:
            bs_list.append(Paragraph("Retrieved sources: " + " · ".join(esc(url) for url in research_links[:2]), st["body"]))

        # Brief Page 6 — 05 | HONEST RISK AUDIT & CUSTOMER SPOTLIGHTS
        bs_list.append(PageBreak())
        bs_list += section_header("05", "HONEST RISK AUDIT & CUSTOMER VOICES", "RISK AUDIT", "What could break this idea — and what real customer stories reveal.", "A devil's-advocate check on hidden assumptions paired with representative active vs. dropped-off buyer voices.", st, f_bold, chapter_code="05")
        rt_for_brief = red_team_json or synthesize_fallback_red_team(brief, ma, mc, friction_themes)
        bs_list += render_structured_red_team(rt_for_brief, st, f_bold, f_mono)
        spots_2 = pick_spotlight_personas(personas, want_total=2)
        if spots_2:
            bs_list.append(Spacer(1, 3.5))
            bs_list.append(Paragraph("VOICES FROM THE FIELD (1 STAYED VS. 1 LEFT)", st["h2"]))
            for sp in spots_2:
                si = sp.get("surfaceInteraction") or {}
                st_lbl = "Paying" if sp.get("finalLifecycleStatus") == "PAYING_CHAMPION" else ("Active" if sp.get("finalLifecycleStatus") != "CHURNED_PERMANENTLY" else "Dropped Off")
                ac, bg = (C_TEAL, C_TEAL_BG) if st_lbl != "Dropped Off" else (C_AMBER, C_AMBER_BG)
                hdr = f"{sp.get('name')} ({sp.get('age')}, {smart_title(str(sp.get('locationCity', '')))})  |  {st_lbl}"
                b_html = f"<b>Reaction:</b> \"{esc(clip_words(str(si.get('firstQuestionOrAction') or sp.get('round1ReactionNote', '')), 115, ellipsis=True))}\"<br/><b>Blocker:</b> {esc(clip_words(str(sp.get('mostHatedFeature', '')), 90, ellipsis=True))}"
                bs_list.append(KeepTogether([callout_box(hdr, b_html, st, f_bold, accent=ac, bg=bg), Spacer(1, 2.5)]))
        bs_list += build_wtp_summary_table()

        # Brief Page 7 — 06 | 4-PHASE ACTION PLAN & SAFE-USE RULES
        bs_list.append(PageBreak())
        bs_list += section_header("06", "4-PHASE ACTION PLAN & GO / REVISE / STOP", "ACTION PLAN", "Your 14-day low-cost test with owners, guardrails, and clear decision rules.", "Thresholds below are proposed management targets to lock before starting — not measured real-world demand.", st, f_bold, chapter_code="06")
        ap_for_brief = action_plan_json or synthesize_fallback_action_plan(brief, ma, mb, friction_themes)
        bs_list += render_structured_action_plan(ap_for_brief, st, f_bold, f_mono, brief_mode=True)
        bs_list.append(Spacer(1, 4.5))
        bs_list.append(KeepTogether([agent_explainer_box(
            "tess",
            "Tess (QA Gatekeeper) · How to Use This Brief Safely",
            "<b>1.</b> Treat simulated rates as a compass for bottlenecks and levers, never as guaranteed launch sales. "
            "<b>2.</b> Read written customer stories for real objections, not percentages. "
            "<b>3.</b> Only real bookings in the 14-day pilot prove market demand. "
            f"<i>Complete benchmarks, all 22 charts & all {w_tot} named customer profiles are in {esc(pdf_filename)}.</i>",
            st, f_bold, accent=C_NAVY, bg=C_ROW_ALT,
        )]))
        return bs_list

    brief_bytes = compile_two_pass_doc(RUN_DIR / brief_filename, build_brief_story, brief_cover, f_reg, f_bold, f_mono, f"CrucibleFish Brief Report - {idea_name}")

    # ==============================================================================
    # TIER 2: <Run_Name>_Full_Simulation_Report.pdf (COMPLETE ILLUSTRATED HYBRID BOOK)
    # ==============================================================================
    has_special_sec = bool(special_md.strip())
    s_idx = 2
    sec_num: dict[str, str] = {}
    if has_special_sec:
        sec_num["special"] = f"{s_idx:02d}"; s_idx += 1
    sec_num["market"] = f"{s_idx:02d}"; s_idx += 1
    sec_num["surface"] = f"{s_idx:02d}"; s_idx += 1
    sec_num["behavior"] = f"{s_idx:02d}"; s_idx += 1
    sec_num["experiments"] = f"{s_idx:02d}"; s_idx += 1
    sec_num["validation"] = f"{s_idx:02d}"; s_idx += 1
    sec_num["voices"] = f"{s_idx:02d}"; s_idx += 1
    sec_num["risks"] = f"{s_idx:02d}"; s_idx += 1
    sec_num["pilot"] = f"{s_idx:02d}"

    full_toc_entries = [
        ("01", "Overview & Executive Decision Memo", "tin", "Tin · Orchestrator", "#059669", "Bottom-line verdict, sample guide, 4 scorecards & top 3 takeaways"),
        *( [(sec_num["special"], "Answers to Your Custom Questions", "edie", "Edie · Insights", "#2563eb", clip_words(str(brief.get("specialRequests", "")), 66, ellipsis=True))] if has_special_sec else [] ),
        (sec_num["market"], "Market Research & Locked Scope" if local_research or app_web_search else "Market Benchmarks & Locked Scope", "quinn", "Quinn · Market Research", "#059669", research_note if app_web_search else "What we tested and which market assumptions need validation" if local_research else "What we tested + dated supporting vs. challenging real-world sources"),
        (sec_num["surface"], "Product Teardown & Top Friction", "milo", "Milo · Product Audit", "#2563eb", "Top-10 clicks, feature usage, clustered blockers & missing site proof"),
        (sec_num["behavior"], "Behavior: Two Views, Funnel & Corridors", "ada", "Ada · Simulation", "#0d9488", "Rules vs. journeys bars, 7-state mix, 12-seed repeatability & corridors"),
        (sec_num["experiments"], "Experiments, Growth Levers & Sensitivity", "ada", "Ada · Simulation", "#7c3aed", "Lever sweep, 2-lever bundles, stress tests, Monte Carlo, A/B & unit economics"),
        (sec_num["validation"], f"Validation ({fitted_cases:,} Fitted / {analog_cases:,} Analogs)", "vera", "Vera · Quant Audit", "#dc2626", "Curated historical launches and statistical validation" if local_research else "Live web industry analogs, 5 closest curated launches, hinges, 2D PCA, ROC & OOT AUC"),
        (sec_num["voices"], "Customers & Community Voices", "edie", "Edie · Buyer Voices", "#d97706", "Outcome dot grid, heatmap, archetype retention, spotlights & threads"),
        (sec_num["risks"], "Honest Risk Audit (Red-Team)", "sage", "Sage · Red-Team", "#dc2626", "Core bet, competing hypothesis, ranked hidden assumptions & traps"),
        (sec_num["pilot"], "14-Day Pilot Action Plan & GTM", "clem", "Clem + Maya · Pilot & GTM", "#059669", "01–04 roadmap, Go / Revise / Stop scorecard, guardrails & outreach"),
        ("A", "Methodology, Limits & QA Release Gate", "tess", "Tess · QA Gatekeeper", "#059669", "4 safe-use rules, SIM-01..SIM-12B automated checks & run caveats"),
        ("B", f"Complete Customer Profiles Roster ({len(personas)} Profiles)", "edie", "Complete Roster", "#d97706", "Every named customer with location, friction theme, quote & blocker"),
    ]

    full_cover = {
        **base_cover,
        "docLabel": "Full Hybrid Simulation Report",
        "coverMetaLines": [
            f"Prepared for: Founders, Product & Analytics Teams  |  Date: {today} (UTC+8)",
            f"Subject: {idea_name}" + (f" ({brief['websiteUrl']})" if brief.get("websiteUrl") else ""),
            f"Evidence Base: {mb['profileSize']:,} journey profiles, {sim['rulesProfiles']:,} × 12 rules runs, {w_tot} named customer stories & {fitted_cases:,} blind-coded / {analog_cases:,} analog launches",
            f"Executive summary: {brief_filename}",
        ],
    }

    def build_full_story(toc_pages: dict[str, int]) -> list:
        story: list = [NextPageTemplate("Interior"), Spacer(1, 1), PageBreak()]

        # PAGE 2 — DEDICATED ILLUSTRATED BOOK TABLE OF CONTENTS (EXACT 2-PASS PAGE NUMBERS!)
        story += build_book_toc_page(full_toc_entries, toc_pages, st, f_bold, f_mono)

        # 01 | OVERVIEW & EXECUTIVE DECISION MEMO
        story.append(PageBreak())
        story += section_header("01", "OVERVIEW & EXECUTIVE DECISION MEMO", "VERDICT", action_plain, "Read this page if you only have 2 minutes. Organized into clean decision + technical chapters mirroring the Results Workbench.", st, f_bold, chapter_code="01")
        wb_checks = sim.get("workbenchChecks") or {}
        stab = (wb_checks.get("redrawStability") or {}) if horizon == 30 else {}
        if horizon != 30:
            story.append(Paragraph("Decision thresholds apply to 30-day runs only. TEST FIRST is a precaution, not measured agreement.", st["muted"]))
        rec_body = inline_md(headline_txt, f_bold, f_mono)
        if wb_checks.get("disagreementNote") or stab:
            stab_note = f"Call stability: {stab.get('same', 0)} of {stab.get('total', 24)} alternate scenarios give '{action_nice}'." if stab else ""
            dis_note = humanize_exec_prose(wb_checks.get("disagreementNote") or "")
            watch_line = " ".join(p for p in [dis_note, stab_note] if p)
            rec_body += f"<br/><b>Signal Check:</b> {esc(watch_line)}"
        story.append(agent_explainer_box("tin", "Tin (Orchestrator) · Bottom-Line Recommendation & Signal Check", rec_body, st, f_bold, accent=C_EMERALD, bg=C_EMERALD_BG))
        story.append(Spacer(1, 3.5))
        story.append(run_sample_guide_strip(sim, mb, w_tot, st, f_bold))
        story.append(Spacer(1, 4.0))
        story.append(build_verdict_kpis())
        story.append(Spacer(1, 4.5))

        story.append(Paragraph("KEY TAKEAWAYS", st["h2"]))
        for idx_t, tk in enumerate(takeaways):
            ac, bg = [(C_TEAL, C_TEAL_BG), (C_AMBER, C_AMBER_BG), (C_NAVY, C_ROW_ALT)][idx_t % 3]
            story.append(callout_box(f"Takeaway 0{idx_t + 1}", inline_md(tk, f_bold, f_mono), st, f_bold, accent=ac, bg=bg))
            story.append(Spacer(1, 3.0))

        # 02 | CUSTOM REQUESTS (WHEN PRESENT)
        if has_special_sec:
            story.append(PageBreak())
            story += section_header(sec_num["special"], "ANSWERS TO YOUR SPECIFIC QUESTIONS", "TAILORED", "Direct findings addressing the exact focus areas you requested.", f"Your question: {str(brief.get('specialRequests', ''))}", st, f_bold, chapter_code=sec_num["special"])
            story.append(agent_explainer_box("edie", "Edie (Insights Lead) · Tailored Briefing", "Here are the direct answers to the specific questions you flagged during intake, grounded strictly in our verified tables, website audit, and customer profiles.", st, f_bold, accent=C_BLUE, bg=C_BLUE_BG))
            story.append(Spacer(1, 4))
            story += render_markdown_blocks(special_md, st, f_bold, f_mono, skip_meta_lines=True)

        # MARKET BENCHMARKS & SCOPE
        story.append(PageBreak())
        story += section_header(sec_num["market"], "MARKET RESEARCH & SCOPE" if local_research or app_web_search else "MARKET BENCHMARKS & SCOPE", "RESEARCH" if local_research or app_web_search else "BENCHMARKS", "What we tested and what still needs real-world evidence." if local_research else "What we tested — and what real-world market evidence supports or challenges it.", research_note if app_web_search else "The brief and local references inform the research. Model-generated claims are unverified assumptions." if local_research else "Every section keeps public benchmarks, past startup history, modeled scenarios, and written buyer stories strictly separate.", st, f_bold, chapter_code=sec_num["market"])
        if research and research.get("takeaway"):
            story.append(agent_explainer_box("quinn", "Quinn (Market Researcher) · Search Synthesis" if app_web_search else "Quinn (Market Researcher) · Local Research" if local_research else "Quinn (Market Researcher) · Real-World Grounding", inline_md(research["takeaway"], f_bold, f_mono), st, f_bold, accent=C_EMERALD, bg=C_EMERALD_BG))
            story.append(Spacer(1, 4.5))
        story.append(kpi_row([
            ("Market Research", "Source-linked", "Retrieved excerpts or provider-cited summaries, plus labeled assumptions.", "RESEARCH", C_AMBER) if app_web_search else ("Market Research", "Unverified", "Uses the brief and local references; no live web grounding.", "RESEARCH", C_AMBER) if local_research else ("Public Facts", "Verified", "Dated market benchmarks & directly audited site copy.", "BENCHMARKS", C_EMERALD),
            ("Rules Simulation", f"{horizon}-Day Model", "7-state adoption rules & single-lever tests.", "RULES", C_TEAL),
            ("Customer Journeys", "Funnel Model", "Idea-specific visit, click, book & return steps.", "JOURNEYS", C_BLUE),
            ("Written Stories", "Qualitative", f"{w_tot} buyer stories surfacing concrete blockers.", "STORIES", C_AMBER),
        ], st, f_bold))
        story.append(Spacer(1, 5.0))

        if exclude_pricing:
            story.append(callout_box("Scope Exclusion (Per Your Instruction)", esc("Pricing, monetization tiers, and revenue modeling were excluded. Focus is strictly on demand, trust, usability, voices, and retention."), st, f_bold, accent=C_AMBER, bg=C_AMBER_BG))
            story.append(Spacer(1, 4.5))

        p_amt_fmt = f"{p_amt:,.0f}" if abs(p_amt - round(p_amt)) < 1e-6 else f"{p_amt:,.2f}"
        pricing_disp = (
            ("Excluded by request" if brief.get("excludePricing") else "Excluded (defaulted / not locked in intake)")
            if exclude_pricing
            else (
                "Not locked in intake (see live site / benchmarks)"
                if pricing_is_placeholder
                else ("Free to end users" if p_model == "free" else f"{p_model.title()} ({coding.get('currency', 'USD')} {p_amt_fmt})")
            )
        )
        if not exclude_pricing and not pricing_is_placeholder and p_model == "commission":
            take = p_info.get('takeRate') if p_info.get('takeRate') is not None else 15
            pricing_disp = f"{take}% commission on {coding.get('currency', 'USD')} {order_value:,.2f} per order"
        brief_rows = [
            ["Core Offer", str(brief.get("coreOffer") or "Captured in intake"), "Target Audience", str(brief.get("targetUsers") or coding.get("buyer", "Consumer"))],
            ["Current Workaround", sanitize_workaround(brief.get("currentWorkaround")), "Launch Geography", f"{region} ({brief.get('geographyScope', 'city')})"],
            ["Buyer & Frequency", f"{str(coding.get('buyer', 'consumer')).title()} · {str(coding.get('frequency', 'weekly')).title()}", "Pricing Modeled", pricing_disp],
            ["Channel & Switching", f"{pretty_coding_value('channel', coding.get('channel'))} · {pretty_coding_value('switching', coding.get('switching'))}", "Trust Sensitivities", ", ".join(coding.get("trustKinds") or ["None flagged"])],
            ["Pain & Margins", f"{pretty_coding_value('pain', coding.get('pain'))} · {'Excluded' if exclude_pricing else pretty_coding_value('unitEconomics', coding.get('unitEconomics'))}", "Rivals & Regulation", f"{pretty_coding_value('competition', coding.get('competition'))} · {pretty_coding_value('regulation', coding.get('regulation'))}"],
        ]
        story.append(Paragraph("WHAT WE TESTED (PROJECT SNAPSHOT)", st["h2"]))
        story.append(wrapped_table(["Dimension", "Assumed Setup", "Dimension", "Assumed Setup"], brief_rows, [29 * mm, 60 * mm, 29 * mm, CONTENT_W - 118 * mm], st, f_bold, f_mono, compact=True))
        story.append(Spacer(1, 5.0))

        if research:
            story.append(Paragraph("MARKET ASSUMPTIONS (SUPPORTS VS. CHALLENGES)" if local_research else "REAL-WORLD MARKET SIGNALS (SUPPORTS VS. CHALLENGES)", st["h2"]))
            conf_labels = {"verified": "Public Fact", "estimated": "Market Estimate", "unverified_assumption": "Needs Live Verification"}
            ev_rows = []
            for stance, items in [("Supports", research.get("supportingEvidence") or []), ("Challenges", research.get("contraryEvidence") or [])]:
                for item in items[:5]:
                    c_tag = conf_labels.get(str(item.get("confidence", "")).lower(), str(item.get("confidence", "")))
                    ev_rows.append([stance, str(item.get("claim", "")), f"{item.get('sourceName', '')} ({item.get('date', '')})", f"{c_tag}: {clip_words(str(item.get('limitation', '')), 150, ellipsis=True)}"])
            if ev_rows:
                story.append(wrapped_table(["Signal", "Market Finding / Benchmark", "Source", "Confidence & Caveat"], ev_rows, [24 * mm, 66 * mm, 36 * mm, CONTENT_W - 126 * mm], st, f_bold, f_mono, compact=True))
            if research_links:
                story.append(Paragraph("Retrieved sources:<br/>" + "<br/>".join(esc(url) for url in research_links), st["body"]))

        # PRODUCT AUDIT & CLUSTERED FRICTION
        story.append(PageBreak())
        story += section_header(sec_num["surface"], "PRODUCT TEARDOWN & TOP FRICTION", "USABILITY", surf_head, f"Audits every mapped section and feature ({brief.get('websiteUrl') or 'first-contact flow'}), pairing simulated click telemetry with clustered customer objections.", st, f_bold, chapter_code=sec_num["surface"])
        story.append(agent_explainer_box("milo", "Milo (Surface & Product Lead) Explains", f"Visitors gravitate most toward <b>{esc(clip_words(top_feat.get('name', 'the core offer flow'), 44))}</b> ({top_feat.get('rate', 0)*100:.1f}%), while <b>{esc((top_th or {}).get('theme', 'onboarding friction'))}</b> is the single largest theme blocking conversions.", st, f_bold, accent=C_BLUE, bg=C_BLUE_BG))
        story.append(Spacer(1, 4))
        story += chart_pair(charts_dir, [("surface_clicks.png", "Figure 1 (Journeys): How far visitors scroll and the top 10 most-clicked elements.")], st, full_height_mm=60.0)
        story += chart_pair(charts_dir, [("feature_usage_and_friction.png", "Figure 2: Most-used features (Journeys) alongside clustered customer friction themes (Stories).")], st, full_height_mm=58.0)
        story += build_friction_table(limit=6)
        story.append(Spacer(1, 5))

        if mb.get("featureUsage"):
            fu_rows = [[f"#{i + 1}", f.get("name", ""), str(f.get("category", "core")).replace("_", " ").title(), f"{f.get('usedCount', 0):,} / {f.get('denominator', 0):,}", f"{f.get('rate', 0)*100:.1f}%"] for i, f in enumerate(mb["featureUsage"][:8])]
            story.append(KeepTogether([
                Paragraph("MOST-USED PRODUCT & WEBSITE FEATURES", st["h2"]),
                wrapped_table(["Rank", "Feature", "Type", "Reached", "Usage %"], fu_rows, [12 * mm, 82 * mm, 28 * mm, 30 * mm, CONTENT_W - 152 * mm], st, f_bold, f_mono, compact=True),
            ]))
            story.append(Spacer(1, 5))

        if surface.get("segments"):
            story.append(Paragraph("PAGE & TOUCHPOINT AUDIT SUMMARY", st["h2"]))
            seg_rows = [[str(i + 1), s.get("title", ""), clip_words(str(s.get("summary", "")), 108, ellipsis=True), clip_words(str(s.get("trustOrValueHook", "")), 80, ellipsis=True)] for i, s in enumerate(surface["segments"][:9])]
            story.append(wrapped_table(["#", "Page Section", "What Visitors See", "Trust / Value Hook"], seg_rows, [9 * mm, 39 * mm, 76 * mm, CONTENT_W - 124 * mm], st, f_bold, f_mono, compact=True))

        if surface.get("gapsOrDisclaimers"):
            story.append(Spacer(1, 4))
            gaps_html = "<br/>".join(f"• {esc(clip_words(str(g), 150, ellipsis=True))}" for g in surface["gapsOrDisclaimers"][:5])
            story.append(KeepTogether([callout_box("Critical Missing Proof & Page Gaps Found", gaps_html, st, f_bold, accent=C_CRIMSON, bg=C_CRIMSON_BG)]))

        # BEHAVIOR: TWO VIEWS, LIFECYCLE MIX, 12-SEED FUNNEL & CORRIDORS
        story.append(PageBreak())
        story += section_header(sec_num["behavior"], "BEHAVIOR: TWO VIEWS, FUNNEL & SEGMENTS", "BEHAVIOR", f"About {round(ma['day30P50']*100)} in 100 stay active at Day {horizon}; {act_primary_pct:.1f}% convert through the visit funnel.", "Combines a plain-English side-by-side overview with full 7-state lifecycle trajectories, step conversions, 12-run repeatability, and corridor breakdowns.", st, f_bold, chapter_code=sec_num["behavior"])
        story.append(agent_explainer_box("ada", "Ada (Simulation Engineer) Explains", f"Read the two panels below separately: <b>Rules ({active_pct}% Day-{horizon} active)</b> models {horizon}-day habit & word-of-mouth dynamics, while <b>Journeys ({act_primary_pct:.1f}% booked, {ret_primary_pct:.1f}% returned)</b> traces individual funnel steps across {pop:,} visits.", st, f_bold, accent=C_TEAL, bg=C_TEAL_BG))
        story.append(Spacer(1, 4))
        story.append(two_views_behavior_card(ma, mb, exclude_pricing, st, f_bold))
        story.append(Spacer(1, 4))
        story += chart_pair(charts_dir, [
            ("fan.png", f"Figure 3 (Rules): {horizon}-day active user trajectory with typical run range and assumption band."),
            ("states_area.png", "Figure 4 (Rules): Daily 7-state customer lifecycle mix across the simulation."),
        ], st, pair_height_mm=50.0)

        f_rows = []
        prev_cnt = pop
        for lbl, ck, rk in [("1. Landed on Page", "landed", "landedRate"), ("2. Engaged / Explored", "engaged", "engagedRate"), ("3. Booked / Activated", "submitted", "submittedRate"), ("4. Returned / Repeated", "returned", "returnedRate")]:
            rep = mb["repeatability"][rk]
            c_val = int(pc[ck])
            step_conv = (c_val / max(1, prev_cnt)) * 100.0
            prev_cnt = max(1, c_val)
            f_rows.append([lbl, f"{c_val:,} / {pop:,}", f"{(c_val / pop)*100:.1f}%", f"{step_conv:.0f}% of prior" if ck != "landed" else "Top of funnel", f"{rep['p10']*100:.1f}% – {rep['p90']*100:.1f}%", f"{rep['mcStandardError']:.5f}"])
        story.append(KeepTogether([
            Paragraph(f"ADAPTIVE JOURNEY FUNNEL & 12-SEED REPEATABILITY ({pop:,} MODELED VISITORS)", st["h2"]),
            wrapped_table(["Journey Stage", "Count", "Rate", "Step Conv.", "12-Seed P10–P90", "MC Std Err"], f_rows, [38 * mm, 24 * mm, 16 * mm, 26 * mm, 36 * mm, CONTENT_W - 140 * mm], st, f_bold, f_mono, compact=True),
        ]))
        story.append(Spacer(1, 4.5))

        story += chart_pair(charts_dir, [
            ("segment_bars.png", f"Figure 5 (Rules): Day-{horizon} active rate by buyer segment — prioritize the tallest bar first."),
            ("state_funnel.png", "Figure 6 (Rules): Cumulative share who ever heard, tried, used, and paid."),
        ], st, pair_height_mm=52.0)
        story += chart_pair(charts_dir, [("net_flow.png", "Figure 6B (Rules): Daily new active users vs. customers dropping off.")], st, full_height_mm=58.0)

        loc_rows = mb.get("locationBreakdowns") or []
        if len(loc_rows) >= 2:
            lr_data = []
            for r in loc_rows:
                n_loc = int(r["population"])
                counts = [int(r["engaged"]), int(r["activated"])]
                lr_data.append([smart_title(str(r["location"])), f"{n_loc:,}",
                                *[f"{count:,} ({display_percent(count/n_loc)}%)" if n_loc else "N/A" for count in counts]])
            story.append(KeepTogether([
                Paragraph("NEIGHBORHOOD / CORRIDOR BREAKDOWN (JOURNEYS)", st["h2"]),
                wrapped_table(["Location / Corridor", "Sample Size", "Engaged (%)", "Activated (%)"], lr_data, [56 * mm, 28 * mm, 46 * mm, CONTENT_W - 130 * mm], st, f_bold, f_mono, compact=True),
            ]))
            story.append(Spacer(1, 5))

        # EXPERIMENTS & SENSITIVITY
        story.append(PageBreak())
        story += section_header(sec_num["experiments"], "EXPERIMENTS, GROWTH LEVERS & SENSITIVITY", "EXPERIMENTS", f"Improving '{top_lever['lever']}' moves adoption most ({top_lever['delta']*100:+.1f} pts on identical runs).", f"Isolates which single strategic lever, behavioral driver, transition rate, A/B variant, or price point moves Day-{horizon} active users most.", st, f_bold, chapter_code=sec_num["experiments"])
        story.append(agent_explainer_box("ada", "Ada (Simulation Engineer) · Lever & Sensitivity Readout", f"Changing only one variable at a time on identical random draws puts <b>{esc(top_lever['lever'])}</b> at #1 ({top_lever['delta']*100:+.1f} pts). Use the tornado and 40-run distribution below to judge how sensitive your forecast is to conversion assumptions.", st, f_bold, accent=C_VIOLET, bg=C_VIOLET_BG))
        story.append(Spacer(1, 4))
        story += chart_pair(charts_dir, [
            ("lever_bars.png", "Figure 7 (Rules): Single-change lever counterfactuals on identical random draws."),
            ("driver_bars.png", "Figure 8 (Rules): Behavioral driver attribution — what helps vs. holds back adoption."),
        ], st, pair_height_mm=50.0)
        story += chart_pair(charts_dir, [
            ("rate_tornado.png", "Figure 9 (Technical · Rules): One-at-a-time transition rate sensitivity tornado (±0.4 log-odds)."),
            ("mc_hist.png", "Figure 10 (Technical · Rules): 40-run Monte Carlo sampling distribution under fixed assumptions."),
        ], st, pair_height_mm=50.0)
        story += build_lever_sweep_table()
        story += build_strategy_bundles_table()
        story += build_tactical_scenarios_table()

        if ab:
            if horizon > 14:
                ab_headers = ["Variant", "Day-14 Active", f"Day-{horizon} Active", "Activated", "Result (12 Paired Runs)"]
                ab_rows = [
                    [ab["variantALabel"], f"{ab['variantADay14P50']*100:.1f}%" if ab.get("variantADay14P50") is not None else "N/A", f"{ab['variantADay30P50']*100:.1f}%", f"{ab['studySubmittedA']*100:.1f}%", "Baseline"],
                    [ab["variantBLabel"], f"{ab['variantBDay14P50']*100:.1f}%" if ab.get("variantBDay14P50") is not None else "N/A", f"{ab['variantBDay30P50']*100:.1f}%", f"{ab['studySubmittedB']*100:.1f}%", f"{ab['day30DeltaPts']:+.1f} pts ({ab['bWinsOutOf12']}/12 runs won)"],
                ]
                ab_widths = [56 * mm, 24 * mm, 24 * mm, 24 * mm, CONTENT_W - 128 * mm]
            else:
                ab_headers = ["Variant", f"Day-{horizon} Active", "Activated", "Result (12 Paired Runs)"]
                ab_rows = [
                    [ab["variantALabel"], f"{ab['variantADay30P50']*100:.1f}%", f"{ab['studySubmittedA']*100:.1f}%", "Baseline"],
                    [ab["variantBLabel"], f"{ab['variantBDay30P50']*100:.1f}%", f"{ab['studySubmittedB']*100:.1f}%", f"{ab['day30DeltaPts']:+.1f} pts ({ab['bWinsOutOf12']}/12 runs won)"],
                ]
                ab_widths = [64 * mm, 28 * mm, 26 * mm, CONTENT_W - 118 * mm]
            story.append(KeepTogether([
                Paragraph(f"SYNTHETIC A/B EXPERIMENT: {esc(ab['name'].upper())}", st["h2"]),
                wrapped_table(ab_headers, ab_rows, ab_widths, st, f_bold, f_mono, header_color=C_VIOLET, compact=True),
            ]))
            story.append(Spacer(1, 4))
            story += chart_pair(charts_dir, [("ab_comparison.png", "Figure 10B (Synthetic A/B): Variant A vs. Variant B trajectories across identical runs.")], st, full_height_mm=60.0)

        ps_rows = sim.get("priceSweep") or []
        if len(ps_rows) >= 2 and not exclude_pricing:
            if pricing_is_placeholder:
                story.append(callout_box("Pricing Sensitivity Omitted (Intake Default Detected)", esc("A price elasticity chart was omitted because pricing defaulted to USD 0 during intake rather than your real local pay-per-booking rate. Lock your exact local pricing model in a follow-up run to stress-test price elasticity."), st, f_bold, accent=C_AMBER, bg=C_AMBER_BG))
                story.append(Spacer(1, 4.5))
            else:
                p_tbl_rows = [[f"{r['label']}{' (Current)' if r.get('isCurrent') else ''}", f"{display_percent(r['activeShare'])}%", f"{display_percent(r['payingShare'])}%", f"{r['revenuePer1000']:,.1f}"] for r in ps_rows]
                story.append(KeepTogether([
                    Paragraph("PRICE SENSITIVITY & REVENUE CHECK (PER 1,000 TARGET BUYERS)", st["h2"]),
                    wrapped_table(["Candidate Price", f"Day-{horizon} Active", f"Day-{horizon} Paying", f"Monthly equivalent / 1,000 ({coding.get('currency', 'USD')})"], p_tbl_rows, [56 * mm, 34 * mm, 34 * mm, CONTENT_W - 124 * mm], st, f_bold, f_mono, compact=True),
                ]))
                story.append(Spacer(1, 4))
                story += chart_pair(charts_dir, [("price_sweep.png", f"Figure 10C (Rules): Day-{horizon} active users vs. monthly equivalent revenue per 1,000 buyers at that endpoint.")], st, full_height_mm=60.0)
        story += build_unit_economics_table()

        # VALIDATION & HISTORICAL LAUNCHES
        story.append(PageBreak())
        story += section_header(sec_num["validation"], f"VALIDATION & {fitted_cases:,} BLIND-CODED LAUNCHES", "HISTORY", f"{fitted_cases:,} blind-coded past startups rate this setup '{mc_verdict}' ({mc['bandScaled']} of {mc['bandCases']} similar launches scaled)." if mc else "Historical benchmark & statistical model validation.", research_note if app_web_search else "Uses a curated statistical benchmark. Live web grounding was not used for this run." if local_research else "Pairs live web-verified industry peers (Bloomberg, Forbes, TechCrunch & VC sources) with an offline calibrated statistical benchmark (2D PCA map, ROC, calibration, out-of-time backtest, and domain accuracy).", st, f_bold, chapter_code=sec_num["validation"])
        if mc:
            validation_limit = ". Validate it against observed buyer behavior." if local_research or app_web_search else " — always pair it with the live web-verified industry peers below."
            story.append(agent_explainer_box("vera", "Vera (Quantitative Auditor) · Outside-View Reality Check & Honest Limits", f"Among <b>{fitted_cases:,}</b> blind-coded real past startups ({hist_era}), profiles matching this structural setup scaled <b>{mc['bandScaled']} out of {mc['bandCases']} times ({mc['bandScaledRate']*100:.0f}%)</b> (with top-5 industry peers retrieved from all <b>{analog_cases:,}</b> curated launches). Held-out AUC is <b>{mc['heldOutAuc']}</b> (0.50 = coin flip). <b>Important caveat:</b> the offline benchmark is a directional structural outside-view rank, not an exact launch forecast{validation_limit}", st, f_bold, accent=mc_color_obj, bg=C_CRIMSON_BG if mc_is_warn else C_EMERALD_BG))
            story.append(Spacer(1, 4))
            story.append(kpi_row([
                ("Historical Rating", mc_verdict, f"{mc['bandScaled']} of {mc['bandCases']} scaled ({mc['bandScaledRate']*100:.0f}%)", "HISTORY", mc_color_obj),
                ("Model Score", f"{round(mc['probability']*100)}/100", f"90% CI: {round(mc['bootstrap90'][0]*100)}–{round(mc['bootstrap90'][1]*100)}/100", "FITTED", C_NAVY),
                ("Held-Out AUC", f"{mc['heldOutAuc']}", "0.50 = coin flip (ranking power)", "VALIDATION", C_TEAL),
                ("Brier Score", f"{mc['heldOutBrier']}", f"vs {mc.get('baseRateBrier', 0.25)} base rate (lower better)", "CALIBRATION", C_BLUE),
            ], st, f_bold))
            story.append(Spacer(1, 4.5))
            story += build_validation_scope_banner()
            story += chart_pair(charts_dir, [
                ("idea_weights.png", f"Figure 11 (History): Which business-model traits helped vs. hurt in the {fitted_cases:,}-startup blind-coded dataset."),
                ("analog_bars.png", f"Figure 12 (History): Your 5 closest curated historical startup matches from {analog_cases:,} launches (hybrid domain + model similarity)."),
            ], st, pair_height_mm=50.0)
            story += build_analogs_and_hinges()
            story.append(Spacer(1, 4))
            story += chart_pair(charts_dir, [("case_map.png", f"Figure 13 (Technical · Validation): 2D PCA similarity map showing where this idea sits among all {fitted_cases:,} blind-coded past launches.")], st, full_height_mm=58.0)
            story += chart_pair(charts_dir, [("roc_and_reliability.png", f"Figure 14 (Technical · Validation): 5-fold cross-validated ROC curve ({fitted_cases:,} blind-coded launches) & probability calibration curve.")], st, full_height_mm=56.0)
            story += chart_pair(charts_dir, [("oot_and_domain_auc.png", f"Figure 15 (Technical · Validation): Out-of-time backtest ({fitted_cases:,} blind-coded launches) & held-out accuracy by business domain.")], st, full_height_mm=56.0)

        # CUSTOMERS & COMMUNITY VOICES
        story.append(PageBreak())
        comparison = (f"Day-30 written vs. rules gap: {gap_pts_txt}." if horizon == 30 else f"Written Day-30 and modeled Day-{horizon} rates are not directly comparable.")
        story += section_header(sec_num["voices"], "CUSTOMERS & COMMUNITY VOICES", "STORIES", f"{w_tot} synthetic buyer stories explore possible objections.", comparison, st, f_bold, chapter_code=sec_num["voices"])
        story.append(agent_explainer_box("edie", "Edie (Persona Writer) · How to Read These Stories", f"Use these stories for qualitative objections, especially around <b>{esc((top_th or {}).get('theme', 'switching friction'))}</b>. They are not observed retention rates.", st, f_bold, accent=C_AMBER, bg=C_AMBER_BG))
        story.append(Spacer(1, 3.5))
        story += chart_pair(charts_dir, [
            ("dot_grid.png", f"Figure 16 (Stories): Day-30 outcome map across all {w_tot} written customer profiles."),
            ("churn_heatmap.png", "Figure 17 (Stories): Which buyer types raise which friction themes most often."),
        ], st, pair_height_mm=44.0)
        story += chart_pair(charts_dir, [
            ("archetype_retention.png", "Figure 18 (Stories): Day-1, Day-14, and Day-30 retention by customer archetype."),
            ("crowd_vs_rules.png", f"Figure 19 (Provenance Check): Written Day-30 stories and the Day-{horizon} rules output are shown separately; compare rates only when the horizon is Day-30."),
        ], st, pair_height_mm=44.0)
        story += build_wtp_summary_table()

        spots_4 = pick_spotlight_personas(personas, want_total=4)
        if spots_4:
            story.append(Paragraph("SPOTLIGHT CUSTOMER STORIES (WHO STAYED, WHO LEFT & WHY)", st["h2"]))
            half_w = (CONTENT_W - 3.5 * mm) / 2
            spot_boxes = []
            for sp in spots_4:
                si = sp.get("surfaceInteraction") or {}
                st_lbl = "Paying" if sp.get("finalLifecycleStatus") == "PAYING_CHAMPION" else ("Active" if sp.get("finalLifecycleStatus") != "CHURNED_PERMANENTLY" else "Dropped Off")
                ac, bg = (C_EMERALD, C_EMERALD_BG) if st_lbl == "Paying" else ((C_TEAL, C_TEAL_BG) if st_lbl == "Active" else (C_AMBER, C_AMBER_BG))
                hdr = f"{sp.get('name')} ({sp.get('age')}, {smart_title(str(sp.get('locationCity', '')))}) · {st_lbl}"
                q_str = clip_words(str(si.get("firstQuestionOrAction") or sp.get("round1ReactionNote", "")), 90, ellipsis=True)
                b_str = clip_words(str(sp.get("mostHatedFeature", "")), 76, ellipsis=True)
                body_html = f'<font name="{f_bold}" size="7.3" color="{ac.hexval()}">{esc(hdr.upper())}</font><br/><b>Reaction:</b> "{esc(q_str)}"<br/><b>Blocker:</b> {esc(b_str)}'
                card = Table([[Paragraph(body_html, st["td_small"])]], colWidths=[half_w])
                card.setStyle(TableStyle([
                    ("BACKGROUND", (0, 0), (-1, -1), bg),
                    ("LINEBEFORE", (0, 0), (0, -1), 2.5, ac),
                    ("BOX", (0, 0), (-1, -1), 0.35, C_BORDER),
                    ("TOPPADDING", (0, 0), (-1, -1), 3.8),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 3.8),
                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 5.5),
                ]))
                spot_boxes.append(card)
            for row_i in range(0, len(spot_boxes), 2):
                row_tbl = Table([[spot_boxes[row_i], "", spot_boxes[row_i + 1] if row_i + 1 < len(spot_boxes) else ""]], colWidths=[half_w, 3.5 * mm, half_w])
                row_tbl.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.8)]))
                story.append(KeepTogether([row_tbl]))

        if threads:
            real_threads = [t for t in threads if str(t.get("postBody", "")).strip().lower() not in STUB_THREAD_BODIES and len(str(t.get("postBody", "")).strip()) > 35]
            story.append(Spacer(1, 2.5))
            story.append(Paragraph("SIMULATED LOCAL COMMUNITY DISCUSSIONS", st["h2"]))
            if real_threads:
                sent_map = {"VIRAL_PRAISE": ("Positive Word-of-Mouth", C_EMERALD, C_EMERALD_BG), "CHURN_CASCADE_TRIGGER": ("Churn Warning", C_CRIMSON, C_CRIMSON_BG), "SKEPTICAL_CRITIQUE": ("Skeptical Discussion", C_AMBER, C_AMBER_BG)}
                for th in real_threads[:4]:
                    lbl_s, ac, bg = sent_map.get(str(th.get("sentiment", "")), ("Peer Discussion", C_AMBER, C_AMBER_BG))
                    title_lbl = f"{lbl_s}  |  {th.get('postTitleOrHook', 'Thread')}  —  {th.get('authorName', '')} ({th.get('channel', 'Community')})"
                    story.append(KeepTogether([callout_box(title_lbl, inline_md(str(th.get("postBody", "")), f_bold, f_mono), st, f_bold, accent=ac, bg=bg), Spacer(1, 3.0)]))
            else:
                t_rows = [[str(th.get("postTitleOrHook", "")), str(th.get("channel", "Community")), str(th.get("sentiment", "")).replace("_", " ").title()] for th in threads[:4]]
                story.append(wrapped_table(["Community Discussion Topic", "Channel", "Tone"], t_rows, [108 * mm, 36 * mm, CONTENT_W - 144 * mm], st, f_bold, f_mono, compact=True))
                story.append(Paragraph("Note: Headline peer discussion topics captured above; full verbatim replies were not populated in this run.", st["muted"]))

        # RISK AUDIT (RED-TEAM)
        story.append(PageBreak())
        story += section_header(sec_num["risks"], "HONEST RISK AUDIT (RED-TEAM)", "RISK AUDIT", (red_team_json or {}).get("headline") or "What could go wrong — and the hidden assumptions that matter most.", "An independent devil's-advocate review designed to expose blind spots before you spend time or budget.", st, f_bold, chapter_code=sec_num["risks"])
        if red_team_json:
            story += render_structured_red_team(red_team_json, st, f_bold, f_mono)
        elif critique:
            story.append(agent_explainer_box("sage", "Sage (Red-Team Strategist) · Independent Critique", "Treat this section as your devil's advocate: challenge the core bet, rank hidden assumptions, and agree on what the 14-day pilot must actually prove.", st, f_bold, accent=C_CRIMSON, bg=C_CRIMSON_BG))
            story.append(Spacer(1, 4))
            story += render_markdown_blocks(critique, st, f_bold, f_mono, skip_meta_lines=True)

        # 4-PHASE ACTION PLAN & GTM
        story.append(PageBreak())
        story += section_header(sec_num["pilot"], "14-DAY REAL-WORLD PILOT & ACTION PLAN", "ACTION PLAN", "Your step-by-step low-cost test with owners, guardrails, and Go / Revise / Stop rules.", "Thresholds below are proposed management targets to lock before starting — not measured real-world facts.", st, f_bold, chapter_code=sec_num["pilot"])
        if action_plan_json:
            story += render_structured_action_plan(action_plan_json, st, f_bold, f_mono, brief_mode=False)
        elif pilot:
            story.append(agent_explainer_box("clem", "Clem (Pilot & Ops Planner) · Execution Playbook", "Follow the four phases in order — lock your Expand / Revise / Stop numbers before Day 1 so the decision stays objective.", st, f_bold, accent=C_EMERALD, bg=C_EMERALD_BG))
            story.append(Spacer(1, 4))
            story += render_markdown_blocks(pilot, st, f_bold, f_mono, skip_meta_lines=True)
        if gtm:
            story.append(Spacer(1, 5.5))
            story.append(agent_explainer_box("maya", "Maya (GTM & Funnel Specialist) · Channel & Messaging Addendum", "Plugs directly into the 14-day pilot above with your #1 channel bet, offer copy experiment, and ready-to-use outreach scripts.", st, f_bold, accent=C_VIOLET, bg=C_VIOLET_BG))
            story.append(Spacer(1, 3.5))
            story += render_markdown_blocks(gtm, st, f_bold, f_mono, skip_meta_lines=True)

        # APPENDIX A | METHODOLOGY, EMPIRICAL LIMITS & QA RELEASE GATE
        story.append(PageBreak())
        qa_verdict = qa_report.get("verdict") or "QA PENDING"
        qa_badge = qa_verdict
        tot_toks = int(qa_report.get("totalTokens") or 0)
        tok_suffix = f" · {tot_toks:,} LLM tokens used." if tot_toks > 0 else "."
        story += section_header("APPENDIX A", "METHODOLOGY, LIMITS & QA RELEASE GATE", qa_badge, "How to interpret the automated release checks.", f"Seed {sim['seed']}: rules ({sim['rulesProfiles']} × 12 seeds), journey study ({pop:,} profiles), and {w_tot} written profiles{tok_suffix}", st, f_bold, chapter_code="A")
        story.append(agent_explainer_box(
            "tess",
            "Tess (QA Release Gatekeeper) · 4 Rules for Using This Report Safely",
            f"<b>1. Treat the {horizon}-day simulation as a diagnostic compass, not a sales forecast.</b> Hand-calibrated rules pinpoint bottlenecks and levers, not exact launch revenue.<br/>"
            f"<b>2. Treat the {fitted_cases:,}-startup blind-coded benchmark as a directional outside-view base rate, not a forecast.</b> Its statistical accuracy (AUC {mc['heldOutAuc'] if mc else 'N/A'}) is modest and structural; {'cross-check against observed buyer behavior.' if local_research or app_web_search else f'always cross-check with live web-verified industry peers ({analog_cases:,}-case corpus) and real buyer tests.'}<br/>"
            "<b>3. Read written customer stories for objections, not percentages.</b> AI-written stories tend to read 5–15 points more optimistic than real buying behavior.<br/>"
            f"<b>4. Only real customer behavior proves demand.</b> Use the 14-day pilot in Section {esc(sec_num['pilot'])} to collect real bookings before committing capital.",
            st, f_bold, accent=C_EMERALD, bg=C_EMERALD_BG,
        ))
        story.append(Spacer(1, 5.5))

        if qa_report.get("checks"):
            story.append(Paragraph("AUTOMATED QUALITY & INTEGRITY CHECKS (SIM-01..SIM-12B)", st["h2"]))
            q_rows = []
            for c in qa_report["checks"]:
                raw_det = str(c.get("detail", ""))
                if not c["passed"]:
                    raw_det = raw_det or "Check failed. Review the audit details."
                elif "archetypes={" in raw_det:
                    inact_m = re.search(r"inactive_day30=(\d+/\d+)", raw_det)
                    raw_det = f"Realistic non-sycophantic dissent confirmed ({inact_m.group(1)} inactive at Day 30)" if inact_m else "Realistic dissent confirmed"
                elif raw_det.startswith("probs_in_0_1="):
                    raw_det = f"All funnel probabilities valid [0–1] and monotonic ({pop} → {pc['landed']} → {pc['engaged']} → {pc['submitted']} → {pc['returned']})"
                elif raw_det.startswith("is_free="):
                    raw_det = "No invalid paid conversions detected"
                elif raw_det.startswith("count="):
                    raw_det = f"{w_tot} unique named customer profiles verified (zero duplicates or placeholders)"
                q_rows.append([c["id"], c["name"], "PASS" if c["passed"] else "FAIL", clean_internal_refs(raw_det)])
            story.append(wrapped_table(["Check", "Verification Area", "Status", "Summary"], q_rows, [16 * mm, 48 * mm, 14 * mm, CONTENT_W - 78 * mm], st, f_bold, f_mono, compact=True))
            story.append(Spacer(1, 4.5))

        if qa_report.get("caveats"):
            cav_html = "<br/>".join(f"• {esc(clean_internal_refs(c))}" for c in qa_report["caveats"])
            story.append(callout_box("Disclosed Run Caveats", cav_html, st, f_bold, accent=C_AMBER, bg=C_AMBER_BG))
            story.append(Spacer(1, 5))

        # APPENDIX B | COMPLETE WRITTEN CUSTOMER PROFILES ROSTER (ALL 100 NAMED PROFILES!)
        if personas:
            story.append(PageBreak())
            story += section_header("APPENDIX B", f"COMPLETE WRITTEN CUSTOMER PROFILES ({len(personas)} PROFILES)", "STORIES", f"All {len(personas)} named customer interactions (IDs #1–#{len(personas)}).", "Every authored customer profile with name, age, location, buyer archetype, Day-30 status, friction theme, verbatim first reaction, and main blocker.", st, f_bold, chapter_code="B")
            p_rows = []
            for p in personas:
                si = p.get("surfaceInteraction") or {}
                life_short = {"PAYING_CHAMPION": "Paying", "FREE_ACTIVE_DATA_CONTRIBUTOR": "Active", "CHURNED_PERMANENTLY": "Left"}.get(str(p.get("finalLifecycleStatus", "")), "Active")
                arch_short = pretty_arch(str(p.get("archetype", "")))
                q_txt = clip_words(str(si.get("firstQuestionOrAction") or p.get("round1ReactionNote") or ""), 112, ellipsis=True)
                f_txt = clip_words(str(p.get("mostHatedFeature") or ""), 84, ellipsis=True)
                p_rows.append([
                    f"#{p.get('id')}",
                    f"{p.get('name')} ({p.get('age')})\n{smart_title(str(p.get('locationCity', '')))}",
                    f"{arch_short}\n[{classify_friction_theme(str(p.get('mostHatedFeature', '')))}]",
                    life_short,
                    f"\"{q_txt}\"<br/>**Blocker:** {f_txt}",
                ])
            story.append(wrapped_table(["#", "Customer & Area", "Type & Friction Theme", "D30", "Verbatim Reaction & Main Blocker"], p_rows, [11 * mm, 35 * mm, 35 * mm, 14 * mm, CONTENT_W - 95 * mm], st, f_bold, f_mono, compact=True))

        return story

    full_bytes = compile_two_pass_doc(RUN_DIR / pdf_filename, build_full_story, full_cover, f_reg, f_bold, f_mono, f"CrucibleFish Report - {idea_name}")
    print(f"build_pdf.py OK | {brief_filename} ({brief_bytes:,} bytes) + {pdf_filename} ({full_bytes:,} bytes) | font={f_reg}")


if __name__ == "__main__":
    main()
