/**
 * Pure-JavaScript procedural animation kinematics & pose calculator for
 * civilization units (land, naval, and air).
 *
 * ZERO DOM / Canvas dependencies — runs identically in Node/Bun unit tests
 * and browser Canvas2D renderers.
 *
 * All outputs are deterministic functions of `(unit, tick)`.
 */

const TWO_PI = Math.PI * 2;
const HALF_PI = Math.PI * 0.5;

/**
 * Clamp a numeric value to [min, max].
 * @param {number} v
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Normalize an angle in radians to (-PI, PI].
 * @param {number} a
 * @returns {number}
 */
function normalizeAngle(a) {
  let r = a % TWO_PI;
  if (r > Math.PI) r -= TWO_PI;
  if (r <= -Math.PI) r += TWO_PI;
  return r;
}

/**
 * Normalize 8-way direction integer into 0..7.
 * 0=E, 1=SE, 2=S, 3=SW, 4=W, 5=NW, 6=N, 7=NE.
 * @param {number} dir
 * @returns {number}
 */
function normalizeDir(dir) {
  if (!Number.isFinite(dir)) return 0;
  return ((Math.round(dir) % 8) + 8) % 8;
}

/**
 * Catalog of all supported animation states and unit kinematic profiles.
 * Useful for UI inspection, documentation, and automated tests.
 */
export const ANIMATION_CATALOG = Object.freeze({
  states: Object.freeze({
    idle: Object.freeze({
      cycleTicks: 48,
      description: 'Subtle breathing bob; hover/bank pulse for aerial/mech units; gentle swell for naval units.',
      channels: Object.freeze([
        'bobY',
        'hoverY',
        'thrusterGlow',
        'oarAngle',
        'wakePhase',
        'rollAngle',
        'sailBillow',
        'bankAngle',
        'afterburnerGlow',
      ]),
      events: Object.freeze([]),
    }),
    walk: Object.freeze({
      cycleTicks: 20,
      description: 'Sinusoidal stride, arm counter-swing, vertical bob, rowing/sailing wake, jet banking, and footstep dust.',
      channels: Object.freeze([
        'leftLeg',
        'rightLeg',
        'leftArm',
        'rightArm',
        'bobY',
        'wheelAngle',
        'treadPhase',
        'horseBobY',
        'horseStride',
        'hoverY',
        'thrusterGlow',
        'oarAngle',
        'wakePhase',
        'rollAngle',
        'sailBillow',
        'bankAngle',
        'afterburnerGlow',
      ]),
      events: Object.freeze(['dustPuff']),
    }),
    chop: Object.freeze({
      cycleTicks: 72,
      description: 'Overhead axe wind-up, sharp downward strike, torso lean, and chip emission.',
      channels: Object.freeze(['toolAngle', 'torsoLean', 'leftArm', 'rightArm', 'bobY']),
      events: Object.freeze(['hitFlash', 'emitChip']),
    }),
    mine: Object.freeze({
      cycleTicks: 76,
      description: 'Pickaxe overhead arc swing and spark emission on rock impact.',
      channels: Object.freeze(['toolAngle', 'torsoLean', 'leftArm', 'rightArm', 'bobY']),
      events: Object.freeze(['hitFlash', 'emitSpark']),
    }),
    forage: Object.freeze({
      cycleTicks: 80,
      description: 'Crouched harvesting rhythm with basket motion.',
      channels: Object.freeze(['crouch', 'basketSwing', 'toolAngle', 'leftArm', 'rightArm', 'bobY']),
      events: Object.freeze([]),
    }),
    build: Object.freeze({
      cycleTicks: 56,
      description: 'Rhythmic hammer strike with construction dust emission.',
      channels: Object.freeze(['toolAngle', 'torsoLean', 'rightArm', 'leftArm', 'bobY']),
      events: Object.freeze(['hitFlash', 'emitDust']),
    }),
    haul: Object.freeze({
      cycleTicks: 22,
      description: 'Bent-forward carrying posture with visible resource bundle offset.',
      channels: Object.freeze([
        'leftLeg',
        'rightLeg',
        'leftArm',
        'rightArm',
        'torsoLean',
        'bobY',
        'carryOffset',
      ]),
      events: Object.freeze(['dustPuff']),
    }),
    attack: Object.freeze({
      cycleTicks: 40,
      description: 'Weapon- and chassis-specific combat kinematics across land, naval, and air units.',
      channels: Object.freeze([
        'weaponAngle',
        'weaponThrust',
        'drawPull',
        'recoilOffset',
        'wheelAngle',
        'horseBobY',
        'horseStride',
        'treadPhase',
        'turretAngle',
        'turretAngle2',
        'hoverY',
        'thrusterGlow',
        'beamIntensity',
        'oarAngle',
        'wakePhase',
        'rollAngle',
        'sailBillow',
        'bankAngle',
        'afterburnerGlow',
      ]),
      events: Object.freeze(['hitFlash', 'emitMuzzle', 'emitSmoke', 'beamActive']),
    }),
    wait_transit: Object.freeze({
      cycleTicks: 60,
      description: 'Gentle weight-shift and periodic glancing down the road.',
      channels: Object.freeze(['bobY', 'torsoLean', 'headTilt', 'leftLeg', 'rightLeg']),
      events: Object.freeze([]),
    }),
    dead: Object.freeze({
      cycleTicks: 60,
      description: 'Collapse from 0 to PI/2 followed by alpha fade-out.',
      channels: Object.freeze(['collapseAngle', 'alpha']),
      events: Object.freeze([]),
    }),
  }),
  profiles: Object.freeze({
    villager: Object.freeze({ category: 'humanoid', attackStyle: 'melee', locomotion: 'biped' }),
    clubman: Object.freeze({ category: 'humanoid', attackStyle: 'melee', locomotion: 'biped' }),
    spearman: Object.freeze({ category: 'humanoid', attackStyle: 'thrust', locomotion: 'biped' }),
    archer: Object.freeze({ category: 'humanoid', attackStyle: 'bow', locomotion: 'biped' }),
    musketeer: Object.freeze({ category: 'humanoid', attackStyle: 'musket', locomotion: 'biped' }),
    cavalry: Object.freeze({ category: 'mounted', attackStyle: 'melee', locomotion: 'horse' }),
    war_chariot: Object.freeze({ category: 'chariot', attackStyle: 'chariot_ranged', locomotion: 'chariot' }),
    field_cannon: Object.freeze({ category: 'artillery', attackStyle: 'cannon', locomotion: 'wheeled' }),
    artillery: Object.freeze({ category: 'artillery', attackStyle: 'cannon', locomotion: 'wheeled' }),
    armored_car: Object.freeze({ category: 'vehicle', attackStyle: 'turret_cannon', locomotion: 'tracked_wheeled' }),
    battle_tank: Object.freeze({ category: 'vehicle', attackStyle: 'turret_cannon', locomotion: 'tracked' }),
    autonomous_drone: Object.freeze({ category: 'hover', attackStyle: 'beam', locomotion: 'hover' }),
    singularity_mech: Object.freeze({ category: 'mech', attackStyle: 'beam', locomotion: 'hover_biped' }),
    // Wave 5C Naval & Air units
    galley: Object.freeze({ category: 'naval', attackStyle: 'ram_arrows', locomotion: 'oars' }),
    frigate: Object.freeze({ category: 'naval', attackStyle: 'broadside', locomotion: 'sail' }),
    battleship: Object.freeze({ category: 'naval', attackStyle: 'twin_turret', locomotion: 'steam_naval' }),
    fighter_jet: Object.freeze({ category: 'air', attackStyle: 'air_strafe', locomotion: 'jet' }),
    stealth_bomber: Object.freeze({ category: 'air', attackStyle: 'air_bomb', locomotion: 'jet' }),
  }),
});

