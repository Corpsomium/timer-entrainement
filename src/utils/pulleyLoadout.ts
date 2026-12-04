import type {
  EquipmentInventory,
  ImplementLoadout,
  LoadoutSuggestion,
  Plate,
  Pulley,
} from '../types/equipment';

/** Local centième helpers — keep this module free of loadout.ts imports (no cycles). */
type Centi = number;
type Thick = number;

function kgToCenti(kg: number): Centi {
  return Math.round(kg * 100);
}

function centiToKg(c: Centi): number {
  return c / 100;
}

function cmToThick(cm: number): Thick {
  return Math.round(cm * 100);
}

function formatKg(n: number | undefined): string {
  if (n == null || Number.isNaN(n)) return '';
  const kg = centiToKg(kgToCenti(n));
  return String(kg).replace('.', ',');
}

type StockEntry = { qty: number; thickness: Thick | null };
type Stock = Map<Centi, StockEntry>;

function plateThickness(p: Plate): Thick | null {
  if (p.thicknessCm == null || Number.isNaN(p.thicknessCm)) return null;
  return cmToThick(p.thicknessCm);
}

function buildPlateStock(plates: Plate[]): Stock {
  const map: Stock = new Map();
  for (const p of plates) {
    const w = kgToCenti(p.weightKg);
    const prev = map.get(w);
    if (prev) {
      prev.qty += p.quantity;
      if (prev.thickness == null) prev.thickness = plateThickness(p);
    } else {
      map.set(w, { qty: p.quantity, thickness: plateThickness(p) });
    }
  }
  return map;
}

function cloneStock(stock: Stock): Stock {
  const next: Stock = new Map();
  for (const [k, v] of stock) next.set(k, { ...v });
  return next;
}

/** Counted pin weight (kg). 0 / null / NaN → not counted. */
export function countedPinWeightKg(pulley: Pulley): number {
  const w = pulley.pinWeightKg;
  if (w == null || Number.isNaN(w) || w <= 0) return 0;
  return w;
}

export function pickPulley(inventory: EquipmentInventory, count: number): Pulley | null {
  const list = inventory.pulleys ?? [];
  const candidates = list.filter((p) => p.quantity >= count);
  if (candidates.length) {
    return [...candidates].sort((a, b) => a.pinLengthCm - b.pinLengthCm)[0];
  }
  const total = list.reduce((n, p) => n + p.quantity, 0);
  if (total < count || !list.length) return null;
  return [...list].sort((a, b) => a.pinLengthCm - b.pinLengthCm)[0];
}

function pinSleeve(pulley: Pulley): Thick | null {
  if (pulley.pinLengthCm == null || Number.isNaN(pulley.pinLengthCm)) return null;
  return cmToThick(pulley.pinLengthCm);
}

/**
 * Single-stack solver (no L/R mirror). Stock cost = 1 × implementCount per plate.
 * Prefer fewest plates / heaviest first (greedy, then DFS minimizing plate count).
 */
function solveStack(
  targetPlates: Centi,
  stock: Stock,
  sleeve: Thick | null,
  implementCount: number
): Centi[] | null {
  if (targetPlates === 0) return [];
  if (targetPlates < 0) return null;

  const weights = [...stock.keys()].sort((a, b) => b - a);

  // Greedy: biggest plates first
  {
    const live = cloneStock(stock);
    const stack: Centi[] = [];
    let remaining = targetPlates;
    let usedLength = 0;
    for (const w of weights) {
      const entry = live.get(w)!;
      while (remaining >= w) {
        const need = implementCount;
        if (entry.qty < need) break;
        if (sleeve != null && entry.thickness != null) {
          if (usedLength + entry.thickness > sleeve) break;
        }
        stack.push(w);
        remaining -= w;
        entry.qty -= need;
        if (entry.thickness != null) usedLength += entry.thickness;
        if (remaining === 0) break;
      }
      if (remaining === 0) break;
    }
    if (remaining === 0) return stack;
  }

  // DFS: minimize plate count, then prefer heavier plates earlier
  let best: Centi[] | null = null;

  function better(candidate: Centi[]): boolean {
    if (!best) return true;
    if (candidate.length < best.length) return true;
    if (candidate.length > best.length) return false;
    for (let i = 0; i < candidate.length; i++) {
      if (candidate[i] !== best[i]) return candidate[i] > best[i];
    }
    return false;
  }

  function dfs(
    idx: number,
    remaining: Centi,
    usedLength: Thick,
    current: Centi[],
    live: Stock
  ): void {
    if (remaining === 0) {
      if (better(current)) best = [...current];
      return;
    }
    if (idx >= weights.length) return;
    if (best && current.length >= best.length) return;

    const w = weights[idx];
    const entry = live.get(w)!;
    const maxByStock = Math.floor(entry.qty / implementCount);
    let maxBySleeve = maxByStock;
    if (sleeve != null && entry.thickness != null && entry.thickness > 0) {
      maxBySleeve = Math.min(maxByStock, Math.floor((sleeve - usedLength) / entry.thickness));
    }
    const maxByWeight = Math.floor(remaining / w);
    const max = Math.max(0, Math.min(maxBySleeve, maxByWeight));

    for (let n = max; n >= 0; n--) {
      const qtyCost = n * implementCount;
      entry.qty -= qtyCost;
      for (let i = 0; i < n; i++) current.push(w);
      const lenAdd = entry.thickness != null ? n * entry.thickness : 0;
      dfs(idx + 1, remaining - n * w, usedLength + lenAdd, current, live);
      for (let i = 0; i < n; i++) current.pop();
      entry.qty += qtyCost;
    }
  }

  dfs(0, targetPlates, 0, [], cloneStock(stock));
  return best;
}

