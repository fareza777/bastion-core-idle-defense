"""
Play Store Marketing Asset Studio for Bastion Core: Idle Defense
1) Captures 7 ultra-sharp 2x-DPI live gameplay scenes from the actual built game (?demo=1)
2) Renders the 1024x500 Google Play Feature Graphic Banner (all English)
3) Renders 8 bespoke 1080x1920 Google Play Showcase Screenshots with GIANT hooks,
   3D-beveled device mockups, pop-out cel-shaded foreground sprites, badges & dynamic lighting
4) Mirrors key assets into remotion-trailer/public/assets/ for the Remotion trailer video
"""

import functools
import glob
import http.server
import os
import shutil
import socketserver
import threading
import time
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = r"c:\Bastion Idle"
DIST_DIR = os.path.join(ROOT, "dist")
ARTIFACT_DIR = r"C:\Users\ASUS\.gemini\antigravity\brain\1903b55e-4cfd-44da-af42-250e36961926"
STORE_DIR = os.path.join(ROOT, "store_assets")
SHOTS_DIR = os.path.join(STORE_DIR, "screenshots")
CAP_DIR = os.path.join(ROOT, "assets", "raw", "live_captures")
REMOTION_PUB = os.path.join(ROOT, "remotion-trailer", "public", "assets")

os.makedirs(SHOTS_DIR, exist_ok=True)
os.makedirs(CAP_DIR, exist_ok=True)
os.makedirs(os.path.join(REMOTION_PUB, "captures"), exist_ok=True)
os.makedirs(os.path.join(REMOTION_PUB, "sprites"), exist_ok=True)
os.makedirs(os.path.join(REMOTION_PUB, "brand"), exist_ok=True)
os.makedirs(os.path.join(REMOTION_PUB, "icons"), exist_ok=True)


def find_latest_artifact(prefix: str) -> str | None:
    hits = sorted(glob.glob(os.path.join(ARTIFACT_DIR, f"{prefix}*.*")))
    return hits[-1] if hits else None


def start_static_server(directory: str):
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=directory)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def prepare_icon_and_banner_source():
    """Exports 512x512 Play Store Icon (and updates game icon) + prepares Feature Banner art."""
    hero_icon = find_latest_artifact("playstore_app_icon_hero")
    if hero_icon:
        img = Image.open(hero_icon).convert("RGB")
        img.save(os.path.join(ROOT, "assets", "raw", "raw_app_icon.png"))
        img.resize((512, 512), Image.Resampling.LANCZOS).save(
            os.path.join(STORE_DIR, "playstore_app_icon_512.png"), optimize=True
        )
        img.resize((512, 512), Image.Resampling.LANCZOS).save(
            os.path.join(ROOT, "public", "assets", "brand", "app_icon.png"), optimize=True
        )
        img.resize((192, 192), Image.Resampling.LANCZOS).save(
            os.path.join(ROOT, "public", "assets", "brand", "favicon.png"), optimize=True
        )
        print(f"Updated 512x512 Play Store Hero App Icon from {os.path.basename(hero_icon)}")
    else:
        shutil.copyfile(
            os.path.join(ROOT, "public", "assets", "brand", "app_icon.png"),
            os.path.join(STORE_DIR, "playstore_app_icon_512.png"),
        )
        print("Used existing 512x512 App Icon")

    banner_art = find_latest_artifact("playstore_feature_banner_art")
    if banner_art:
        bimg = Image.open(banner_art).convert("RGB")
        bimg.save(os.path.join(CAP_DIR, "feature_banner_art.png"), optimize=True)
        shutil.copyfile(os.path.join(CAP_DIR, "feature_banner_art.png"), os.path.join(REMOTION_PUB, "brand", "feature_banner_art.png"))
        print(f"Prepared Feature Banner key art from {os.path.basename(banner_art)}")


