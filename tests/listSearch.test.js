/** Name search (OpenTTD QueryString filter) and depot vehicle sort helpers (pure, no DOM). */
import { test, expect, describe } from 'bun:test';
import { matchesName, filterByName, filterTowns, filterIndustries, filterStations } from '../js/ui/windows/listSort.js';
import { sortStations } from '../js/ui/windows/stationList.js';
import { sortVehicles } from '../js/ui/windows/vehicleList.js';

const TOWNS = [
  { id: 1, name: 'Lisbon' },
  { id: 2, name: 'Лиссабон' },
  { id: 3, name: 'Saint Petersburg' },
  { id: 4, name: 'Kazan' },
];

describe('matchesName', () => {
  test('case-insensitive substring; empty query matches all', () => {
    expect(matchesName('Lisbon', 'LISB')).toBe(true);
    expect(matchesName('Lisbon', 'bon')).toBe(true);
    expect(matchesName('Lisbon', 'xyz')).toBe(false);
    expect(matchesName('Lisbon', '')).toBe(true);
    expect(matchesName('Lisbon', '   ')).toBe(true);
    expect(matchesName(undefined, '')).toBe(true);
    expect(matchesName(undefined, 'x')).toBe(false);
  });
  test('trims the query', () => {
    expect(matchesName('Saint Petersburg', '  saint  ')).toBe(true);
  });
  test('unicode: Cyrillic names match Cyrillic queries case-insensitively', () => {
    expect(matchesName('Лиссабон', 'ЛИСС')).toBe(true);
    expect(matchesName('Лиссабон', 'лиссабон')).toBe(true);
    expect(matchesName('Lisbon', 'лиссабон')).toBe(false);
    expect(matchesName('Лиссабон', 'Lisbon')).toBe(false);
  });
});

describe('filterByName', () => {
  test('keeps order, empty query returns the same items', () => {
    const same = filterByName(TOWNS, '', (t) => t.name);
    expect(same).toBe(TOWNS);
    expect(filterByName(TOWNS, 'S', (t) => t.name).map((t) => t.id)).toEqual([1, 3]);
  });
  test('Lisbon: Latin and Cyrillic names are found separately', () => {
    const nameOf = (t) => t.name;
    expect(filterByName(TOWNS, 'lisbon', nameOf).map((t) => t.id)).toEqual([1]);
    expect(filterByName(TOWNS, 'лис', nameOf).map((t) => t.id)).toEqual([2]);
  });
  test('does not mutate the input', () => {
    const copy = TOWNS.slice();
    filterByName(TOWNS, 'kazan', (t) => t.name);
    expect(TOWNS).toEqual(copy);
  });
  test('no match returns empty array', () => {
    expect(filterByName(TOWNS, 'zzz', (t) => t.name)).toEqual([]);
  });
});

describe('station name search', () => {
  const S = [
    { id: 1, name: 'Central', kinds: { rail: true }, cargo: {}, rating: {} },
    { id: 2, name: 'central bus', kinds: { bus: true }, cargo: {}, rating: {} },
    { id: 3, name: 'Лиссабон Центр', kinds: { rail: true }, cargo: {}, rating: {} },
  ];
  test('query combines with facility filter', () => {
    expect(sortStations(S, { query: 'CENTR' }).map((s) => s.id).sort()).toEqual([1, 2]);
    expect(sortStations(S, { query: 'centr', filter: 'rail' }).map((s) => s.id)).toEqual([1]);
    expect(sortStations(S, { query: 'центр', filter: 'rail' }).map((s) => s.id)).toEqual([3]);
    expect(sortStations(S, { query: 'центр', filter: 'bus' }).map((s) => s.id)).toEqual([]);
    expect(sortStations(S, { query: '', filter: 'all' }).length).toBe(3);
  });
});

describe('depot vehicle sort (shared with vehicle list)', () => {
  const V = [
    { id: 1, name: 'Bus 2', kind: 'road', age: 5, profitThisYear: 10, unitNumber: 2 },
    { id: 2, name: 'Train 1', kind: 'train', age: 1, profitThisYear: -5, unitNumber: 1 },
    { id: 3, name: 'Bus 10', kind: 'road', age: 9, profitThisYear: 30, unitNumber: 3 },
  ];
  test('sorts by profit descending and by name ascending', () => {
    expect(sortVehicles(V, { sort: 'profitThisYear', dir: -1 }).map((v) => v.id)).toEqual([3, 1, 2]);
    expect(sortVehicles(V, { sort: 'name', dir: 1 }).map((v) => v.id)).toEqual([1, 3, 2]);
  });
  test('sorts by age and does not mutate input', () => {
    const before = V.map((v) => v.id);
    expect(sortVehicles(V, { sort: 'age', dir: 1 }).map((v) => v.id)).toEqual([2, 1, 3]);
    expect(V.map((v) => v.id)).toEqual(before);
  });
});

describe('filterTowns, filterIndustries, filterStations', () => {
  const towns = [{ id: 1, name: 'Springfield' }, { id: 2, name: 'Shelbyville' }, { id: 3, name: 'Capital City' }];
  const industries = [{ id: 10, name: 'Coal Mine' }, { id: 20, name: 'Power Station' }, { id: 30, name: 'Iron Ore Mine' }];
  const stations = [{ id: 100, name: 'Central Station' }, { id: 200, name: 'North Valley' }, { id: 300, name: 'Grand Central' }];

  test('filterTowns filters case-insensitively and returns all when query is empty', () => {
    expect(filterTowns(towns, 'field').map((t) => t.id)).toEqual([1]);
    expect(filterTowns(towns, 'S').map((t) => t.id)).toEqual([1, 2]);
    expect(filterTowns(towns, '')).toBe(towns);
    expect(filterTowns(towns, '  ')).toBe(towns);
    expect(filterTowns(towns, 'none')).toEqual([]);
  });

  test('filterIndustries filters case-insensitively and returns all when query is empty', () => {
    expect(filterIndustries(industries, 'MINE').map((i) => i.id)).toEqual([10, 30]);
    expect(filterIndustries(industries, 'power').map((i) => i.id)).toEqual([20]);
    expect(filterIndustries(industries, '')).toBe(industries);
    expect(filterIndustries(industries, 'zzz')).toEqual([]);
  });

  test('filterStations filters case-insensitively and returns all when query is empty', () => {
    expect(filterStations(stations, 'central').map((s) => s.id)).toEqual([100, 300]);
    expect(filterStations(stations, 'NORTH').map((s) => s.id)).toEqual([200]);
    expect(filterStations(stations, '')).toBe(stations);
    expect(filterStations(stations, 'xyz')).toEqual([]);
  });
});
