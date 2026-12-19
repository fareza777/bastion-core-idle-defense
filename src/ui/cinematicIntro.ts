import { SpriteAtlas } from '../engine/assets';
import { Ease, clamp01, lerp } from '../engine/tween';
import { audioEngine } from '../services/audio';

interface IntroSceneMeta {
  id: string;
  tag: string;
  text: string;
  startSec: number;
  endSec: number;
}

interface IntroVoMeta {
  totalDurationSec: number;
  scenes: IntroSceneMeta[];
}

const DEFAULT_META: IntroVoMeta = {
  totalDurationSec: 17.5,
  scenes: [
    {
      id: 'scene1',
      tag: 'SECTOR 07 // PERIMETER ALERT',
      text: 'Command alert. Rogue mechanized divisions have breached the outer ridge. Sector Seven is under siege.',
      startSec: 0.25,
      endSec: 6.2,
    },
    {
      id: 'scene2',
      tag: 'BASTION CORE // SYSTEMS ONLINE',
      text: 'Activating Bastion Core. Automated twin cannons online. Energy shield dome stabilized. Defense drones standing by.',
      startSec: 6.2,
      endSec: 12.2,
    },
    {
      id: 'scene3',
      tag: 'DEFENSE PROTOCOL // HOLD THE LINE',
      text: 'Colossal dreadnoughts strike every ten waves. Upgrade your arsenal, evolve your fortress, and hold the line, Commander.',
      startSec: 12.2,
      endSec: 17.5,
    },
  ],
};

/**
 * Plays a full-animation 3-scene 60 FPS Canvas Cinematic Briefing synced with
 * real studio-grade English Commander Voice-Over (intro_vo.mp3) and clean mechanical SFX.
 */
