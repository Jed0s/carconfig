import type { Dataset, Id, Package, Trim } from "../data/schema";
import type { PackageChange } from "../data/diff";
import type { PackageState } from "../data/selection";
import { formatUsd, packagePrice } from "../data/format";
import { FeatureItem } from "./FeatureItem";
import { ConfidenceBadge } from "./ConfidenceBadge";

interface Props {
  pkg: Package;
  trim: Trim;
  features: Dataset["features"];
  packageNames: Record<string, string>;
  /** Changes compared with the previous year, when highlighting is on. */
  change?: PackageChange;
  /** Where the package stands in the current build. */
  state: PackageState;
  /** Price after combination discounts, when picked. */
  effectivePrice?: number;
  onToggle: () => void;
  /** Picks another package (used for "Add X" on missing prerequisites). */
  onPick: (id: Id) => void;
  /** Removes the blocking packages and picks this one. */
  onReplace: (remove: Id[]) => void;
}

const list = (pkgs: Package[]) => pkgs.map((p) => p.name).join(", ");

export function PackageCard({
  pkg,
  trim,
  features,
  packageNames,
  change,
  state,
  effectivePrice,
  onToggle,
  onPick,
  onReplace,
}: Props) {
  const available = state.kind !== "unavailable";
  const picked = state.kind === "picked";
  const listPrice = packagePrice(pkg, trim.id);
  const price = picked && effectivePrice !== undefined ? effectivePrice : listPrice;
  const discounted = picked && effectivePrice !== undefined && listPrice !== undefined && effectivePrice < listPrice;
  const standard = new Set(trim.standardFeatures);
  const name = (id: Id) => packageNames[id] ?? id;

  const classes = ["card"];
  if (!available) classes.push("is-unavailable");
  if (change?.isNew) classes.push("is-new");
  if (picked) classes.push("is-picked");
  if (state.kind === "blocked" || state.kind === "included") classes.push("is-blocked");

  const discountText = Object.entries(pkg.priceWith ?? {})
    .filter(([, v]) => v !== undefined)
    .map(([id, v]) => `${formatUsd(v as number)} with ${name(id)}`)
    .join(", ");

  return (
    <article className={classes.join(" ")}>
      <header className="card-head">
        <h3>
          {change?.isNew && <span className="change-badge new">New package</span>} {pkg.name}{" "}
          <ConfidenceBadge value={pkg.confidence} />
        </h3>
        <span className="price">
          {!available ? (
            "Not offered on " + trim.name
          ) : price !== undefined ? (
            <>
              {discounted && <s className="was">{formatUsd(listPrice!)}</s>} {formatUsd(price)}
            </>
          ) : (
            "Price unknown"
          )}
        </span>
      </header>

      {available && (
        <div className="pick-row">
          <button
            type="button"
            className="pick-btn"
            aria-pressed={picked}
            disabled={state.kind === "blocked" || state.kind === "included"}
            onClick={onToggle}
          >
            {picked ? "✓ In build" : "Add to build"}
          </button>
          {state.kind === "blocked" && (
            <span className="state-msg">
              Can't combine with {list(state.by)}.{" "}
              <button type="button" className="link-btn inline" onClick={() => onReplace(state.by.map((p) => p.id))}>
                Swap it for this
              </button>
            </span>
          )}
          {state.kind === "included" && <span className="state-msg">Already part of {list(state.by)}.</span>}
        </div>
      )}

      {picked && state.missing.length > 0 && (
        <p className="warn" role="status">
          Needs {list(state.missing)} to be ordered.{" "}
          {state.missing.map((m) => (
            <button key={m.id} type="button" className="link-btn inline" onClick={() => onPick(m.id)}>
              Add {m.name}
            </button>
          ))}
        </p>
      )}
      {picked && state.conflicts.length > 0 && (
        <p className="warn" role="status">
          Can't be ordered together with {list(state.conflicts)}. Remove one of them.
        </p>
      )}

      {(pkg.requires?.length || pkg.includes?.length || pkg.excludes?.length || discountText) && (
        <p className="deps">
          {pkg.requires?.length ? <>Requires {pkg.requires.map(name).join(", ")}. </> : null}
          {pkg.includes?.length ? <>Includes {pkg.includes.map(name).join(", ")}. </> : null}
          {pkg.excludes?.length ? <>Not with {pkg.excludes.map(name).join(", ")}. </> : null}
          {discountText ? <>{discountText}. </> : null}
          {pkg.rulesConfidence && <ConfidenceBadge value={pkg.rulesConfidence} />}
        </p>
      )}
      {available && !pkg.rulesConfidence && (
        <p className="deps unknown" title="We have no source on which packages this one requires or rules out.">
          Compatibility with other packages not confirmed.
        </p>
      )}

      <ul className="features">
        {pkg.features.map((id) => {
          const f = features[id];
          if (!f) return null;
          return (
            <FeatureItem
              key={id}
              feature={f}
              tag={featureTag(id, f.replaces, standard, features)}
              muted={standard.has(id)}
              change={change?.addedFeatures.has(id) ? "new" : undefined}
            />
          );
        })}
        {change?.removedFeatures.map((id) =>
          features[id] ? <FeatureItem key={id} feature={features[id]} change="removed" /> : null,
        )}
      </ul>

      {pkg.notes && <p className="note">{pkg.notes}</p>}
    </article>
  );
}

/** Tag for a package item relative to what the trim already has. */
function featureTag(
  id: string,
  replaces: string | undefined,
  standard: Set<string>,
  features: Dataset["features"],
): string | undefined {
  if (standard.has(id)) return "already standard";
  if (replaces && standard.has(replaces)) {
    return `replaces standard ${(features[replaces]?.name ?? replaces).toLowerCase()}`;
  }
  return undefined;
}
