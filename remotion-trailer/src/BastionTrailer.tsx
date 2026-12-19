import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

interface TrailerProps {
  orientation: 'portrait' | 'landscape';
}

const FONT = "'Bahnschrift', 'Segoe UI', system-ui, sans-serif";

const KineticTitle: React.FC<{
  kicker: string;
  line1: string;
  highlight: string;
  accent?: string;
  accent2?: string;
  compact?: boolean;
}> = ({ kicker, line1, highlight, accent = '#38bdf8', accent2 = '#fbbf24', compact = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const kickPop = spring({ frame, fps, config: { damping: 14, stiffness: 220 } });
  const titlePop = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 12, stiffness: 190 } });

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: compact ? 'flex-start' : 'center',
        textAlign: compact ? 'left' : 'center',
        gap: compact ? 14 : 18,
        zIndex: 20,
      }}
    >
      <div
        style={{
          padding: compact ? '9px 22px' : '11px 28px',
          borderRadius: 999,
          background: 'rgba(8, 18, 34, 0.90)',
          border: `3px solid ${accent}`,
          color: '#e0f2fe',
          fontSize: compact ? 24 : 28,
          fontWeight: 900,
          letterSpacing: '0.12em',
          textTransform: 'uppercase',
          transform: `scale(${interpolate(kickPop, [0, 1], [0.7, 1])})`,
          opacity: kickPop,
          boxShadow: `0 8px 26px rgba(0,0,0,0.55), 0 0 22px ${accent}55`,
        }}
      >
        {kicker}
      </div>

      <div
        style={{
          fontSize: compact ? 84 : 98,
          lineHeight: 0.94,
          fontWeight: 900,
          textTransform: 'uppercase',
          letterSpacing: '0.015em',
          color: '#ffffff',
          textShadow: '0 8px 0 #081529, 0 18px 40px rgba(0,0,0,0.82)',
          transform: `translateY(${interpolate(titlePop, [0, 1], [48, 0])}px) scale(${interpolate(titlePop, [0, 1], [0.88, 1])})`,
          opacity: titlePop,
        }}
      >
        <div>{line1}</div>
        <div
          style={{
            color: accent2,
            textShadow: `0 8px 0 #451a03, 0 0 32px ${accent2}77, 0 18px 40px rgba(0,0,0,0.88)`,
          }}
        >
          {highlight}
        </div>
      </div>
    </div>
  );
};

