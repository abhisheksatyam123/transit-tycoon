// Hand-inked mini HUD illustrations. API: hudIcon(key) -> SVG element (32x24).
const NS = 'http://www.w3.org/2000/svg';
const O = '#2b1d12', P = '#e8d6a8', P2 = '#c9b27a', T = '#a8692f', T2 = '#6e4020',
  I = '#9aa3ad', I2 = '#59616c', G = '#4f8a85', G2 = '#2f5f5c', GO = '#e0b43c', R = '#a8432f';
const s = (w = 1) => `stroke="${O}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
const shadow = '<ellipse cx="16" cy="21.5" rx="11" ry="2" fill="#000" opacity=".25"/>';

const stone = `${shadow}
<path d="M3 20 L6 10 L13 7 L17 12 L15 20Z" fill="${I}" ${s()}/><path d="M6 10 L13 7 L17 12 L10 13Z" fill="${P}" ${s(.8)}/>
<path d="M14 20 L17 13 L24 9 L29 15 L27 20Z" fill="${I2}" ${s()}/><path d="M17 13 L24 9 L29 15 L22 16Z" fill="${I}" ${s(.8)}/>
<path d="M10 13 L15 20 M22 16 L25 20" ${s(.7)} fill="none"/>`;
const wood = `${shadow}
<rect x="3" y="14" width="26" height="6" rx="3" fill="${T}" ${s()}/><ellipse cx="26" cy="17" rx="2.6" ry="3" fill="${P}" ${s(.8)}/>
<ellipse cx="26" cy="17" rx="1" ry="1.4" fill="none" ${s(.6)}/>
<rect x="6" y="7" width="22" height="6" rx="3" fill="${T2}" ${s()}/><ellipse cx="25" cy="10" rx="2.4" ry="3" fill="${P2}" ${s(.8)}/>
<path d="M7 16h12M10 10h10" ${s(.6)} stroke-opacity=".5"/>`;
const food = `${shadow}
<path d="M16 21 C15 15 15 9 16 3" ${s(1.2)} fill="none"/>
${[5,9,13].map(y=>`<ellipse cx="12.5" cy="${y+1}" rx="2.2" ry="3.4" transform="rotate(-35 12.5 ${y+1})" fill="${GO}" ${s(.8)}/><ellipse cx="19.5" cy="${y+1}" rx="2.2" ry="3.4" transform="rotate(35 19.5 ${y+1})" fill="${GO}" ${s(.8)}/>`).join('')}
<ellipse cx="16" cy="3.5" rx="2" ry="3" fill="${GO}" ${s(.8)}/>
<path d="M8 21 L24 21" ${s(1)}/>`;
const gold = `${shadow}
<path d="M4 20 L8 12 H24 L28 20Z" fill="${GO}" ${s()}/><path d="M8 12 H24 L22 15 H10Z" fill="#f4d878" ${s(.8)}/>
<path d="M11 12 L13 6 H22 L24 12Z" fill="#c99a2a" ${s()}/><path d="M13 6 H22 L21 8.5 H14Z" fill="#f4d878" ${s(.8)}/>`;
const science = `<path d="M5 4 H27 V20 H5Z" fill="${P}" ${s()}/><path d="M5 4 Q3 12 5 20 M27 4 Q29 12 27 20" fill="none" ${s()}/>
<path d="M9 8h14M9 11h14M9 14h8" ${s(.8)}/><circle cx="22" cy="16" r="3" fill="${G}" ${s(.8)}/><path d="M22 14v2l1.5 1" ${s(.6)} fill="none"/>`;
const iron = `${shadow}<path d="M4 18 L7 11 H25 L28 18Z" fill="${I2}" ${s()}/><path d="M7 11 H25 L23 14 H9Z" fill="${I}" ${s(.8)}/><path d="M8 18 L10 14 M16 18 V14" ${s(.6)}/>
<path d="M10 11 L12 6 H21 L23 11" fill="${I}" ${s()}/>`;
const house = `${shadow}<rect x="6" y="11" width="20" height="10" fill="${P2}" ${s()}/><path d="M3 12 L16 3 L29 12Z" fill="${T}" ${s()}/><path d="M16 3 L29 12 L16 12Z" fill="${T2}" ${s(.8)}/><rect x="13" y="14" width="6" height="7" rx="3" fill="${T2}" ${s(.8)}/>`;
const road = `<path d="M13 3 H19 L28 21 H4Z" fill="${P2}" ${s()}/><path d="M16 5v3M16 11v3M16 17v3" stroke="${T2}" stroke-width="1.5" stroke-linecap="round"/>`;
const wavePath = 'M3 8 Q8 4 13 8 T23 8 T29 7 M3 14 Q8 10 13 14 T23 14 T29 13 M3 20 Q8 16 13 20 T23 20 T29 19';
const water = `<path d="${wavePath}" fill="none" stroke="${O}" stroke-width="3.6"/><path d="${wavePath}" fill="none" stroke="${G}" stroke-width="2"/>`;
const military = `${shadow}<path d="M16 2 L28 6 V13 Q28 20 16 23 Q4 20 4 13 V6Z" fill="${I}" ${s()}/><path d="M16 2 L28 6 V13 Q28 20 16 23Z" fill="${I2}" ${s()}/><path d="M10 9 L22 18 M22 9 L10 18" stroke="${P}" stroke-width="2" stroke-linecap="round"/>`;
const wall = `<rect x="2" y="9" width="28" height="12" fill="${P2}" ${s()}/><path d="M2 9V5h5v4M10 9V5h5v4M18 9V5h5v4M25 9V5h5v4" fill="${P}" ${s(.9)}/><path d="M2 15h28M9 9v6M17 15v6M24 9v6" ${s(.6)}/>`;
const gate = `<path d="M2 21V6h6v15M24 6h6v15" fill="${T}" ${s()}/><path d="M8 21V10Q16 3 24 10v11Z" fill="${T2}" ${s()}/><path d="M12 21V9M16 21V7M20 21V9" ${s(.8)}/>`;
const tower = `${shadow}<path d="M9 21 L11 8 H21 L23 21Z" fill="${P2}" ${s()}/><path d="M8 8V3h3v3h3V3h4v3h3V3h3v5Z" fill="${T}" ${s(.9)}/><rect x="14" y="12" width="4" height="5" rx="2" fill="${O}"/>`;
const depot = `${shadow}<path d="M3 11 L16 4 L29 11V21H3Z" fill="${T}" ${s()}/><rect x="9" y="12" width="14" height="9" fill="${T2}" ${s(.8)}/><path d="M9 16.5h14M16 12v9" ${s(.7)}/>`;
const demolish = `<path d="M6 21 L20 7" stroke="${T2}" stroke-width="3" stroke-linecap="round"/><path d="M15 3 H27 L29 9 H21Z" fill="${I}" ${s()}/><path d="M6 21 L20 7" stroke="${T}" stroke-width="1.4" stroke-linecap="round"/>`;
const station = `<rect x="4" y="9" width="24" height="12" fill="${P2}" ${s()}/><path d="M2 10 L16 3 L30 10Z" fill="${G}" ${s()}/><path d="M7 14h6v7H7zM18 14h7v4h-7z" fill="${G2}" ${s(.8)}/>`;
const ship = `${shadow}<path d="M3 15 H29 L25 21 H7Z" fill="${T}" ${s()}/><path d="M16 3 V15" ${s(1.2)}/><path d="M16 4 L26 13 H16Z" fill="${P}" ${s()}/><path d="M14 7 L7 13 H14Z" fill="${P2}" ${s(.9)}/>`;
const rail = `<path d="M10 3 L5 21 M22 3 L27 21" fill="none" ${s(1.6)}/><path d="M9 7h14M7.5 12h17M6 17h20" stroke="${T}" stroke-width="2.4"/><path d="M10 3 L5 21 M22 3 L27 21" stroke="${I}" stroke-width=".9"/>`;
const gear = `<circle cx="16" cy="12" r="8" fill="${I}" ${s()}/>${[0,45,90,135].map(a=>`<rect x="13.5" y="1.5" width="5" height="21" fill="${I2}" ${s(.8)} transform="rotate(${a} 16 12)"/>`).join('')}<circle cx="16" cy="12" r="6.5" fill="${I}" ${s()}/><circle cx="16" cy="12" r="2.5" fill="${P}" ${s()}/>`;
const bolt = `<path d="M18 2 L7 14 H14 L12 22 L25 9 H17Z" fill="${GO}" ${s()}/>`;
const money = `${shadow}<circle cx="16" cy="12" r="9" fill="${GO}" ${s()}/><circle cx="16" cy="12" r="6" fill="none" ${s(.8)}/><path d="M16 7v10M13 9.5Q16 7 19 9.5M13 14.5Q16 17 19 14.5" fill="none" ${s(.9)}/>`;
const fleet = `${shadow}<path d="M2 15 H16 L13 20 H5Z M16 15 H30 L27 20 H19Z" fill="${T}" ${s()}/><rect x="5" y="8" width="8" height="7" fill="${P}" ${s()}/><rect x="19" y="8" width="8" height="7" fill="${G}" ${s()}/><circle cx="8" cy="21" r="1.8" fill="${I2}" ${s(.7)}/><circle cx="24" cy="21" r="1.8" fill="${I2}" ${s(.7)}/>`;
const population = `${shadow}<circle cx="9" cy="8" r="3.2" fill="${P}" ${s()}/><path d="M3 21 Q3 12 9 12 T15 21Z" fill="${G}" ${s()}/><circle cx="22" cy="7" r="3.6" fill="${P}" ${s()}/><path d="M15 21 Q15 11 22 11 T29 21Z" fill="${T}" ${s()}/>`;
const radar = `<circle cx="16" cy="12" r="10" fill="${G2}" ${s()}/><circle cx="16" cy="12" r="6" fill="none" stroke="${G}" stroke-width=".9"/><path d="M16 12 L24 6" stroke="#b8e0d8" stroke-width="1.5" stroke-linecap="round"/><circle cx="12" cy="15" r="1.4" fill="${GO}"/>`;
const castle = `${shadow}<path d="M4 21V8h5V5h3v3h8V5h3v3h5v13Z" fill="${P2}" ${s()}/><path d="M13 21v-6q3-4 6 0v6" fill="${T2}" ${s(.8)}/>`;
const city = `${shadow}<rect x="3" y="10" width="8" height="11" fill="${P2}" ${s()}/><rect x="12" y="4" width="9" height="17" fill="${G}" ${s()}/><rect x="22" y="12" width="8" height="9" fill="${P}" ${s()}/><path d="M15 8h3M15 12h3M15 16h3" ${s(.8)}/>`;
const oil = `${shadow}<path d="M16 2 Q8 11 8 16 A8 5.5 0 0 0 24 16 Q24 11 16 2Z" fill="#2c2a2a" ${s()}/><path d="M12 15 Q12 12 14 10" stroke="${I}" stroke-width="1.2" fill="none"/>`;
const bridge = `<path d="M2 14 H30 M4 14 Q16 2 28 14" fill="none" ${s(1.6)}/><path d="M2 14 H30V17H2Z" fill="${T}" ${s()}/><path d="M9 9v5M16 6v8M23 9v5" ${s(.8)}/>`;
const lockI = `<path d="M3 8 H12 V16 H3Z M20 8 H29 V16 H20Z" fill="${P2}" ${s()}/><path d="M12 11 H20 V19 H12Z" fill="${G}" ${s()}/>`;
const signal = `<rect x="14" y="3" width="4" height="19" fill="${I2}" ${s()}/><circle cx="16" cy="7" r="3" fill="${R}" ${s(.8)}/><circle cx="16" cy="14" r="3" fill="${G}" ${s(.8)}/>`;
const compute = `<rect x="6" y="5" width="20" height="14" rx="2" fill="${I2}" ${s()}/><rect x="9" y="8" width="14" height="8" fill="${G2}" ${s(.8)}/><path d="M11 12h4l1-2 2 4 1-2h2" stroke="#b8e0d8" fill="none" stroke-width="1"/><path d="M12 21h8" ${s(1.4)}/>`;
const plane = `<path d="M16 2 L19 10 L29 15 V17 L19 14 L18 20 L21 22 V23 L16 22 L11 23 V22 L14 20 L13 14 L3 17 V15 L13 10Z" fill="${I}" ${s()}/>`;
const truck = `${shadow}<rect x="2" y="8" width="16" height="10" fill="${T}" ${s()}/><path d="M18 11 H25 L29 15 V18 H18Z" fill="${G}" ${s()}/><circle cx="8" cy="19" r="3" fill="${I2}" ${s()}/><circle cx="23" cy="19" r="3" fill="${I2}" ${s()}/>`;
const market = `<path d="M3 4 H29 L27 11 H5Z" fill="${R}" ${s()}/><path d="M9 4 L8 11M16 4V11M23 4L24 11" stroke="${P}" stroke-width="2"/><rect x="5" y="11" width="22" height="10" fill="${T}" ${s()}/><rect x="9" y="14" width="14" height="3" fill="${P}" ${s(.7)}/>`;
const dock = `<path d="M2 20 Q8 17 14 20 T30 20" fill="none" stroke="${G}" stroke-width="2.5"/><path d="M4 14 H28 V17 H4Z" fill="${T}" ${s()}/><path d="M7 17v5M14 17v5M21 17v5M27 17v5" ${s(1.2)}/><path d="M24 14V6" ${s(1.4)}/>`;

// Era VIII (AI & Singularity) futuristic icons: cyan/violet glow palette, no wooden ties or pickaxes.
const CY = '#22d3ee', VI = '#a855f7', DK = '#1c2733', LG = '#b8e0d8';
const maglevI = `<path d="M4 17 H28 L25 20 H7Z" fill="${DK}" ${s()}/><path d="M7 17 Q8 10 14 9 H24 Q27 10 28 17Z" fill="${LG}" ${s()}/><path d="M10 12 H23" stroke="${CY}" stroke-width="2" stroke-linecap="round"/><path d="M5 22 H27" stroke="${CY}" stroke-width="1.4" stroke-linecap="round" opacity=".8"/>`;
const maglevTerminalI = `${shadow}<path d="M3 20 V11 Q16 2 29 11 V20Z" fill="${DK}" ${s()}/><path d="M7 20 V13 Q16 7 25 13 V20Z" fill="${CY}" ${s(.8)} opacity=".75"/><path d="M13 20 V15 H19 V20" fill="${LG}" ${s(.8)}/>`;
const maglevDepotI = `${shadow}<rect x="4" y="9" width="24" height="11" rx="3" fill="${DK}" ${s()}/><path d="M8 20 V14 H24 V20" fill="${I}" ${s(.8)}/><circle cx="16" cy="11.5" r="1.8" fill="${CY}"/><path d="M9 17h14" stroke="${CY}" stroke-width="1.2"/>`;
const vertiportI = `${shadow}<ellipse cx="16" cy="17" rx="12" ry="5" fill="${DK}" ${s()}/><ellipse cx="16" cy="17" rx="8" ry="3" fill="none" stroke="${CY}" stroke-width="1.2"/><path d="M13 15 V19 M19 15 V19 M13 17 H19" stroke="${LG}" stroke-width="1.4"/><path d="M8 7 H24 M16 7 V10" ${s(1.2)}/><ellipse cx="9" cy="6" rx="4" ry="1" fill="${VI}"/><ellipse cx="23" cy="6" rx="4" ry="1" fill="${VI}"/>`;
const hyperConduitI = `<path d="M3 15 Q16 4 29 15" fill="none" stroke="${DK}" stroke-width="5" stroke-linecap="round"/><path d="M3 15 Q16 4 29 15" fill="none" stroke="${CY}" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="9.5" r="3" fill="${GO}" ${s(.8)}/><path d="M14.5 9.5h3" ${s(.6)}/>`;
const quantumGridI = `<circle cx="16" cy="12" r="3" fill="${VI}" ${s(.8)}/>${[[6,5],[26,5],[6,19],[26,19]].map(([x,y])=>`<path d="M16 12 L${x} ${y}" stroke="${CY}" stroke-width="1.2"/><circle cx="${x}" cy="${y}" r="2.2" fill="${LG}" ${s(.7)}/>`).join('')}`;
const arcologyI = `${shadow}<path d="M16 2 L26 20 H6Z" fill="${LG}" ${s()}/><path d="M16 2 L26 20 H16Z" fill="${CY}" ${s()} opacity=".8"/><path d="M11 15h10M13 11h6M9.5 18h13" stroke="${DK}" stroke-width="1"/><circle cx="16" cy="7" r="1.3" fill="${GO}"/>`;
const droneI = `<ellipse cx="16" cy="13" rx="5" ry="3" fill="${DK}" ${s()}/><circle cx="16" cy="13" r="1.4" fill="${R}"/><path d="M11 11 L5 7 M21 11 L27 7 M11 15 L5 19 M21 15 L27 19" ${s(1.2)}/>${[[5,7],[27,7],[5,19],[27,19]].map(([x,y])=>`<ellipse cx="${x}" cy="${y}" rx="3.6" ry="1.1" fill="${CY}" ${s(.6)}/>`).join('')}`;
const singularityCoreI = `<circle cx="16" cy="12" r="9" fill="${DK}" ${s()}/><circle cx="16" cy="12" r="5.5" fill="${VI}" ${s(.8)}/><circle cx="16" cy="12" r="2.2" fill="#fff"/><ellipse cx="16" cy="12" rx="11" ry="3.5" fill="none" stroke="${CY}" stroke-width="1.2" transform="rotate(-25 16 12)"/>`;
const aiSignalI = `<rect x="14" y="9" width="4" height="13" fill="${I2}" ${s()}/><rect x="9" y="2" width="14" height="8" rx="2" fill="${DK}" ${s()}/><circle cx="13" cy="6" r="1.6" fill="${CY}"/><circle cx="19" cy="6" r="1.6" fill="${VI}"/>`;
const orbitalViaductI = `<path d="M2 12 H30 V15 H2Z" fill="${DK}" ${s()}/><path d="M2 13.5 H30" stroke="${CY}" stroke-width="1.2"/><path d="M8 15 V22 M16 15 V22 M24 15 V22" stroke="${LG}" stroke-width="2.4"/><path d="M5 9 Q16 0 27 9" fill="none" stroke="${VI}" stroke-width="1.4"/>`;
const deconstructI = `<circle cx="16" cy="12" r="8" fill="${DK}" ${s()}/><path d="M11 7 L21 17 M21 7 L11 17" stroke="${R}" stroke-width="2.4" stroke-linecap="round"/><circle cx="16" cy="12" r="10.5" fill="none" stroke="${CY}" stroke-width="1" stroke-dasharray="3 2"/>`;


const shipyard = `${shadow}<path d="M3 17 H29 L25 22 H7Z" fill="${T}" ${s()}/><path d="M9 17 V6 M23 17 V6 M5 6 H27" fill="none" ${s(1.6)}/><path d="M9 7 L22 16 M23 7 L10 16" stroke="${T2}" stroke-width="1.2"/><path d="M13 17 V11 H19 V17Z" fill="${P2}" ${s(.8)}/>`;
const bastion = `${shadow}<path d="M16 2 L29 10 L24 21 H8 L3 10Z" fill="${P2}" ${s()}/><path d="M16 2 L29 10 L24 21 H16Z" fill="${T}" ${s(.9)}/><path d="M16 7 L22 11 L19.5 17 H12.5 L10 11Z" fill="${P}" ${s(.9)}/><circle cx="16" cy="12" r="2" fill="${O}"/>`;
const cannon = `${shadow}<path d="M3 11 L21 8 L23 13 L5 16Z" fill="${I2}" ${s()}/><path d="M3 11 L21 8 L21.5 9.5 L4 12.5Z" fill="${I}" ${s(.6)}/><circle cx="21" cy="17" r="4.2" fill="${T}" ${s()}/><circle cx="21" cy="17" r="1.4" fill="${T2}"/><path d="M5 19 H12 L10 21 H6Z" fill="${T2}" ${s(.8)}/><circle cx="27" cy="9" r="1.4" fill="${R}"/>`;

// Earth trail: winding packed-dirt path with worn edges and a few stones; no markings.
const trail = '<path d="M12 3 C15 7 10 11 14 15 C16 18 12 20 9 21 H23 C21 19 20 16 19 13 C18 9 22 7 18 3Z" fill="' + T + '" ' + s() + '/><path d="M13 4 C16 8 11 11 15 15 C17 18 14 20 12 21" fill="none" stroke="' + P2 + '" stroke-width="1.6" stroke-linecap="round" opacity=".7"/><circle cx="19" cy="16" r="1" fill="' + I + '"/><circle cx="12.5" cy="10" r=".8" fill="' + I2 + '"/><circle cx="16" cy="19" r=".8" fill="' + I + '"/>';

const ART = {
  trail,
  stone, wood, food, gold, science, iron, oil, money, income: money, military, fleet, population,
  radar, supply: depot, depot, railDepot: depot, shipDepot: dock, dock, housing: house, road, highway: road,
  interchange: road, canal: water, water, wall, gate, tower, defense: tower, demolish, station,
  ship, rail, maglev: rail, air: plane, airport: plane, electric: bolt, conduit: bolt, utility: bolt,
  maglevI, maglevTerminalI, maglevDepotI, vertiportI, hyperConduitI, quantumGridI, arcologyI, droneI,
  singularityCoreI, aiSignalI, orbitalViaductI, deconstructI,
  industry: gear, compute, castle, city, bridge, lock: lockI, signal, truck, market,
  shipyard, bastion, cannon, galleon: ship,
};

const FALLBACK = `<circle cx="16" cy="12" r="8" fill="${P}" ${s()}/><circle cx="16" cy="12" r="3" fill="${G}" ${s(.8)}/>`;

// Era VIII (index 7) replacements for middle-HUD utility and radar lens icons.
const ERA8_ICON = {
  housing: arcologyI, science: aiSignalI, military: singularityCoreI, city: maglevDepotI,
  radar: quantumGridI, depot: droneI,
  maglev: maglevI, air: vertiportI, utility: hyperConduitI, defense: quantumGridI,
};

export function hudIcon(key, eraIndex) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 32 24');
  svg.setAttribute('width', '32');
  svg.setAttribute('height', '24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('hud-icon');
  svg.dataset.icon = String(key);
  svg.innerHTML = (eraIndex === 7 && ERA8_ICON[key]) || ART[key] || FALLBACK;
  return svg;
}
export const hudIconKeys = Object.keys(ART);
