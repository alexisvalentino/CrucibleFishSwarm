"""The desktop assets must match the transparent web logo."""
import unittest
from pathlib import Path
from xml.etree import ElementTree as ET

from PIL import Image, ImageColor


ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'desktop' / 'assets'


class BrandIconTests(unittest.TestCase):
    def test_desktop_logo_matches_sidebar_svg_without_a_badge(self):
        svg = ET.parse(ROOT / 'public' / 'favicon.svg').getroot()
        left, top, width, height = map(int, svg.attrib['viewBox'].split())
        pixels = {}
        for rect in svg.findall('{http://www.w3.org/2000/svg}rect'):
            x, y, w, h = (int(rect.attrib[key]) for key in ('x', 'y', 'width', 'height'))
            fill = ImageColor.getcolor(rect.attrib['fill'], 'RGBA')
            for yy in range(y, y + h):
                for xx in range(x, x + w):
                    pixels[xx, yy] = fill

        def assert_matches(image):
            image = image.convert('RGBA')
            for y in range(image.height):
                for x in range(image.width):
                    source = (left + int((x + .5) * width / image.width), top + int((y + .5) * height / image.height))
                    color = pixels.get(source, (0, 0, 0, 0))
                    self.assertEqual(image.getpixel((x, y)), color, f'Pixel {(x, y)} in {image.size}')

        with Image.open(ASSETS / 'icon.png') as png:
            self.assertEqual(png.size, (256, 256))
            assert_matches(png)
        with Image.open(ASSETS / 'icon.ico') as ico:
            sizes = ico.ico.sizes()
            self.assertTrue({(16, 16), (32, 32), (48, 48), (256, 256)} <= sizes)
            for size in sorted(sizes):
                with self.subTest(size=size):
                    assert_matches(ico.ico.getimage(size))