const PhoneMockup: React.FC<{
  src: string;
  width: number;
  height: number;
  tiltDeg?: number;
  accent?: string;
  enterDelay?: number;
}> = ({ src, width, height, tiltDeg = 0, accent = '#38bdf8', enterDelay = 0 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: Math.max(0, frame - enterDelay), fps, config: { damping: 14, stiffness: 150 } });
  const floatY = Math.sin(frame * 0.08) * 8;

  return (
    <div
      style={{
        width,
        height,
        padding: 14,
        borderRadius: 46,
        background: `linear-gradient(145deg, #64748b 0%, #1e293b 38%, #0f172a 72%, ${accent} 100%)`,
        boxShadow: `0 36px 85px rgba(0,0,0,0.82), 0 0 55px ${accent}45`,
        transform: `translateY(${interpolate(pop, [0, 1], [120, 0]) + floatY}px) rotate(${tiltDeg}deg) scale(${interpolate(pop, [0, 1], [0.85, 1])})`,
        opacity: pop,
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
      <div style={{ width: '100%', height: '100%', borderRadius: 34, overflow: 'hidden', background: '#091220' }}>
        <Img src={staticFile(src)} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top center' }} />
      </div>
    </div>
  );
};

const FlashCut: React.FC = () => {
  const frame = useCurrentFrame();
  const op = interpolate(frame, [0, 7], [0.78, 0], { extrapolateRight: 'clamp' });
  if (op <= 0.01) return null;
  return <AbsoluteFill style={{ background: '#ffffff', opacity: op, pointerEvents: 'none', zIndex: 99 }} />;
};

const TacticalGridBg: React.FC<{ bg: string; glowColor: string }> = ({ bg, glowColor }) => {
  const frame = useCurrentFrame();
  const shift = (frame * 1.4) % 64;
  return (
    <AbsoluteFill style={{ background: bg }}>
      <AbsoluteFill
        style={{
          backgroundImage:
            'linear-gradient(rgba(56,189,248,0.09) 2px, transparent 2px), linear-gradient(90deg, rgba(56,189,248,0.09) 2px, transparent 2px)',
          backgroundSize: '64px 64px',
          backgroundPosition: `${shift}px ${shift}px`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: '-14%',
          left: '50%',
          transform: 'translateX(-50%)',
          width: '120%',
          height: '58%',
          borderRadius: '50%',
          background: `radial-gradient(circle, ${glowColor}44 0%, transparent 70%)`,
          filter: 'blur(26px)',
        }}
      />
    </AbsoluteFill>
  );
};

// ==================== SCENE 1: INSTANT VISUAL HOOK (0 - 145f) ====================
const Scene1Hook: React.FC<{ isLand: boolean }> = ({ isLand }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const zoom = interpolate(frame, [0, 145], [1.05, 1.22]);
  const shakeX = frame < 14 ? Math.sin(frame * 3.8) * (14 - frame) * 1.2 : 0;
  const critPop = spring({ frame: Math.max(0, frame - 36), fps, config: { damping: 11, stiffness: 240 } });
  const badgePop = spring({ frame: Math.max(0, frame - 64), fps, config: { damping: 12, stiffness: 210 } });

  return (
    <AbsoluteFill style={{ transform: `translateX(${shakeX}px)` }}>
      <AbsoluteFill style={{ overflow: 'hidden' }}>
        <Img
          src={staticFile('assets/brand/feature_banner_art.png')}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            transform: `scale(${zoom})`,
            filter: 'brightness(0.55) contrast(1.12) saturate(1.15)',
          }}
        />
      </AbsoluteFill>
      <AbsoluteFill
        style={{
          background: isLand
            ? 'linear-gradient(95deg, rgba(5,12,26,0.92) 0%, rgba(5,12,26,0.58) 54%, rgba(5,12,26,0.28) 100%)'
            : 'linear-gradient(180deg, rgba(5,12,26,0.92) 0%, rgba(5,12,26,0.45) 45%, rgba(5,12,26,0.92) 100%)',
        }}
      />
      <div
        style={{
          position: 'relative',
          zIndex: 5,
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: isLand ? 'row' : 'column',
          alignItems: 'center',
          justifyContent: isLand ? 'space-between' : 'center',
          padding: isLand ? '56px 96px' : '90px 56px',
          gap: isLand ? 48 : 42,
        }}
      >
        <div style={{ flex: isLand ? 1 : undefined, display: 'flex', flexDirection: 'column', gap: 26, alignItems: isLand ? 'flex-start' : 'center' }}>
          <KineticTitle
            kicker="⚡ IDLE FORTRESS DEFENSE"
            line1="ONE FORTRESS."
            highlight="ENDLESS WAVES."
            compact={isLand}
          />
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', justifyContent: isLand ? 'flex-start' : 'center' }}>
            <div
              style={{
                padding: '14px 26px',
                borderRadius: 16,
                background: 'linear-gradient(90deg, #b45309, #f59e0b)',
                border: '3px solid #fef08a',
                fontSize: 30,
                fontWeight: 900,
                color: '#fff',
                transform: `scale(${critPop}) rotate(-3deg)`,
                boxShadow: '0 12px 30px rgba(245,158,11,0.5)',
              }}
            >
              💥 4.8K CRIT BURST!
            </div>
            <div
              style={{
                padding: '14px 26px',
                borderRadius: 16,
                background: 'rgba(11, 22, 40, 0.92)',
                border: '3px solid #38bdf8',
                fontSize: 30,
                fontWeight: 900,
                color: '#bae6fd',
                transform: `scale(${badgePop}) rotate(2deg)`,
              }}
            >
              🔥 60 FPS ACTION
            </div>
          </div>
        </div>
        <PhoneMockup
          src="assets/captures/live_action.png"
          width={isLand ? 460 : 620}
          height={isLand ? 900 : 1140}
          tiltDeg={isLand ? 2.5 : -2}
          enterDelay={8}
        />
      </div>
      <FlashCut />
    </AbsoluteFill>
  );
};

