"""Generate a cute 16x16 pixel-art Crucible Shark mascot favicon (public/favicon.svg)
matching the exact 16x16 pixel-profile style of our 11 agent avatars while keeping
CrucibleFish's iconic Cobalt Blue (#2962FF), Ink-Black (#131722), and White (#FFFFFF) palette.
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SVG_PATH = ROOT / "public" / "favicon.svg"
PREVIEW_PATH = ROOT / "scripts" / "_favicon_preview.png"

# 16x16 adorable chibi pixel shark (side-3/4 cute shark or front chibi shark?):
# Let's make a super crisp, instantly recognizable CUTE PIXEL SHARK facing right with:
# - Tall curved dorsal fin on top
# - Sleek forked shark tail on the left
# - Bright 1x2 vertical white eye (matching the 11 pixel-bot squad!)
# - Classic crisp WHITE shark underbelly + tiny cute white shark tooth!
# - Cobalt blue (#2962FF) upper shark body + ink-black (#131722) crisp pixel outline!
#
# Legend:
# '.' = transparent
# 'K' = Ink-Black (#131722) crisp outline
# 'B' = Cobalt Blue (#2962FF) shark upper body & fins
# 'H' = Crisp Light Blue (#7aa7ff) top highlight
# 'W' = Pure White (#FFFFFF) shark belly, snout underside & glowing 1x2 eye

GRID = [
    "................",
    ".......KK.......",
    "......KBBK......",
    "......KBBBK.....",
    ".KK...KBBBBKK...",
    ".KBLK.KBBHBBBK..",
    ".KBBKKBBBBWBBBK.",
    "..KBBBBBBBWBBBBK",
    "..KBBBBBBBBBBBBK",
    ".KBBKKBBWWWWWWK.",
    ".KBLK.KWWWWWWK..",
    ".KK...KBBWWWWK..",
    ".......KBBKKK...",
    "........KK......",
    "................",
    "................",
]

# Center vertically in 16x16 and sharpen the forked shark tail & cute snout:
GRID = [
    "................",
    ".......KK.......",
    "......KBBK......",
    "......KBBBK.....",
    ".KK...KBBBBKK...",
    "KBBK..KBBHBBBK..",
    "KBBKKKBBBBWBBBK.",
    ".KBBBBBBBBWBBBBK",
    "..KBBBBBBBBBBBBK",
    ".KBBBBBBBBBBBBK.",
    "KBBKKKBBWWWWWK..",
    "KBBK..KWWWWWK...",
    ".KK....KBBWWK...",
    "........KBBK....",
    ".........KK.....",
    "................",
]

assert len(GRID) == 16
for i, r in enumerate(GRID):
    assert len(r) == 16, f"Row {i} len {len(r)}: {r}"

COLORS = {
    "K": "#131722",
    "B": "#2962FF",
    "H": "#7aa7ff",
    "W": "#ffffff",
}

def build_svg() -> str:
    rects = []
    for y, row in enumerate(GRID):
        for x, ch in enumerate(row):
            if ch != ".":
                rects.append(f'  <rect x="{x * 4}" y="{y * 4}" width="4" height="4" fill="{COLORS[ch]}"/>')
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" shape-rendering="crispEdges" role="img" aria-labelledby="title">\n'
        '  <title id="title">CrucibleFish Pixel Shark Logo</title>\n'
        + "\n".join(rects)
        + "\n</svg>\n"
    )

def hex_rgba(h: str) -> tuple[int, int, int, int]:
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)

def build_preview() -> None:
    sprite = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    px = sprite.load()
    for y, row in enumerate(GRID):
        for x, ch in enumerate(row):
            if ch != ".":
                px[x, y] = hex_rgba(COLORS[ch])

    canvas = Image.new("RGBA", (460, 230), (18, 19, 22, 255))
    draw = ImageDraw.Draw(canvas)

    # Dark card (matching agent avatar cards)
    draw.rounded_rectangle([18, 18, 210, 210], radius=20, fill=(28, 30, 36, 255))
    big = sprite.resize((160, 160), Image.Resampling.NEAREST)
    canvas.paste(big, (34, 34), big)

    # White tile test + dark sidebar test
    draw.rounded_rectangle([234, 24, 314, 104], radius=14, fill=(255, 255, 255, 255))
    med = sprite.resize((64, 64), Image.Resampling.NEAREST)
    canvas.paste(med, (242, 32), med)

    draw.rounded_rectangle([332, 42, 372, 82], radius=8, fill=(22, 24, 29, 255))
    sm = sprite.resize((32, 32), Image.Resampling.NEAREST)
    canvas.paste(sm, (336, 46), sm)

    draw.rounded_rectangle([388, 48, 420, 80], radius=6, fill=(22, 24, 29, 255))
    xs = sprite.resize((24, 24), Image.Resampling.NEAREST)
    canvas.paste(xs, (392, 52), xs)

    draw.text((234, 130), "CrucibleFish Pixel Shark", fill=(235, 238, 245, 255))
    draw.text((234, 152), "Matches 11-agent pixel-art DNA", fill=(150, 158, 174, 255))
    draw.text((234, 172), "White / Black #131722 / Blue #2962FF", fill=(120, 170, 255, 255))
    canvas.save(PREVIEW_PATH, "PNG")

if __name__ == "__main__":
    SVG_PATH.write_text(build_svg(), encoding="utf-8")
    build_preview()
    print(f"Saved {SVG_PATH} and {PREVIEW_PATH}")
