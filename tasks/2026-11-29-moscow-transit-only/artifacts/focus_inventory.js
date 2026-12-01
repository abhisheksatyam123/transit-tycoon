// Moscow day-0 inventory with the shipped feature flags (runtime defaults: privateCars/metro/trams off).
import '../../../js/simulation/scenarios/moscowData.js';
import { Game } from '../../../js/simulation/game.js';
import { currentFeatures } from '../../../js/config/features.js';
import { getSetting } from '../../../js/simulation/settings.js';
const t0 = performance.now();
const g = Game.create({ scenario: 'moscow', seed: 1 });
const buildMs = Math.round(performance.now() - t0);
const s = g.state, by = (a, f) => a.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
let tunnel = 0, metroTiles = 0, tram = 0;
for (const t of s.map.tiles) { if (t.tunnel) tunnel++; if (t.metro) metroTiles++; if (t.tram) tram++; }
console.log('features', JSON.stringify(currentFeatures()), 'buildMs', buildMs);
console.log('vehicles', s.vehicles.length, JSON.stringify(by(s.vehicles, (v) => v.kind + (v.metroLine != null ? ':metro' : ''))));
console.log('metro lines', s.metro.lines.length, 'tiles tunnel', tunnel, 'metro-flag', metroTiles, 'tram', tram);
console.log('townTraffic', getSetting(s, 'townTraffic'), 'stored', s.settings.townTraffic);
for (let i = 0; i < 30 * 96; i++) g.step();
console.log('after 30 days cars', s.traffic.cars.length, 'vehicles running', s.vehicles.filter((v) => v.state === 'running').length, 'money', Math.round(s.company.money));