/**
 * Unit types without their own entry in ANIMATION_CATALOG.profiles borrow an
 * existing archetype. Without this they fell back to the villager (biped)
 * profile, which left horseStride / horseBobY / hoverY / wheelAngle at a
 * finite 0; the model files treat any finite animPose value as an override of
 * their own timeSec fallback, so those units were drawn frozen.
 *   profile: archetype used for locomotion (walk gait, wheels, treads)
 *   attack:  archetype used for the attack-phase switch (null = default)
 */
const ANIM_ALIASES = Object.freeze({
  knight: Object.freeze({ profile: 'cavalry', attack: 'cavalry' }),
  paladin: Object.freeze({ profile: 'cavalry', attack: 'cavalry' }),
  hussar: Object.freeze({ profile: 'cavalry', attack: 'cavalry' }),
  camel_rider: Object.freeze({ profile: 'cavalry', attack: 'cavalry' }),
  horse_archer: Object.freeze({ profile: 'cavalry', attack: 'archer' }),
  camel_archer: Object.freeze({ profile: 'cavalry', attack: 'archer' }),
  dragoon: Object.freeze({ profile: 'cavalry', attack: 'musketeer' }),
  mounted_rifleman: Object.freeze({ profile: 'cavalry', attack: 'musketeer' }),
  trade_cart: Object.freeze({ profile: 'war_chariot', attack: null }),
  mechanized_infantry: Object.freeze({ profile: 'armored_car', attack: 'armored_car' }),
  hover_cavalry: Object.freeze({ profile: 'autonomous_drone', attack: 'autonomous_drone' }),
});

/** Archetype type id used for profile / attack lookups (render-only). */
export function animArchetypeFor(typeId, kind = 'profile') {
  const a = ANIM_ALIASES[typeId];
  if (!a) return typeId;
  return (kind === 'attack' ? a.attack : a.profile) || typeId;
}

/**
 * Create the baseline neutral pose object with all fields initialized.
 * @param {string} action
 * @param {string} typeId
 * @param {number} dir
 * @param {number} phase
 * @returns {object}
 */
