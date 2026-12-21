#!/usr/bin/env python3
"""Generate PWA icons and 1Panel app store logo.png directly from AIveo3_Logo.png."""

import shutil
import sys
from pathlib import Path
from PIL import Image

ROOT_DIR = Path(__file__).resolve().parents[2]
SOURCE_LOGO = ROOT_DIR / "AIveo3_Logo.png"
ICONS_DIR = ROOT_DIR / "Veo3_frontend" / "assets" / "icons"
ONEPANEL_TARGETS = [
    ROOT_DIR / "deploy" / "1panel" / "v1" / "aiveo3" / "logo.png",
    ROOT_DIR / "deploy" / "1panel" / "v2" / "aiveo3" / "logo.png",
]


def _make_full_bleed(img: Image.Image, size: int) -> Image.Image:
    return img.convert("RGBA").resize((size, size), Image.Resampling.LANCZOS)


def _make_maskable(img: Image.Image, size: int, safe_ratio: float = 0.76) -> Image.Image:
    rgba = img.convert("RGBA")
    bg_rgba = rgba.getpixel((0, 0))
    canvas = Image.new("RGBA", (size, size), bg_rgba)
    inner = int(size * safe_ratio)
    fitted = rgba.resize((inner, inner), Image.Resampling.LANCZOS)
    offset = ((size - fitted.width) // 2, (size - fitted.height) // 2)
    canvas.alpha_composite(fitted, offset)
    return canvas


def generate_all(force: bool = False) -> list[Path]:
    if not SOURCE_LOGO.exists():
        raise FileNotFoundError(f"Source logo not found: {SOURCE_LOGO}")

    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    generated: list[Path] = []
    with Image.open(SOURCE_LOGO) as src:
        specs = [
            (ICONS_DIR / "icon-192.png", lambda im: _make_full_bleed(im, 192)),
            (ICONS_DIR / "icon-512.png", lambda im: _make_full_bleed(im, 512)),
            (ICONS_DIR / "apple-touch-icon.png", lambda im: _make_full_bleed(im, 180)),
            (ICONS_DIR / "icon-maskable-512.png", lambda im: _make_maskable(im, 512)),
        ]
        for target, builder in specs:
            if force or not target.exists():
                builder(src).save(target, format="PNG", optimize=True)
                generated.append(target)

    for target in ONEPANEL_TARGETS:
        if target.parent.exists() and (force or not target.exists()):
            shutil.copyfile(SOURCE_LOGO, target)
            generated.append(target)

    return generated


if __name__ == "__main__":
    out = generate_all(force="--force" in sys.argv)
    print(f"Assets ready ({len(out)} generated).")
