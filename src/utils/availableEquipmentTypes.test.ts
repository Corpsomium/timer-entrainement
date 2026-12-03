import { describe, expect, it } from 'vitest';
import type { EquipmentInventory } from '../types/equipment';
import { createDefaultInventory } from './equipmentDefaults';
import {
  availableEquipmentTypeOptions,
  coerceEquipmentType,
} from './availableEquipmentTypes';
import { applyEquipmentTypeToExercises } from './equipmentTypePersistence';
import { suggestLoadout } from './loadout';
import { loadEquipmentTypeOverrides } from './storage';

describe('availableEquipmentTypeOptions', () => {
  it('only offers haltères from default kit + Aucun (no Corps/Bande chips)', () => {
    const opts = availableEquipmentTypeOptions(createDefaultInventory());
    const values = opts.map((o) => o.value);
    expect(values).toEqual(['haltères', 'autre']);
    expect(values).not.toContain('poids_du_corps');
    expect(values).not.toContain('bande');
    expect(values).not.toContain('barre_droite');
    expect(values).not.toContain('kettlebell');
  });

  it('includes kettlebell and bars when present in inventory', () => {
    const inv: EquipmentInventory = {
      bars: [
        {
          id: '1',
          name: 'Olympique',
          kind: 'barre_droite',
          weightKg: 20,
          quantity: 1,
        },
        {
          id: '2',
          name: 'EZ',
          kind: 'barre_ez',
          weightKg: 10,
          quantity: 1,
        },
      ],
      plates: [],
      kettlebells: [{ id: 'k', weightKg: 16, quantity: 2 }],
      pulleys: [],
    };
    const values = availableEquipmentTypeOptions(inv).map((o) => o.value);
    expect(values).toEqual(['barre_droite', 'barre_ez', 'kettlebell', 'autre']);
  });

  it('includes Poulie when a pulley is in the kit', () => {
    const inv: EquipmentInventory = {
      ...createDefaultInventory(),
      pulleys: [{ id: 'p', name: 'Poulie', pinLengthCm: 25, pinWeightKg: 0, quantity: 1 }],
    };
    const values = availableEquipmentTypeOptions(inv).map((o) => o.value);
    expect(values).toEqual(['haltères', 'poulie', 'autre']);
    expect(availableEquipmentTypeOptions(inv).find((o) => o.value === 'poulie')?.label).toBe(
      'Poulie'
    );
  });
});

describe('coerceEquipmentType', () => {
  const kit = createDefaultInventory();

  it('keeps haltères when available', () => {
    expect(coerceEquipmentType(kit, 'haltères')).toBe('haltères');
  });

  it('falls back when preferred bar kind is missing', () => {
    expect(coerceEquipmentType(kit, 'barre_droite')).toBe('haltères');
  });

  it('maps bande / poids_du_corps to Aucun; empty defaults to haltères', () => {
    expect(coerceEquipmentType(kit, 'bande')).toBe('autre');
    expect(coerceEquipmentType(kit, 'poids_du_corps')).toBe('autre');
    expect(coerceEquipmentType(kit, '')).toBe('haltères');
    expect(coerceEquipmentType(kit, 'autre')).toBe('autre');
  });
});

describe('equipment type persistence + recalc', () => {
  it('persists override in localStorage and updates exercises', () => {
    localStorage.clear();
    const exercises = [
      {
        name: 'Développé incliné',
        sets: 3,
        reps: 12,
        durationSec: null,
        weight: '2x15kg',
        equipmentType: 'haltères' as const,
      },
      {
        name: 'Rowing',
        sets: 3,
        reps: 10,
        durationSec: null,
        weight: '2x15kg',
        equipmentType: 'haltères' as const,
      },
    ];

    const next = applyEquipmentTypeToExercises(exercises, 'Développé incliné', 'autre');
    expect(next[0].equipmentType).toBe('autre');
    expect(next[1].equipmentType).toBe('haltères');
    expect(loadEquipmentTypeOverrides()['développé incliné']).toBe('autre');
  });

  it('recalculates loadout when type changes; Aucun clears suggestion', () => {
    const kit = createDefaultInventory();
    const exact = suggestLoadout(kit, 'haltères', '2x15kg');
    expect(exact?.exact).toBe(true);

    expect(suggestLoadout(kit, 'autre', '2x15kg')).toBeNull();
    // Legacy stored types still hide calc
    expect(suggestLoadout(kit, 'bande', '2x15kg')).toBeNull();
    expect(suggestLoadout(kit, 'poids_du_corps', '2x15kg')).toBeNull();
  });
});