def capture_live_game_scenes(port: int):
    presets = ["action", "boss", "laser", "perks", "workshop", "lab", "dark_dusk"]
    chrome_exe = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_exe, headless=True)
        context = browser.new_context(viewport={"width": 412, "height": 840}, device_scale_factor=2)
        page = context.new_page()
        page.goto(f"http://127.0.0.1:{port}/index.html?demo=1", wait_until="networkidle")
        page.wait_for_function("typeof window.__BASTION_DEMO__ === 'function'", timeout=15000)
        time.sleep(0.4)

        for preset in presets:
            page.evaluate(f"window.__BASTION_DEMO__('{preset}')")
            time.sleep(0.28)
            out_path = os.path.join(CAP_DIR, f"live_{preset}.png")
            page.screenshot(path=out_path)
            shutil.copyfile(out_path, os.path.join(REMOTION_PUB, "captures", f"live_{preset}.png"))
            print(f"Captured live 2x-DPI game screen: live_{preset}.png")

        browser.close()


def render_html_to_png(html: str, width: int, height: int, out_path: str, base_port: int):
    chrome_exe = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
    tmp_html = os.path.join(ROOT, "assets", "raw", "_compose_tmp.html")
    with open(tmp_html, "w", encoding="utf-8") as f:
        f.write(html)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_exe, headless=True)
        page = browser.new_page(viewport={"width": width, "height": height}, device_scale_factor=1)
        page.goto(f"http://127.0.0.1:{base_port}/assets/raw/_compose_tmp.html", wait_until="networkidle")
        time.sleep(0.18)
        page.screenshot(path=out_path)
        browser.close()
    print(f"Rendered store asset: {os.path.basename(out_path)} ({width}x{height})")


def build_feature_banner_html() -> str:
    return """<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1024px; height: 500px; overflow: hidden; position: relative;
    font-family: 'Bahnschrift', 'Segoe UI', system-ui, sans-serif;
    background: #071222;
  }
  .bg {
    position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover;
    filter: contrast(1.08) saturate(1.12);
  }
  .scrim {
    position: absolute; inset: 0;
    background:
      linear-gradient(95deg, rgba(6, 14, 28, 0.92) 0%, rgba(7, 18, 36, 0.72) 44%, rgba(7, 18, 36, 0.14) 76%, rgba(7, 18, 36, 0.35) 100%),
      radial-gradient(circle at 25% 50%, rgba(14, 165, 233, 0.28), transparent 60%);
  }
  .grid-lines {
    position: absolute; inset: 0;
    background-image: linear-gradient(rgba(56, 189, 248, 0.08) 1px, transparent 1px),
                      linear-gradient(90deg, rgba(56, 189, 248, 0.08) 1px, transparent 1px);
    background-size: 40px 40px;
  }
  .left {
    position: relative; z-index: 3; width: 570px; height: 100%;
    padding: 36px 42px; display: flex; flex-direction: column; justify-content: center; gap: 12px;
  }
  .top-pill {
    display: inline-flex; align-items: center; gap: 8px; align-self: flex-start;
    padding: 6px 14px; border-radius: 999px;
    background: rgba(14, 165, 233, 0.22); border: 2px solid #38bdf8;
    color: #e0f2fe; font-size: 15px; font-weight: 900; letter-spacing: 0.10em;
    text-transform: uppercase;
  }
  h1 {
    font-size: 74px; line-height: 0.94; font-weight: 900; letter-spacing: 0.02em;
    text-transform: uppercase; color: #ffffff;
    text-shadow: 0 5px 0 #0c2340, 0 10px 26px rgba(0, 0, 0, 0.75);
  }
  h1 .accent {
    color: #fcd34d;
    text-shadow: 0 5px 0 #78350f, 0 0 24px rgba(251, 191, 36, 0.55), 0 10px 26px rgba(0, 0, 0, 0.85);
  }
  .sub {
    font-size: 23px; font-weight: 800; letter-spacing: 0.08em; color: #bae6fd;
    text-transform: uppercase; text-shadow: 0 2px 10px rgba(0, 0, 0, 0.8);
  }
  .chips { display: flex; gap: 10px; margin-top: 8px; flex-wrap: wrap; }
  .chip {
    padding: 7px 14px; border-radius: 8px;
    background: rgba(15, 23, 42, 0.86); border: 1.5px solid rgba(251, 191, 36, 0.75);
    color: #fef3c7; font-size: 14px; font-weight: 900; letter-spacing: 0.05em;
  }
  .f7-badge {
    position: absolute; right: 24px; bottom: 20px; z-index: 4;
    display: flex; align-items: center; gap: 10px;
    padding: 8px 14px; border-radius: 10px;
    background: rgba(7, 6, 12, 0.86); border: 1.5px solid rgba(251, 191, 36, 0.65);
  }
  .f7-badge img { width: 28px; height: 28px; }
  .f7-badge span { color: #fde68a; font-size: 14px; font-weight: 900; letter-spacing: 0.12em; }
  .icon-float {
    position: absolute; right: 28px; top: 24px; z-index: 4;
    width: 96px; height: 96px; border-radius: 22px;
    border: 3px solid #38bdf8; box-shadow: 0 10px 28px rgba(0,0,0,0.65);
  }
</style>
</head>
<body>
  <img class="bg" src="/assets/raw/live_captures/feature_banner_art.png" />
  <div class="grid-lines"></div>
  <div class="scrim"></div>
  <div class="left">
    <div class="top-pill">⚡ TACTICAL IDLE TOWER DEFENSE</div>
    <h1>BASTION <span class="accent">CORE</span></h1>
    <div class="sub">IDLE DEFENSE  •  HOLD THE LINE</div>
    <div class="chips">
      <div class="chip">⚔ EVOLVING TURRETS</div>
      <div class="chip">💥 MEGA BOSSES</div>
      <div class="chip">🛰 24/7 OFFLINE LAB</div>
    </div>
  </div>
  <img class="icon-float" src="/store_assets/playstore_app_icon_512.png" />
  <div class="f7-badge">
    <img src="/public/assets/brand/f7_mark.svg" />
    <span>F7 DEVELOPER</span>
  </div>
</body>
</html>"""


