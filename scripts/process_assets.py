"""
Python (Pillow + NumPy) Asset Processing, Chroma-Keying, Auto-Slicing,
Pivot/Bounding-Box Normalization & Android Icon Pipeline for Bastion Core.
"""

import glob
import json
import os
from collections import deque
import numpy as np
from PIL import Image

ARTIFACT_DIR = r"C:\Users\ASUS\.gemini\antigravity\brain\1903b55e-4cfd-44da-af42-250e36961926"
RAW_DIR = r"c:\Bastion Idle\assets\raw"
OUT_SPRITES = r"c:\Bastion Idle\public\assets\sprites"
OUT_BRAND = r"c:\Bastion Idle\public\assets\brand"
OUT_ICONS = r"c:\Bastion Idle\public\assets\icons"

os.makedirs(RAW_DIR, exist_ok=True)
os.makedirs(OUT_SPRITES, exist_ok=True)
os.makedirs(OUT_BRAND, exist_ok=True)
os.makedirs(OUT_ICONS, exist_ok=True)


def find_artifact(prefix: str) -> str:
    matches = sorted(glob.glob(os.path.join(ARTIFACT_DIR, f"{prefix}*.jpg")))
    if not matches:
        matches = sorted(glob.glob(os.path.join(ARTIFACT_DIR, f"{prefix}*.png")))
    if not matches:
        raise FileNotFoundError(f"No artifact found for prefix {prefix}")
    return matches[-1]


def remove_magenta_bg(img: Image.Image) -> Image.Image:
    """
    Precision chromakey + outer flood-fill + anti-aliased edge despill
    for bright #FF00FF magenta backgrounds (handles JPEG compression artifacts cleanly).
    """
    rgba = img.convert("RGBA")
    arr = np.array(rgba, dtype=np.float32)
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]

    # Magenta distance: high R, low G, high B
    mag_score = ((r - g) + (b - g)) * 0.5
    is_magenta_strong = (r > 155) & (b > 155) & (g < 125) & (mag_score > 75)

    h, w = is_magenta_strong.shape
    visited = np.zeros((h, w), dtype=bool)
    q = deque()

    # Seed from image borders and coarse grid borders
    for x in range(w):
        if is_magenta_strong[0, x]:
            visited[0, x] = True
            q.append((0, x))
        if is_magenta_strong[h - 1, x]:
            visited[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if is_magenta_strong[y, 0]:
            visited[y, 0] = True
            q.append((y, 0))
        if is_magenta_strong[y, w - 1]:
            visited[y, w - 1] = True
            q.append((y, w - 1))

    # Also seed any interior holes that are unmistakably pure bright magenta
    pure_mag = (r > 215) & (b > 215) & (g < 65)
    ys, xs = np.where(pure_mag)
    for y, x in zip(ys[::8], xs[::8]):
        if not visited[y, x]:
            visited[y, x] = True
            q.append((int(y), int(x)))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx]:
                if is_magenta_strong[ny, nx]:
                    visited[ny, nx] = True
                    q.append((ny, nx))

    alpha = np.where(visited, 0.0, 255.0)

    # Soft feather & magenta despill on 2-pixel fringe bordering background
    padded = np.pad(visited, 2, mode="edge")
    near_bg = (
        padded[:-4, 2:-2]
        | padded[4:, 2:-2]
        | padded[2:-2, :-4]
        | padded[2:-2, 4:]
        | padded[1:-3, 1:-3]
        | padded[1:-3, 3:-1]
        | padded[3:-1, 1:-3]
        | padded[3:-1, 3:-1]
    )

    fringe = (~visited) & near_bg
    # Any semi-magenta pixel in the fringe gets softened alpha and despilled RGB
    fringe_mag = fringe & (mag_score > 30) & (r > g + 20) & (b > g + 20)
    alpha_factor = np.clip(1.0 - (mag_score - 25.0) / 110.0, 0.0, 1.0)
    alpha = np.where(fringe_mag, alpha * alpha_factor, alpha)

    # Despill magenta tint on remaining fringe pixels (replace excess R/B toward neutral dark outline)
    despill = fringe & (r > g + 15) & (b > g + 15)
    avg_cap = np.minimum(g + 12.0, (r + b) * 0.5)
    arr[:, :, 0] = np.where(despill, np.minimum(r, avg_cap), r)
    arr[:, :, 2] = np.where(despill, np.minimum(b, avg_cap), b)
    arr[:, :, 3] = np.clip(alpha, 0, 255)

    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def remove_black_bg_luma(img: Image.Image) -> Image.Image:
    """Converts black-backed additive VFX sheet into crisp RGBA with smooth glow falloff."""
    rgb = img.convert("RGB")
    arr = np.array(rgb, dtype=np.float32)
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    max_c = np.maximum(np.maximum(r, g), b)
    # Suppress near-black JPEG noise cleanly
    alpha = np.clip((max_c - 14.0) * (255.0 / 210.0), 0.0, 255.0)
    # Boost RGB slightly where alpha is partial so colors stay vivid
    out = np.zeros((arr.shape[0], arr.shape[1], 4), dtype=np.uint8)
    out[:, :, 0] = np.clip(r, 0, 255).astype(np.uint8)
    out[:, :, 1] = np.clip(g, 0, 255).astype(np.uint8)
    out[:, :, 2] = np.clip(b, 0, 255).astype(np.uint8)
    out[:, :, 3] = alpha.astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def find_gap_segments(proj: np.ndarray, expected: int) -> list[tuple[int, int]] | None:
    """Finds `expected` foreground segments separated by empty transparent gaps."""
    fg = proj > 0
    runs: list[tuple[int, int]] = []
    in_run = False
    start = 0
    for i, val in enumerate(fg):
        if val and not in_run:
            start = i
            in_run = True
        elif not val and in_run:
            if i - start >= 12:
                runs.append((start, i))
            in_run = False
    if in_run and len(fg) - start >= 12:
        runs.append((start, len(fg)))
    if len(runs) == expected:
        return runs
    return None


