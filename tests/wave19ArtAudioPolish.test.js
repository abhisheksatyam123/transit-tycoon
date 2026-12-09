/**
 * Wave 19B Art, Visual Polish & Audio-Visual Immersion verification suite.
 * Covers:
 *  1. Isometric overlay alignment (+16px fix), heating overlay mode, and nationBuildings coverage.
 *  2. Electric/EV traction particle & departure SFX alignment + diesel/maglev train silhouettes.
 *  3. nationSfx AudioContext singleton reuse and mute/volume honoring.
 *  4. soundscape.js computeWeatherParams blizzard wind-howl profile for heavy_blizzard.
 */
import { describe, test, expect } from 'bun:test';
import { tileToScreen, HALF_W, HALF_H } from '../js/renderer/iso.js';
import {
  UTILITY_OVERLAY_MODES,
  collectUtilityOverlayItems,
  drawUtilityOverlay,
} from '../js/renderer/layers/utilityOverlays.js';
import { drawEnvironmentOverlay } from '../js/renderer/layers/environmentOverlay.js';
import { drawBottlenecks } from '../js/renderer/layers/bottlenecks.js';
import { classifyTrainTraction } from '../js/renderer/trainAnim.js';
import { VehicleFx, setFxOn, setReduceMotion } from '../js/renderer/vehicleFx.js';
import { KIND_DARK, KIND_SPARK, KIND_EXHAUST } from '../js/renderer/particles.js';
import { ENGINE_FAMILY } from '../js/renderer/sprites/trains.js';
import { MODEL_BY_ID } from '../js/config/vehicles.js';
import { trainDepartureSound, setMuted, setSfxVolume } from '../js/audio/sfx.js';
import {
  playNationConstructionSfx,
  playEraAdvanceFanfare,
  playResearchCompleteChime,
} from '../js/audio/nationSfx.js';
import { computeWeatherParams } from '../js/ui/soundscape.js';

/** Minimal recording Canvas 2D context for verifying exact path coordinates. */
function makeRecordingCtx() {
  const ops = [];
  return {
    ops,
    save() {},
    restore() {},
    beginPath() { ops.push({ op: 'beginPath' }); },
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    arc(x, y, r) { ops.push({ op: 'arc', x, y, r }); },
    closePath() {},
    fill() {},
    stroke() {},
    fillText(text, x, y) { ops.push({ op: 'fillText', text, x, y }); },
  };
}

