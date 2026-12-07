/**
 * Creative Nation Immersion Track tests:
 * - Pure-Code Era Foley/Fanfare Web Audio Synthesizer (`js/audio/nationSfx.js`)
 * - Deterministic National Milestone Chronicle (`js/simulation/nationChronicle.js`)
 */
import { describe, test, expect } from 'bun:test';
import {
  ERA_SOUND_PROFILES,
  playNationConstructionSfx,
  playEraAdvanceFanfare,
  playResearchCompleteChime,
} from '../js/audio/nationSfx.js';
import {
  NATION_MILESTONES,
  initNationChronicle,
  evaluateNationChronicle,
} from '../js/simulation/nationChronicle.js';

/** Create a deterministic mock Web Audio API AudioContext for headless verification. */
function createMockAudioContext() {
  const oscillators = [];
  const gains = [];
  const bufferSources = [];
  const filters = [];
  const destination = { kind: 'destination' };

  function makeParam(initial = 0) {
    const events = [];
    return {
      value: initial,
      events,
      setValueAtTime(v, t) {
        this.value = v;
        events.push({ op: 'set', v, t });
      },
      exponentialRampToValueAtTime(v, t) {
        this.value = v;
        events.push({ op: 'exp', v, t });
      },
      linearRampToValueAtTime(v, t) {
        this.value = v;
        events.push({ op: 'lin', v, t });
      },
    };
  }

  return {
    currentTime: 1.5,
    sampleRate: 44100,
    destination,
    oscillators,
    gains,
    bufferSources,
    filters,
    createOscillator() {
      const node = {
        kind: 'oscillator',
        type: 'sine',
        frequency: makeParam(440),
        connectedTo: [],
        startedAt: null,
        stoppedAt: null,
        connect(target) {
          this.connectedTo.push(target);
          return target;
        },
        start(t = 0) {
          this.startedAt = t;
        },
        stop(t = 0) {
          this.stoppedAt = t;
        },
      };
      oscillators.push(node);
      return node;
    },
    createGain() {
      const node = {
        kind: 'gain',
        gain: makeParam(1),
        connectedTo: [],
        connect(target) {
          this.connectedTo.push(target);
          return target;
        },
      };
      gains.push(node);
      return node;
    },
    createBuffer(channels, length, sampleRate) {
      const data = new Float32Array(length);
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData() {
          return data;
        },
      };
    },
    createBufferSource() {
      const node = {
        kind: 'bufferSource',
        buffer: null,
        connectedTo: [],
        startedAt: null,
        connect(target) {
          this.connectedTo.push(target);
          return target;
        },
        start(t = 0) {
          this.startedAt = t;
        },
      };
      bufferSources.push(node);
      return node;
    },
    createBiquadFilter() {
      const node = {
        kind: 'biquadFilter',
        type: 'lowpass',
        frequency: makeParam(1000),
        Q: makeParam(1),
        connectedTo: [],
        connect(target) {
          this.connectedTo.push(target);
          return target;
        },
      };
      filters.push(node);
      return node;
    },
  };
}