// ==================== SCENE 2: EVOLVE & UPGRADE (145 - 303f) ====================
const Scene2Evolve: React.FC<{ isLand: boolean }> = ({ isLand }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const tierStep = frame < 50 ? 0 : frame < 100 ? 1 : 2;
  const subF = frame % 50;
  const tierPop = spring({ frame: subF, fps, config: { damping: 11, stiffness: 210 } });
  const turretRot = Math.sin(frame * 0.14) * 28;
  const droneOrbit = frame * 0.09;

  return (
    <AbsoluteFill>
      <TacticalGridBg bg="radial-gradient(circle at 50% 25%, #075985 0%, #0b162a 55%, #050a14 100%)" glowColor="#38bdf8" />
      <div
        style={{
          position: 'relative',
          zIndex: 5,
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: isLand ? 'row' : 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: isLand ? '48px 88px' : '84px 48px',
          gap: isLand ? 60 : 40,
        }}
      >
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: isLand ? 'flex-start' : 'center', gap: 28 }}>
          <KineticTitle
            kicker="🔧 MODULAR CITADEL EVOLUTION"
            line1="UPGRADE &"
            highlight="EVOLVE TIER 1→3"
            accent="#38bdf8"
            accent2="#fbbf24"
            compact={isLand}
          />

          {/* Live animated evolving Bastion Core Showcase */}
          <div
            style={{
              position: 'relative',
              width: isLand ? 520 : 620,
              height: isLand ? 440 : 520,
              borderRadius: 34,
              background: 'rgba(6, 14, 28, 0.86)',
              border: '3px solid rgba(56,189,248,0.65)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              boxShadow: '0 24px 60px rgba(0,0,0,0.65)',
            }}
          >
            {/* Expanding evolution pulse ring */}
            <div
              style={{
                position: 'absolute',
                width: 140 + subF * 8,
                height: 140 + subF * 8,
                borderRadius: '50%',
                border: '5px solid #38bdf8',
                opacity: Math.max(0, 1 - subF / 42),
              }}
            />
            {/* Shield Dome */}
            <div
              style={{
                position: 'absolute',
                width: 340,
                height: 340,
                borderRadius: '50%',
                border: '4px solid rgba(56,189,248,0.8)',
                background: 'rgba(14,165,233,0.12)',
              }}
            />
            {/* Fortress Chassis Sprite Crop (3x1 768x256) */}
            <div
              style={{
                width: 280,
                height: 280,
                backgroundImage: `url(${staticFile('assets/sprites/fortress_tiers_sheet.png')})`,
                backgroundSize: '840px 280px',
                backgroundPosition: `${-tierStep * 280}px 0px`,
                transform: `scale(${interpolate(tierPop, [0, 1], [0.76, 1.06])})`,
                filter: 'drop-shadow(0 16px 28px rgba(0,0,0,0.75))',
              }}
            />
            {/* Rotating Twin Autocannon */}
            <div
              style={{
                position: 'absolute',
                width: 210,
                height: 210,
                backgroundImage: `url(${staticFile('assets/sprites/turrets_sheet.png')})`,
                backgroundSize: '630px 420px',
                backgroundPosition: '0px 0px',
                transform: `rotate(${turretRot}deg)`,
              }}
            />
            {/* 3 Orbiting Defense Drones */}
            {[0, 1, 2].map((i) => {
              const ang = droneOrbit + (i * Math.PI * 2) / 3;
              const rx = Math.cos(ang) * 195;
              const ry = Math.sin(ang) * 195;
              return (
                <div
                  key={i}
                  style={{
                    position: 'absolute',
                    width: 84,
                    height: 84,
                    backgroundImage: `url(${staticFile('assets/sprites/turrets_sheet.png')})`,
                    backgroundSize: '252px 168px',
                    backgroundPosition: '0px -84px',
                    transform: `translate(${rx}px, ${ry}px) rotate(${(ang * 180) / Math.PI + 90}deg)`,
                  }}
                />
              );
            })}
            <div
              style={{
                position: 'absolute',
                bottom: 18,
                padding: '8px 24px',
                borderRadius: 999,
                background: 'linear-gradient(90deg, #b45309, #f59e0b)',
                color: '#fff',
                fontSize: 26,
                fontWeight: 900,
                letterSpacing: '0.08em',
              }}
            >
              {tierStep === 0 ? 'TIER 1 OUTPOST BUNKER' : tierStep === 1 ? 'TIER 2 REINFORCED FORTRESS' : 'TIER 3 CITADEL • 2X SPIKE!'}
            </div>
          </div>
        </div>

        <PhoneMockup
          src="assets/captures/live_workshop.png"
          width={isLand ? 440 : 540}
          height={isLand ? 870 : 760}
          tiltDeg={isLand ? -2.2 : 2}
          accent="#fbbf24"
          enterDelay={6}
        />
      </div>
      <FlashCut />
    </AbsoluteFill>
  );
};