function createBasePose(action, typeId, dir, phase, screenFacing) {
  const dirAngle = dir * (Math.PI / 4);
  // Directions 3 (SW), 4 (W), 5 (NW) face screen-left; others face screen-right.
  // screenFacing (civMotion.js) is the on-screen direction; the tile-space dir alone mirrors units walking along +y
  const facing = screenFacing === -1 || screenFacing === 1 ? screenFacing : (dir >= 3 && dir <= 5 ? -1 : 1);
  return {
    action,
    typeId,
    dir,
    dirAngle,
    facing,
    phase,

    // Limb & body kinematics
    leftLeg: 0,
    rightLeg: 0,
    leftArm: 0,
    rightArm: 0,
    torsoLean: 0,
    headTilt: 0,
    bobY: 0,

    // Work & tool kinematics
    toolAngle: 0,
    crouch: 0,
    basketSwing: 0,
    carryOffset: { x: 0, y: 0 },

    // Combat & vehicle kinematics
    weaponAngle: 0,
    weaponThrust: 0,
    drawPull: 0,
    recoilOffset: 0,
    wheelAngle: 0,
    horseBobY: 0,
    horseStride: 0,
    treadPhase: 0,
    turretAngle: dirAngle,
    turretAngle2: dirAngle,
    hoverY: 0,
    thrusterGlow: 0,
    beamActive: false,
    beamIntensity: 0,

    // Naval & Air kinematics
    oarAngle: 0,
    wakePhase: 0,
    rollAngle: 0,
    sailBillow: 0,
    bankAngle: 0,
    afterburnerGlow: 0,

    // Discrete particle / FX triggers
    dustPuff: false,
    hitFlash: false,
    emitChip: false,
    emitSpark: false,
    emitDust: false,
    emitMuzzle: false,
    emitSmoke: false,

    // Death state
    collapseAngle: 0,
    alpha: 1,
  };
}

/**
 * Compute target-tracking turret angle for armored_car, battle_tank, and battleship.
 * Uses `unit.turretAngle` or `unit.targetAngle` when available; otherwise
 * calculates from `(unit.targetX - unit.x, unit.targetY - unit.y)` or falls
 * back to `dirAngle` with a subtle patrol sweep during idle/walk.
 * @param {object} unit
 * @param {number} dirAngle
 * @param {number} t
 * @param {string} action
 * @param {number} [sweepPhase=0]
 * @returns {number}
 */
function computeTurretAngle(unit, dirAngle, t, action, sweepPhase = 0) {
  if (Number.isFinite(unit?.turretAngle)) {
    return normalizeAngle(unit.turretAngle);
  }
  if (Number.isFinite(unit?.targetAngle)) {
    return normalizeAngle(unit.targetAngle);
  }
  if (
    Number.isFinite(unit?.targetX) &&
    Number.isFinite(unit?.targetY) &&
    Number.isFinite(unit?.x) &&
    Number.isFinite(unit?.y)
  ) {
    const dx = unit.targetX - unit.x;
    const dy = unit.targetY - unit.y;
    if (dx !== 0 || dy !== 0) {
      return normalizeAngle(Math.atan2(dy, dx));
    }
  }
  if (action === 'attack') {
    return normalizeAngle(dirAngle);
  }
  // Subtle scanning sweep when idle or patrolling
  return normalizeAngle(dirAngle + Math.sin(t * 0.045 + sweepPhase) * 0.28);
}

/**
 * Compute a deterministic procedural animation pose for a civilization unit.
 *
 * @param {object} unit - Unit state `{ action, animTick, dir, typeId, targetAngle, turretAngle, x, y, targetX, targetY }`.
 * @param {number} [tick=0] - Global simulation/render tick (used if `unit.animTick` is not finite).
 * @returns {object} Procedural pose object with limb angles, offsets, vehicle/naval/air phases, and FX triggers.
 */