describe('nationSfx pure-code Web Audio synthesizer', () => {
  const CANONICAL_ERAS = [
    'stone',
    'bronze_iron',
    'medieval_steam',
    'industrial',
    'electrical_oil',
    'modern',
  ];

  test('ERA_SOUND_PROFILES defines acoustic synthesis parameters for all 6 eras', () => {
    expect(Object.keys(ERA_SOUND_PROFILES)).toEqual(CANONICAL_ERAS);
    for (const eraId of CANONICAL_ERAS) {
      const p = ERA_SOUND_PROFILES[eraId];
      expect(p.id).toBe(eraId);
      expect(typeof p.carrierFreq).toBe('number');
      expect(p.carrierFreq > 0).toBe(true);
      expect(typeof p.waveform).toBe('string');
      expect(typeof p.decay).toBe('number');
      expect(p.decay > 0).toBe(true);
      expect(Array.isArray(p.harmonicChord)).toBe(true);
      expect(p.harmonicChord.length >= 3).toBe(true);
    }
  });

  test('playNationConstructionSfx creates real oscillator and gain nodes across all 6 eras', () => {
    for (const eraId of CANONICAL_ERAS) {
      const mockCtx = createMockAudioContext();
      const res = playNationConstructionSfx(eraId, mockCtx);

      expect(res.played).toBe(true);
      expect(res.eraId).toBe(eraId);
      expect(res.nodesCreated >= 4).toBe(true);
      expect(mockCtx.oscillators.length >= 2).toBe(true);
      expect(mockCtx.gains.length >= 2).toBe(true);

      for (const osc of mockCtx.oscillators) {
        expect(osc.startedAt !== null).toBe(true);
        expect(osc.stoppedAt > osc.startedAt).toBe(true);
        expect(osc.connectedTo.length).toBe(1);
      }
      for (const g of mockCtx.gains) {
        expect(g.connectedTo).toContain(mockCtx.destination);
      }
    }
  });

  test('playNationConstructionSfx resolves nationEras.js alias IDs cleanly', () => {
    const mockCtx = createMockAudioContext();
    const res = playNationConstructionSfx('stone_age', mockCtx);
    expect(res.played).toBe(true);
    expect(res.eraId).toBe('stone');
    expect(res.nodesCreated > 0).toBe(true);
  });

  test('playEraAdvanceFanfare synthesizes rising harmonic arpeggio across eraIndex 0..5', () => {
    let prevStartFreq = 0;
    for (let eraIdx = 0; eraIdx <= 5; eraIdx++) {
      const mockCtx = createMockAudioContext();
      const res = playEraAdvanceFanfare(eraIdx, mockCtx);

      expect(res.played).toBe(true);
      expect(res.eraIndex).toBe(eraIdx);
      expect(res.notesPlayed >= 4).toBe(true);
      expect(mockCtx.oscillators.length).toBe(res.notesPlayed * 2);
      expect(mockCtx.gains.length).toBe(res.notesPlayed * 2);

      const firstLeadFreq = mockCtx.oscillators[0].frequency.events[0].v;
      expect(firstLeadFreq > prevStartFreq).toBe(true);
      prevStartFreq = firstLeadFreq;
    }

    // Clamps out-of-range era indices safely
    const highCtx = createMockAudioContext();
    const highRes = playEraAdvanceFanfare(99, highCtx);
    expect(highRes.played).toBe(true);
    expect(highRes.eraIndex).toBe(5);
  });

  test('playResearchCompleteChime synthesizes a crisp 3-note drafting-room bell chime', () => {
    const mockCtx = createMockAudioContext();
    const res = playResearchCompleteChime(mockCtx);

    expect(res.played).toBe(true);
    expect(res.notesPlayed).toBe(3);
    expect(mockCtx.oscillators.length).toBe(6);
    expect(mockCtx.gains.length).toBe(6);
    expect(mockCtx.oscillators[0].startedAt < mockCtx.oscillators[2].startedAt).toBe(true);
    expect(mockCtx.oscillators[2].startedAt < mockCtx.oscillators[4].startedAt).toBe(true);
  });

  test('headless safety: returns played: false when audioCtx is null and no global AudioContext exists', () => {
    const origAC = globalThis.AudioContext;
    const origWebkitAC = globalThis.webkitAudioContext;
    delete globalThis.AudioContext;
    delete globalThis.webkitAudioContext;

    try {
      const sfxRes = playNationConstructionSfx('industrial', null);
      expect(sfxRes).toEqual({ played: false, eraId: 'industrial', nodesCreated: 0 });

      const fanfareRes = playEraAdvanceFanfare(3, null);
      expect(fanfareRes).toEqual({ played: false, eraIndex: 3, notesPlayed: 0 });

      const chimeRes = playResearchCompleteChime(null);
      expect(chimeRes).toEqual({ played: false, notesPlayed: 0 });
    } finally {
      if (origAC !== undefined) globalThis.AudioContext = origAC;
      if (origWebkitAC !== undefined) globalThis.webkitAudioContext = origWebkitAC;
    }
  });
});

