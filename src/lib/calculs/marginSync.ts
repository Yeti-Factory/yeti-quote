import type { LineItem, Quantite } from "./types";

/** Editing the dossier default starts a new common baseline. */
export function resetIndividualMargins<T extends Pick<LineItem, "margePct">>(line: T): T {
  return {
    ...line,
    margePct: null,
    margeConfirmed: false,
    margeParQuantite: undefined,
    margeParQuantiteConfirmed: undefined,
  };
}

/** Preserve the identity of margin columns when quantities are added or removed. */
export function resizeMarginColumns<
  T extends Pick<LineItem, "margeParQuantite" | "margeParQuantiteConfirmed">,
>(oldQuantities: Quantite[], quantities: Quantite[], line: T): T {
  if (oldQuantities.length === quantities.length) return line;
  const margins = oldQuantities.map((_, index) => line.margeParQuantite?.[index] ?? null);
  const confirmed = oldQuantities.map(
    (_, index) => line.margeParQuantiteConfirmed?.[index] === true,
  );
  if (quantities.length < oldQuantities.length) {
    let removed = quantities.findIndex((q, index) => q !== oldQuantities[index]);
    if (removed < 0) removed = oldQuantities.length - 1;
    margins.splice(removed, 1);
    confirmed.splice(removed, 1);
  }
  while (margins.length < quantities.length) {
    margins.push(null);
    confirmed.push(false);
  }
  return { ...line, margeParQuantite: margins, margeParQuantiteConfirmed: confirmed };
}

/** A quantity margin is an explicit reset of the article margins in that column. */
export function syncQuantityMargins<
  T extends Pick<
    LineItem,
    "margePct" | "margeConfirmed" | "margeParQuantite" | "margeParQuantiteConfirmed"
  >,
>(oldQuantities: Quantite[], quantities: Quantite[], lines: T[], defaultMargin: number): T[] {
  if (oldQuantities.length !== quantities.length) return lines;
  const changed = quantities.map(
    (quantity, index) =>
      quantity.margePct !== oldQuantities[index]?.margePct ||
      quantity.margeConfirmed !== oldQuantities[index]?.margeConfirmed,
  );
  if (!changed.some(Boolean)) return lines;
  return lines.map((line) => ({
    ...line,
    margePct: null,
    margeConfirmed: false,
    margeParQuantite: quantities.map((quantity, index) =>
      changed[index]
        ? (quantity.margePct ?? defaultMargin)
        : (line.margeParQuantite?.[index] ?? line.margePct ?? null),
    ),
    margeParQuantiteConfirmed: quantities.map((quantity, index) =>
      changed[index]
        ? quantity.margeConfirmed === true || (quantity.margePct ?? defaultMargin) === defaultMargin
        : line.margeParQuantite?.[index] != null
          ? line.margeParQuantiteConfirmed?.[index] === true
          : line.margeConfirmed === true,
    ),
  }));
}