export function computeUnitPose(unit, tick = 0, lodStep = 1) {
  const u = unit || {};
  const action = typeof u.action === 'string' && u.action.length > 0 ? u.action : 'idle';
  const typeId = typeof u.typeId === 'string' && u.typeId.length > 0 ? u.typeId : 'villager';
  const dir = normalizeDir(u.dir ?? 0);
  let t = Number.isFinite(u.animTick) ? u.animTick : Number.isFinite(tick) ? tick : 0;
  // Distant/dense LOD (cheat #4): bucket the pose clock so far units animate at a reduced rate.
  // Death/fade poses stay full-rate; close-up callers pass lodStep=1 (unchanged).
  if (lodStep > 1 && action !== 'dead') t = Math.floor(t / lodStep) * lodStep;

  const stateSpec = ANIMATION_CATALOG.states[action] || ANIMATION_CATALOG.states.idle;
  const profile =
    ANIMATION_CATALOG.profiles[typeId] ||
    ANIMATION_CATALOG.profiles[animArchetypeFor(typeId, 'profile')] ||
    ANIMATION_CATALOG.profiles.villager;
  const cycle = stateSpec.cycleTicks;
  const phase = (((t % cycle) + cycle) % cycle) / cycle;

  const pose = createBasePose(action, typeId, dir, phase, u.screenFacing);

  // Ambient hover & thruster kinematics for aerial / sci-fi units (active in all living states)
  const isHoverUnit = typeId === 'autonomous_drone' || typeId === 'singularity_mech' || typeId === 'hover_cavalry';
  const isAirUnit = typeId === 'fighter_jet' || typeId === 'stealth_bomber';
  const isNavalUnit = typeId === 'galley' || typeId === 'frigate' || typeId === 'battleship';

  if (isHoverUnit && action !== 'dead') {
    const hoverAmp = typeId === 'autonomous_drone' ? 2.6 : 1.1;
    // hover_cavalry floats above the ground like its model's own fallback (-3.2 +/- 1.4).
    pose.hoverY = typeId === 'hover_cavalry'
      ? -3.2 + Math.sin(t * 0.14) * 1.4
      : Math.sin(t * 0.14) * hoverAmp;
    pose.thrusterGlow = 0.55 + 0.45 * Math.sin(t * 0.24);
  }

  if (isAirUnit && action !== 'dead') {
    const isJet = typeId === 'fighter_jet';
    pose.hoverY = Math.sin(t * (isJet ? 0.18 : 0.13)) * (isJet ? 2.5 : 1.8);
    pose.bankAngle = Math.sin(t * (isJet ? 0.11 : 0.07)) * (action === 'walk' ? 0.26 : 0.12);
    pose.afterburnerGlow =
      action === 'walk' || action === 'attack'
        ? 0.72 + 0.28 * Math.sin(t * 0.42)
        : 0.48 + 0.32 * Math.sin(t * 0.28);
    pose.thrusterGlow = pose.afterburnerGlow;
  }

  if (isNavalUnit && action !== 'dead') {
    const moving = action === 'walk' || action === 'attack';
    if (typeId === 'galley') {
      pose.oarAngle = moving ? Math.sin(t * 0.3) * 0.72 : Math.sin(t * 0.08) * 0.14;
      pose.wakePhase = (t * (moving ? 0.15 : 0.04)) % 1;
      pose.rollAngle = Math.sin(t * 0.09) * 0.06;
      pose.bobY = Math.sin(t * 0.11) * 0.85;
    } else if (typeId === 'frigate') {
      pose.rollAngle = Math.sin(t * 0.075) * 0.095;
      pose.sailBillow = (moving ? 0.75 : 0.45) + 0.25 * Math.sin(t * 0.08);
      pose.wakePhase = (t * (moving ? 0.12 : 0.04)) % 1;
      pose.bobY = Math.sin(t * 0.09) * 1.05;
    } else if (typeId === 'battleship') {
      pose.rollAngle = Math.sin(t * 0.05) * 0.045;
      pose.wakePhase = (t * (moving ? 0.1 : 0.035)) % 1;
      pose.bobY = Math.sin(t * 0.065) * 0.65;
    }
  }

  // Independent turret angle for tank / armored car / battleship (twin turrets)
  const hasTurret = typeId === 'battle_tank' || typeId === 'armored_car' || typeId === 'battleship';
  if (hasTurret) {
    pose.turretAngle = computeTurretAngle(u, pose.dirAngle, t, action, 0);
    if (typeId === 'battleship') {
      pose.turretAngle2 = Number.isFinite(u.turretAngle2)
        ? normalizeAngle(u.turretAngle2)
        : computeTurretAngle(u, pose.dirAngle, t, action, 1.1);
    } else {
      pose.turretAngle2 = pose.turretAngle;
    }
  }

  switch (action) {
    case 'walk': {
      const a = phase * TWO_PI;
      const sinA = Math.sin(a);
      const cosA = Math.cos(a);

      pose.leftLeg = sinA * 0.65;
      pose.rightLeg = -sinA * 0.65;
      pose.leftArm = -sinA * 0.5;
      pose.rightArm = sinA * 0.5;
      pose.bobY = -Math.abs(sinA) * 2.2;
      pose.torsoLean = 0.08 + Math.abs(sinA) * 0.04;

      // Footstep dust puff near each foot-plant (phase ~0.0 and ~0.5)
      pose.dustPuff = phase < 0.09 || (phase >= 0.5 && phase < 0.59);

      if (profile.locomotion === 'horse' || profile.locomotion === 'chariot') {
        pose.horseStride = a;
        pose.horseBobY = -Math.abs(Math.sin(a)) * 2.8;
        pose.bobY = pose.horseBobY * 0.85;
        pose.dustPuff = phase < 0.12 || (phase >= 0.5 && phase < 0.62);
      }
      if (
        profile.locomotion === 'chariot' ||
        profile.locomotion === 'wheeled' ||
        profile.locomotion === 'tracked_wheeled'
      ) {
        pose.wheelAngle = (t * 0.28) % TWO_PI;
      }
      if (profile.locomotion === 'tracked' || profile.locomotion === 'tracked_wheeled') {
        pose.treadPhase = (t * 0.18) % 1;
        pose.bobY = Math.sin(t * 0.6) * 0.35;
      }
      if (isHoverUnit || isAirUnit) {
        pose.torsoLean = 0.14;
        pose.bobY = pose.hoverY;
        pose.dustPuff = false;
      }
      if (isNavalUnit) {
        pose.bobY = Math.sin(t * 0.11) * (typeId === 'battleship' ? 0.65 : 1.0);
        pose.dustPuff = false;
      }
      if (typeId === 'singularity_mech') {
        pose.leftLeg = sinA * 0.45;
        pose.rightLeg = -sinA * 0.45;
        pose.bobY = -Math.abs(cosA) * 1.4 + pose.hoverY * 0.4;
      }
      break;
    }

    case 'chop': {
      // 0.00..0.55: overhead wind-up; 0.55..0.72: fast downward strike; 0.72..1.00: recovery
      if (phase < 0.55) {
        const uPhase = phase / 0.55;
        const ease = uPhase * uPhase;
        pose.toolAngle = -0.3 - ease * 1.65; // raised overhead
        pose.torsoLean = -0.18 * ease;
        pose.rightArm = -0.4 - ease * 1.2;
        pose.leftArm = -0.25 - ease * 0.9;
        pose.bobY = -ease * 1.4;
      } else if (phase < 0.72) {
        const sPhase = (phase - 0.55) / 0.17;
        pose.toolAngle = -1.95 + sPhase * 2.75; // rapid swing down to +0.80
        pose.torsoLean = -0.18 + sPhase * 0.46;
        pose.rightArm = -1.6 + sPhase * 2.3;
        pose.leftArm = -1.15 + sPhase * 1.7;
        pose.bobY = -1.4 + sPhase * 2.1;
      } else {
        const rPhase = (phase - 0.72) / 0.28;
        pose.toolAngle = 0.8 - rPhase * 1.1;
        pose.torsoLean = 0.28 * (1 - rPhase);
        pose.rightArm = 0.7 - rPhase * 1.1;
        pose.leftArm = 0.55 - rPhase * 0.8;
        pose.bobY = 0.7 * (1 - rPhase);
      }
      // Impact frame right at the bottom of the strike
      const onImpact = phase >= 0.68 && phase < 0.78;
      pose.hitFlash = onImpact;
      pose.emitChip = onImpact;
      break;
    }

    case 'mine': {
      // 0.00..0.58: high pickaxe wind-up; 0.58..0.74: forceful strike; 0.74..1.00: rebound
      if (phase < 0.58) {
        const uPhase = phase / 0.58;
        const ease = Math.sin(uPhase * HALF_PI);
        pose.toolAngle = -0.25 - ease * 1.8;
        pose.torsoLean = -0.22 * ease;
        pose.rightArm = -0.35 - ease * 1.35;
        pose.leftArm = -0.2 - ease * 1.05;
        pose.bobY = -ease * 1.6;
      } else if (phase < 0.74) {
        const sPhase = (phase - 0.58) / 0.16;
        pose.toolAngle = -2.05 + sPhase * 2.95;
        pose.torsoLean = -0.22 + sPhase * 0.56;
        pose.rightArm = -1.7 + sPhase * 2.55;
        pose.leftArm = -1.25 + sPhase * 1.9;
        pose.bobY = -1.6 + sPhase * 2.5;
      } else {
        const rPhase = (phase - 0.74) / 0.26;
        pose.toolAngle = 0.9 - rPhase * 1.15;
        pose.torsoLean = 0.34 * (1 - rPhase);
        pose.rightArm = 0.85 - rPhase * 1.2;
        pose.leftArm = 0.65 - rPhase * 0.85;
        pose.bobY = 0.9 * (1 - rPhase);
      }
      const onImpact = phase >= 0.7 && phase < 0.8;
      pose.hitFlash = onImpact;
      pose.emitSpark = onImpact;
      break;
    }

    case 'forage': {
      const a = phase * TWO_PI;
      pose.crouch = 0.62 + 0.14 * Math.sin(a);
      pose.torsoLean = 0.34 + 0.08 * Math.sin(a);
      pose.bobY = 2.4 + 0.9 * Math.sin(a);
      pose.rightArm = 0.55 + 0.45 * Math.sin(a * 2); // picking rhythm
      pose.leftArm = 0.25 + 0.18 * Math.cos(a); // holding basket
      pose.basketSwing = Math.sin(a) * 0.26;
      pose.toolAngle = pose.basketSwing;
      break;
    }

    case 'build': {
      // Brisk rhythmic hammer strike
      if (phase < 0.5) {
        const uPhase = phase / 0.5;
        pose.toolAngle = -0.15 - uPhase * 1.35;
        pose.rightArm = -0.2 - uPhase * 1.1;
        pose.leftArm = 0.2;
        pose.torsoLean = -0.08 * uPhase;
        pose.bobY = -0.8 * uPhase;
      } else if (phase < 0.7) {
        const sPhase = (phase - 0.5) / 0.2;
        pose.toolAngle = -1.5 + sPhase * 2.15;
        pose.rightArm = -1.3 + sPhase * 1.9;
        pose.leftArm = 0.25;
        pose.torsoLean = -0.08 + sPhase * 0.28;
        pose.bobY = -0.8 + sPhase * 1.3;
      } else {
        const rPhase = (phase - 0.7) / 0.3;
        pose.toolAngle = 0.65 - rPhase * 0.8;
        pose.rightArm = 0.6 - rPhase * 0.8;
        pose.leftArm = 0.2;
        pose.torsoLean = 0.2 * (1 - rPhase);
        pose.bobY = 0.5 * (1 - rPhase);
      }
      const onImpact = phase >= 0.64 && phase < 0.78;
      pose.hitFlash = onImpact;
      pose.emitDust = onImpact;
      break;
    }

    case 'haul': {
      const a = phase * TWO_PI;
      const sinA = Math.sin(a);
      pose.leftLeg = sinA * 0.52;
      pose.rightLeg = -sinA * 0.52;
      pose.torsoLean = 0.26 + Math.abs(sinA) * 0.05;
      pose.bobY = -Math.abs(sinA) * 1.5;
      // Arms raised to steady load on shoulder/back
      pose.leftArm = -0.85 + sinA * 0.08;
      pose.rightArm = -0.95 - sinA * 0.08;
      pose.carryOffset = {
        x: -2.8 * pose.facing,
        y: -6.5 + pose.bobY * 0.55,
      };
      pose.dustPuff = phase < 0.08 || (phase >= 0.5 && phase < 0.58);
      break;
    }

    case 'attack': {
      switch (animArchetypeFor(typeId, 'attack')) {
        case 'clubman':
        case 'villager': {
          // Heavy overhead / diagonal slash
          if (phase < 0.45) {
            const p = phase / 0.45;
            pose.weaponAngle = -0.3 - p * 1.5;
            pose.rightArm = -0.3 - p * 1.2;
            pose.torsoLean = -0.15 * p;
          } else if (phase < 0.68) {
            const p = (phase - 0.45) / 0.23;
            pose.weaponAngle = -1.8 + p * 2.8;
            pose.rightArm = -1.5 + p * 2.3;
            pose.torsoLean = -0.15 + p * 0.42;
            pose.weaponThrust = p;
          } else {
            const p = (phase - 0.68) / 0.32;
            pose.weaponAngle = 1.0 - p * 1.3;
            pose.rightArm = 0.8 - p * 1.1;
            pose.torsoLean = 0.27 * (1 - p);
            pose.weaponThrust = 1 - p;
          }
          pose.hitFlash = phase >= 0.62 && phase < 0.74;
          break;
        }

        case 'spearman': {
          // Shield brace + crisp spear forward thrust
          pose.leftArm = 0.35; // shield forward
          if (phase < 0.38) {
            const p = phase / 0.38;
            pose.weaponThrust = -0.25 * p;
            pose.weaponAngle = -0.12 * p;
            pose.torsoLean = -0.1 * p;
          } else if (phase < 0.6) {
            const p = (phase - 0.38) / 0.22;
            pose.weaponThrust = -0.25 + p * 1.25;
            pose.weaponAngle = -0.12 + p * 0.22;
            pose.torsoLean = -0.1 + p * 0.34;
          } else {
            const p = (phase - 0.6) / 0.4;
            pose.weaponThrust = 1.0 * (1 - p);
            pose.weaponAngle = 0.1 * (1 - p);
            pose.torsoLean = 0.24 * (1 - p);
          }
          pose.rightArm = 0.2 + pose.weaponThrust * 0.55;
          pose.hitFlash = phase >= 0.55 && phase < 0.66;
          break;
        }

        case 'cavalry': {
          // Galloping horse + lance thrust / saber slash
          const a = phase * TWO_PI;
          pose.horseStride = a;
          pose.horseBobY = -Math.abs(Math.sin(a)) * 3.0;
          pose.bobY = pose.horseBobY * 0.85;
          pose.dustPuff = phase < 0.1 || (phase >= 0.5 && phase < 0.6);

          if (phase < 0.42) {
            const p = phase / 0.42;
            pose.weaponAngle = -0.25 - p * 1.35;
            pose.weaponThrust = 0.2 * p;
          } else if (phase < 0.65) {
            const p = (phase - 0.42) / 0.23;
            pose.weaponAngle = -1.6 + p * 2.5;
            pose.weaponThrust = 0.2 + p * 0.8;
          } else {
            const p = (phase - 0.65) / 0.35;
            pose.weaponAngle = 0.9 - p * 1.15;
            pose.weaponThrust = 1 - p;
          }
          pose.rightArm = pose.weaponAngle * 0.7;
          pose.hitFlash = phase >= 0.58 && phase < 0.7;
          break;
        }

        case 'archer': {
          // Draw bow (0..0.62), hold & release (0.62..0.75), recover (0.75..1.0)
          if (phase < 0.58) {
            const p = phase / 0.58;
            pose.drawPull = Math.sin(p * HALF_PI);
            pose.leftArm = 0.15;
            pose.rightArm = -0.35 - pose.drawPull * 0.45;
            pose.torsoLean = -0.08 * pose.drawPull;
            pose.weaponAngle = -0.1 * pose.drawPull;
          } else if (phase < 0.72) {
            const p = (phase - 0.58) / 0.14;
            pose.drawPull = Math.max(0, 1 - p * 4);
            pose.recoilOffset = (1 - p) * 1.6;
            pose.torsoLean = -0.08 * (1 - p);
          } else {
            const p = (phase - 0.72) / 0.28;
            pose.drawPull = 0;
            pose.recoilOffset = 0;
            pose.rightArm = -0.2 * (1 - p);
          }
          break;
        }

        case 'musketeer': {
          // Aim steady (0..0.52), fire & recoil kickback (0.52..0.78), settle (0.78..1.0)
          pose.leftArm = 0.35;
          pose.rightArm = 0.25;
          if (phase >= 0.52 && phase < 0.64) {
            pose.emitMuzzle = true;
            pose.emitSmoke = true;
            pose.hitFlash = true;
          } else if (phase >= 0.64 && phase < 0.82) {
            pose.emitSmoke = true;
          }
          if (phase >= 0.52) {
            const p = (phase - 0.52) / 0.48;
            pose.recoilOffset = Math.exp(-p * 5.2) * 3.8;
            pose.torsoLean = -Math.exp(-p * 5.2) * 0.22;
            pose.weaponAngle = -Math.exp(-p * 5.2) * 0.25;
          }
          break;
        }

        case 'war_chariot': {
          // Continuous wheel rotation + horse gallop + javelin/bow release
          const a = phase * TWO_PI;
          pose.wheelAngle = (t * 0.34) % TWO_PI;
          pose.horseStride = a;
          pose.horseBobY = -Math.abs(Math.sin(a)) * 2.9;
          pose.bobY = pose.horseBobY * 0.75;
          pose.dustPuff = phase < 0.12 || (phase >= 0.5 && phase < 0.62);

          if (phase < 0.52) {
            const p = phase / 0.52;
            pose.drawPull = p;
            pose.weaponAngle = -0.2 - p * 1.1;
          } else if (phase < 0.72) {
            const p = (phase - 0.52) / 0.2;
            pose.drawPull = Math.max(0, 1 - p * 3);
            pose.weaponAngle = -1.3 + p * 1.9;
            pose.weaponThrust = p;
          } else {
            const p = (phase - 0.72) / 0.28;
            pose.weaponAngle = 0.6 - p * 0.8;
            pose.weaponThrust = 1 - p;
          }
          break;
        }

        case 'field_cannon':
        case 'artillery': {
          // Charge/aim (0..0.42), fire with heavy barrel recoil + muzzle + smoke (0.42..1.0)
          const fireAt = 0.42;
          if (phase >= fireAt && phase < fireAt + 0.14) {
            pose.emitMuzzle = true;
            pose.emitSmoke = true;
            pose.hitFlash = true;
          } else if (phase >= fireAt + 0.14 && phase < fireAt + 0.42) {
            pose.emitSmoke = true;
          }
          if (phase >= fireAt) {
            const p = (phase - fireAt) / (1 - fireAt);
            const kick = Math.exp(-p * 4.2);
            pose.recoilOffset = kick * (typeId === 'artillery' ? 6.5 : 5.0);
            pose.bobY = -kick * 1.2;
            // Slight wheel rock-back on recoil
            pose.wheelAngle = -kick * 0.35;
          }
          break;
        }

        case 'battle_tank':
        case 'armored_car': {
          // Scrolling treads + turret aimed at target + cannon recoil + muzzle flash
          pose.treadPhase = (t * 0.12) % 1;
          if (typeId === 'armored_car') {
            pose.wheelAngle = (t * 0.22) % TWO_PI;
          }
          const fireAt = 0.45;
          if (phase >= fireAt && phase < fireAt + 0.13) {
            pose.emitMuzzle = true;
            pose.emitSmoke = true;
            pose.hitFlash = true;
          } else if (phase >= fireAt + 0.13 && phase < fireAt + 0.36) {
            pose.emitSmoke = true;
          }
          if (phase >= fireAt) {
            const p = (phase - fireAt) / (1 - fireAt);
            const kick = Math.exp(-p * 4.8);
            pose.recoilOffset = kick * (typeId === 'battle_tank' ? 5.2 : 3.4);
            pose.bobY = -kick * 0.7;
          }
          break;
        }

        case 'autonomous_drone':
        case 'singularity_mech': {
          // Hover wave + thruster boost + pulsing energy beam
          pose.bobY = pose.hoverY;
          const beamWindow = phase >= 0.35 && phase < 0.75;
          pose.beamActive = beamWindow;
          if (beamWindow) {
            const bp = (phase - 0.35) / 0.4;
            pose.beamIntensity = Math.sin(bp * Math.PI);
            pose.thrusterGlow = clamp(0.75 + 0.25 * pose.beamIntensity, 0, 1);
            pose.hitFlash = bp < 0.25;
          }
          pose.weaponAngle = beamWindow ? 0.15 : 0;
          break;
        }

        case 'galley': {
          // Brisk ramming oar stroke + bow arrow/ram surge
          pose.oarAngle = Math.sin(t * 0.42) * 0.85;
          pose.wakePhase = (t * 0.2) % 1;
          pose.weaponThrust = phase < 0.55 ? phase / 0.55 : (1 - phase) / 0.45;
          pose.weaponAngle = -0.2 + pose.weaponThrust * 0.6;
          pose.hitFlash = phase >= 0.5 && phase < 0.64;
          break;
        }

        case 'frigate': {
          // Broadside cannon volley + sail billow + hull recoil roll
          const fireAt = 0.4;
          if (phase >= fireAt && phase < fireAt + 0.15) {
            pose.emitMuzzle = true;
            pose.emitSmoke = true;
            pose.hitFlash = true;
          } else if (phase >= fireAt + 0.15 && phase < fireAt + 0.45) {
            pose.emitSmoke = true;
          }
          if (phase >= fireAt) {
            const p = (phase - fireAt) / (1 - fireAt);
            const kick = Math.exp(-p * 4.0);
            pose.rollAngle += kick * 0.16 * pose.facing;
            pose.recoilOffset = kick * 2.2;
          }
          break;
        }

        case 'battleship': {
          // Twin heavy naval turrets firing full salvo with heavy recoil
          const fireAt = 0.42;
          if (phase >= fireAt && phase < fireAt + 0.16) {
            pose.emitMuzzle = true;
            pose.emitSmoke = true;
            pose.hitFlash = true;
          } else if (phase >= fireAt + 0.16 && phase < fireAt + 0.46) {
            pose.emitSmoke = true;
          }
          if (phase >= fireAt) {
            const p = (phase - fireAt) / (1 - fireAt);
            const kick = Math.exp(-p * 3.8);
            pose.recoilOffset = kick * 6.8;
            pose.rollAngle += kick * 0.08 * pose.facing;
          }
          break;
        }

        case 'fighter_jet':
        case 'stealth_bomber': {
          // High-speed banking strafe / bomb run + afterburner pulse
          pose.bobY = pose.hoverY;
          pose.bankAngle = Math.sin(phase * TWO_PI) * (typeId === 'fighter_jet' ? 0.34 : 0.18);
          pose.afterburnerGlow = clamp(0.8 + 0.2 * Math.sin(t * 0.6), 0, 1);
          const fireAt = 0.38;
          if (phase >= fireAt && phase < fireAt + 0.18) {
            pose.emitMuzzle = true;
            pose.emitSmoke = typeId === 'fighter_jet';
            pose.hitFlash = true;
          }
          break;
        }

        default: {
          pose.weaponAngle = Math.sin(phase * TWO_PI) * 0.9;
          pose.hitFlash = phase >= 0.5 && phase < 0.62;
          break;
        }
      }
      break;
    }

    case 'wait_transit': {
      const a = phase * TWO_PI;
      // Gentle weight shift & looking down the road
      pose.torsoLean = Math.sin(a) * 0.08;
      pose.bobY = Math.sin(a * 2) * 0.45;
      pose.headTilt = Math.sin(a * 0.5) * 0.32;
      pose.leftLeg = Math.max(0, Math.sin(a)) * 0.1;
      pose.rightLeg = Math.max(0, -Math.sin(a)) * 0.1;
      pose.leftArm = -0.08 + Math.sin(a) * 0.06;
      pose.rightArm = 0.08 - Math.sin(a) * 0.06;
      break;
    }

    case 'dead': {
      // Non-looping collapse & fade driven directly by non-negative tick t
      const dt = Math.max(0, t);
      const collapseProgress = clamp(dt / 24, 0, 1);
      // Ease-out quadratic collapse from 0 -> PI/2
      const eased = 1 - (1 - collapseProgress) * (1 - collapseProgress);
      pose.collapseAngle = eased * HALF_PI;
      // Fade out smoothly from tick 18 to tick 60
      pose.alpha = clamp(1 - (dt - 18) / 42, 0, 1);
      pose.bobY = eased * 3.5;
      break;
    }

    case 'idle':
    default: {
      const a = phase * TWO_PI;
      if (isHoverUnit || isAirUnit) {
        pose.bobY = pose.hoverY;
      } else if (isNavalUnit) {
        // Retain ambient naval swell computed above
      } else {
        pose.bobY = Math.sin(a) * 0.65;
        pose.leftArm = Math.sin(a) * 0.05;
        pose.rightArm = -Math.sin(a) * 0.05;
        if (profile.locomotion === 'horse') {
          // Standing mount: slow weight shift and breathing instead of a frozen horse.
          pose.horseStride = Math.sin(a) * 0.14;
          pose.horseBobY = Math.sin(a * 2) * 0.4;
        }
      }
      break;
    }
  }

  return pose;
}