describe('1. Isometric overlay alignment, heating mode & nationBuildings', () => {
  test('UTILITY_OVERLAY_MODES includes heating and collects heating_plant + cold homes + nationBuildings', () => {
    expect(UTILITY_OVERLAY_MODES).toContain('heating');

    const state = {
      date: { year: 1965, month: 0 }, // January (winter)
      map: { width: 40, height: 40, tiles: Array.from({ length: 1600 }, () => ({ height: 0 })) },
      cityBuildings: [
        { id: 1, buildingId: 'heating_plant', stage: 3, originX: 5, originY: 5, lastRan: true },
        { id: 2, buildingId: 'panel_block', stage: 3, originX: 8, originY: 6, pop: 120 },
        { id: 3, buildingId: 'panel_block', stage: 3, originX: 35, originY: 35, pop: 120 },
      ],
      nationBuildings: [
        { id: 101, buildingId: 'coal_power_plant', x: 10, y: 10, lastRan: true },
      ],
    };

    const items = collectUtilityOverlayItems(state, 'heating');
    const plantIds = items.filter((it) => it.kind === 'heating_plant').map((it) => it.buildingId);
    expect(plantIds).toContain(1);
    expect(plantIds).toContain(101);

    const heatedHome = items.find((it) => it.buildingId === 2);
    const coldHome = items.find((it) => it.buildingId === 3);
    expect(heatedHome.status).toBe('ok');
    expect(coldHome.status).toBe('critical');
    expect(coldHome.label).toBe('COLD!');
  });

  test('utilityOverlays, environmentOverlay, and bottlenecks center diamonds on tileToScreen (p.y - HALF_H .. p.y + HALF_H)', () => {
    const tx = 4;
    const ty = 6;
    const p = tileToScreen(tx, ty, 0);

    // 1) utilityOverlays
    const uCtx = makeRecordingCtx();
    const uState = {
      map: { width: 12, height: 12, tiles: Array.from({ length: 144 }, () => ({ height: 0 })) },
      cityBuildings: [{ id: 10, buildingId: 'heating_plant', stage: 3, originX: tx, originY: ty, lastRan: true }],
    };
    drawUtilityOverlay(uCtx, uState, { centerH: () => 0 }, { mode: 'heating' });
    const uMoveIdx = uCtx.ops.findIndex((o) => o.op === 'moveTo' && o.x === p.x && o.y === p.y - HALF_H);
    expect(uMoveIdx).toBeGreaterThan(-1);
    const uMove = uCtx.ops[uMoveIdx];
    const uLines = uCtx.ops.slice(uMoveIdx + 1).filter((o) => o.op === 'lineTo').slice(0, 3);
    expect(uMove).toEqual({ op: 'moveTo', x: p.x, y: p.y - HALF_H });
    expect(uLines[0]).toEqual({ op: 'lineTo', x: p.x + HALF_W, y: p.y });
    expect(uLines[1]).toEqual({ op: 'lineTo', x: p.x, y: p.y + HALF_H });
    expect(uLines[2]).toEqual({ op: 'lineTo', x: p.x - HALF_W, y: p.y });

    // 2) environmentOverlay
    const eCtx = makeRecordingCtx();
    const envNoise = new Uint8Array(144);
    const envPoll = new Uint8Array(144);
    envNoise[ty * 12 + tx] = 80;
    drawEnvironmentOverlay(eCtx, uState, null, {
      mode: 'noise',
      envMap: { width: 12, height: 12, noise: envNoise, pollution: envPoll },
    });
    const eMove = eCtx.ops.find((o) => o.op === 'moveTo');
    const eLines = eCtx.ops.filter((o) => o.op === 'lineTo').slice(0, 3);
    expect(eMove).toEqual({ op: 'moveTo', x: p.x, y: p.y - HALF_H });
    expect(eLines[1]).toEqual({ op: 'lineTo', x: p.x, y: p.y + HALF_H });

    // 3) bottlenecks (station diamond + vehicle ring)
    const bCtx = makeRecordingCtx();
    const bGame = {
      state: {
        map: uState.map,
        stations: [{ id: 1, x: tx, y: ty, cargo: { PASS: [{ amount: 250 }] }, rating: {} }],
        vehicles: [{ id: 2, tx, ty, state: 'broken' }],
      },
    };
    drawBottlenecks(bCtx, bGame, null, { x0: 0, y0: 0, x1: 11, y1: 11 });
    const bMove = bCtx.ops.find((o) => o.op === 'moveTo');
    const bArc = bCtx.ops.find((o) => o.op === 'arc');
    expect(bMove).toEqual({ op: 'moveTo', x: p.x, y: p.y - HALF_H });
    expect(bArc.x).toBe(p.x);
    expect(bArc.y).toBe(p.y - 4);
  });
});

