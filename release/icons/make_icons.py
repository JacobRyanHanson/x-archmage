#!/usr/bin/env python3
"""Draws the release icons from the Archmage sigil (ui/public/favicon.svg, same geometry).

Usage: python3 release/icons/make_icons.py   (needs Pillow; the outputs are committed, CI does not run this)

Writes, next to this script:
    archmage.png   512 px app icon (Linux launcher and .desktop entry)
    archmage.ico   Windows launcher icon, 16-256 px
    archmage.icns  macOS app icon, 16-1024 px
    splash.png     the launcher's startup splash (shown until the browser opens)
and the bridge's tray icon, bridge/src/main/resources/archmage/tray.png.
"""

import itertools
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
GOLD = [(0.0, (0xF3, 0xDF, 0xAE)), (0.5, (0xE2, 0xB3, 0x56)), (1.0, (0xA8, 0x7D, 0x2C))]
INK = (0x14, 0x16, 0x1A)
STAR = [(24, 6), (28, 20), (42, 24), (28, 28), (24, 42), (20, 28), (6, 24), (20, 20)]
INNER = [(24, 14), (26, 22), (34, 24), (26, 26), (24, 34), (22, 26), (14, 24), (22, 22)]
SUPER = 4  # draw at 4x and downsample, for smooth edges


def gradient(size):
    """The favicon's vertical gold gradient, as an opaque RGB image."""
    img = Image.new("RGB", (1, size))
    for y in range(size):
        t = y / max(1, size - 1)
        for (t0, c0), (t1, c1) in itertools.pairwise(GOLD):
            if t0 <= t <= t1:
                f = (t - t0) / (t1 - t0)
                img.putpixel((0, y), tuple(round(a + (b - a) * f) for a, b in zip(c0, c1, strict=True)))
                break
    return img.resize((size, size))


def sigil(size):
    """The sigil alone on a transparent square (the 48-unit favicon viewBox scaled to size)."""
    big = size * SUPER
    s = big / 48
    gold = gradient(big)
    out = Image.new("RGBA", (big, big), (0, 0, 0, 0))

    ring = Image.new("L", (big, big), 0)
    r, w = 21.5 * s, 2.5 * s
    ImageDraw.Draw(ring).ellipse(
        (24 * s - r - w / 2, 24 * s - r - w / 2, 24 * s + r + w / 2, 24 * s + r + w / 2),
        outline=round(255 * 0.8),
        width=round(w),
    )
    out.paste(gold, (0, 0), ring)

    star = Image.new("L", (big, big), 0)
    ImageDraw.Draw(star).polygon([(x * s, y * s) for x, y in STAR], fill=255)
    out.paste(gold, (0, 0), star)

    inner = Image.new("L", (big, big), 0)
    ImageDraw.Draw(inner).polygon([(x * s, y * s) for x, y in INNER], fill=round(255 * 0.55))
    out.paste(Image.new("RGB", (big, big), INK), (0, 0), inner)
    return out.resize((size, size), Image.LANCZOS)


def app_icon(size):
    """The sigil on a dark rounded square, as desktop app icons usually are."""
    big = size * SUPER
    out = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    margin = round(big * 0.06)
    bg = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    ImageDraw.Draw(bg).rounded_rectangle(
        (margin, margin, big - margin, big - margin), radius=round(big * 0.2), fill=(0x1E, 0x21, 0x28, 255)
    )
    out.alpha_composite(bg)
    inner = round(big * 0.74)
    mark = sigil(inner // SUPER).resize((inner, inner), Image.LANCZOS)
    out.alpha_composite(mark, ((big - inner) // 2, (big - inner) // 2))
    return out.resize((size, size), Image.LANCZOS)


def font(size, bold=False):
    for name in (["DejaVuSans-Bold.ttf"] if bold else []) + ["DejaVuSans.ttf"]:
        path = Path("/usr/share/fonts/truetype/dejavu") / name
        if path.exists():
            return ImageFont.truetype(str(path), size)
    return ImageFont.load_default(size)


def splash():
    w, h = 420, 240
    img = Image.new("RGBA", (w, h), (0x17, 0x19, 0x1E, 255))
    draw = ImageDraw.Draw(img)
    draw.rectangle((0, 0, w - 1, h - 1), outline=(0xA8, 0x7D, 0x2C, 255))
    mark = sigil(110)
    img.alpha_composite(mark, ((w - 110) // 2, 28))
    for text, f, y, color in (
        ("Archmage", font(26, bold=True), 150, (0xF3, 0xDF, 0xAE)),
        ("Starting... your browser opens in a moment", font(13), 194, (0xB8, 0xBC, 0xC4)),
    ):
        width = draw.textlength(text, font=f)
        draw.text(((w - width) / 2, y), text, font=f, fill=color)
    return img.convert("RGB")


def main():
    icon = app_icon(1024)
    icon.resize((512, 512), Image.LANCZOS).save(HERE / "archmage.png", optimize=True)
    icon.save(HERE / "archmage.ico", sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
    icon.save(HERE / "archmage.icns")
    splash().save(HERE / "splash.png", optimize=True)
    tray = ROOT / "bridge/src/main/resources/archmage/tray.png"
    tray.parent.mkdir(parents=True, exist_ok=True)
    sigil(64).save(tray, optimize=True)


if __name__ == "__main__":
    main()
