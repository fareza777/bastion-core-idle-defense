"""
Generates all Android Adaptive App Icons (mdpi..xxxhdpi) & Launch Splash Drawables
from the Nano Banana high-craft app icon & splash logo.
"""

import os
from PIL import Image, ImageDraw

RES_DIR = r"c:\Bastion Idle\android\app\src\main\res"
ICON_SRC = r"c:\Bastion Idle\assets\raw\raw_app_icon.png"
SPLASH_SRC = r"c:\Bastion Idle\public\assets\brand\game_splash_logo.png"

MIPMAP_SIZES = {
    "mipmap-mdpi": (48, 108),
    "mipmap-hdpi": (72, 162),
    "mipmap-xhdpi": (96, 216),
    "mipmap-xxhdpi": (144, 324),
    "mipmap-xxxhdpi": (192, 432),
}


def make_round_icon(img: Image.Image, size: int) -> Image.Image:
    sq = img.resize((size, size), Image.Resampling.LANCZOS).convert("RGBA")
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, size - 1, size - 1), fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(sq, (0, 0), mask)
    return out


def make_adaptive_foreground(img: Image.Image, fg_size: int) -> Image.Image:
    # Adaptive icon safe zone is central 66% (72/108); scale full icon slightly inside 76% so it fills cleanly with zero edge clipping
    inner = int(round(fg_size * 0.78))
    resized = img.resize((inner, inner), Image.Resampling.LANCZOS).convert("RGBA")
    # Soft circular mask so it blends seamlessly with the solid navy adaptive background
    mask = Image.new("L", (inner, inner), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, inner - 1, inner - 1), radius=int(inner * 0.22), fill=255)
    canvas = Image.new("RGBA", (fg_size, fg_size), (0, 0, 0, 0))
    offset = (fg_size - inner) // 2
    canvas.paste(resized, (offset, offset), mask)
    return canvas


def main():
    icon = Image.open(ICON_SRC).convert("RGB")
    for folder, (legacy_sz, fg_sz) in MIPMAP_SIZES.items():
        d = os.path.join(RES_DIR, folder)
        os.makedirs(d, exist_ok=True)
        icon.resize((legacy_sz, legacy_sz), Image.Resampling.LANCZOS).save(os.path.join(d, "ic_launcher.png"), optimize=True)
        make_round_icon(icon, legacy_sz).save(os.path.join(d, "ic_launcher_round.png"), optimize=True)
        make_adaptive_foreground(icon, fg_sz).save(os.path.join(d, "ic_launcher_foreground.png"), optimize=True)

    # Set clean deep tactical steel adaptive icon background color
    bg_xml = os.path.join(RES_DIR, "values", "ic_launcher_background.xml")
    with open(bg_xml, "w", encoding="utf-8") as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#1B365D</color>\n</resources>\n')

    # Update launch splash drawables cleanly so cold boot immediately shows Bastion Core artwork
    splash = Image.open(SPLASH_SRC).convert("RGB")
    for root, _, files in os.walk(RES_DIR):
        for fn in files:
            if fn == "splash.png":
                p = os.path.join(root, fn)
                with Image.open(p) as existing:
                    tw, th = existing.size
                # Cover crop
                src_ratio = splash.width / splash.height
                dst_ratio = tw / th
                if src_ratio > dst_ratio:
                    nh = splash.height
                    nw = int(round(nh * dst_ratio))
                else:
                    nw = splash.width
                    nh = int(round(nw / dst_ratio))
                cx = (splash.width - nw) // 2
                cy = (splash.height - nh) // 2
                cropped = splash.crop((cx, cy, cx + nw, cy + nh)).resize((tw, th), Image.Resampling.LANCZOS)
                cropped.save(p, optimize=True)

    print("ALL ANDROID ADAPTIVE ICONS & LAUNCH SPLASHES GENERATED!")


if __name__ == "__main__":
    main()