def normalize_grid_sheet(
    rgba: Image.Image,
    cols: int,
    rows: int,
    cell_size: int,
    pad_ratio: float = 0.08,
    uniform_scale: bool = True,
) -> Image.Image:
    """
    Auto-slices a cols x rows sprite sheet using true transparent gap detection
    (falling back to equal grid cells), finds tight alpha bounding box of every cell,
    and computes consistent scale & centered pivot so animated frames have ZERO jitter or bleed.
    """
    w, h = rgba.size
    alpha_arr = np.array(rgba.getchannel("A"))

    row_segs = find_gap_segments(alpha_arr.max(axis=1), rows)
    if not row_segs:
        ch = h / rows
        row_segs = [(int(round(r * ch)), int(round((r + 1) * ch))) for r in range(rows)]

    crops = []
    max_dim = 1
    for ry0, ry1 in row_segs:
        strip_alpha = alpha_arr[ry0:ry1, :]
        col_segs = find_gap_segments(strip_alpha.max(axis=0), cols)
        if not col_segs:
            cw = w / cols
            col_segs = [(int(round(c * cw)), int(round((c + 1) * cw))) for c in range(cols)]
        for cx0, cx1 in col_segs:
            cell = rgba.crop((cx0, ry0, cx1, ry1))
            bbox = cell.getbbox()
            if bbox:
                tight = cell.crop(bbox)
                max_dim = max(max_dim, tight.width, tight.height)
                crops.append(tight)
            else:
                crops.append(Image.new("RGBA", (16, 16), (0, 0, 0, 0)))

    target_inner = int(round(cell_size * (1.0 - pad_ratio * 2)))
    out = Image.new("RGBA", (cols * cell_size, rows * cell_size), (0, 0, 0, 0))

    for idx, tight in enumerate(crops):
        r = idx // cols
        c = idx % cols
        denom = max_dim if uniform_scale else max(1, tight.width, tight.height)
        scale = target_inner / denom
        nw = max(1, int(round(tight.width * scale)))
        nh = max(1, int(round(tight.height * scale)))
        resized = tight.resize((nw, nh), Image.Resampling.LANCZOS)
        ox = c * cell_size + (cell_size - nw) // 2
        oy = r * cell_size + (cell_size - nh) // 2
        out.paste(resized, (ox, oy), resized)

    return out


