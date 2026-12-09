/**
 * Inline SVG icons for toolbar buttons (24x24 viewBox, stroke-based, currentColor).
 */

/** @type {Record<string,string>} SVG inner markup per icon name */
const PATHS = {
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  play1: '<path d="M8 5l10 7-10 7z" fill="currentColor"/>',
  play2: '<path d="M4 6l8 6-8 6zM12 6l8 6-8 6z" fill="currentColor"/>',
  play4: '<path d="M2 7l5 5-5 5zM7 7l5 5-5 5zM12 7l5 5-5 5zM17 7l5 5-5 5z" fill="currentColor"/>',
  rail: '<path d="M8 3L5 21M16 3l3 18M6.5 7h11M6 12h12M5.3 17h13.4"/>',
  road: '<path d="M7 3L4 21M17 3l3 18M12 4v3M12 10v4M12 17v3"/>',
  station: '<path d="M3 10h18M5 10V7l7-4 7 4v3M6 10v8M18 10v8M3 20h18M9 14h6"/>',
  dock: '<path d="M3 15h18M5 15v-4h14v4M8 11V6M16 11V6M3 19c3 2 6-2 9 0s6-2 9 0"/>',
  shipDepot: '<path d="M3 19c3 2 6-2 9 0s6-2 9 0M6 15V9l6-4 6 4v6"/>',
  canal: '<path d="M3 8c3 2 6-2 9 0s6-2 9 0M3 16c3 2 6-2 9 0s6-2 9 0"/><path d="M3 5h18M3 19h18" stroke-dasharray="2 2"/>',
  lock: '<path d="M5 19h14M5 15h14M8 19V9M16 19V9M8 9l4-3 4 3"/><path d="M12 6v13"/>',
  buoy: '<path d="M12 3v12M9 15h6M7 18h10"/><circle cx="12" cy="6" r="2"/>',
  airport: '<path d="M10.5 3h3v7l7 4v2l-7-2v5l2.5 2v1.5L12 20.5l-3 .5V19.5l2.5-2v-5l-7 2v-2l7-4z"/>',
  bus: '<rect x="5" y="4" width="14" height="13" rx="2"/><path d="M5 11h14M8 20v-3M16 20v-3"/><circle cx="8.5" cy="14" r="1"/><circle cx="15.5" cy="14" r="1"/>',
  truck: '<path d="M2 6h11v10H2zM13 9h4l3 4v3h-7z"/><circle cx="6" cy="18" r="2"/><circle cx="16" cy="18" r="2"/>',
  railDepot: '<path d="M3 21V9l9-6 9 6v12M8 21v-7h8v7M8 17.5h8"/>',
  roadDepot: '<path d="M3 21V9l9-6 9 6v12M7 21v-8h10v8M10 13v8M14 13v8"/>',
  terraform: '<path d="M2 19l5-7 4 4 3-4 8 7zM2 21h20"/><path d="M12 3v5M9.5 5.5L12 3l2.5 2.5"/>',
  foundTown: '<path d="M3 21h18M5 21V11l7-6 7 6v10M10 21v-5h4v5M12 5V2"/>',
  fundIndustry: '<path d="M2 21V11l6 4V11l6 4V5h4v16zM2 21h20M19 2v6M16 5h6"/>',
  objects: '<path d="M12 3v4M8 21l4-14 4 14M9 14h6M12 7l-3 3M12 7l3 3"/><circle cx="5" cy="18" r="1.5"/><circle cx="19" cy="18" r="1.5"/>',
  hq: '<path d="M4 21V7h7v14M11 21V3h9v18M2 21h20M7 11h1M7 15h1M15 7h1M15 11h1M15 15h1"/>',
  signal: '<path d="M12 3v12M12 15h-3M12 15h3M9 19h6"/><circle cx="12" cy="7" r="2" fill="currentColor"/>',
  sign: '<path d="M4 4h16v10H4zM12 14v7M9 21h6"/><path d="M7 8h10M7 11h6"/>',
  oneWay: '<path d="M4 12h13M13 7l5 5-5 5"/>',
  tram: '<rect x="6" y="7" width="12" height="11" rx="2"/><path d="M6 12.5h12M9 3h6M12 3v4M9 18l-2 3M15 18l2 3"/><circle cx="9" cy="15.2" r=".6" fill="currentColor"/><circle cx="15" cy="15.2" r=".6" fill="currentColor"/>',
  highway: '<path d="M5 3L2 21M19 3l3 18M12 3v18M8 5v2.5M8 11v2.5M8 17v2.5M16 5v2.5M16 11v2.5M16 17v2.5"/>',
  laneAdd: '<path d="M6 3L3 21M14 3l3 18M10 5v3M10 11v3M10 17v3M19.5 8v6M16.5 11h6"/>',
  laneRemove: '<path d="M6 3L3 21M14 3l3 18M10 5v3M10 11v3M10 17v3M16.5 11h6"/>',
  roundabout: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v5.5M12 16.5V22M2 12h5.5M16.5 12H22"/>',
  roundaboutSmall: '<circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M12 3v5M12 16v5M3 12h5M16 12h5"/><circle cx="12" cy="12" r="5" stroke-dasharray="2 2"/>',
  interchange: '<path d="M2 12h20M12 2v20M7 12a5 5 0 0 1 5-5M17 12a5 5 0 0 1-5 5"/>',
  cloverleaf: '<path d="M2 12h20M12 2v20"/><circle cx="7.5" cy="7.5" r="2.8"/><circle cx="16.5" cy="7.5" r="2.8"/><circle cx="7.5" cy="16.5" r="2.8"/><circle cx="16.5" cy="16.5" r="2.8"/>',
  trumpet: '<path d="M2 6h20M12 6v16"/><circle cx="12" cy="12.5" r="3.6"/>',
  trafficLights: '<rect x="8" y="2" width="8" height="15" rx="2"/><circle cx="12" cy="5.8" r="1.4" fill="currentColor"/><circle cx="12" cy="9.5" r="1.4"/><circle cx="12" cy="13.2" r="1.4"/><path d="M12 17v5"/>',
  junction: '<path d="M2 9h7V2M15 2v7h7M2 15h7v7"/><circle cx="17" cy="17" r="3.2"/><path d="M19.4 19.4L22 22"/>',
  terminal: '<path d="M2 8l10-5 10 5M4 8v12M20 8v12M2 21h20"/><rect x="7" y="11" width="10" height="7" rx="1.5"/><path d="M7 14.5h10"/>',
  heliport: '<circle cx="12" cy="12" r="9"/><path d="M9 7v10M15 7v10M9 12h6"/>',
  helidepot: '<path d="M3 21V10l9-6 9 6v11M2 21h20M9 12v7M15 12v7M9 15.5h6"/>',
  plant: '<path d="M12 21v-7M12 14c-4 0-6-3-6-6 3 0 6 2 6 6zM12 12c3 0 5-3 5-6-3 0-5 2-5 6z"/><path d="M6 21h12"/>',
  electrify: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  waypoint: '<path d="M12 4v13M9 17h6"/><circle cx="12" cy="4" r="2"/><path d="M3 20h18"/>',
  demolish: '<path d="M14 4l6 6-9 9H5v-6zM4 21h16M11 7l6 6"/>',
  query: '<circle cx="11" cy="11" r="7"/><path d="M16 16l5 5M11 8v.01M11 11v3"/>',
  vehicles: '<rect x="3" y="7" width="13" height="10" rx="2"/><path d="M16 10h3l2 3v4h-5"/><circle cx="7" cy="18" r="1.5"/><circle cx="17" cy="18" r="1.5"/>',
  finances: '<path d="M12 2v20M17 6H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z M12 10.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z"/>',
  extra: '<path d="M3 4h18v12H3z M8 20h8 M12 16v4 M7 10l-2 2 2 2 M17 10l2 2-2 2"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z M9 4v14M15 6v14"/>',
  graphs: '<path d="M4 20h16M6 16l4-5 3 3 5-7"/>',
  depots: '<path d="M3 21V11l9-6 9 6v10M7 21v-6h10v6M3 11h18"/>',
  stations: '<path d="M4 20V9h16v11M4 9l8-5 8 5M9 20v-5h6v5"/>',
  towns: '<path d="M3 21V10l5-3 5 3v11M13 21V5l4-2 4 2v16M6 13h4M6 17h4M16 9h2M16 13h2M16 17h2M2 21h20"/>',
  industries: '<path d="M2 21V11l6 4V11l6 4V5h4v16zM2 21h20"/>',
  news: '<path d="M4 5h13v14H6a2 2 0 01-2-2zM17 9h3v8a2 2 0 01-2 2M7 9h7M7 13h7M7 16h4"/>',
  save: '<path d="M5 3h11l3 3v15H5zM8 3v6h7V3M8 21v-7h8v7"/>',
  load: '<path d="M3 7h6l2 2h10v11H3zM12 17v-6M9 14l3-3 3 3"/>',
  newGame: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 015 .5c0 1.5-2.5 2-2.5 3.5M12 17v.01"/>',
  metro: '<circle cx="12" cy="12" r="9"/><path d="M8 16V8l4 5 4-5v8"/>',
  traffic: '<circle cx="12" cy="12" r="9"/><path d="M12 12l4-5M7 15h2M15 15h2"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
  goals: '<path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17l-6.1 3.6 1.4-6.8L2.2 9.1l6.9-.8z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  subsidies: '<circle cx="12" cy="12" r="9"/><path d="M14.5 9a3 3 0 0 0-5 1c0 3 5 2 5 5a3 3 0 0 1-5 1M12 6v2M12 16v2"/>',
  trade: '<path d="M9 20V7a3 3 0 0 1 6 0v13M7 20h10"/><path d="M3 10h15M15 7l3 3-3 3"/><path d="M21 15H6M9 12l-3 3 3 3"/>',
  budget: '<path d="M3 9l9-5 9 5H3zM6.5 9v9M12 9v9M17.5 9v9M4 18h16M3 21h18"/>',
  issues: '<path d="M12 3L2 20h20zM12 9v5M12 17v.01"/>',
  soundOn: '<path d="M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11"/>',
  soundOff: '<path d="M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6"/>',
  building: '<path d="M3 20h18M5 20V9l7-5 7 5v11M9 20v-6h6v6M9 11h6"/>',
  view: '<path d="M3 17h18M6 17a6 6 0 0112 0M12 4v3M5.6 7.6l2.1 2.1M18.4 7.6l-2.1 2.1M2 20h20"/>',
  nation: '<path d="M4 21V4M4 5h12l-2 4 2 4H4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>',
  utility_link: '<path d="M12 2v19M7 7h10M8 12h8M9 21l3-19 3 19M4 7l3 2M20 7l-3 2"/>',
  conduit: '<rect x="3" y="7" width="18" height="7" rx="3.5"/><circle cx="7" cy="10.5" r="1.2"/><circle cx="12" cy="10.5" r="1.2"/><circle cx="17" cy="10.5" r="1.2"/><path d="M5 18h14M16 15.5L19 18l-3 2.5"/>',
};

/**
 * Build an inline SVG icon element.
 * @param {string} name
 * @returns {SVGSVGElement}
 */
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = /** @type {SVGSVGElement} */ (document.createElementNS(NS, 'svg'));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = PATHS[name] || PATHS.query;
  return svg;
}