// ==================== SCENE 3: MEGA BOSS SHOWDOWN (303 - 470f) ====================
const Scene3Boss: React.FC<{ isLand: boolean }> = ({ isLand }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const strobe = 0.5 + 0.5 * Math.sin(frame * 0.48);
  const bossSlide = spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 14, stiffness: 120 } });
  const laserActive = frame >= 46 && frame <= 115;
  const laserWidth = laserActive ? interpolate(frame, [46, 56, 102, 115], [0, 38, 38, 0]) : 0;
  const boomActive = frame >= 86;
  const boomFrame = Math.min(3, Math.floor(((frame - 86) / 6) % 4));
  const shake = frame >= 86 && frame < 112 ? Math.sin(frame * 4.5) * 14 : 0;

  return (
    <AbsoluteFill style={{ transform: `translate(${shake}px, ${shake * 0.5}px)` }}>
      <TacticalGridBg bg="radial-gradient(circle at 50% 20%, #7f1d1d 0%, #1c0f1f 54%, #07060d 100%)" glowColor="#ef4444" />
      <AbsoluteFill style={{ background: `rgba(220, 38, 38, ${0.14 * strobe})` }} />

      {/* Diagonal Orbital Railgun Laser Beam slicing across the scene! */}
      {laserWidth > 1 && (
        <div
          style={{
            position: 'absolute',
            left: '-10%',
            top: '46%',
            width: '130%',
            height: laserWidth * 2.4,
            background: 'linear-gradient(180deg, rgba(14,165,233,0) 0%, rgba(56,189,248,0.85) 35%, #ffffff 50%, rgba(56,189,248,0.85) 65%, rgba(14,165,233,0) 100%)',
            transform: `rotate(${isLand ? -14 : -24}deg)`,
            zIndex: 14,
            filter: 'drop-shadow(0 0 28px #38bdf8)',
          }}
        />
      )}

      <div
        style={{
          position: 'relative',
          zIndex: 10,
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: isLand ? 'row' : 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: isLand ? '48px 88px' : '82px 48px',
          gap: isLand ? 52 : 34,
        }}
      >
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: isLand ? 'flex-start' : 'center', gap: 26 }}>
          <KineticTitle
            kicker="⚠ MEGA BOSS EVERY 10 WAVES"
            line1="CRUSH COLOSSAL"
            highlight="DREADNOUGHTS"
            accent="#ef4444"
            accent2="#f97316"
            compact={isLand}
          />

          {/* Boss Trio Parade */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 22, transform: `scale(${bossSlide})`, position: 'relative' }}>
            {['boss_valkyrie.png', 'boss_goliath.png', 'boss_aegis.png'].map((file, idx) => {
              const sz = idx === 1 ? 240 : 178;
              return (
                <div
                  key={file}
                  style={{
                    width: sz,
                    height: sz,
                    backgroundImage: `url(${staticFile(`assets/sprites/${file}`)})`,
                    backgroundSize: `${sz * 2}px ${sz}px`,
                    backgroundPosition: `${Math.floor(frame / 10) % 2 === 0 ? 0 : -sz}px 0`,
                    filter: 'drop-shadow(0 18px 28px rgba(0,0,0,0.85))',
                  }}
                />
              );
            })}
            {boomActive && (
              <div
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  width: 280,
                  height: 280,
                  transform: 'translate(-50%, -50%)',
                  backgroundImage: `url(${staticFile('assets/sprites/vfx_sheet.png')})`,
                  backgroundSize: '1120px 560px',
                  backgroundPosition: `${-boomFrame * 280}px 0px`,
                }}
              />
            )}
          </div>
        </div>

        <PhoneMockup
          src="assets/captures/live_boss.png"
          width={isLand ? 460 : 600}
          height={isLand ? 900 : 1020}
          tiltDeg={isLand ? 2 : -1.5}
          accent="#ef4444"
          enterDelay={6}
        />
      </div>
      <FlashCut />
    </AbsoluteFill>
  );
};

