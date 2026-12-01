import { test, expect, describe } from 'bun:test';
import { compareToReal, formatComparison, REAL_MOSCOW, REAL_MOSCOW_SOURCE } from '../tools/moscow/realCompare.js';

const row = (res, key) => res.rows.find((r) => r.key === key);

function fakeState(extra = {}) {
  return {
    map: { width: 10, height: 20, tiles: [] },
    towns: [{ population: 1000 }, { population: 3000 }, { population: 500 }],
    vehicles: [
      { kind: 'train', modelId: 'eng_comet', metroLine: 'M1', wagons: 3 },
      { kind: 'train', modelId: 'eng_comet', metroLine: 'M1', wagons: [{}, {}, {}, {}] },
      { kind: 'train', modelId: 'eng_comet', metroLine: 'M2', wagons: 2 },
      { kind: 'train', modelId: 'eng_diesel', metroLine: null, wagons: 0 },
      { kind: 'train', modelId: 'eng_diesel', wagons: 4 },
      { kind: 'road', modelId: 'bus_city' },
      { kind: 'road', modelId: 'bus_electric' },
      { kind: 'road', modelId: 'tram_old' },
      { kind: 'road', modelId: 'truck_van' },
      { kind: 'aircraft', modelId: 'plane' },
      { kind: 'ship', modelId: 'boat' },
    ],
    ...extra,
  };
}

describe('compareToReal rows', () => {
  test('population, area, lines, trainsets, cars', () => {
    const res = compareToReal(fakeState(), { tileMeters: 100 });
    expect(row(res, 'population').game).toBe(4500);
    expect(row(res, 'population').real).toBe(REAL_MOSCOW.population.value);
    expect(row(res, 'areaKm2').game).toBeCloseTo(10 * 20 * 100 * 100 / 1e6, 9);
    expect(row(res, 'metroLines').game).toBe(2);
    expect(row(res, 'metroTrainsets').game).toBe(3);
    // wagons: 3 (number) + 4 (array) + 2 (number) = 9; the wagons=0 non-metro train is not counted
    expect(row(res, 'metroCars').game).toBe(9);
  });

  test('metro cars: minimum 1 per train and array/number forms', () => {
    const st = fakeState({ vehicles: [
      { kind: 'train', metroLine: 'A', wagons: 0 },
      { kind: 'train', metroLine: 'A', wagons: [] },
      { kind: 'train', metroLine: 'A' },
    ] });
    expect(row(compareToReal(st), 'metroCars').game).toBe(3);
  });

  test('other trains and road classification', () => {
    const res = compareToReal(fakeState());
    expect(row(res, 'otherTrains').game).toBe(2);
    expect(row(res, 'buses').game).toBe(2);
    expect(row(res, 'trams').game).toBe(1);
    expect(row(res, 'trucks').game).toBe(1);
    expect(row(res, 'aircraft').game).toBe(1);
    expect(row(res, 'ships').game).toBe(1);
  });

  test('no real figure gives real null and ratio dash', () => {
    const res = compareToReal(fakeState());
    for (const k of ['otherTrains', 'trucks', 'aircraft', 'ships']) {
      expect(row(res, k).real).toBeNull();
      expect(row(res, k).ratio).toBe('—');
      expect(row(res, k).vsPopulationScale).toBeNull();
    }
  });


  test('default tile size is 100 m', () => {
    expect(row(compareToReal(fakeState()), 'areaKm2').game).toBeCloseTo(2, 9);
  });
});

describe('ratios and population scale', () => {
  test('ratio string 1 : N with N = round(real/game)', () => {
    const res = compareToReal(fakeState());
    expect(row(res, 'population').ratio).toBe(`1 : ${Math.round(13_000_000 / 4500)}`);
    expect(row(res, 'metroTrainsets').ratio).toBe(`1 : ${Math.round(750 / 3)}`);
    expect(row(res, 'trams').ratio).toBe(`1 : ${Math.round(700 / 1)}`);
  });

  test('game 0 gives dash ratio', () => {
    const res = compareToReal(fakeState({ vehicles: [] }));
    expect(row(res, 'metroTrainsets').game).toBe(0);
    expect(row(res, 'metroTrainsets').ratio).toBe('—');
    expect(row(res, 'metroTrainsets').vsPopulationScale).toBe(0);
  });

  test('vsPopulationScale = game*popRatio/real rounded to 2 decimals', () => {
    const res = compareToReal(fakeState());
    const popRatio = 13_000_000 / 4500;
    expect(res.populationRatio).toBe(Number(popRatio.toFixed(2)));
    expect(row(res, 'population').vsPopulationScale).toBe(1);
    expect(row(res, 'metroTrainsets').vsPopulationScale).toBe(Number((3 * popRatio / 750).toFixed(2)));
  });

  test('no population gives null populationRatio and null scales', () => {
    const res = compareToReal(fakeState({ towns: [] }));
    expect(res.populationRatio).toBeNull();
    expect(row(res, 'metroTrainsets').vsPopulationScale).toBeNull();
  });
});

describe('formatComparison', () => {
  test('returns text lines including the source disclaimer', () => {
    const lines = formatComparison(compareToReal(fakeState()));
    expect(Array.isArray(lines)).toBe(true);
    expect(lines.every((l) => typeof l === 'string')).toBe(true);
    expect(lines.some((l) => l.includes('metro trainsets'))).toBe(true);
    expect(lines.at(-1)).toBe(`source: ${REAL_MOSCOW_SOURCE}`);
    expect(REAL_MOSCOW_SOURCE).toMatch(/NOT verified/);
  });

  test('REAL_MOSCOW is frozen and entries carry value/unit/note', () => {
    expect(Object.isFrozen(REAL_MOSCOW)).toBe(true);
    for (const e of Object.values(REAL_MOSCOW)) {
      expect(typeof e.value).toBe('number');
      expect(typeof e.unit).toBe('string');
      expect(typeof e.note).toBe('string');
    }
  });
});

describe('purity', () => {
  test('compareToReal does not mutate its input', () => {
    const st = fakeState({ traffic: { cars: [{}], stats: { suppressedTotal: 2 } } });
    const before = JSON.stringify(st);
    compareToReal(st, { tileMeters: 100, carCap: 700 });
    expect(JSON.stringify(st)).toBe(before);
  });
});

test('area and metro lines have no vs-population scale (not population-driven)', () => {
  const state = { towns: [{ population: 1000 }], map: { width: 10, height: 10 }, vehicles: [{ kind: 'train', metroLine: '1', wagons: 3 }] };
  const res = compareToReal(state, { tileMeters: 100 });
  const get = (k) => res.rows.find((r) => r.key === k);
  expect(get('areaKm2').vsPopulationScale).toBeNull();
  expect(get('metroLines').vsPopulationScale).toBeNull();
  expect(get('metroTrainsets').vsPopulationScale).not.toBeNull();
});
