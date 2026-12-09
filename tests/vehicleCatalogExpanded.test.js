import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  VEHICLE_MODELS,
  MODERN_FLEET_MODELS,
  ALL_VEHICLE_MODELS,
  MODEL_BY_ID,
} from '../js/config/vehicles.js';
import { CARGO_BY_ID } from '../js/config/cargos.js';
import { listModels } from '../js/simulation/queries.js';
import { purchasable } from '../js/simulation/vehicles.js';

/** Minimal state stub sufficient for listModels() era and optIn checks. */
function makeState(year, { tramTrack = false, trk = 0 } = {}) {
  return {
    date: { year, month: 1, day: 1 },
    inflation: { prices: 1, revenue: 1 },
    settings: { neverExpireVehicles: false },
    climate: 'temperate',
    industries: [],
    map: {
      width: 2,
      height: 2,
      tiles: [
        { tram: tramTrack ? 5 : 0, trk },
        {},
        {},
        {},
      ],
    },
  };
}

describe('Round 29 Track A — expanded player vehicle catalog', () => {
  test('MODERN_FLEET_MODELS has 24 models and merges cleanly without changing VEHICLE_MODELS', () => {
    assert.equal(VEHICLE_MODELS.length, 23);
    assert.equal(MODERN_FLEET_MODELS.length, 24);
    assert.equal(ALL_VEHICLE_MODELS.length, 133); // +4 Nation-only animal models (pack_mule, bullock_cart, horse_cart, ox_wagon)

    const byKind = new Map();
    for (const m of MODERN_FLEET_MODELS) {
      byKind.set(m.kind, (byKind.get(m.kind) || 0) + 1);
    }
    assert.deepEqual(Object.fromEntries(byKind), {
      bus: 6,
      truck: 6,
      tram: 4,
      engine: 4,
      ship: 2,
      aircraft: 2,
    });
  });

  test('all 124 models have unique IDs and are indexed in MODEL_BY_ID', () => {
    const ids = new Set(ALL_VEHICLE_MODELS.map((m) => m.id));
    assert.equal(ids.size, ALL_VEHICLE_MODELS.length);
    for (const m of MODERN_FLEET_MODELS) {
      assert.strictEqual(MODEL_BY_ID[m.id], m);
    }
  });

  test('every new model has valid stats, cargo IDs, and clean era bounds', () => {
    for (const m of MODERN_FLEET_MODELS) {
      assert.equal(typeof m.id, 'string');
      assert.ok(m.name && m.name.length > 0, `${m.id} has name`);
      assert.ok(m.cost > 0, `${m.id} cost > 0`);
      assert.ok(m.running > 0, `${m.id} running > 0`);
      assert.ok(m.speed > 0, `${m.id} speed > 0`);
      assert.ok(m.reliability > 0 && m.reliability <= 1, `${m.id} reliability in (0,1]`);
      assert.ok(Number.isInteger(m.introYear) && m.introYear >= 1900, `${m.id} valid introYear`);
      if (m.obsoleteYear !== undefined) {
        assert.ok(m.obsoleteYear > m.introYear, `${m.id} obsoleteYear > introYear`);
      }
      if (m.kind === 'engine') {
        assert.equal(m.capacity, 0, `${m.id} engine capacity is 0`);
        assert.ok(m.power > 0, `${m.id} engine power > 0`);
        assert.ok(m.weight > 0, `${m.id} engine weight > 0`);
        // 9b90aef: monorail/maglev engines carry the track type they need (railType 2/3); others carry none
        if (m.optIn === 'mono' || m.optIn === 'maglev') {
          assert.ok([2, 3].includes(m.railType), `${m.id} railType is monorail(2) or maglev(3)`);
        } else {
          assert.equal(m.railType, undefined, `${m.id} has no railType`);
        }
      } else {
        assert.ok(m.capacity > 0, `${m.id} capacity > 0`);
        assert.ok(Array.isArray(m.cargos) && m.cargos.length > 0, `${m.id} has cargos array`);
        for (const c of m.cargos) {
          assert.ok(CARGO_BY_ID[c], `${m.id} cargo ${c} exists in CARGO_BY_ID`);
        }
      }
      if (m.kind === 'tram') {
        assert.equal(m.optIn, 'tram', `${m.id} gated behind tram track`);
      }
    }

    // Ensure every role offered between 1920 and 2100 always retains a purchasable model
    const nonWagons = ALL_VEHICLE_MODELS.filter((m) => m.kind !== 'wagon');
    for (let y = 1920; y <= 2100; y++) {
      const roles = new Set(
        nonWagons
          .filter((m) => m.introYear <= y)
          .flatMap((m) => (m.cargos || ['-']).map((c) => `${m.kind}:${c}`)),
      );
      const buyable = new Set(
        nonWagons
          .filter((m) => purchasable(m, y))
          .flatMap((m) => (m.cargos || ['-']).map((c) => `${m.kind}:${c}`)),
      );
      for (const r of roles) {
        assert.ok(buyable.has(r), `Year ${y} missing buyable model for ${r}`);
      }
    }
  });

  test('listModels surfaces all 24 new models in depots in their appropriate eras', () => {
    // Buses in 1995 and 2025
    const buses1995 = new Set(listModels(makeState(1995), 'bus').map((m) => m.id));
    for (const id of ['bus_minishuttle', 'bus_doubledecker', 'bus_artic_brt', 'bus_express_coach']) {
      assert.ok(buses1995.has(id), `1995 bus depot includes ${id}`);
    }
    assert.ok(!buses1995.has('bus_lowfloor_ev'), 'bus_lowfloor_ev not available before 2012');

    const buses2025 = new Set(listModels(makeState(2025), 'bus').map((m) => m.id));
    for (const id of ['bus_artic_brt', 'bus_lowfloor_ev', 'bus_express_coach', 'bus_hydrogen']) {
      assert.ok(buses2025.has(id), `2025 bus depot includes ${id}`);
    }
    assert.ok(!buses2025.has('bus_doubledecker'), 'bus_doubledecker obsolete by 2025');

    // Trucks in 2020
    const trucks2020 = new Set(listModels(makeState(2020), 'truck').map((m) => m.id));
    for (const id of [
      'trk_reefer_food',
      'trk_mining_dumper',
      'trk_steel_flatbed',
      'trk_concrete_mixer',
      'trk_container_semi',
      'trk_ev_courier',
    ]) {
      assert.ok(trucks2020.has(id), `2020 truck depot includes ${id}`);
    }

    // Trams hidden without tram track, visible with tram track in their eras
    const roadNoTram = listModels(makeState(2025, { tramTrack: false }), 'road');
    assert.equal(roadNoTram.some((m) => m.kind === 'tram'), false);

    const trams1950 = new Set(listModels(makeState(1950, { tramTrack: true }), 'road').map((m) => m.id));
    assert.ok(trams1950.has('tram_heritage'), '1950 tram depot includes tram_heritage');

    const trams2025 = new Set(listModels(makeState(2025, { tramTrack: true }), 'road').map((m) => m.id));
    for (const id of ['tram_lowfloor', 'tram_metro_lrt', 'tram_highcap']) {
      assert.ok(trams2025.has(id), `2025 tram depot includes ${id}`);
    }
    assert.ok(!trams2025.has('tram_heritage'), 'tram_heritage obsolete by 2025');

    // Engines in 1995 and 2025
    const engines1995 = new Set(listModels(makeState(1995), 'engine').map((m) => m.id));
    for (const id of ['eng_metro_emu', 'eng_shinkansen', 'eng_heavy_freight']) {
      assert.ok(engines1995.has(id), `1995 rail depot includes ${id}`);
    }
    assert.ok(!engines1995.has('eng_maglev_x'), 'eng_maglev_x not available before 2024');

    const engines2025 = new Set(listModels(makeState(2025), 'engine').map((m) => m.id));
    for (const id of ['eng_shinkansen', 'eng_heavy_freight']) {
      assert.ok(engines2025.has(id), `2025 rail depot includes ${id}`);
    }
    // eng_maglev_x is optIn 'maglev' (9b90aef): only listed once maglev track (trk 3) exists on the map
    assert.ok(!engines2025.has('eng_maglev_x'), 'eng_maglev_x hidden without maglev track');
    const engines2025Maglev = new Set(listModels(makeState(2025, { trk: 3 }), 'engine').map((m) => m.id));
    assert.ok(engines2025Maglev.has('eng_maglev_x'), '2025 rail depot includes eng_maglev_x with maglev track');

    // Ships in 2000
    const ships2000 = new Set(listModels(makeState(2000), 'ship').map((m) => m.id));
    assert.ok(ships2000.has('ship_hydrofoil'), '2000 ship depot includes ship_hydrofoil');
    assert.ok(ships2000.has('ship_panamax'), '2000 ship depot includes ship_panamax');

    // Aircraft in 2020
    const air2020 = new Set(listModels(makeState(2020), 'aircraft').map((m) => m.id));
    assert.ok(air2020.has('air_turboprop'), '2020 hangar includes air_turboprop');
    assert.ok(air2020.has('air_widebody_ng'), '2020 hangar includes air_widebody_ng');
  });
});