export async function playCinematicIntro(atlas: SpriteAtlas, muted: boolean, volume: number): Promise<void> {
  let meta = DEFAULT_META;
  try {
    const res = await fetch('./assets/audio/intro_vo_meta.json');
    if (res.ok) {
      meta = (await res.json()) as IntroVoMeta;
    }
  } catch {
    // Use default timing
  }

  return new Promise<void>((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'cinematic-overlay';
    overlay.innerHTML = `
      <canvas id="cinematic-canvas"></canvas>
      <div class="cinematic-top-bar">
        <div class="cinematic-tag" id="cin-tag">TRANSMISSION INCOMING...</div>
        <div class="cinematic-controls">
          <button class="cinematic-audio-btn" id="cin-vo-btn" style="display:none;">🔊 Tap for Voice-Over</button>
          <button class="cinematic-skip-btn" id="cin-skip-btn">SKIP INTRO ⏭</button>
        </div>
      </div>
      <div class="cinematic-bottom">
        <div class="cinematic-subtitle-box">
          <div class="cinematic-speaker">COMMANDER // TACTICAL UPLINK</div>
          <p class="cinematic-subtitle" id="cin-sub"></p>
        </div>
        <div class="cinematic-progress-track">
          <div class="cinematic-progress-fill" id="cin-prog"></div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const canvas = overlay.querySelector('#cinematic-canvas') as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    const elTag = overlay.querySelector('#cin-tag') as HTMLElement;
    const elSub = overlay.querySelector('#cin-sub') as HTMLElement;
    const elProg = overlay.querySelector('#cin-prog') as HTMLElement;
    const btnSkip = overlay.querySelector('#cin-skip-btn') as HTMLButtonElement;
    const btnVo = overlay.querySelector('#cin-vo-btn') as HTMLButtonElement;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = overlay.getBoundingClientRect();
      width = Math.max(320, rect.width);
      height = Math.max(480, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    };
    resize();
    window.addEventListener('resize', resize);

    // Setup real English Voice-Over Audio element
    const vo = new Audio('./assets/audio/intro_vo.mp3');
    vo.preload = 'auto';
    vo.volume = muted ? 0 : Math.min(1, Math.max(0.2, volume * 1.15));

    let voPlaying = false;
    const tryPlayVo = (syncSec = 0) => {
      audioEngine.unlock();
      if (muted) return;
      if (syncSec > 0.2 && Number.isFinite(vo.duration) && syncSec < vo.duration - 0.5) {
        try {
          vo.currentTime = syncSec;
        } catch {
          // ignore
        }
      }
      vo.play()
        .then(() => {
          voPlaying = true;
          btnVo.style.display = 'none';
        })
        .catch(() => {
          btnVo.style.display = 'inline-flex';
        });
    };

    tryPlayVo(0);

    let elapsed = 0;
    let finished = false;
    let rafId = 0;
    let lastTs = performance.now();
    let sfxFlags = { s1: false, s2: false, s2Shield: false, s3Alarm: false, s3Laser: false };

    const cleanupAndResolve = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      try {
        vo.pause();
        vo.src = '';
      } catch {
        // ignore
      }
      overlay.classList.add('fade-out');
      setTimeout(() => {
        overlay.remove();
        resolve();
      }, 360);
    };

    btnSkip.addEventListener('click', (e) => {
      e.stopPropagation();
      audioEngine.unlock();
      audioEngine.playUiClick(true);
      cleanupAndResolve();
    });

    btnVo.addEventListener('click', (e) => {
      e.stopPropagation();
      tryPlayVo(elapsed);
    });

    overlay.addEventListener('pointerdown', () => {
      if (!voPlaying && !muted) {
        tryPlayVo(elapsed);
      }
    });

    vo.addEventListener('ended', () => {
      setTimeout(cleanupAndResolve, 300);
    });

    const s1End = meta.scenes[0]?.endSec ?? 6.0;
    const s2End = meta.scenes[1]?.endSec ?? 12.0;
    const totalDur = Math.max(meta.totalDurationSec, s2End + 4.5);

    const drawFrame = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      if (voPlaying && !vo.paused && Number.isFinite(vo.currentTime) && vo.currentTime > 0) {
        elapsed = vo.currentTime;
      } else {
        elapsed += dt;
      }

      if (elapsed >= totalDur + 0.35) {
        cleanupAndResolve();
        return;
      }

      // Sync subtitle & tag
      const activeScene =
        meta.scenes.find((s) => elapsed >= s.startSec - 0.25 && elapsed <= s.endSec) ||
        meta.scenes[meta.scenes.length - 1];
      if (activeScene) {
        if (elTag.textContent !== activeScene.tag) elTag.textContent = activeScene.tag;
        if (elSub.textContent !== activeScene.text) elSub.textContent = activeScene.text;
      }
      elProg.style.width = `${Math.min(100, (elapsed / totalDur) * 100)}%`;

      // Trigger synchronized mechanical SFX cues (no musical instruments)
      if (!sfxFlags.s1 && elapsed > 0.3) {
        sfxFlags.s1 = true;
        audioEngine.playIntroRadarPing();
      }
      if (!sfxFlags.s2 && elapsed >= s1End) {
        sfxFlags.s2 = true;
        audioEngine.playUpgradeClank();
      }
      if (!sfxFlags.s2Shield && elapsed >= s1End + 2.2) {
        sfxFlags.s2Shield = true;
        audioEngine.playShieldOnline();
      }
      if (!sfxFlags.s3Alarm && elapsed >= s2End) {
        sfxFlags.s3Alarm = true;
        audioEngine.playBossWarning();
      }
      if (!sfxFlags.s3Laser && elapsed >= s2End + 2.1) {
        sfxFlags.s3Laser = true;
        audioEngine.playLaser();
      }

      // Render 60 FPS animated tactical cinema
      ctx.save();
      ctx.scale(dpr, dpr);
      const cx = width * 0.5;
      const cy = height * 0.45;
      const scaleUnit = Math.min(width, height) / 400;

      // Backdrop base
      ctx.fillStyle = '#09111d';
      ctx.fillRect(0, 0, width, height);

      if (elapsed < s1End) {
        // ===== SCENE 1: PERIMETER BREACH & RADAR SWEEP =====
        const t = clamp01(elapsed / s1End);
        const zoom = lerp(1.06, 1.24, Ease.outCubic(t));

        if (atlas.bgDaylight) {
          const s = Math.max(width / atlas.bgDaylight.width, height / atlas.bgDaylight.height) * zoom;
          const dw = atlas.bgDaylight.width * s;
          const dh = atlas.bgDaylight.height * s;
          ctx.drawImage(atlas.bgDaylight, (width - dw) * 0.5, (height - dh) * 0.5, dw, dh);
        }
        // Tactical night-ops tint + vignette
        ctx.fillStyle = 'rgba(10, 18, 34, 0.42)';
        ctx.fillRect(0, 0, width, height);

        // Rotating tactical radar sweep
        const sweepAng = elapsed * 2.1;
        ctx.save();
        ctx.translate(cx, cy);
        const rad = 165 * scaleUnit;
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
        ctx.lineWidth = 1.5;
        for (const rMul of [0.45, 0.75, 1.0]) {
          ctx.beginPath();
          ctx.arc(0, 0, rad * rMul, 0, Math.PI * 2);
          ctx.stroke();
        }
        const grad = ctx.createRadialGradient(0, 0, 8, 0, 0, rad);
        grad.addColorStop(0, 'rgba(56, 189, 248, 0.04)');
        grad.addColorStop(1, 'rgba(56, 189, 248, 0.28)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, rad, sweepAng - 0.65, sweepAng);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Incoming hostile rogue squadrons with red target lock brackets
        const scoutSheet = atlas.enemies['scout_drone'];
        const crawlerSheet = atlas.enemies['armored_crawler'];
        for (let i = 0; i < 6; i++) {
          const ang = -Math.PI * 0.85 + i * 0.34;
          const dist = lerp(240, 115, Ease.outCubic(clamp01((t - i * 0.05) * 1.15))) * scaleUnit;
          const ex = cx + Math.cos(ang) * dist;
          const ey = cy + Math.sin(ang) * dist;
          const face = Math.atan2(cy - ey, cx - ex);
          const sheet = i % 2 === 0 ? scoutSheet : crawlerSheet;
          const sz = (i % 2 === 0 ? 44 : 52) * scaleUnit;

          if (sheet) {
            ctx.save();
            ctx.translate(ex, ey);
            ctx.rotate(face);
            const fIdx = Math.floor(elapsed * 9 + i) % 4;
            ctx.drawImage(sheet, fIdx * 128, 0, 128, 128, -sz * 0.5, -sz * 0.5, sz, sz);
            ctx.restore();
          }
          // Red tactical lock reticle
          ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
          ctx.lineWidth = 1.6;
          const b = 20 * scaleUnit;
          ctx.strokeRect(ex - b, ey - b, b * 2, b * 2);
        }
      } else if (elapsed < s2End) {
        // ===== SCENE 2: BASTION CORE ACTIVATION & EVOLUTION =====
        const local = elapsed - s1End;
        const dur = s2End - s1End;
        const t = clamp01(local / dur);

        if (atlas.bgDaylight) {
          const s = Math.max(width / atlas.bgDaylight.width, height / atlas.bgDaylight.height) * lerp(1.38, 1.15, Ease.outCubic(t));
          const dw = atlas.bgDaylight.width * s;
          const dh = atlas.bgDaylight.height * s;
          ctx.drawImage(atlas.bgDaylight, (width - dw) * 0.5, (height - dh) * 0.5, dw, dh);
        }
        ctx.fillStyle = 'rgba(8, 16, 30, 0.36)';
        ctx.fillRect(0, 0, width, height);

        // Evolving Bastion Core Tier 1 -> 2 -> 3 with elastic pop!
        const tierIdx = t < 0.33 ? 0 : t < 0.66 ? 1 : 2;
        const subT = (t * 3) % 1;
        const pop = lerp(0.84, 1.0, Ease.outBack(clamp01(subT * 2.4)));
        const baseSz = 128 * scaleUnit * pop;

        // Expanding activation energy ring on each tier evolution
        ctx.save();
        ctx.strokeStyle = `rgba(56, 189, 248, ${1 - subT})`;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(cx, cy, (45 + subT * 130) * scaleUnit, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        if (atlas.fortressTiers) {
          ctx.drawImage(atlas.fortressTiers, tierIdx * 256, 0, 256, 256, cx - baseSz * 0.5, cy - baseSz * 0.5, baseSz, baseSz);
        }

        // Rotating Twin Autocannon locking on
        if (atlas.turrets) {
          const tSz = 96 * scaleUnit * pop;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(Math.sin(local * 2.4) * 0.75);
          ctx.drawImage(atlas.turrets, 0, 0, 192, 192, -tSz * 0.5, -tSz * 0.54, tSz, tSz);
          ctx.restore();
        }

        // Energy Shield Dome snapping online at t > 0.35
        if (t > 0.35) {
          const st = Ease.outExpo(clamp01((t - 0.35) / 0.25));
          const shR = 88 * scaleUnit * st;
          ctx.save();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
          ctx.fillStyle = 'rgba(14, 165, 233, 0.16)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(cx, cy, shR, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // 3 Orbiting Defense Drones launching at t > 0.55
        if (t > 0.55 && atlas.turrets) {
          const dtLaunch = Ease.outBack(clamp01((t - 0.55) / 0.25));
          const orbitR = 114 * scaleUnit * dtLaunch;
          const dSz = 42 * scaleUnit;
          for (let i = 0; i < 3; i++) {
            const ang = local * 2.2 + (i * Math.PI * 2) / 3;
            const dx = cx + Math.cos(ang) * orbitR;
            const dy = cy + Math.sin(ang) * orbitR;
            ctx.save();
            ctx.translate(dx, dy);
            ctx.rotate(ang + Math.PI / 2);
            ctx.drawImage(atlas.turrets, 0, 192, 192, 192, -dSz * 0.5, -dSz * 0.5, dSz, dSz);
            ctx.restore();
          }
        }
      } else {
        // ===== SCENE 3: GOLIATH DREADNOUGHT & ORBITAL RAILGUN CLIMAX =====
        const local = elapsed - s2End;
        const dur = Math.max(3.5, totalDur - s2End);
        const t = clamp01(local / dur);

        // Subtle camera shake during laser blast
        if (local > 2.0) {
          const shake = Math.max(0, 7 * (1 - (local - 2.0) / 1.8));
          ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
        }

        if (atlas.bgDusk) {
          const s = Math.max(width / atlas.bgDusk.width, height / atlas.bgDusk.height) * 1.1;
          const dw = atlas.bgDusk.width * s;
          const dh = atlas.bgDusk.height * s;
          ctx.drawImage(atlas.bgDusk, (width - dw) * 0.5, (height - dh) * 0.5, dw, dh);
        }
        ctx.fillStyle = 'rgba(15, 10, 20, 0.35)';
        ctx.fillRect(0, 0, width, height);

        // Red warning strobe
        const pulse = 0.5 + 0.5 * Math.sin(local * 14);
        ctx.fillStyle = `rgba(220, 38, 38, ${0.14 * pulse})`;
        ctx.fillRect(0, 0, width, height);

        // Bastion Core Tier 3 anchored lower-center
        const fY = cy + 95 * scaleUnit;
        const fSz = 104 * scaleUnit;
        if (atlas.fortressTiers) {
          ctx.drawImage(atlas.fortressTiers, 512, 0, 256, 256, cx - fSz * 0.5, fY - fSz * 0.5, fSz, fSz);
        }
        if (atlas.turrets) {
          const tSz = 78 * scaleUnit;
          ctx.drawImage(atlas.turrets, 0, 0, 192, 192, cx - tSz * 0.5, fY - tSz * 0.54, tSz, tSz);
        }

        // Colossal Goliath Dreadnought descending from top!
        const bossY = lerp(-90, cy - 82 * scaleUnit, Ease.outCubic(clamp01(t * 1.45)));
        const bossSz = 152 * scaleUnit;
        const goliath = atlas.enemies['boss_goliath'];
        if (goliath) {
          const frame = Math.floor(local * 4) % 2;
          ctx.drawImage(goliath, frame * 256, 0, 256, 256, cx - bossSz * 0.5, bossY - bossSz * 0.5, bossSz, bossSz);
        }

        // Orbital Railgun Laser striking the Dreadnought at local > 2.0s!
        if (local > 2.0) {
          const bt = clamp01((local - 2.0) / 1.5);
          const beamAlpha = Math.sin(bt * Math.PI);
          ctx.save();
          ctx.globalAlpha = beamAlpha;
          ctx.fillStyle = 'rgba(14, 165, 233, 0.45)';
          ctx.fillRect(cx - 22 * scaleUnit, bossY, 44 * scaleUnit, fY - bossY);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
          ctx.fillRect(cx - 10 * scaleUnit, bossY, 20 * scaleUnit, fY - bossY);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(cx - 4 * scaleUnit, bossY, 8 * scaleUnit, fY - bossY);
          ctx.restore();

          // Impact explosion burst on boss
          if (atlas.vfx) {
            const ef = Math.min(3, Math.floor(bt * 8) % 4);
            const eSz = 110 * scaleUnit;
            ctx.drawImage(atlas.vfx, ef * 128, 0, 128, 128, cx - eSz * 0.5, bossY - eSz * 0.4, eSz, eSz);
          }
        }
      }

      // Subtle tactical cinema letterbox & scanlines
      ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
      for (let y = 0; y < height; y += 4) {
        ctx.fillRect(0, y, width, 1);
      }

      ctx.restore();
      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
  });
}