// ==================== SCENE 4: TACTICAL DEPTH & ZERO GACHA (470 - 615f) ====================
const Scene4Tactics: React.FC<{ isLand: boolean }> = ({ isLand }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const chips = [
    { label: '⚡ 1-OF-3 TACTICAL PERKS', col: '#10b981' },
    { label: '🎯 TARGET BOSS / FAST / STRONG', col: '#38bdf8' },
    { label: '🔥 TAP CORE OVERCHARGE', col: '#f59e0b' },
    { label: '🛡 ZERO PAY-TO-WIN GACHA', col: '#34d399' },
  ];

  return (
    <AbsoluteFill>
      <TacticalGridBg bg="radial-gradient(circle at 50% 20%, #065f46 0%, #0a1b2d 55%, #040a14 100%)" glowColor="#10b981" />
      <div
        style={{
          position: 'relative',
          zIndex: 6,
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: isLand ? 'row' : 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: isLand ? '48px 88px' : '82px 48px',
          gap: isLand ? 56 : 36,
        }}
      >
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: isLand ? 'flex-start' : 'center', gap: 22 }}>
          <KineticTitle
            kicker="🧠 REAL STRATEGY • PURE SKILL"
            line1="CHOOSE YOUR"
            highlight="TACTICAL BUILD"
            accent="#10b981"
            accent2="#34d399"
            compact={isLand}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, width: isLand ? '100%' : '88%' }}>
            {chips.map((c, i) => {
              const p = spring({ frame: Math.max(0, frame - 12 - i * 8), fps, config: { damping: 14, stiffness: 200 } });
              return (
                <div
                  key={c.label}
                  style={{
                    padding: '15px 24px',
                    borderRadius: 16,
                    background: 'rgba(8, 17, 32, 0.92)',
                    border: `3px solid ${c.col}`,
                    fontSize: isLand ? 28 : 30,
                    fontWeight: 900,
                    color: '#ffffff',
                    transform: `translateX(${interpolate(p, [0, 1], [-60, 0])}px)`,
                    opacity: p,
                  }}
                >
                  {c.label}
                </div>
              );
            })}
          </div>
        </div>
        <PhoneMockup
          src="assets/captures/live_perks.png"
          width={isLand ? 460 : 590}
          height={isLand ? 900 : 940}
          tiltDeg={isLand ? -2 : 1.8}
          accent="#10b981"
          enterDelay={5}
        />
      </div>
      <FlashCut />
    </AbsoluteFill>
  );
};

// ==================== SCENE 5: 24/7 OFFLINE LAB & LIGHT/DARK BIOMES (615 - 760f) ====================
const Scene5Offline: React.FC<{ isLand: boolean }> = ({ isLand }) => {
  return (
    <AbsoluteFill>
      <TacticalGridBg bg="radial-gradient(circle at 50% 20%, #1e3a8a 0%, #0d1629 55%, #050912 100%)" glowColor="#38bdf8" />
      <div
        style={{
          position: 'relative',
          zIndex: 6,
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: isLand ? '36px 72px' : '78px 42px',
          gap: isLand ? 28 : 42,
        }}
      >
        <KineticTitle
          kicker="🔬 24/7 OFFLINE LAB  •  ☀ LIGHT & 🌙 DARK"
          line1="PROGRESS OFFLINE."
          highlight="CONQUER 5 BIOMES."
          accent="#38bdf8"
          accent2="#fbbf24"
        />
        <div
          style={{
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: isLand ? 46 : 26,
          }}
        >
          <PhoneMockup
            src="assets/captures/live_lab.png"
            width={isLand ? 420 : 475}
            height={isLand ? 660 : 940}
            tiltDeg={-3}
            accent="#38bdf8"
            enterDelay={4}
          />
          <PhoneMockup
            src="assets/captures/live_dark_dusk.png"
            width={isLand ? 420 : 475}
            height={isLand ? 660 : 940}
            tiltDeg={3}
            accent="#f97316"
            enterDelay={12}
          />
        </div>
      </div>
      <FlashCut />
    </AbsoluteFill>
  );
};

