"""Generate the visual-rendering fixtures used by scripts/verify-visual-rendering.mjs.

Ten teaching visuals, each one aimed at a different clipping risk: a portrait
photo, a landscape photo, a square diagram, a dense labelled science diagram, a
high-resolution worksheet scan, and an animated GIF. Vector diagrams, flowcharts
and charts are produced by the app itself (create_figure / create_graph /
create_environment), so they are not duplicated here.

Run: python scripts/make-visual-fixtures.py
"""

from __future__ import annotations

import os
from PIL import Image, ImageDraw, ImageFont

OUT = os.path.join("apps", "frontend", "public", "visual-tests")


def font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for name in ("arial.ttf", "DejaVuSans.ttf", "segoeui.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def ensure_dir() -> None:
    os.makedirs(OUT, exist_ok=True)


def portrait_photo() -> None:
    """A tall image: the classic "it got squeezed into a landscape box" case."""
    image = Image.new("RGB", (600, 900), (24, 48, 38))
    draw = ImageDraw.Draw(image)
    for step in range(900):
        shade = 30 + int(70 * step / 900)
        draw.line([(0, step), (600, step)], fill=(shade, 90 + step // 12, 70))
    draw.ellipse((300, 170, 460, 330), fill=(240, 210, 120))
    draw.rectangle((40, 620, 560, 860), fill=(52, 40, 30))
    draw.text((60, 40), "Portrait 600x900", font=font(34), fill=(255, 255, 255))
    draw.text((60, 640), "Full figure must stay visible", font=font(26), fill=(255, 255, 255))
    image.save(os.path.join(OUT, "portrait-600x900.png"))


def landscape_photo() -> None:
    image = Image.new("RGB", (1200, 700), (18, 34, 58))
    draw = ImageDraw.Draw(image)
    for step in range(700):
        draw.line([(0, step), (1200, step)], fill=(20 + step // 10, 60 + step // 8, 110))
    draw.polygon([(0, 640), (300, 380), (560, 640)], fill=(40, 70, 50))
    draw.polygon([(420, 660), (760, 330), (1080, 660)], fill=(30, 58, 44))
    draw.text((50, 40), "Landscape 1200x700", font=font(38), fill=(255, 255, 255))
    image.save(os.path.join(OUT, "landscape-1200x700.png"))


def square_diagram() -> None:
    image = Image.new("RGB", (800, 800), (250, 247, 240))
    draw = ImageDraw.Draw(image)
    draw.rectangle((60, 60, 740, 740), outline=(30, 30, 30), width=6)
    draw.ellipse((200, 200, 600, 600), outline=(20, 90, 160), width=8)
    draw.line([(400, 100), (400, 200)], fill=(30, 30, 30), width=4)
    draw.text((120, 90), "1 nucleus", font=font(34), fill=(20, 20, 20))
    draw.text((430, 380), "2 cytoplasm", font=font(34), fill=(20, 20, 20))
    draw.text((120, 700), "3 membrane", font=font(34), fill=(20, 20, 20))
    image.save(os.path.join(OUT, "square-diagram-800.png"))


def science_diagram() -> None:
    """A dense labelled diagram: labels near every edge must not be cropped."""
    image = Image.new("RGB", (1200, 900), (255, 255, 255))
    draw = ImageDraw.Draw(image)
    draw.rectangle((30, 30, 1170, 870), outline=(0, 0, 0), width=4)
    draw.ellipse((330, 240, 870, 700), outline=(180, 40, 40), width=6)
    labels = [
        ((36, 36), "A: upper-left label"),
        ((760, 36), "B: upper-right label"),
        ((36, 826), "C: lower-left label"),
        ((760, 826), "D: lower-right label"),
        ((440, 430), "centre label"),
        ((36, 430), "left edge label"),
        ((860, 430), "right edge label"),
    ]
    for position, text in labels:
        draw.text(position, text, font=font(30), fill=(10, 10, 10))
    image.save(os.path.join(OUT, "diagram-1200x900.png"))


def worksheet_scan() -> None:
    """High resolution and portrait: a worksheet photo straight off a phone."""
    image = Image.new("RGB", (2000, 2600), (252, 250, 244))
    draw = ImageDraw.Draw(image)
    draw.rectangle((90, 90, 1910, 2510), outline=(60, 60, 60), width=5)
    draw.text((140, 130), "Worksheet 1: fractions", font=font(60), fill=(20, 20, 20))
    for index in range(1, 9):
        y = 260 + index * 250
        draw.text((150, y), f"{index}. ", font=font(46), fill=(20, 20, 20))
        for box in range(4):
            x = 260 + box * 380
            draw.rounded_rectangle((x, y - 10, x + 300, y + 150), radius=16, outline=(40, 40, 40), width=4)
        draw.line([(150, y + 190), (1850, y + 190)], fill=(180, 180, 180), width=2)
    draw.text((140, 2380), "Page 1 of 1 - keep every row visible", font=font(40), fill=(90, 90, 90))
    image.save(os.path.join(OUT, "worksheet-2000x2600.png"))


def animated_gif() -> None:
    frames = []
    for index in range(8):
        frame = Image.new("RGB", (500, 400), (16, 20, 28))
        draw = ImageDraw.Draw(frame)
        x = 40 + index * 52
        draw.ellipse((x, 160, x + 90, 250), fill=(240, 180, 60))
        draw.rectangle((20, 320, 480, 360), outline=(120, 200, 255), width=4)
        draw.rectangle((24, 324, 24 + (456 * (index + 1)) // 8, 356), fill=(120, 200, 255))
        draw.text((24, 24), f"GIF frame {index + 1}/8", font=font(26), fill=(255, 255, 255))
        frames.append(frame)
    frames[0].save(
        os.path.join(OUT, "animation-500x400.gif"),
        save_all=True,
        append_images=frames[1:],
        duration=180,
        loop=0,
    )


if __name__ == "__main__":
    ensure_dir()
    portrait_photo()
    landscape_photo()
    square_diagram()
    science_diagram()
    worksheet_scan()
    animated_gif()
    for name in sorted(os.listdir(OUT)):
        path = os.path.join(OUT, name)
        with Image.open(path) as image:
            print(f"{name}: {image.size[0]}x{image.size[1]} {image.format}")
