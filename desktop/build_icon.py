"""Generate desktop/assets/icon.ico and icon.png from the CrucibleFish Pixel Shark mascot."""
from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = ROOT / "desktop" / "assets"
ASSETS_DIR.mkdir(parents=True, exist_ok=True)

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

COLORS = {
    "K": (19, 23, 34, 255),
    "B": (41, 98, 255, 255),
    "H": (122, 167, 255, 255),
    "W": (255, 255, 255, 255),
}


def build_icon() -> None:
    sprite = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    px = sprite.load()
    for y, row in enumerate(GRID):
        for x, ch in enumerate(row):
            if ch != ".":
                px[x, y] = COLORS[ch]

    size = 256
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    # Dark studio badge background with subtle emerald/slate border
    draw.rounded_rectangle([8, 8, size - 9, size - 9], radius=48, fill=(18, 21, 30, 255), outline=(41, 98, 255, 255), width=6)

    shark = sprite.resize((192, 192), Image.Resampling.NEAREST)
    canvas.paste(shark, (32, 32), shark)

    png_path = ASSETS_DIR / "icon.png"
    ico_path = ASSETS_DIR / "icon.ico"
    canvas.save(png_path, "PNG")
    canvas.save(
        ico_path,
        format="ICO",
        sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)],
    )
    print(f"Generated {ico_path} and {png_path}")


if __name__ == "__main__":
    build_icon()