describe('nationChronicle deterministic historical milestones', () => {
  function makeNationState(overrides = {}) {
    return {
      day: 1,
      year: 1900,
      nation: {
        enabled: true,
        era: 'stone_age',
        researchPoints: 0,
        rp: 0,
        totalRp: 0,
        unlocked: ['foraging_stone'],
      },
      nationBuildings: [],
      nationPop: { total: 20, uneducated: 20, basicEducated: 0, universityEducated: 0 },
      ...overrides,
    };
  }

  test('exports at least 10 historical milestones with required IDs and positive RP bonuses', () => {
    expect(NATION_MILESTONES.length >= 10).toBe(true);
    const ids = NATION_MILESTONES.map((m) => m.id);
    const required = [
      'first_extractor',
      'first_housing',
      'first_school',
      'first_university',
      'first_research_lab',
      'pop_50',
      'pop_150',
      'era_bronze_iron',
      'era_industrial',
      'era_modern',
    ];
    for (const id of required) {
      expect(ids).toContain(id);
    }
    for (const m of NATION_MILESTONES) {
      expect(typeof m.title).toBe('string');
      expect(m.title.length > 0).toBe(true);
      expect(typeof m.summary).toBe('string');
      expect(m.summary.length > 0).toBe(true);
      expect(typeof m.rpBonus).toBe('number');
      expect(m.rpBonus > 0).toBe(true);
    }
  });

  test('initNationChronicle is idempotent and preserves existing chronicle history', () => {
    const state = {};
    initNationChronicle(state);
    expect(state.nationChronicle).toEqual([]);
    expect(state.nationMilestonesUnlocked).toEqual([]);

    state.nationChronicle.push({ id: 'first_extractor', title: 'Test' });
    state.nationMilestonesUnlocked.push('first_extractor');
    initNationChronicle(state);
    expect(state.nationChronicle.length).toBe(1);
    expect(state.nationMilestonesUnlocked).toEqual(['first_extractor']);
  });

  test('unlocks building, population, and era milestones once, awards rpBonus, and records chronological entries', () => {
    const state = makeNationState({ day: 5, year: 1900 });

    // Under-construction buildings must not trigger milestones
    state.nationBuildings.push(
      { id: 'b1', buildingId: 'timber_camp', category: 'extraction', stage: 1 },
      { id: 'b2', buildingId: 'mudbrick_huts', category: 'housing', completed: false }
    );
    expect(evaluateNationChronicle(state)).toEqual([]);
    expect(state.nation.researchPoints).toBe(0);

    // Day 10: Complete first extractor and first housing
    state.day = 10;
    state.nationBuildings[0].stage = 3;
    state.nationBuildings[1].completed = true;
    const batch1 = evaluateNationChronicle(state);
    expect(batch1.map((e) => e.id)).toEqual(['first_extractor', 'first_housing']);
    expect(batch1[0].day).toBe(10);
    expect(batch1[0].year).toBe(1900);
    expect(batch1[0].eraId).toBe('stone_age');
    const expectedRp1 = batch1.reduce((sum, e) => sum + e.rpBonus, 0);
    expect(state.nation.researchPoints).toBe(expectedRp1);

    // Re-evaluating with same state must NEVER fire duplicates or double-award RP
    expect(evaluateNationChronicle(state)).toEqual([]);
    expect(state.nation.researchPoints).toBe(expectedRp1);

    // Day 24: Population reaches 50 and nation enters Bronze & Iron era
    state.day = 24;
    state.year = 1901;
    state.nationPop.total = 50;
    state.nation.era = 'bronze_iron';
    const batch2 = evaluateNationChronicle(state);
    expect(batch2.map((e) => e.id)).toEqual(['pop_50', 'era_bronze_iron']);
    expect(batch2[0].day).toBe(24);
    expect(batch2[0].year).toBe(1901);
    expect(batch2[0].eraId).toBe('bronze_iron');
    const expectedRp2 = expectedRp1 + batch2.reduce((sum, e) => sum + e.rpBonus, 0);
    expect(state.nation.researchPoints).toBe(expectedRp2);

    // Day 40: Build school, university, research lab, hit pop 150, reach Industrial & Modern eras
    state.day = 40;
    state.year = 1910;
    state.nationBuildings.push(
      { id: 'b3', buildingId: 'masonry_school', category: 'education', educationTier: 'basic', stage: 3 },
      { id: 'b4', buildingId: 'technical_university', category: 'education', educationTier: 'university', stage: 3 },
      { id: 'b5', buildingId: 'research_institute', category: 'research', stage: 3 }
    );
    state.nationPop.total = 155;
    state.nation.era = 'modern_industrial';
    const batch3 = evaluateNationChronicle(state);
    expect(batch3.map((e) => e.id)).toEqual([
      'first_school',
      'first_university',
      'first_research_lab',
      'pop_150',
      'era_industrial',
      'era_modern',
    ]);
    const totalExpectedRp = expectedRp2 + batch3.reduce((sum, e) => sum + e.rpBonus, 0);
    expect(state.nation.researchPoints).toBe(totalExpectedRp);

    // Chronicle retains exact chronological order across all 10 milestones
    expect(state.nationChronicle.length).toBe(10);
    expect(state.nationMilestonesUnlocked.length).toBe(10);
    expect(state.nationChronicle[0].day <= state.nationChronicle[2].day).toBe(true);
    expect(state.nationChronicle[2].day <= state.nationChronicle[4].day).toBe(true);

    // Final re-evaluation yields nothing
    expect(evaluateNationChronicle(state)).toEqual([]);
    expect(state.nation.researchPoints).toBe(totalExpectedRp);
  });

  test('handles states without state.nation gracefully without throwing', () => {
    const bareState = {
      day: 3,
      year: 1920,
      nationBuildings: [{ id: 'x1', buildingId: 'timber_camp', category: 'extraction', stage: 3 }],
      nationPop: { total: 55 },
    };
    const unlocked = evaluateNationChronicle(bareState);
    expect(unlocked.map((e) => e.id)).toEqual(['first_extractor', 'pop_50']);
    expect(bareState.nationChronicle.length).toBe(2);
  });
});