function buildPulleyImplement(pulley: Pulley, stackCenti: Centi[]): ImplementLoadout {
  const pinKg = countedPinWeightKg(pulley);
  const platesC = stackCenti.reduce((a, b) => a + b, 0);
  return {
    barWeightKg: pinKg,
    left: stackCenti.map(centiToKg),
    right: [],
    totalKg: centiToKg(kgToCenti(pinKg) + platesC),
  };
}

export function tryPulleyLoadout(
  inventory: EquipmentInventory,
  implementCount: number,
  targetKg: number
): LoadoutSuggestion | null {
  const pulley = pickPulley(inventory, implementCount);
  if (!pulley) return null;

  const targetC = kgToCenti(targetKg);
  const pinC = kgToCenti(countedPinWeightKg(pulley));
  const platesNeeded = targetC - pinC;
  if (platesNeeded < 0) return null;

  const stock = buildPlateStock(inventory.plates);
  const stack = solveStack(platesNeeded, stock, pinSleeve(pulley), implementCount);
  if (!stack) return null;

  const impl = buildPulleyImplement(pulley, stack);
  if (kgToCenti(impl.totalKg) !== targetC) return null;

  return {
    kind: 'poulie',
    exact: true,
    label: 'Tige',
    implements: Array.from({ length: implementCount }, () => ({
      ...impl,
      left: [...impl.left],
      right: [],
    })),
    targetKg,
    implementCount,
  };
}

/** Achievable totals for one (or N identical) pulley pin(s). */
export function enumeratePulleyTotals(
  inventory: EquipmentInventory,
  implementCount: number,
  maxTargetKg = 80
): number[] {
  const pulley = pickPulley(inventory, implementCount);
  if (!pulley) return [];

  const stock = buildPlateStock(inventory.plates);
  const weights = [...stock.keys()].sort((a, b) => b - a);
  const sleeve = pinSleeve(pulley);
  const pinC = kgToCenti(countedPinWeightKg(pulley));
  const maxTargetC = kgToCenti(maxTargetKg);
  const totals = new Set<Centi>();
  totals.add(pinC);

  function dfs(idx: number, platesSum: Centi, usedLength: Thick, live: Stock) {
    const total = pinC + platesSum;
    if (total > maxTargetC + kgToCenti(40)) return;
    totals.add(total);
    if (idx >= weights.length) return;
    const w = weights[idx];
    const entry = live.get(w)!;
    let max = Math.floor(entry.qty / implementCount);
    if (sleeve != null && entry.thickness != null && entry.thickness > 0) {
      max = Math.min(max, Math.floor((sleeve - usedLength) / entry.thickness));
    }
    max = Math.min(max, 12);
    for (let n = 0; n <= max; n++) {
      const qtyCost = n * implementCount;
      entry.qty -= qtyCost;
      const lenAdd = entry.thickness != null ? n * entry.thickness : 0;
      dfs(idx + 1, platesSum + n * w, usedLength + lenAdd, live);
      entry.qty += qtyCost;
    }
  }

  dfs(0, 0, 0, cloneStock(stock));
  return [...totals].map(centiToKg).sort((a, b) => a - b);
}

export function nearestPulleyAlternatives(
  inventory: EquipmentInventory,
  implementCount: number,
  targetKg: number
): { below: LoadoutSuggestion | null; above: LoadoutSuggestion | null } {
  const totals = enumeratePulleyTotals(inventory, implementCount, Math.max(targetKg, 80));
  const targetC = kgToCenti(targetKg);
  let belowKg: number | null = null;
  let aboveKg: number | null = null;
  for (const t of totals) {
    const c = kgToCenti(t);
    if (c < targetC) belowKg = t;
    else if (c > targetC) {
      aboveKg = t;
      break;
    }
  }
  return {
    below: belowKg != null ? tryPulleyLoadout(inventory, implementCount, belowKg) : null,
    above: aboveKg != null ? tryPulleyLoadout(inventory, implementCount, aboveKg) : null,
  };
}

export function suggestPulleyLoadout(
  inventory: EquipmentInventory,
  implementCount: number,
  targetKg: number
): LoadoutSuggestion {
  const pulley = pickPulley(inventory, implementCount);
  if (!pulley) {
    return {
      kind: 'none',
      exact: false,
      label: 'Tige',
      implements: [],
      message: 'Aucune poulie disponible',
      targetKg,
      implementCount,
    };
  }

  const exact = tryPulleyLoadout(inventory, implementCount, targetKg);
  if (exact) return exact;

  const { below, above } = nearestPulleyAlternatives(inventory, implementCount, targetKg);
  if (!below && !above) {
    return {
      kind: 'none',
      exact: false,
      label: 'Tige',
      implements: [],
      message: 'charge exacte impossible',
      targetKg,
      implementCount,
    };
  }

  return {
    kind: 'poulie',
    exact: false,
    label: 'Tige',
    implements: [],
    message: 'charge exacte impossible',
    below: below || undefined,
    above: above || undefined,
    targetKg,
    implementCount,
  };
}

/** Compact text: "Tige : 10 + 5 + 2,5 = 17,5 kg" */
export function formatPulleyText(suggestion: LoadoutSuggestion): string {
  const impl = suggestion.implements[0];
  if (!impl) return suggestion.message || 'Impossible';
  const parts: string[] = [];
  if (impl.barWeightKg > 0) parts.push(formatKg(impl.barWeightKg));
  for (const w of impl.left) parts.push(formatKg(w));
  if (!parts.length) {
    return `${suggestion.label} : 0 = ${formatKg(impl.totalKg)} kg`;
  }
  return `${suggestion.label} : ${parts.join(' + ')} = ${formatKg(impl.totalKg)} kg`;
}
