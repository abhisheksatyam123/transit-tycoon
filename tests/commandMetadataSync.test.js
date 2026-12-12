import { describe, test, expect } from 'bun:test';
import { Game } from '../js/simulation/game.js';
import {
  COMMAND_META,
  COMMAND_OPTS_INDEX,
  COMMAND_ALLOWLIST,
  ISSUE_INVALIDATING_COMMANDS,
  commandInvalidatesIssues,
} from '../js/simulation/commandBus.js';
import { ISSUE_COMMANDS } from '../js/ui/app.js';

describe('commandBus unified command metadata', () => {
  test('every key in COMMAND_OPTS_INDEX and COMMAND_META exists as a method on Game.prototype', () => {
    const metaKeys = Object.keys(COMMAND_META);
    const optsKeys = Object.keys(COMMAND_OPTS_INDEX);
    expect(metaKeys.length).toBeGreaterThan(100);
    expect(optsKeys).toEqual(metaKeys);
    expect(COMMAND_ALLOWLIST.size).toBe(metaKeys.length);

    for (const name of optsKeys) {
      expect(typeof Game.prototype[name]).toBe('function');
      expect(COMMAND_ALLOWLIST.has(name)).toBe(true);
      const entry = COMMAND_META[name];
      expect(Object.isFrozen(entry)).toBe(true);
      expect(Number.isInteger(entry.optsIndex)).toBe(true);
      expect(entry.optsIndex).toBe(COMMAND_OPTS_INDEX[name]);
      expect(typeof entry.invalidatesIssues).toBe('boolean');
    }
  });

  test('ISSUE_INVALIDATING_COMMANDS is frozen, subset of COMMAND_OPTS_INDEX / Game.prototype, and synced with commandInvalidatesIssues', () => {
    expect(Object.isFrozen(ISSUE_INVALIDATING_COMMANDS)).toBe(true);
    expect(Array.isArray(ISSUE_INVALIDATING_COMMANDS)).toBe(true);
    expect(ISSUE_INVALIDATING_COMMANDS.length).toBeGreaterThanOrEqual(ISSUE_COMMANDS.length);

    const issueSet = new Set(ISSUE_INVALIDATING_COMMANDS);
    expect(issueSet.size).toBe(ISSUE_INVALIDATING_COMMANDS.length);

    for (const name of ISSUE_INVALIDATING_COMMANDS) {
      expect(name in COMMAND_OPTS_INDEX).toBe(true);
      expect(typeof Game.prototype[name]).toBe('function');
      expect(commandInvalidatesIssues(name)).toBe(true);
    }

    for (const name of Object.keys(COMMAND_META)) {
      expect(commandInvalidatesIssues(name)).toBe(issueSet.has(name));
    }

    expect(commandInvalidatesIssues('notARealCommand')).toBe(false);
    expect(commandInvalidatesIssues('__proto__')).toBe(false);
    expect(commandInvalidatesIssues(null)).toBe(false);
  });

  test('ISSUE_INVALIDATING_COMMANDS covers every legacy app.js ISSUE_COMMANDS entry plus critical build/demolish/vehicle/order commands', () => {
    const issueSet = new Set(ISSUE_INVALIDATING_COMMANDS);
    for (const legacyCmd of ISSUE_COMMANDS) {
      expect(issueSet.has(legacyCmd)).toBe(true);
    }

    const critical = [
      'buildRail',
      'buildRoad',
      'buildTunnel',
      'buildViaduct',
      'buildRoadGrid',
      'buildTwinRailPath',
      'demolish',
      'convertRail',
      'convertRoad',
      'buildRailStation',
      'buildRoadStop',
      'buildDepot',
      'buildAirport',
      'buildDock',
      'buildShipDepot',
      'buildBuoy',
      'buildCanal',
      'buildLock',
      'buildSignal',
      'buyVehicle',
      'sellVehicle',
      'setOrders',
      'modifyOrder',
      'skipToOrder',
      'startVehicle',
      'stopVehicle',
      'sendToDepot',
      'undoLastBuild',
      'undo',
    ];
    for (const cmd of critical) {
      expect(commandInvalidatesIssues(cmd)).toBe(true);
    }

    // Pure finance/setting commands should not invalidate issues
    expect(commandInvalidatesIssues('borrow')).toBe(false);
    expect(commandInvalidatesIssues('repay')).toBe(false);
    expect(commandInvalidatesIssues('setSetting')).toBe(false);
  });
});
