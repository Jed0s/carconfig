import type { Confidence, Id, ModelYear, Package, Trim } from "./schema";
import { packagePrice } from "./format";

/**
 * A build: one year and trim plus the set of packages the user picked.
 * Everything else (prices, conflicts, combined features) is derived from it
 * by `evaluateSelection`, so the UI only ever stores the picked ids.
 */
export interface Build {
  year: ModelYear;
  trim: Trim;
  picked: ReadonlySet<Id>;
}

/** Where a single package stands in the current build. */
export type PackageState =
  /** Picked by the user. `missing` lists required packages that are not in the build yet. */
  | { kind: "picked"; missing: Package[]; conflicts: Package[] }
  /** Not picked, but a picked package already contains it. */
  | { kind: "included"; by: Package[] }
  /** Not picked, and cannot be added because a picked package rules it out. */
  | { kind: "blocked"; by: Package[] }
  /** Not offered on this trim in this year. */
  | { kind: "unavailable" }
  /** Free to add. */
  | { kind: "open" };

export type Issue =
  | { kind: "missing"; pkg: Package; requires: Package[] }
  | { kind: "conflict"; a: Package; b: Package; reason: "excludes" | "included" };

export interface BuildFeature {
  id: Id;
  /** Picked (or included) packages that add it. */
  from: Package[];
}

export interface BuildSummary {
  states: Map<Id, PackageState>;
  picked: Package[];
  issues: Issue[];
  /** Price of each picked package after any combination discount; undefined when unknown. */
  prices: Map<Id, number | undefined>;
  /** Sum of the known option prices. */
  optionsUsd: number;
  /** Base + options, only when the base price is known. */
  totalUsd?: number;
  /** Picked packages whose price is unknown, so the total is a lower bound. */
  unknownPrices: Package[];
  /** Picked packages with no information on how they combine with others. */
  unknownRules: Package[];
  /** Lowest confidence among the rules that apply to the picked packages. */
  rulesConfidence?: Confidence;
  /** Features the picked packages add on top of the trim's standard ones. */
  added: BuildFeature[];
  /** Features a picked package lists but the trim already has as standard. */
  alreadyStandard: BuildFeature[];
}

const RANK: Record<Confidence, number> = { verified: 2, likely: 1, uncertain: 0 };

/** True when a and b cannot be ordered together (in either direction). */
export function excludes(a: Package, b: Package): boolean {
  return !!(a.excludes?.includes(b.id) || b.excludes?.includes(a.id));
}

/** Keeps only ids that exist this year and are offered on the trim. */
export function keepAvailable(year: ModelYear, trim: Trim, ids: Iterable<Id>): Set<Id> {
  const ok = new Set(year.packages.filter((p) => p.availableOn.includes(trim.id)).map((p) => p.id));
  return new Set([...ids].filter((id) => ok.has(id)));
}

export function evaluateSelection({ year, trim, picked: pickedIds }: Build): BuildSummary {
  const byId = new Map(year.packages.map((p) => [p.id, p]));
  const offered = (p: Package) => p.availableOn.includes(trim.id);
  const picked = year.packages.filter((p) => pickedIds.has(p.id) && offered(p));
  const pickedSet = new Set(picked.map((p) => p.id));

  // Packages a picked package already contains.
  const includedBy = new Map<Id, Package[]>();
  for (const p of picked) {
    for (const id of p.includes ?? []) {
      if (!byId.has(id)) continue;
      includedBy.set(id, [...(includedBy.get(id) ?? []), p]);
    }
  }
  const inBuild = (id: Id) => pickedSet.has(id) || includedBy.has(id);

  const issues: Issue[] = [];
  const states = new Map<Id, PackageState>();

  for (const p of year.packages) {
    if (!offered(p)) {
      states.set(p.id, { kind: "unavailable" });
      continue;
    }
    if (pickedSet.has(p.id)) {
      const missing = (p.requires ?? [])
        .filter((id) => !inBuild(id))
        .map((id) => byId.get(id))
        .filter((x): x is Package => !!x);
      const conflicts = picked.filter(
        (q) => q.id !== p.id && (excludes(p, q) || q.includes?.includes(p.id) || p.includes?.includes(q.id)),
      );
      if (missing.length) issues.push({ kind: "missing", pkg: p, requires: missing });
      states.set(p.id, { kind: "picked", missing, conflicts });
      continue;
    }
    const blockers = picked.filter((q) => excludes(p, q));
    if (blockers.length) {
      states.set(p.id, { kind: "blocked", by: blockers });
      continue;
    }
    const by = includedBy.get(p.id);
    states.set(p.id, by ? { kind: "included", by } : { kind: "open" });
  }

  // Each conflicting pair once.
  for (let i = 0; i < picked.length; i++) {
    for (let j = i + 1; j < picked.length; j++) {
      const a = picked[i];
      const b = picked[j];
      if (excludes(a, b)) issues.push({ kind: "conflict", a, b, reason: "excludes" });
      else if (a.includes?.includes(b.id) || b.includes?.includes(a.id))
        issues.push({ kind: "conflict", a, b, reason: "included" });
    }
  }

  // Prices, with combination discounts (e.g. navigation is cheaper with Plus).
  const prices = new Map<Id, number | undefined>();
  for (const p of picked) {
    const discounted = Object.entries(p.priceWith ?? {})
      .filter(([id, v]) => pickedSet.has(id) && v !== undefined)
      .map(([, v]) => v as number);
    const base = packagePrice(p, trim.id);
    prices.set(p.id, discounted.length ? Math.min(...discounted) : base);
  }
  const unknownPrices = picked.filter((p) => prices.get(p.id) === undefined);
  const optionsUsd = [...prices.values()].reduce<number>((sum, v) => sum + (v ?? 0), 0);
  const totalUsd = trim.baseMsrpUsd !== undefined ? trim.baseMsrpUsd + optionsUsd : undefined;

  // Rule confidence.
  const unknownRules = picked.filter((p) => !p.rulesConfidence);
  const known = picked.map((p) => p.rulesConfidence).filter((c): c is Confidence => !!c);
  const rulesConfidence = known.length ? known.reduce((lo, c) => (RANK[c] < RANK[lo] ? c : lo)) : undefined;

  // Combined features. A package's own feature list already covers what it
  // includes, so included packages are not counted again.
  const sources = picked;
  const standard = new Set(trim.standardFeatures);
  const featureMap = new Map<Id, Package[]>();
  for (const p of sources) {
    for (const f of p.features) featureMap.set(f, [...(featureMap.get(f) ?? []), p]);
  }
  const added: BuildFeature[] = [];
  const alreadyStandard: BuildFeature[] = [];
  for (const [id, from] of featureMap) (standard.has(id) ? alreadyStandard : added).push({ id, from });

  return {
    states,
    picked,
    issues,
    prices,
    optionsUsd,
    totalUsd,
    unknownPrices,
    unknownRules,
    rulesConfidence,
    added,
    alreadyStandard,
  };
}

/** Adds a package to the picked set. Returns a new set; never mutates. */
export function pick(picked: ReadonlySet<Id>, id: Id): Set<Id> {
  return new Set(picked).add(id);
}

/** Removes a package from the picked set. Returns a new set. */
export function unpick(picked: ReadonlySet<Id>, id: Id): Set<Id> {
  const next = new Set(picked);
  next.delete(id);
  return next;
}
