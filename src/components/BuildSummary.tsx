import type { Dataset, Id, Trim } from "../data/schema";
import type { BuildSummary as Summary } from "../data/selection";
import { formatUsd } from "../data/format";
import { FeatureItem } from "./FeatureItem";
import { ConfidenceBadge } from "./ConfidenceBadge";

interface Props {
  summary: Summary;
  trim: Trim;
  year: number;
  features: Dataset["features"];
  /** Picks that are not offered on this year and trim (kept so they come back if you switch back). */
  droppedCount: number;
  onRemove: (id: Id) => void;
  onClear: () => void;
}

const names = (pkgs: { name: string }[]) => pkgs.map((p) => p.name).join(", ");

export function BuildSummary({ summary, trim, year, features, droppedCount, onRemove, onClear }: Props) {
  const { picked, prices, issues } = summary;
  const priceLabel = (v: number | undefined) => (v === undefined ? "price unknown" : formatUsd(v));
  const lowerBound = summary.unknownPrices.length > 0;

  return (
    <aside className="build" id="build" aria-label="Your build">
      <div className="build-head">
        <h2>Your build</h2>
        {picked.length > 0 && (
          <button type="button" className="link-btn" onClick={onClear}>
            Clear
          </button>
        )}
      </div>
      <p className="build-trim">
        {year} {trim.name}
        <span className="build-price">{trim.baseMsrpUsd !== undefined ? formatUsd(trim.baseMsrpUsd) : "base price unknown"}</span>
      </p>

      {picked.length === 0 ? (
        <p className="note">Add packages to see the combined price and features. Several can be picked at once.</p>
      ) : (
        <ul className="build-list">
          {picked.map((p) => (
            <li key={p.id}>
              <span>{p.name}</span>
              <span className="build-price">{priceLabel(prices.get(p.id))}</span>
              <button type="button" className="remove-btn" aria-label={`Remove ${p.name}`} onClick={() => onRemove(p.id)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="build-total">
        <span>Total</span>
        <strong>
          {summary.totalUsd !== undefined
            ? `${lowerBound ? "from " : ""}${formatUsd(summary.totalUsd)}`
            : summary.optionsUsd === 0 && lowerBound
              ? "unknown"
              : `${formatUsd(summary.optionsUsd)} in options`}
        </strong>
      </p>
      {lowerBound && <p className="note">Not counted: {names(summary.unknownPrices)} (price unknown).</p>}
      {summary.totalUsd === undefined && <p className="note">The {trim.name} base price for {year} isn't known yet.</p>}

      {issues.length > 0 && (
        <ul className="build-issues" role="status">
          {issues.map((i) =>
            i.kind === "missing" ? (
              <li key={`m-${i.pkg.id}`}>
                {i.pkg.name} needs {names(i.requires)}.
              </li>
            ) : (
              <li key={`c-${i.a.id}-${i.b.id}`}>
                {i.a.name} and {i.b.name} can't be ordered together
                {i.reason === "included" ? " (one already contains the other)" : ""}.
              </li>
            ),
          )}
        </ul>
      )}

      {picked.length > 0 && (
        <p className="note">
          {summary.unknownRules.length === 0 ? (
            <>
              Combination rules checked <ConfidenceBadge value={summary.rulesConfidence} />
            </>
          ) : summary.unknownRules.length === picked.length ? (
            "We don't have sources on which of these can be combined. A dealer order guide would confirm it."
          ) : (
            `Compatibility not confirmed for ${names(summary.unknownRules)}.`
          )}
        </p>
      )}

      {droppedCount > 0 && (
        <p className="note">
          {droppedCount === 1 ? "1 earlier pick isn't" : `${droppedCount} earlier picks aren't`} offered on the {year}{" "}
          {trim.name}. Switch back to see {droppedCount === 1 ? "it" : "them"} again.
        </p>
      )}

      {summary.added.length > 0 && (
        <>
          <h3 className="build-sub">Adds {summary.added.length} features</h3>
          <ul className="features">
            {summary.added.map((f) =>
              features[f.id] ? (
                <FeatureItem
                  key={f.id}
                  feature={features[f.id]}
                  note={picked.length > 1 ? `from ${names(f.from)}` : undefined}
                />
              ) : null,
            )}
          </ul>
        </>
      )}
      {summary.alreadyStandard.length > 0 && (
        <p className="note">
          Already standard on the {trim.name}: {summary.alreadyStandard.map((f) => features[f.id]?.name ?? f.id).join(", ")}.
        </p>
      )}
    </aside>
  );
}
