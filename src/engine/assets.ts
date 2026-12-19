export interface SpriteAtlas {
  bgDaylight: HTMLImageElement | null;
  bgDusk: HTMLImageElement | null;
  fortressTiers: HTMLImageElement | null;
  turrets: HTMLImageElement | null;
  vfx: HTMLImageElement | null;
  enemies: Record<string, HTMLImageElement | null>;
}

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function loadSpriteAtlas(): Promise<SpriteAtlas> {
  const base = './assets/sprites/';
  const [
    bgDaylight,
    bgDusk,
    fortressTiers,
    turrets,
    vfx,
    scout_drone,
    armored_crawler,
    fast_striker,
    shielded_tank,
    siege_artillery,
    boss_goliath,
    boss_valkyrie,
    boss_aegis,
  ] = await Promise.all([
    loadImg(`${base}arena_bg_daylight.png`),
    loadImg(`${base}arena_bg_dusk.png`),
    loadImg(`${base}fortress_tiers_sheet.png`),
    loadImg(`${base}turrets_sheet.png`),
    loadImg(`${base}vfx_sheet.png`),
    loadImg(`${base}enemy_scout_drone.png`),
    loadImg(`${base}enemy_armored_crawler.png`),
    loadImg(`${base}enemy_fast_striker.png`),
    loadImg(`${base}enemy_shielded_tank.png`),
    loadImg(`${base}enemy_siege_artillery.png`),
    loadImg(`${base}boss_goliath.png`),
    loadImg(`${base}boss_valkyrie.png`),
    loadImg(`${base}boss_aegis.png`),
  ]);

  return {
    bgDaylight,
    bgDusk,
    fortressTiers,
    turrets,
    vfx,
    enemies: {
      scout_drone,
      armored_crawler,
      fast_striker,
      shielded_tank,
      siege_artillery,
      boss_goliath,
      boss_valkyrie,
      boss_aegis,
    },
  };
}