def build_showcase_card_html(spec: dict) -> str:
    """Renders a bespoke 1080x1920 Google Play showcase screenshot with GIANT hooks & foreground art."""
    extra_html = spec.get("extra_html", "")
    tilt = spec.get("tilt", "-2deg")
    bg_grad = spec.get("bg_grad", "radial-gradient(circle at 50% 18%, #0c4a6e 0%, #0b172a 55%, #050b14 100%)")
    accent = spec.get("accent", "#38bdf8")
    accent2 = spec.get("accent2", "#fbbf24")
    badges_html = "".join(f'<div class="pill">{b}</div>' for b in spec["badges"])

    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{
    width: 1080px; height: 1920px; overflow: hidden; position: relative;
    font-family: 'Bahnschrift', 'Segoe UI', system-ui, sans-serif;
    background: {bg_grad};
    color: #ffffff;
  }}
  .tactical-grid {{
    position: absolute; inset: 0;
    background-image:
      linear-gradient(rgba(56, 189, 248, 0.08) 2px, transparent 2px),
      linear-gradient(90deg, rgba(56, 189, 248, 0.08) 2px, transparent 2px);
    background-size: 64px 64px;
    mask-image: linear-gradient(180deg, rgba(0,0,0,0.8) 0%, rgba(0,0,0,0.2) 70%, rgba(0,0,0,0.7) 100%);
  }}
  .beam-glow {{
    position: absolute; top: -180px; left: 50%; transform: translateX(-50%);
    width: 1100px; height: 680px; border-radius: 50%;
    background: radial-gradient(circle, {accent}44 0%, transparent 70%);
    filter: blur(20px);
  }}
  .header {{
    position: relative; z-index: 5; padding: 66px 56px 22px;
    text-align: center; display: flex; flex-direction: column; align-items: center; gap: 16px;
  }}
  .kicker {{
    display: inline-block; padding: 10px 24px; border-radius: 999px;
    background: rgba(10, 20, 38, 0.86); border: 3px solid {accent};
    color: #e0f2fe; font-size: 26px; font-weight: 900; letter-spacing: 0.12em;
    text-transform: uppercase; box-shadow: 0 6px 20px rgba(0,0,0,0.45);
  }}
  .headline {{
    font-size: 92px; line-height: 0.96; font-weight: 900; text-transform: uppercase;
    letter-spacing: 0.015em; color: #ffffff;
    text-shadow: 0 7px 0 #09182d, 0 14px 34px rgba(0,0,0,0.72);
  }}
  .headline .hi {{
    color: {accent2};
    text-shadow: 0 7px 0 #451a03, 0 0 28px {accent2}66, 0 14px 34px rgba(0,0,0,0.85);
  }}
  .subline {{
    font-size: 34px; font-weight: 800; color: #cbd5e1; letter-spacing: 0.03em;
    text-shadow: 0 3px 12px rgba(0,0,0,0.75);
  }}
  .stage {{
    position: relative; z-index: 4; margin-top: 22px;
    display: flex; justify-content: center; align-items: flex-start;
  }}
  .phone-bezel {{
    width: 710px; height: 1350px; padding: 18px; border-radius: 56px;
    background: linear-gradient(145deg, #64748b 0%, #1e293b 35%, #0f172a 70%, #38bdf8 100%);
    box-shadow:
      0 42px 90px rgba(0, 0, 0, 0.80),
      0 0 0 4px rgba(255, 255, 255, 0.14) inset,
      0 0 60px {accent}40;
    transform: rotate({tilt});
    position: relative;
  }}
  .phone-screen {{
    width: 100%; height: 100%; border-radius: 42px; overflow: hidden;
    background: #0b1324; position: relative;
  }}
  .phone-screen img {{
    width: 100%; height: 100%; object-fit: cover; object-position: top center;
  }}
  .footer-pills {{
    position: absolute; bottom: 44px; left: 48px; right: 48px; z-index: 10;
    display: flex; justify-content: center; gap: 16px; flex-wrap: wrap;
  }}
  .pill {{
    padding: 14px 26px; border-radius: 16px;
    background: rgba(8, 16, 30, 0.94); border: 3px solid {accent2};
    color: #ffffff; font-size: 27px; font-weight: 900; letter-spacing: 0.04em;
    box-shadow: 0 10px 28px rgba(0,0,0,0.65);
  }}
  .pop-sprite {{
    position: absolute; z-index: 9;
    filter: drop-shadow(0 18px 28px rgba(0,0,0,0.75));
  }}
  .evo-strip {{
    position: absolute; top: 430px; left: 46px; right: 46px; z-index: 11;
    display: flex; align-items: center; justify-content: space-between;
    padding: 18px 28px; border-radius: 26px;
    background: rgba(7, 15, 28, 0.94); border: 3px solid #38bdf8;
    box-shadow: 0 20px 50px rgba(0,0,0,0.8);
  }}
  .evo-item {{
    display: flex; flex-direction: column; align-items: center; gap: 6px;
  }}
  .evo-crop {{
    width: 196px; height: 196px;
    background-image: url('/public/assets/sprites/fortress_tiers_sheet.png');
    background-size: 588px 196px; background-repeat: no-repeat;
  }}
  .evo-label {{ font-size: 24px; font-weight: 900; color: #fde68a; letter-spacing: 0.06em; }}
  .evo-arrow {{ font-size: 54px; font-weight: 900; color: #38bdf8; }}
  .callout-tag {{
    position: absolute; z-index: 12; padding: 14px 24px; border-radius: 16px;
    background: linear-gradient(90deg, #b45309, #f59e0b); border: 3px solid #fef08a;
    color: #ffffff; font-size: 28px; font-weight: 900; letter-spacing: 0.04em;
    box-shadow: 0 12px 28px rgba(0,0,0,0.65);
  }}
</style>
</head>
<body>
  <div class="tactical-grid"></div>
  <div class="beam-glow"></div>
  <div class="header">
    <div class="kicker">{spec["kicker"]}</div>
    <div class="headline">{spec["headline"]}</div>
    <div class="subline">{spec["subline"]}</div>
  </div>
  <div class="stage">
    <div class="phone-bezel">
      <div class="phone-screen">
        <img src="/assets/raw/live_captures/{spec["capture"]}" />
      </div>
    </div>
  </div>
  {extra_html}
  <div class="footer-pills">{badges_html}</div>
</body>
</html>"""


SHOWCASE_SPECS = [
    {
        "file": "01_hold_the_line_hook.png",
        "kicker": "⚡ INSTANT NON-STOP ACTION",
        "headline": 'HOLD THE <span class="hi">LINE!</span>',
        "subline": "Command an Automated Mechanical Fortress",
        "capture": "live_action.png",
        "tilt": "-2.2deg",
        "accent": "#38bdf8",
        "accent2": "#fbbf24",
        "bg_grad": "radial-gradient(circle at 50% 15%, #0369a1 0%, #0b182e 52%, #050a14 100%)",
        "badges": ["🔥 60 FPS COMBAT", "⚡ TAP SUPPLY PODS", "🎯 AUTO-AIM TURRETS"],
        "extra_html": """
          <div class="callout-tag" style="right:42px;top:510px;transform:rotate(5deg);">💥 4.8K CRIT!</div>
          <img class="pop-sprite" style="left:28px;top:640px;width:210px;transform:rotate(-16deg);" src="/public/assets/icons/stat_0.png" />
          <img class="pop-sprite" style="right:18px;bottom:185px;width:230px;transform:rotate(12deg);" src="/public/assets/icons/icon_coin.png" />
        """,
    },
    {
        "file": "02_crush_mega_bosses.png",
        "kicker": "⚠ EVERY 10 WAVES",
        "headline": 'CRUSH <span class="hi">MEGA BOSSES</span>',
        "subline": "Strike Exposed Cores for +50% Crit Damage",
        "capture": "live_boss.png",
        "tilt": "2deg",
        "accent": "#ef4444",
        "accent2": "#f97316",
        "bg_grad": "radial-gradient(circle at 50% 18%, #7f1d1d 0%, #1c1022 52%, #080710 100%)",
        "badges": ["🤖 3 UNIQUE BOSSES", "🎯 EXPOSED WEAK-POINTS", "💠 BLUEPRINT DROPS"],
        "extra_html": """
          <div class="callout-tag" style="left:36px;top:490px;transform:rotate(-5deg);background:linear-gradient(90deg,#b91c1c,#ef4444);border-color:#fecaca;">⚠ GOLIATH DREADNOUGHT</div>
          <div class="pop-sprite" style="right:16px;top:580px;width:256px;height:256px;background:url('/public/assets/sprites/boss_goliath.png') 0 0 / 512px 256px no-repeat;transform:rotate(14deg);"></div>
          <img class="pop-sprite" style="left:32px;bottom:195px;width:190px;transform:rotate(-12deg);" src="/public/assets/icons/icon_blueprint.png" />
        """,
    },
    {
        "file": "03_unleash_super_weapons.png",
        "kicker": "🚀 EXPLOSIVE ARSENAL",
        "headline": 'UNLEASH <span class="hi">SUPER WEAPONS</span>',
        "subline": "Orbital Railgun • Homing Missiles • EMP Dome",
        "capture": "live_laser.png",
        "tilt": "-1.8deg",
        "accent": "#06b6d4",
        "accent2": "#38bdf8",
        "bg_grad": "radial-gradient(circle at 50% 15%, #0e7490 0%, #09192c 54%, #040914 100%)",
        "badges": ["⚡ ORBITAL LASER", "🚀 HOMING BARRAGE", "🛡 3 ORBITING DRONES"],
        "extra_html": """
          <div class="pop-sprite" style="left:24px;top:560px;width:192px;height:192px;background:url('/public/assets/sprites/turrets_sheet.png') -192px 0 / 576px 384px no-repeat;transform:rotate(-22deg) scale(1.15);"></div>
          <div class="pop-sprite" style="right:26px;top:690px;width:192px;height:192px;background:url('/public/assets/sprites/turrets_sheet.png') -384px 0 / 576px 384px no-repeat;transform:rotate(18deg) scale(1.12);"></div>
          <div class="callout-tag" style="right:42px;top:495px;transform:rotate(4deg);">⚡ EARNED BY SKILL • NO GACHA</div>
        """,
    },
    {
        "file": "04_evolve_your_bastion.png",
        "kicker": "🔧 MODULAR UPGRADES",
        "headline": 'EVOLVE YOUR <span class="hi">BASTION</span>',
        "subline": "Watch Your Fortress Transform Tier 1 → Tier 3",
        "capture": "live_action.png",
        "tilt": "0deg",
        "accent": "#f59e0b",
        "accent2": "#fbbf24",
        "bg_grad": "radial-gradient(circle at 50% 16%, #92400e 0%, #141c2f 54%, #060a12 100%)",
        "badges": ["🏰 3 CHASSIS TIERS", "🔫 EVOLVING PROJECTILES", "🛡 SHIELD DOME"],
        "extra_html": """
          <div class="evo-strip">
            <div class="evo-item"><div class="evo-crop" style="background-position:0 0;"></div><div class="evo-label">TIER 1 BUNKER</div></div>
            <div class="evo-arrow">➜</div>
            <div class="evo-item"><div class="evo-crop" style="background-position:-196px 0;"></div><div class="evo-label">TIER 2 FORTRESS</div></div>
            <div class="evo-arrow">➜</div>
            <div class="evo-item"><div class="evo-crop" style="background-position:-392px 0;"></div><div class="evo-label">TIER 3 CITADEL</div></div>
          </div>
        """,
    },
    {
        "file": "05_tactical_perks_strategy.png",
        "kicker": "🧠 REAL STRATEGY • ZERO GACHA",
        "headline": 'CHOOSE YOUR <span class="hi">BUILD</span>',
        "subline": "Pick Tactical Perks & Live Target Priority",
        "capture": "live_perks.png",
        "tilt": "1.8deg",
        "accent": "#10b981",
        "accent2": "#34d399",
        "bg_grad": "radial-gradient(circle at 50% 18%, #065f46 0%, #0c1d2e 54%, #050b14 100%)",
        "badges": ["⚡ 1-OF-3 PERKS", "🎯 TARGET BOSS/FAST", "🔥 CORE OVERCHARGE"],
        "extra_html": """
          <div class="callout-tag" style="left:36px;top:510px;transform:rotate(-4deg);background:linear-gradient(90deg,#047857,#10b981);border-color:#a7f3d0;">🎯 TARGET PRIORITY SWITCH</div>
          <img class="pop-sprite" style="right:28px;bottom:205px;width:190px;transform:rotate(14deg);" src="/public/assets/icons/stat_2.png" />
        """,
    },
    {
        "file": "06_workshop_2x_milestones.png",
        "kicker": "📈 PERMANENT POWER",
        "headline": '2X MILESTONE <span class="hi">SPIKES</span>',
        "subline": "Never Lose Progress • Permanent Workshop",
        "capture": "live_workshop.png",
        "tilt": "-2deg",
        "accent": "#f59e0b",
        "accent2": "#fbbf24",
        "bg_grad": "radial-gradient(circle at 50% 16%, #78350f 0%, #111b2e 54%, #050a14 100%)",
        "badges": ["⚙ 2X AT LV 10/25/50/100", "💰 ROLLING BOUNTIES", "🏆 12 ACHIEVEMENTS"],
        "extra_html": """
          <div class="callout-tag" style="right:42px;top:505px;transform:rotate(5deg);">🔥 2X POWER SPIKE!</div>
          <img class="pop-sprite" style="left:26px;bottom:210px;width:210px;transform:rotate(-10deg);" src="/public/assets/icons/icon_coin.png" />
        """,
    },
    {
        "file": "07_offline_lab_247.png",
        "kicker": "🔬 IDLE DONE RIGHT",
        "headline": 'PROGRESS <span class="hi">24/7 OFFLINE</span>',
        "subline": "Lab Queue • Auto-Bots • Up to 3x Game Speed",
        "capture": "live_lab.png",
        "tilt": "1.6deg",
        "accent": "#38bdf8",
        "accent2": "#22d3ee",
        "bg_grad": "radial-gradient(circle at 50% 16%, #1e3a8a 0%, #0b162a 55%, #040812 100%)",
        "badges": ["⏱ 12H OFFLINE VAULT", "⏩ 3X SPEED LAB", "🤖 AUTO-UPGRADE BOTS"],
        "extra_html": """
          <img class="pop-sprite" style="left:28px;top:540px;width:190px;transform:rotate(-14deg);" src="/public/assets/icons/stat_15.png" />
          <div class="callout-tag" style="right:36px;bottom:210px;transform:rotate(-3deg);background:linear-gradient(90deg,#0369a1,#0284c7);border-color:#bae6fd;">🚀 WAVE-SKIP DEPLOYMENT</div>
        """,
    },
    {
        "file": "08_biomes_dark_mode.png",
        "kicker": "☀ LIGHT & 🌙 DARK MODE",
        "headline": 'CONQUER <span class="hi">5 BIOMES</span>',
        "subline": "Up to 24x Coins • Crisp Obsidian Dark Theme",
        "capture": "live_dark_dusk.png",
        "tilt": "-1.8deg",
        "accent": "#f97316",
        "accent2": "#fbbf24",
        "bg_grad": "radial-gradient(circle at 50% 16%, #7c2d12 0%, #0c1322 54%, #04070e 100%)",
        "badges": ["🏜 5 TIERED BIOMES", "🌙 DARK & LIGHT UI", "⭐ BY F7 DEVELOPER"],
        "extra_html": """
          <div class="callout-tag" style="left:36px;top:505px;transform:rotate(-4deg);">⚡ TAP CORE OVERCHARGE!</div>
          <img class="pop-sprite" style="right:36px;bottom:195px;width:170px;border-radius:36px;border:4px solid #38bdf8;" src="/store_assets/playstore_app_icon_512.png" />
        """,
    },
]


def mirror_assets_to_remotion():
    for fn in os.listdir(os.path.join(ROOT, "public", "assets", "sprites")):
        if fn.endswith(".png"):
            shutil.copyfile(os.path.join(ROOT, "public", "assets", "sprites", fn), os.path.join(REMOTION_PUB, "sprites", fn))
    for fn in os.listdir(os.path.join(ROOT, "public", "assets", "icons")):
        if fn.endswith(".png"):
            shutil.copyfile(os.path.join(ROOT, "public", "assets", "icons", fn), os.path.join(REMOTION_PUB, "icons", fn))
    for fn in ("app_icon.png", "f7_mark.svg", "game_splash_logo.png"):
        src = os.path.join(ROOT, "public", "assets", "brand", fn)
        if os.path.exists(src):
            shutil.copyfile(src, os.path.join(REMOTION_PUB, "brand", fn))
    shutil.copyfile(os.path.join(STORE_DIR, "playstore_app_icon_512.png"), os.path.join(REMOTION_PUB, "brand", "playstore_app_icon_512.png"))
    print("Mirrored all sprites, icons, brand marks, and live captures to remotion-trailer/public/assets/")


def main():
    prepare_icon_and_banner_source()

    # 1. Capture live 2x-DPI screens from built dist/
    dist_srv, dist_port = start_static_server(DIST_DIR)
    try:
        capture_live_game_scenes(dist_port)
    finally:
        dist_srv.shutdown()

    # 2. Compose 1024x500 Feature Banner & 8 bespoke 1080x1920 Play Store showcase screenshots
    root_srv, root_port = start_static_server(ROOT)
    try:
        render_html_to_png(
            build_feature_banner_html(),
            1024,
            500,
            os.path.join(STORE_DIR, "playstore_feature_banner_1024x500.png"),
            root_port,
        )
        for spec in SHOWCASE_SPECS:
            render_html_to_png(
                build_showcase_card_html(spec),
                1080,
                1920,
                os.path.join(SHOTS_DIR, spec["file"]),
                root_port,
            )
    finally:
        root_srv.shutdown()

    mirror_assets_to_remotion()
    print("ALL PLAY STORE MARKETING ASSETS (ICON, BANNER, 8 SHOWCASE SCREENSHOTS) COMPLETE!")


if __name__ == "__main__":
    main()