// ==================== SCENE 6: HERO CTA + F7 DEVELOPER END-CARD (760 - 900f) ====================
const Scene6Cta: React.FC<{ isLand: boolean }> = ({ isLand }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const iconPop = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 11, stiffness: 180 } });
  const titlePop = spring({ frame: Math.max(0, frame - 14), fps, config: { damping: 13, stiffness: 170 } });
  const ctaPop = spring({ frame: Math.max(0, frame - 28), fps, config: { damping: 11, stiffness: 200 } });
  const ctaPulse = 1 + Math.sin(frame * 0.22) * 0.035;

  return (
    <AbsoluteFill>
      <TacticalGridBg bg="radial-gradient(circle at 50% 35%, #0c4a6e 0%, #091324 58%, #04070e 100%)" glowColor="#fbbf24" />
      {/* Shockwave ring on slam */}
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: isLand ? '42%' : '36%',
          width: 240 + frame * 18,
          height: 240 + frame * 18,
          transform: 'translate(-50%, -50%)',
          borderRadius: '50%',
          border: '6px solid #fbbf24',
          opacity: Math.max(0, 1 - frame / 35),
        }}
      />

      <div
        style={{
          position: 'relative',
          zIndex: 8,
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: isLand ? 26 : 36,
          padding: 48,
          textAlign: 'center',
        }}
      >
        <Img
          src={staticFile('assets/brand/playstore_app_icon_512.png')}
          style={{
            width: isLand ? 240 : 320,
            height: isLand ? 240 : 320,
            borderRadius: isLand ? 54 : 72,
            border: '6px solid #38bdf8',
            boxShadow: '0 24px 70px rgba(0,0,0,0.8), 0 0 60px rgba(56,189,248,0.55)',
            transform: `scale(${iconPop})`,
          }}
        />

        <div style={{ transform: `scale(${titlePop})`, opacity: titlePop }}>
          <div
            style={{
              fontSize: isLand ? 96 : 106,
              lineHeight: 0.94,
              fontWeight: 900,
              letterSpacing: '0.02em',
              color: '#ffffff',
              textShadow: '0 8px 0 #081529, 0 18px 40px rgba(0,0,0,0.85)',
            }}
          >
            BASTION{' '}
            <span
              style={{
                color: '#fcd34d',
                textShadow: '0 8px 0 #78350f, 0 0 32px rgba(251,191,36,0.6), 0 18px 40px rgba(0,0,0,0.9)',
              }}
            >
              CORE
            </span>
          </div>
          <div
            style={{
              marginTop: 10,
              fontSize: isLand ? 38 : 44,
              fontWeight: 900,
              letterSpacing: '0.18em',
              color: '#bae6fd',
            }}
          >
            IDLE DEFENSE
          </div>
        </div>

        <div
          style={{
            padding: isLand ? '22px 54px' : '26px 56px',
            borderRadius: 24,
            background: 'linear-gradient(90deg, #059669 0%, #10b981 50%, #059669 100%)',
            border: '4px solid #a7f3d0',
            color: '#ffffff',
            fontSize: isLand ? 38 : 42,
            fontWeight: 900,
            letterSpacing: '0.06em',
            boxShadow: '0 18px 46px rgba(16,185,129,0.55)',
            transform: `scale(${ctaPop * ctaPulse})`,
            opacity: ctaPop,
          }}
        >
          ▶ DOWNLOAD FREE ON GOOGLE PLAY
        </div>

        {/* Official F7 Developer Brand Strip */}
        <div
          style={{
            marginTop: 14,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 16,
            padding: '12px 28px',
            borderRadius: 16,
            background: 'rgba(7, 6, 12, 0.92)',
            border: '2px solid rgba(251, 191, 36, 0.65)',
          }}
        >
          <Img src={staticFile('assets/brand/f7_mark.svg')} style={{ width: 42, height: 42 }} />
          <span style={{ color: '#fde68a', fontSize: 24, fontWeight: 900, letterSpacing: '0.16em' }}>
            CRAFTED BY F7 DEVELOPER
          </span>
        </div>
      </div>
      <FlashCut />
    </AbsoluteFill>
  );
};

export const BastionTrailer: React.FC<TrailerProps> = ({ orientation }) => {
  const isLand = orientation === 'landscape';

  return (
    <AbsoluteFill style={{ fontFamily: FONT, background: '#050a14' }}>
      <Audio src={staticFile('audio/trailer_master.mp3')} />
      <Sequence from={0} durationInFrames={145}>
        <Scene1Hook isLand={isLand} />
      </Sequence>
      <Sequence from={145} durationInFrames={158}>
        <Scene2Evolve isLand={isLand} />
      </Sequence>
      <Sequence from={303} durationInFrames={167}>
        <Scene3Boss isLand={isLand} />
      </Sequence>
      <Sequence from={470} durationInFrames={145}>
        <Scene4Tactics isLand={isLand} />
      </Sequence>
      <Sequence from={615} durationInFrames={145}>
        <Scene5Offline isLand={isLand} />
      </Sequence>
      <Sequence from={760} durationInFrames={140}>
        <Scene6Cta isLand={isLand} />
      </Sequence>
    </AbsoluteFill>
  );
};