describe('2. Electric/EV traction FX, departure SFX & train silhouettes', () => {
  test('classifyTrainTraction and trainDepartureSound treat shinkansen, heavy_freight, and metro_emu as electric', () => {
    for (const id of ['eng_shinkansen', 'eng_heavy_freight', 'eng_metro_emu']) {
      const model = MODEL_BY_ID[id];
      expect(model).toBeTruthy();
      expect(classifyTrainTraction({ modelId: id }, model).traction).toBe('electric');
      expect(trainDepartureSound(model)).toBe('depart_electric');
    }
  });

  test('ENGINE_FAMILY maps eng_arrow to diesel and maglev models to bogie-less maglev family', () => {
    expect(ENGINE_FAMILY.eng_arrow).toBe('diesel');
    for (const id of ['eng_maglev_lev1', 'eng_maglev_lev2', 'eng_maglev_lev3', 'eng_maglev_x']) {
      expect(ENGINE_FAMILY[id]).toBe('maglev');
    }
  });

  test('VehicleFx emits KIND_SPARK (never KIND_DARK) for electric trains and zero KIND_EXHAUST for EVs', () => {
    setFxOn(true);
    setReduceMotion(false);
    const fx = new VehicleFx();
    const tiles = [{ height: 0, elec: true }];

    const makeSmokeSink = (rndVal) => {
      const kinds = [];
      return {
        kinds,
        rnd: () => rndVal,
        add(_x, _y, _size, kind) { kinds.push(kind); return true; },
      };
    };

    // Electric train on electrified tile emits cyan KIND_SPARK, not black diesel smoke
    const smokeTrain = makeSmokeSink(0.1);
    fx.begin(tiles, 1, 8);
    fx.segment(
      smokeTrain,
      { part: 'loco', _run: true, x: 0, y: 0, _info: { id: 1, kind: 'train', state: 'running', speed: 0.1, modelId: 'eng_shinkansen' } },
      100,
      100,
      true,
    );
    expect(smokeTrain.kinds).toContain(KIND_SPARK);
    expect(smokeTrain.kinds).not.toContain(KIND_DARK);

    // Zero-emission EVs emit zero tailpipe KIND_EXHAUST
    for (const evId of ['bus_robo_pod', 'trk_robo_hauler', 'bus_lowfloor_ev', 'trk_ev_courier']) {
      const smokeEv = makeSmokeSink(0.01);
      const part = evId.startsWith('bus_') ? 'bus' : 'truck';
      fx.begin(tiles, 1, 16);
      fx.segment(
        smokeEv,
        { part, _run: true, x: 0, y: 0, _info: { id: 99, kind: 'road', state: 'running', speed: 0.08, modelId: evId } },
        100,
        100,
        true,
      );
      expect(smokeEv.kinds).not.toContain(KIND_EXHAUST);
    }
  });
});

describe('3. nationSfx AudioContext reuse & mute/volume honoring', () => {
  test('reuses a single AudioContext across repeated calls and honors mute state', () => {
    const origAC = globalThis.AudioContext;
    const origWebkit = globalThis.webkitAudioContext;
    let ctorCalls = 0;

    class MockAudioContext {
      constructor() {
        ctorCalls++;
        this.state = 'running';
        this.currentTime = 0;
        this.sampleRate = 44100;
        this.destination = { kind: 'dest' };
      }
      createOscillator() {
        return {
          type: 'sine',
          frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {},
          start() {},
          stop() {},
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {},
        };
      }
    }

    globalThis.AudioContext = MockAudioContext;
    delete globalThis.webkitAudioContext;

    try {
      setMuted(false);
      setSfxVolume(100);

      const r1 = playNationConstructionSfx('stone');
      const r2 = playEraAdvanceFanfare(2);
      const r3 = playResearchCompleteChime();

      expect(r1.played).toBe(true);
      expect(r2.played).toBe(true);
      expect(r3.played).toBe(true);
      expect(ctorCalls).toBe(1);

      // Mute suppresses all nationSfx triggers
      setMuted(true);
      expect(playNationConstructionSfx('industrial').played).toBe(false);
      expect(playEraAdvanceFanfare(3).played).toBe(false);
      expect(playResearchCompleteChime().played).toBe(false);
    } finally {
      setMuted(false);
      setSfxVolume(100);
      if (origAC !== undefined) globalThis.AudioContext = origAC;
      else delete globalThis.AudioContext;
      if (origWebkit !== undefined) globalThis.webkitAudioContext = origWebkit;
    }
  });
});

describe('4. soundscape.js heavy_blizzard wind-howl profile', () => {
  test('computeWeatherParams produces a distinct resonant blizzard profile for heavy_blizzard', () => {
    const snow = computeWeatherParams({ kind: 'snow', intensity: 0.7 });
    const blizzard = computeWeatherParams(
      { kind: 'snow', intensity: 0.7, tick: 40 },
      { id: 'heavy_blizzard' },
    );

    expect(blizzard.blizzard).toBe(true);
    expect(blizzard.filterType).toBe('bandpass');
    expect(blizzard.q).toBeGreaterThan(snow.q * 2);
    expect(blizzard.gain).toBeGreaterThan(snow.gain);
  });
});
