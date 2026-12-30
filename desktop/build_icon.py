"""Generate transparent desktop icons from the sidebar and favicon SVG."""
from __future__ import annotations

from pathlib import Path
from xml.etree import ElementTree as ET

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = ROOT / "desktop" / "assets"
LOGO_PATH = ROOT / "public" / "favicon.svg"
SVG_NS = "{http://www.w3.org/2000/svg}"


def load_logo() -> Image.Image:
    # This pixel-art SVG is made of solid rectangles on an integer viewBox.
    svg = ET.parse(LOGO_PATH).getroot()
    left, top, width, height = map(int, svg.attrib["viewBox"].split())
    if width != height or width <= 0:
        raise ValueError("The desktop logo requires a square SVG viewBox.")

    image = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    for element in svg:
        if element.tag == f"{SVG_NS}title":
            continue
        if element.tag != f"{SVG_NS}rect" or set(element.attrib) != {"x", "y", "width", "height", "fill"}:
            raise ValueError("The desktop logo generator expects only solid pixel rectangles.")
        x, y, w, h = (int(element.attrib[key]) for key in ("x", "y", "width", "height"))
        draw.rectangle((x - left, y - top, x - left + w - 1, y - top + h - 1), fill=element.attrib["fill"])
    if image.getbbox() is None:
        raise ValueError("The desktop logo cannot be empty.")
    return image


def build_icon() -> None:
    logo = load_logo()
    sizes = (256, 128, 64, 48, 32, 16)
    frames = [logo.resize((size, size), Image.Resampling.NEAREST) for size in sizes]
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)

    png_path = ASSETS_DIR / "icon.png"
    ico_path = ASSETS_DIR / "icon.ico"
    frames[0].save(png_path, "PNG")
    frames[0].save(
        ico_path,
        format="ICO",
        sizes=[frame.size for frame in frames],
        append_images=frames[1:],
    )
    print(f"Generated {ico_path} and {png_path}")


if __name__ == "__main__":
    build_icon()
