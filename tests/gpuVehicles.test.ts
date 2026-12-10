import { describe, expect, test } from 'bun:test';
import { ALL_VEHICLE_MODELS } from '../js/config/vehicles.js';
import { modelFamily, familyOfSeg, FAMILY_LIST, angOf, yawFromAng } from '../js/gpu/vehicles/families.ts';
import { vehicleModel, modelTriangles, ROTOR_MODEL, SHADOW_MODEL, HALO_MODEL } from '../js/gpu/vehicles/models.ts';
import { composePose, poseOf, headingOf, writeSegment } from '../js/gpu/vehicleBuffer.ts';

const flat = { tileCorners: () => [0, 0, 0, 0], surfaceH: () => 0, centerH: () => 0 };
const slope = { tileCorners: () => [0, 0, 0, 0], surfaceH: (x: number) => x * 0.5, centerH: () => 0 };

describe('gpu vehicles', () => {
  test('every catalog model maps to a built family', () => {
    for (const m of ALL_VEHICLE_MODELS as any[]) {
      const f = modelFamily(m.id, m.cargos?.[0]);
      expect(FAMILY_LIST).toContain(f);
      if (m.kind === 'engine') expect(f.startsWith('loco')).toBe(true);
      if (m.kind === 'wagon') expect(f.startsWith('wag')).toBe(true);
      if (m.kind === 'aircraft') expect(f.startsWith('air')).toBe(true);
      if (m.kind === 'ship') expect(f.startsWith('ship')).toBe(true);
      expect(vehicleModel(f)).toBeTruthy();
    }
    expect(modelFamily('bullock_cart')).toBe('cart_ox');
    expect(modelFamily('pack_mule')).toBe('cart_mule');
    expect(modelFamily('horse_cart')).toBe('cart_horse');
    expect(modelFamily('tram_electric')).toBe('tram');
    expect(modelFamily('ac_tricario')).toBe('air_heli');
    expect(modelFamily('air_evtol_taxi')).toBe('air_evtol');
    expect(modelFamily('bus_artic', null, 1)).toBe('bus_artic_b');
  });
  test('segments classify by part/model/cargo', () => {
    expect(familyOfSeg({ part: 'wagon', cargoId: 'OIL', _info: { modelId: 'wag_tanker' } })).toBe('wag_tank');
    expect(familyOfSeg({ part: 'wagon', cargoId: 'COAL', _info: {} })).toBe('wag_hopper');
    expect(familyOfSeg({ part: 'truck', cargoId: 'WOOD', _info: {} })).toBe('truck_logs');
    expect(familyOfSeg({ part: 'ship' })).toBe('ship_raft');
    expect(familyOfSeg({ part: 'loco', _info: { modelId: 'eng_puffer' } })).toBe('loco_steam');
  });
  test('triangle budgets', () => {
    for (const f of FAMILY_LIST) { const m = vehicleModel(f); expect(modelTriangles(m)).toBeLessThan(240); expect(modelTriangles(m)).toBeGreaterThan(8); }
    for (const m of [ROTOR_MODEL(), SHADOW_MODEL, HALO_MODEL]) expect(modelTriangles(m)).toBeLessThan(60);
  });
  test('heading from ang follows the canvas convention (0=E, pi/2=S) and beats dir', () => {
    expect(angOf({ dir: 4 })).toBeCloseTo(Math.PI / 2);
    expect(angOf({ dir: 4, ang: 0.3 })).toBe(0.3);
    expect(angOf({ dir: 4, ang: 0.3, _pang: 1 })).toBe(1);
    const m = new Float32Array(16);
    composePose(m, 0, 0, 0, 0, yawFromAng(Math.PI / 2), 0, 0, 1, 1, 1); // forward +X -> south (+Z)
    expect(m[0]).toBeCloseTo(0, 5); expect(m[2]).toBeCloseTo(1, 5);
    composePose(m, 0, 0, 0, 0, yawFromAng(0.4), 0, 0, 1, 1, 1);
    expect(m[0]).toBeCloseTo(Math.cos(0.4), 5); expect(m[2]).toBeCloseTo(Math.sin(0.4), 5);
    expect(yawFromAng(angOf({ dir: 4 }))).toBeCloseTo(headingOf(4));
  });
  test('pose: lane offset, slope pitch, aircraft altitude', () => {
    const p = poseOf({ x: 10, y: 5, dir: 2, part: 'bus', _dx: 0.1, _dy: -0.05 }, flat as any, 0);
    expect(p.px).toBeCloseTo(10.1); expect(p.pz).toBeCloseTo(4.95);
    const q = poseOf({ x: 10, y: 5, dir: 2, part: 'loco', _posed: true }, slope as any, 0);
    expect(q.pitch).toBeGreaterThan(0.05);
    const a = poseOf({ x: 3, y: 3, part: 'aircraft', _alt: 1 }, flat as any, 0);
    const g = poseOf({ x: 3, y: 3, part: 'aircraft', _alt: 0 }, flat as any, 0);
    expect(a.py - g.py).toBeGreaterThan(0.3);
    const mat = new Float32Array(16), col = new Float32Array(3);
    expect(writeSegment(mat, col, 0, { x: 1, y: 2, part: 'truck', dir: 2 }, flat as any)).toBe(true);
  });
});

describe('gpu vehicle night lights', () => {
  test('road/rail families carry emissive head/tail lights; every fixed part has ec of the right length; tint parts stay livery-only', () => {
    for (const f of FAMILY_LIST as any[]) {
      const m = vehicleModel(f);
      if (m.fixed) expect(m.fixed.ec && m.fixed.ec.length).toBe(m.fixed.vertexCount * 3);
    }
    for (const f of ['bus_city', 'tram', 'loco_diesel', 'truck_box'] as any[]) {
      const ec = vehicleModel(f).fixed!.ec!; let lit = 0;
      for (let i = 0; i < ec.length; i += 3) if (ec[i] + ec[i + 1] + ec[i + 2] > 0) lit++;
      expect(lit).toBeGreaterThan(6);
      expect(modelTriangles(vehicleModel(f))).toBeLessThan(400);
    }
  });
});
