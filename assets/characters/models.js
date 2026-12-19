// Plain JSON-shaped data for the character studio rig.
// Units: SVG user units; viewBox "-245 -75 490 475"; ground (feet) y=350.
// Hand rest targets are GLOBAL (body centre x=0). Weapon angles: 0 = tip up; negative = tip leans screen LEFT.

export const CLIPS = [
  { id: 'idle', name: 'Idle', duration: 3.2 },
  { id: 'walk', name: 'Walk', duration: 1.0 },
  { id: 'run', name: 'Run', duration: 0.6 },
  { id: 'attack', name: 'Attack', duration: 1.4 },
  { id: 'guard', name: 'Guard', duration: 1.6 },
  { id: 'victory', name: 'Victory', duration: 2.0 },
];

// tip/butt: local distances from the grip (0,0). hold: local y of the second hand (two-handed only).
// style selects the attack choreography in motion.js. (Gear lengths from C2/C2b.)
export const WEAPONS = {
  spear: { kind: 'spear', style: 'thrust', tip: -230, butt: 118 },
  sword: { kind: 'sword', style: 'slash', tip: -170, butt: 26 },
  wrench: { kind: 'wrench', style: 'overhead', tip: -172, butt: 42, hold: -40 },
  rifle: { kind: 'rifle', style: 'recoil', tip: -124, butt: 55, hold: -52 },
  energy: { kind: 'energy', style: 'strike', tip: -166, butt: 14 },
};

// Named sockets: bone id (see rig.js) + local offset. Every blueprint socket is listed.
const SOCKETS = {
  head: { bone: 'head', x: 0, y: -40 },
  torso: { bone: 'torso', x: 0, y: 60 },
  back: { bone: 'torso', x: 0, y: 20 },
  grip: { bone: 'handL', x: 0, y: 0 },
  offhand: { bone: 'handR', x: 0, y: 0 },
  weapon: { bone: 'weapon', x: 0, y: 0 },
  fx: { bone: 'weapon', x: 0, y: 0 },
};

// rest.handL/handR: global hand targets; rest.weaponAngle: absolute weapon angle.
// twoHanded: right hand grips the weapon at local y=WEAPONS[weapon].hold.
export const MODELS = [
  { id: 'stone', name: 'Huntress', era: 'Stone Age', color: '#bd754f', weapon: 'spear',
    rest: { handL: [-96, 215], handR: [62, 246], weaponAngle: -10 }, offhand: null, twoHanded: false, sockets: SOCKETS },
  { id: 'bronze', name: 'Amazon', era: 'Bronze Age', color: '#df9864', weapon: 'spear',
    rest: { handL: [-96, 212], handR: [88, 200], weaponAngle: -10 }, offhand: { kind: 'roundShield', angle: 0 }, twoHanded: false, sockets: SOCKETS },
  { id: 'medieval', name: 'Knightess', era: 'Medieval Age', color: '#f3bb93', weapon: 'sword',
    rest: { handL: [-96, 200], handR: [84, 200], weaponAngle: -22 }, offhand: { kind: 'kiteShield', angle: -8 }, twoHanded: false, sockets: SOCKETS },
  { id: 'steam', name: 'Engineer', era: 'Steam Age', color: '#e6a073', weapon: 'wrench',
    rest: { handL: [-34, 206], handR: [5, 216], weaponAngle: 105 }, offhand: null, twoHanded: true, sockets: SOCKETS },
  { id: 'cyber', name: 'Recon', era: 'Cyber Age', color: '#efb484', weapon: 'rifle',
    rest: { handL: [-50, 170], handR: [2, 186], weaponAngle: 110 }, offhand: null, twoHanded: true, sockets: SOCKETS },
  { id: 'ai', name: 'Sentinel', era: 'Age of AI', color: '#8fb8c9', weapon: 'energy',
    rest: { handL: [-72, 196], handR: [50, 255], weaponAngle: -132 }, offhand: null, twoHanded: false, sockets: SOCKETS },
];