def main():
    meta = {}

    # 1. Arena Backgrounds (Portrait 720x960 crisp)
    for key, prefix in [("arena_bg_daylight", "raw_arena_bg_daylight"), ("arena_bg_dusk", "raw_arena_bg_dusk")]:
        src = find_artifact(prefix)
        img = Image.open(src).convert("RGB")
        img.save(os.path.join(RAW_DIR, f"{prefix}.png"))
        resized = img.resize((720, 960), Image.Resampling.LANCZOS)
        resized.save(os.path.join(OUT_SPRITES, f"{key}.png"), optimize=True)
        meta[key] = {"w": 720, "h": 960, "cols": 1, "rows": 1}
        print(f"Processed BG: {key}")

    # 2. Brand App Icon & Game Splash Logo
    icon_src = find_artifact("raw_app_icon")
    icon_img = Image.open(icon_src).convert("RGB")
    icon_img.save(os.path.join(RAW_DIR, "raw_app_icon.png"))
    icon_img.resize((512, 512), Image.Resampling.LANCZOS).save(os.path.join(OUT_BRAND, "app_icon.png"), optimize=True)
    icon_img.resize((192, 192), Image.Resampling.LANCZOS).save(os.path.join(OUT_BRAND, "favicon.png"), optimize=True)

    splash_src = find_artifact("raw_game_splash_logo")
    splash_img = Image.open(splash_src).convert("RGB")
    splash_img.save(os.path.join(RAW_DIR, "raw_game_splash_logo.png"))
    splash_img.resize((720, 960), Image.Resampling.LANCZOS).save(os.path.join(OUT_BRAND, "game_splash_logo.png"), optimize=True)
    print("Processed brand icon & splash logo")

    # 3. Magenta-keyed Sprite Sheets
    sheets = [
        ("fortress_tiers_sheet", "raw_fortress_tiers", 3, 1, 256, 0.06, False),
        ("turrets_sheet", "raw_turrets_sheet", 3, 2, 192, 0.07, False),
        ("enemy_scout_drone", "raw_enemy_scout_drone", 4, 1, 128, 0.08, True),
        ("enemy_armored_crawler", "raw_enemy_armored_crawler", 4, 1, 128, 0.08, True),
        ("enemy_fast_striker", "raw_enemy_fast_striker", 4, 1, 128, 0.08, True),
        ("enemy_shielded_tank", "raw_enemy_shielded_tank", 4, 1, 128, 0.08, True),
        ("enemy_siege_artillery", "raw_enemy_siege_artillery", 4, 1, 128, 0.08, True),
        ("boss_goliath", "raw_boss_goliath", 2, 1, 256, 0.06, True),
        ("stat_icons_sheet", "raw_stat_icons_sheet", 4, 4, 96, 0.08, False),
    ]

    for key, prefix, cols, rows, cell_sz, pad, uni in sheets:
        src = find_artifact(prefix)
        img = Image.open(src).convert("RGB")
        img.save(os.path.join(RAW_DIR, f"{prefix}.png"))
        clean = remove_magenta_bg(img)
        aligned = normalize_grid_sheet(clean, cols, rows, cell_sz, pad_ratio=pad, uniform_scale=uni)
        out_path = os.path.join(OUT_SPRITES, f"{key}.png")
        aligned.save(out_path, optimize=True)
        meta[key] = {"w": aligned.width, "h": aligned.height, "cols": cols, "rows": rows, "cell": cell_sz}
        print(f"Processed sheet: {key} ({aligned.width}x{aligned.height})")

        # Export individual stat icons for crisp CSS <img> rendering
        if key == "stat_icons_sheet":
            for idx in range(cols * rows):
                r = idx // cols
                c = idx % cols
                ic = aligned.crop((c * cell_sz, r * cell_sz, (c + 1) * cell_sz, (r + 1) * cell_sz))
                ic.save(os.path.join(OUT_ICONS, f"stat_{idx}.png"), optimize=True)

    # 4. VFX Sheet (black-keyed luma -> RGBA)
    vfx_src = find_artifact("raw_vfx_sheet")
    vfx_img = Image.open(vfx_src).convert("RGB")
    vfx_img.save(os.path.join(RAW_DIR, "raw_vfx_sheet.png"))
    vfx_clean = remove_black_bg_luma(vfx_img)
    vfx_aligned = normalize_grid_sheet(vfx_clean, 4, 2, 128, pad_ratio=0.06, uniform_scale=False)
    vfx_aligned.save(os.path.join(OUT_SPRITES, "vfx_sheet.png"), optimize=True)
    meta["vfx_sheet"] = {"w": vfx_aligned.width, "h": vfx_aligned.height, "cols": 4, "rows": 2, "cell": 128}
    # Export coin & blueprint HUD icons from VFX row 2 cells 2 & 3
    vfx_aligned.crop((2 * 128, 128, 3 * 128, 256)).resize((64, 64), Image.Resampling.LANCZOS).save(os.path.join(OUT_ICONS, "icon_coin.png"), optimize=True)
    vfx_aligned.crop((3 * 128, 128, 4 * 128, 256)).resize((64, 64), Image.Resampling.LANCZOS).save(os.path.join(OUT_ICONS, "icon_blueprint.png"), optimize=True)
    print("Processed VFX sheet + HUD coin/blueprint icons")

    # 5. Blender-Baked Mega Bosses (Valkyrie Carrier & Aegis Behemoth -> 2x1 512x256 RGBA sheets)
    for boss_key, f0_name, f1_name in [
        ("boss_valkyrie", "blender_valkyrie_f0.png", "blender_valkyrie_f1.png"),
        ("boss_aegis", "blender_aegis_f0.png", "blender_aegis_f1.png"),
    ]:
        f0 = Image.open(os.path.join(RAW_DIR, f0_name)).convert("RGBA")
        f1 = Image.open(os.path.join(RAW_DIR, f1_name)).convert("RGBA")
        combined = Image.new("RGBA", (512, 256), (0, 0, 0, 0))
        combined.paste(f0, (0, 0))
        combined.paste(f1, (256, 0))
        aligned = normalize_grid_sheet(combined, 2, 1, 256, pad_ratio=0.06, uniform_scale=True)
        aligned.save(os.path.join(OUT_SPRITES, f"{boss_key}.png"), optimize=True)
        meta[boss_key] = {"w": 512, "h": 256, "cols": 2, "rows": 1, "cell": 256}
        print(f"Processed Blender Boss: {boss_key}")

    with open(os.path.join(OUT_SPRITES, "atlas_meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print("ALL SPRITES SLICED, KEYED, AND PIVOT-ALIGNED SUCCESSFULLY!")


if __name__ == "__main__":
    main()
