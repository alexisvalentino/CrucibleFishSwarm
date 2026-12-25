"""Generate crisp 16x16 pixel-art animal mascot avatars (upscaled 16x to 256x256 PNG)
for all 11 Crucible Fish multi-agent team members.
Tin exclusively uses the Emerald Pixel Cat; all other specialists use distinct cute pixel animals.
"""
from pathlib import Path
from PIL import Image, ImageDraw

OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "avatars"
OUT_DIR.mkdir(parents=True, exist_ok=True)

# 16x16 pixel grids. Legend per sprite:
# '.' = transparent
# 'M' = main body color
# 'D' = shadow/outline shade
# 'L' = highlight/inner ear/muzzle shade
# 'E' = bright white glowing eye
# 'A' = accent color (beak, blush, gills, antlers, collar)
# 'P' = pupil / dark detail

SPRITES: dict[str, dict] = {
    "tin": {
        "label": "Tin (Cat)",
        "colors": {
            "M": "#22c55e",
            "D": "#15803d",
            "L": "#86efac",
            "E": "#ffffff",
            "A": "#4ade80",
            "P": "#052e16",
        },
        "grid": [
            "................",
            "...DD......DD...",
            "...DM......MD...",
            "...DMM....MMD...",
            "...DMMMMMMMMD...",
            "..DMMMMMMMMMMD..",
            "..DMMEMMMMEMMD..",
            "..DMMEMMMMEMMD..",
            "..DMMMMMMMMMMD..",
            "..DMMMMLLMMMMD..",
            "...DMMMMMMMMD...",
            "...DMMMMMMMMD...",
            "...DMMLMMLMMD...",
            "...DMM.DD.MMD...",
            "...DDD....DDD...",
            "................",
        ],
    },
    "quinn": {
        "label": "Quinn (Owl)",
        "colors": {
            "M": "#2563eb",
            "D": "#1d4ed8",
            "L": "#93c5fd",
            "E": "#ffffff",
            "A": "#fbbf24",
            "P": "#1e3a8a",
        },
        "grid": [
            "................",
            "..DD........DD..",
            "..DMM......MMD..",
            "...DMMMMMMMMD...",
            "..DMMMMMMMMMMD..",
            "..DMLLMMMMLLMD..",
            "..DMLEMMMMELMD..",
            "..DMLEMAAMELMD..",
            "..DMLLMAAMLLMD..",
            "..DMMMMMMMMMMD..",
            "..DMMLLLLLLMMD..",
            "..DMMLMLLMLMMD..",
            "...DMMLLLLMMD...",
            "...DDMMMMMMDD...",
            "....AA....AA....",
            "................",
        ],
    },
    "milo": {
        "label": "Milo (Fox)",
        "colors": {
            "M": "#14b8a6",
            "D": "#0f766e",
            "L": "#ccfbf1",
            "E": "#ffffff",
            "A": "#2dd4bf",
            "P": "#042f2e",
        },
        "grid": [
            "................",
            "..DD........DD..",
            "..DMD......DMD..",
            "..DMLD....DLMD..",
            "..DMMDDDDDDMMD..",
            "..DMMMMMMMMMMD..",
            ".DMMMEMMMMEMMMD.",
            ".DMMMEMMMMEMMMD.",
            ".DLMMMMMMMMMMLD.",
            "..DLLLMPPMLLLD..",
            "...DLLLLLLLLD...",
            "...DMMLLLLMMD...",
            "...DMMLLLLMMD...",
            "...DMM.DD.MMD...",
            "...DDD....DDD...",
            "................",
        ],
    },
    "edie": {
        "label": "Edie (Bunny)",
        "colors": {
            "M": "#8b5cf6",
            "D": "#6d28d9",
            "L": "#ddd6fe",
            "E": "#ffffff",
            "A": "#f472b6",
            "P": "#2e1065",
        },
        "grid": [
            "....DD....DD....",
            "...DMLD..DLMD...",
            "...DMLD..DLMD...",
            "...DMLD..DLMD...",
            "...DMMD..DMMD...",
            "..DMMMMMMMMMMD..",
            "..DMMMMMMMMMMD..",
            "..DMMEMMMMEMMD..",
            "..DMMEMMMMEMMD..",
            "..DMAMMAAMMAMD..",
            "...DMMMMMMMMD...",
            "...DMMLLLLMMD...",
            "...DMMMMMMMMD...",
            "...DMM.DD.MMD...",
            "...DDD....DDD...",
            "................",
        ],
    },
    "ada": {
        "label": "Ada (Red Panda)",
        "colors": {
            "M": "#ef4444",
            "D": "#991b1b",
            "L": "#fee2e2",
            "E": "#ffffff",
            "A": "#fca5a5",
            "P": "#450a0a",
        },
        "grid": [
            "................",
            "..DDD......DDD..",
            ".DMLMD....DMLMD.",
            ".DMMDDDDDDDDMMD.",
            "..DMMMMMMMMMMD..",
            "..DMMEMMMMEMMD..",
            "..DMMEMMMMEMMD..",
            "..DLMMMMMMMMMD..",
            "..DLLLLPPLLLLD..",
            "...DLLLLLLLLD...",
            "...DMMMMMMMMD...",
            "...DMMDDDDMMD...",
            "...DMMMMMMMMD...",
            "...DMM.DD.MMD...",
            "...DDD....DDD...",
            "................",
        ],
    },
    "vera": {
        "label": "Vera (Shiba)",
        "colors": {
            "M": "#f97316",
            "D": "#c2410c",
            "L": "#ffedd5",
            "E": "#ffffff",
            "A": "#fb923c",
            "P": "#431407",
        },
        "grid": [
            "................",
            "..DD........DD..",
            "..DMD......DMD..",
            "..DMMD....DMMD..",
            "..DMMMMMMMMMMD..",
            "..DMMMMMMMMMMD..",
            "..DMMEMMMMEMMD..",
            "..DMMEMMMMEMMD..",
            "..DLMMMPPMMMLD..",
            "..DLLLLLLLLLLD..",
            "...DLLLLLLLLD...",
            "...DMMLLLLMMD...",
            "...DMMLLLLMMD...",
            "...DMM.DD.MMD...",
            "...DDD....DDD...",
            "................",
        ],
    },
    "sage": {
        "label": "Sage (Axolotl)",
        "colors": {
            "M": "#ec4899",
            "D": "#be185d",
            "L": "#fbcfe8",
            "E": "#ffffff",
            "A": "#f43f5e",
            "P": "#500724",
        },
        "grid": [
            "................",
            "................",
            ".A..DDDDDDDD..A.",
            ".AA.DMMMMMMD.AA.",
            "..ADMMMMMMMMDA..",
            ".AADMMEMMEMMDAA.",
            "..ADMMEMMEMMDA..",
            ".AADMMMMMMMMDAA.",
            "..ADMMLLLLMMDA..",
            "...DMMMMMMMMD...",
            "...DMMLLLLMMD...",
            "...DMMLLLLMMD...",
            "...DMMMMMMMMD...",
            "...DMM.DD.MMD...",
            "...DDD....DDD...",
            "................",
        ],
    },
    "clem": {
        "label": "Clem (Penguin)",
        "colors": {
            "M": "#0ea5e9",
            "D": "#0369a1",
            "L": "#e0f2fe",
            "E": "#ffffff",
            "A": "#f59e0b",
            "P": "#082f49",
        },
        "grid": [
            "................",
            ".....DDDDDD.....",
            "...DDMMMMMMDD...",
            "..DMMMMMMMMMMD..",
            "..DMMLLLLLLMMD..",
            "..DMLELMMLELMD..",
            "..DMLELMMLELMD..",
            "..DMLLLAALLLMD..",
            "..DMMLLAA LLM D.".replace(" ", ""),
            ".DDMMLLLLLLMMDD.",
            ".DMMMLLLLLLMMMD.",
            ".DMMMLLLLLLMMMD.",
            "..DMMLLLLLLMMD..",
            "...DDMMMMMMDD...",
            "....AA....AA....",
            "................",
        ],
    },
    "nico": {
        "label": "Nico (Koala)",
        "colors": {
            "M": "#94a3b8",
            "D": "#475569",
            "L": "#f1f5f9",
            "E": "#ffffff",
            "A": "#334155",
            "P": "#0f172a",
        },
        "grid": [
            "................",
            "................",
            ".DDD.DDDDDD.DDD.",
            "DLLD.DMMMMD.DLLD",
            "DLMDMMMMMMMMDMLD",
            "DLMDDMMMMMMDDMLD",
            ".DDDMEMMMMEMDDD.",
            "..DDMEMAAMEMDD..",
            "..DMMMMAAMMMMD..",
            "..DMMMMAAMMMMD..",
            "...DMMMMMMMMD...",
            "...DMMLLLLMMD...",
            "...DMMMMMMMMD...",
            "...DMM.DD.MMD...",
            "...DDD....DDD...",
            "................",
        ],
    },
    "tess": {
        "label": "Tess (Hamster)",
        "colors": {
            "M": "#eab308",
            "D": "#a16207",
            "L": "#fef9c3",
            "E": "#ffffff",
            "A": "#fb7185",
            "P": "#422006",
        },
        "grid": [
            "................",
            "...DD......DD...",
            "..DMLD....DLMD..",
            "..DMMDDDDDDMMD..",
            "..DMMMMMMMMMMD..",
            ".DMMMMMMMMMMMMD.",
            ".DMMMEMMMMEMMMD.",
            ".DMMMEMMMMEMMMD.",
            ".DMAMMMLLMMMAMD.",
            ".DMLLLLLLLLLLMD.",
            "..DLLLLLLLLLLD..",
            "...DMMLLLLMMD...",
            "...DMMLLLLMMD...",
            "...DMM.DD.MMD...",
            "...DDD....DDD...",
            "................",
        ],
    },
    "maya": {
        "label": "Maya (Fawn)",
        "colors": {
            "M": "#f43f5e",
            "D": "#be123c",
            "L": "#ffe4e6",
            "E": "#ffffff",
            "A": "#fbbf24",
            "P": "#4c0519",
        },
        "grid": [
            "...A........A...",
            "..AA........AA..",
            "...A........A...",
            "..DD.DDDDDD.DD..",
            "..DMDMMMMMMDMD..",
            "...DMMMMMMMMD...",
            "..DMMEMMMMEMMD..",
            "..DMMEMMMMEMMD..",
            "..DMMMMMMMMMMD..",
            "..DMMLLPPLLMMD..",
            "...DMMLLLLMMD...",
            "...DMMLLLLMMD...",
            "...DMMMMMMMMD...",
            "...DMM.DD.MMD...",
            "...DDD....DDD...",
            "................",
        ],
    },
}

