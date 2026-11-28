import { describe, expect, it } from "vitest";
import type { ModelYear, Package } from "./schema";
import { evaluateSelection, keepAvailable } from "./selection";
import real from "../../data/challenger-3.6.json";
import type { Dataset } from "./schema";

const pkg = (p: Partial<Package> & { id: string }): Package => ({
  name: p.id,
  availableOn: ["base"],
  features: [],
  ...p,
});

const year: ModelYear = {
  year: 2020,
  trims: [{ id: "base", name: "Base", baseMsrpUsd: 30000, standardFeatures: ["camera"] }],
  packages: [
    pkg({ id: "plus", priceUsd: 3000, features: ["heated-seats", "leather", "camera"], includes: ["cold"], rulesConfidence: "verified" }),
    pkg({ id: "cold", priceUsd: 500, features: ["heated-seats"], excludes: ["plus"], rulesConfidence: "verified" }),
    pkg({ id: "nav", priceUsd: 1000, priceWith: { plus: 800 }, features: ["nav"] }),
    pkg({ id: "tech", priceUsd: 1200, requires: ["plus"], features: ["acc"], rulesConfidence: "uncertain" }),
    pkg({ id: "track", features: ["brakes"], excludes: ["awd"], rulesConfidence: "likely" }),
    pkg({ id: "awd", priceUsd: 2000, features: ["awd"] }),
    pkg({ id: "gt-only", availableOn: ["gt"] }),
  ],
};
const trim = year.trims[0];
const run = (...ids: string[]) => evaluateSelection({ year, trim, picked: new Set(ids) });

describe("evaluateSelection", () => {
  it("lets several packages be picked and sums their prices", () => {
    const s = run("plus", "awd");
    expect(s.picked.map((p) => p.id)).toEqual(["plus", "awd"]);
    expect(s.optionsUsd).toBe(5000);
    expect(s.totalUsd).toBe(35000);
    expect(s.issues).toEqual([]);
  });

  it("marks packages a picked package already contains as included", () => {
    expect(run("plus").states.get("cold")).toMatchObject({ kind: "blocked" });
    // includes without excludes still reads as included
    const y2 = { ...year, packages: year.packages.map((p) => (p.id === "cold" ? { ...p, excludes: undefined } : p)) };
    const s = evaluateSelection({ year: y2, trim, picked: new Set(["plus"]) });
    expect(s.states.get("cold")).toMatchObject({ kind: "included" });
  });

  it("blocks excluded packages in both directions", () => {
    expect(run("track").states.get("awd")).toMatchObject({ kind: "blocked" });
    expect(run("awd").states.get("track")).toMatchObject({ kind: "blocked" });
  });

  it("reports conflicts that are already in the build", () => {
    const s = run("track", "awd");
    expect(s.issues).toEqual([expect.objectContaining({ kind: "conflict", reason: "excludes" })]);
  });

  it("reports missing prerequisites and clears them once added", () => {
    const s = run("tech");
    expect(s.issues).toEqual([expect.objectContaining({ kind: "missing" })]);
    expect(s.states.get("tech")).toMatchObject({ kind: "picked", missing: [expect.objectContaining({ id: "plus" })] });
    expect(run("tech", "plus").issues).toEqual([]);
  });

  it("applies combination discounts", () => {
    expect(run("nav").prices.get("nav")).toBe(1000);
    expect(run("nav", "plus").prices.get("nav")).toBe(800);
  });

  it("flags unknown prices and unknown rules", () => {
    const s = run("track", "nav");
    expect(s.unknownPrices.map((p) => p.id)).toEqual(["track"]);
    expect(s.unknownRules.map((p) => p.id)).toEqual(["nav"]);
    expect(s.rulesConfidence).toBe("likely");
  });

  it("combines features without duplicates and separates standard ones", () => {
    const s = run("plus", "nav");
    expect(s.added.map((f) => f.id).sort()).toEqual(["heated-seats", "leather", "nav"]);
    expect(s.alreadyStandard.map((f) => f.id)).toEqual(["camera"]);
    const heated = s.added.find((f) => f.id === "heated-seats")!;
    expect(heated.from.map((p) => p.id)).toEqual(["plus"]);
    expect(run("plus", "cold").added.find((f) => f.id === "heated-seats")!.from.map((p) => p.id)).toEqual(["plus", "cold"]);
  });

  it("ignores packages not offered on the trim", () => {
    expect(run("gt-only").picked).toEqual([]);
    expect(run().states.get("gt-only")).toEqual({ kind: "unavailable" });
    expect([...keepAvailable(year, trim, ["gt-only", "nav", "gone"])]).toEqual(["nav"]);
  });
});

describe("real Challenger data", () => {
  const data = real as unknown as Dataset;
  const y2019 = data.years.find((y) => y.year === 2019)!;
  const sxt = y2019.trims.find((t) => t.id === "sxt")!;

  it("2019 SXT: Plus rules out the Cold Weather Group and makes navigation cheaper", () => {
    const s = evaluateSelection({ year: y2019, trim: sxt, picked: new Set(["plus", "navigation"]) });
    expect(s.states.get("cold-weather-group")?.kind).toBe("blocked");
    expect(s.prices.get("navigation")).toBe(795);
    expect(s.totalUsd).toBe(27295 + 3000 + 795);
  });
});
