import { describe, expect, it } from 'vitest';
import type { EquipmentInventory } from '../types/equipment';
import { createDefaultInventory } from './equipmentDefaults';
import { formatLoadoutText, suggestLoadout } from './loadout';
import {
  countedPinWeightKg,
  enumeratePulleyTotals,
  formatPulleyText,
  suggestPulleyLoadout,
  tryPulleyLoadout,
} from './pulleyLoadout';

function kit(overrides?: Partial<EquipmentInventory>): EquipmentInventory {
  const base = createDefaultInventory();
  return {
    bars: overrides?.bars ?? base.bars,
    plates: overrides?.plates ?? [
      { id: 'p1', weightKg: 1.25, quantity: 4, thicknessCm: 2 },
      { id: 'p2', weightKg: 2.5, quantity: 8, thicknessCm: 2.3 },
      { id: 'p3', weightKg: 5, quantity: 6, thicknessCm: 2.8 },
      { id: 'p4', weightKg: 10, quantity: 4, thicknessCm: 3.1 },
    ],
    kettlebells: overrides?.kettlebells ?? [],
    pulleys: overrides?.pulleys ?? [
      { id: 'pulley-1', name: 'Poulie', pinLengthCm: 25, pinWeightKg: 0, quantity: 1 },
    ],
  };
}

describe('countedPinWeightKg', () => {
  it('ignores 0 / null / undefined', () => {
    expect(countedPinWeightKg({ id: 'a', name: 'P', pinLengthCm: 25, quantity: 1 })).toBe(0);
    expect(
      countedPinWeightKg({ id: 'a', name: 'P', pinLengthCm: 25, pinWeightKg: 0, quantity: 1 })
    ).toBe(0);
    expect(
      countedPinWeightKg({ id: 'a', name: 'P', pinLengthCm: 25, pinWeightKg: null, quantity: 1 })
    ).toBe(0);
  });
  it('counts positive pin weight', () => {
    expect(
      countedPinWeightKg({ id: 'a', name: 'P', pinLengthCm: 25, pinWeightKg: 2, quantity: 1 })
    ).toBe(2);
  });
});

describe('pulley loadout — exact', () => {
  it('17.5 kg → 10 + 5 + 2,5 (fewest / biggest first)', () => {
    const s = tryPulleyLoadout(kit(), 1, 17.5);
    expect(s?.exact).toBe(true);
    expect(s?.kind).toBe('poulie');
    expect(s?.implements[0].left).toEqual([10, 5, 2.5]);
    expect(s?.implements[0].right).toEqual([]);
    expect(s?.implements[0].barWeightKg).toBe(0);
    expect(s?.implements[0].totalKg).toBe(17.5);
    expect(formatPulleyText(s!)).toBe('Tige : 10 + 5 + 2,5 = 17,5 kg');
  });

  it('0 kg with zero pin weight → empty stack', () => {
    const s = tryPulleyLoadout(kit(), 1, 0);
    expect(s?.exact).toBe(true);
    expect(s?.implements[0].left).toEqual([]);
    expect(s?.implements[0].totalKg).toBe(0);
  });

  it('adds pin weight when set', () => {
    const inv = kit({
      pulleys: [{ id: 'p', name: 'Poulie', pinLengthCm: 25, pinWeightKg: 2.5, quantity: 1 }],
    });
    const s = tryPulleyLoadout(inv, 1, 12.5);
    expect(s?.exact).toBe(true);
    expect(s?.implements[0].barWeightKg).toBe(2.5);
    expect(s?.implements[0].left).toEqual([10]);
    expect(s?.implements[0].totalKg).toBe(12.5);
    expect(formatPulleyText(s!)).toContain('2,5');
    expect(formatPulleyText(s!)).toContain('10');
  });

  it('suggestLoadout routes poulie', () => {
    const s = suggestLoadout(kit(), 'poulie', '17.5kg');
    expect(s?.kind).toBe('poulie');
    expect(s?.exact).toBe(true);
    expect(formatLoadoutText(s!)).toBe('Tige : 10 + 5 + 2,5 = 17,5 kg');
  });
});

describe('pulley loadout — impossible / nearest', () => {
  it('16.1 kg has no exact stack → below/above', () => {
    const s = suggestPulleyLoadout(kit(), 1, 16.1);
    expect(s.exact).toBe(false);
    expect(s.below).toBeTruthy();
    expect(s.above).toBeTruthy();
    expect(s.below!.targetKg).toBeLessThan(16.1);
    expect(s.above!.targetKg).toBeGreaterThan(16.1);
  });

  it('no plates → only pin weight achievable', () => {
    const inv = kit({ plates: [] });
    const s = suggestPulleyLoadout(inv, 1, 10);
    expect(s.exact).toBe(false);
    expect(s.below?.targetKg ?? s.above?.targetKg).toBe(0);
  });

  it('no pulley → none message', () => {
    const inv = kit({ pulleys: [] });
    const s = suggestPulleyLoadout(inv, 1, 17.5);
    expect(s.kind).toBe('none');
    expect(s.message).toMatch(/poulie/i);
  });
});

describe('pulley loadout — length-limited', () => {
  it('short pin blocks thick stacks', () => {
    // 10kg plate is 3.1 cm; pin 3 cm → cannot fit a 10
    const inv = kit({
      pulleys: [{ id: 'p', name: 'Poulie', pinLengthCm: 3, pinWeightKg: 0, quantity: 1 }],
    });
    const exact10 = tryPulleyLoadout(inv, 1, 10);
    expect(exact10).toBeNull();
    const totals = enumeratePulleyTotals(inv, 1, 40);
    expect(totals).not.toContain(10);
    // 5 kg plate = 2.8 cm fits
    expect(totals).toContain(5);
  });
});

describe('pulley loadout — plate-count-limited', () => {
  it('cannot use more plates than available', () => {
    const inv = kit({
      plates: [{ id: 'p5', weightKg: 5, quantity: 1, thicknessCm: 2.8 }],
    });
    expect(tryPulleyLoadout(inv, 1, 5)?.exact).toBe(true);
    expect(tryPulleyLoadout(inv, 1, 10)).toBeNull();
    const s = suggestPulleyLoadout(inv, 1, 10);
    expect(s.exact).toBe(false);
    expect(s.below?.targetKg).toBe(5);
  });
});