SPRITES["clem"]["grid"][8] = "..DMMLLAALLMMD.."
SPRITES["ada"]["grid"][7] = "..DLMMMMMMMMLD.."
assert all(len(r) == 16 for s in SPRITES.values() for r in s["grid"]), [
    (k, [(i, len(r)) for i, r in enumerate(v["grid"]) if len(r) != 16])
    for k, v in SPRITES.items()
]

def hex_to_rgba(h: str) -> tuple[int, int, int, int]:
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)

def render_sprite(name: str, spec: dict, scale: int = 16) -> Image.Image:
    grid = spec["grid"]
    assert len(grid) == 16, f"{name}: expected 16 rows, got {len(grid)}"
    for i, row in enumerate(grid):
        assert len(row) == 16, f"{name} row {i}: expected 16 cols, got {len(row)}"
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    px = img.load()
    palette = {k: hex_to_rgba(v) for k, v in spec["colors"].items()}
    for y, row in enumerate(grid):
        for x, ch in enumerate(row):
            if ch != ".":
                px[x, y] = palette[ch]
    return img.resize((16 * scale, 16 * scale), Image.Resampling.NEAREST)

def main() -> None:
    thumbs: list[tuple[str, Image.Image]] = []
    for agent_id, spec in SPRITES.items():
        img = render_sprite(agent_id, spec, scale=16)
        out_path = OUT_DIR / f"{agent_id}.png"
        img.save(out_path, "PNG")
        thumbs.append((spec["label"], img))
        print(f"Saved {out_path} ({img.size[0]}x{img.size[1]})")

    # Save temporary contact sheet in OS temp to inspect visually
    cols = 4
    rows = (len(thumbs) + cols - 1) // cols
    cell_w, cell_h = 200, 220
    sheet = Image.new("RGBA", (cols * cell_w, rows * cell_h), (18, 19, 22, 255))
    draw = ImageDraw.Draw(sheet)
    for idx, (label, img) in enumerate(thumbs):
        r, c = divmod(idx, cols)
        x0, y0 = c * cell_w, r * cell_h
        draw.rounded_rectangle([x0 + 10, y0 + 10, x0 + cell_w - 10, y0 + cell_h - 10], radius=14, fill=(28, 30, 36, 255))
        small = img.resize((144, 144), Image.Resampling.NEAREST)
        sheet.paste(small, (x0 + (cell_w - 144) // 2, y0 + 20), small)
        draw.text((x0 + 24, y0 + 178), label, fill=(235, 238, 245, 255))
    preview_path = Path(__file__).resolve().parent / "_avatar_preview.png"
    sheet.save(preview_path, "PNG")
    print(f"Saved preview sheet: {preview_path}")

if __name__ == "__main__":
    main()
