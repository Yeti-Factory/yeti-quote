import {
  getPrixAchat,
  getTransportLigneGlobal,
  isLineActiveForQuantity,
  isOptionLine,
  normalizeQuantites,
  type LineForfait,
  type LineItem,
} from "./calculs/types";
import {
  isStandsOptionSection,
  resolveStandsSectionLabel,
  type StandsSection,
} from "./calculs/stands";

type PurchasePayload = {
  quantites?: unknown;
  achatsPrincipaux?: LineItem[];
  achatsContra?: LineItem[];
  forfaitsContra?: LineForfait[];
  sections?: StandsSection[];
};

type PurchaseLine = {
  title: string;
  isOption: boolean;
  amountsCents: (number | null)[];
};

type SupplierPurchases = {
  name: string;
  lines: PurchaseLine[];
  totalsCents: (number | null)[];
};

export function getSupplierPurchases(type: string, payload: PurchasePayload) {
  const quantities = normalizeQuantites(payload.quantites)
    .map(({ qty }, index) => ({ qty, index }))
    .filter(({ qty }) => Number.isFinite(qty) && qty > 0);
  const suppliers = new Map<string, SupplierPurchases>();

  function addLine(
    line: { fournisseur?: string; libelle: string },
    isOption: boolean,
    getAmount: (quantity: number, index: number) => number | null,
    sectionLabel?: string,
  ) {
    const amountsCents = quantities.map(({ qty, index }) => {
      const amount = getAmount(qty, index);
      return amount !== null && Number.isFinite(amount) ? Math.round(amount * 100) : null;
    });
    if (!amountsCents.some((amount) => amount !== null && amount !== 0)) return;

    const name = String(line.fournisseur ?? "")
      .trim()
      .replace(/\s+/g, " ");
    const key = name.toLocaleLowerCase("fr-FR");
    const supplier = suppliers.get(key) ?? {
      name,
      lines: [],
      totalsCents: Array<number | null>(quantities.length).fill(null),
    };
    const title = String(line.libelle ?? "").trim();
    supplier.lines.push({
      title: [sectionLabel, title].filter(Boolean).join(" — ") || "Article sans libellé",
      isOption,
      amountsCents,
    });
    amountsCents.forEach((amount, index) => {
      if (amount !== null)
        supplier.totalsCents[index] = (supplier.totalsCents[index] ?? 0) + amount;
    });
    suppliers.set(key, supplier);
  }

  const items = type === "standard" ? payload.achatsPrincipaux : payload.achatsContra;
  if (type === "standard" || type === "contra") {
    for (const line of items ?? []) {
      addLine(line, isOptionLine(line), (quantity, index) =>
        isLineActiveForQuantity(line, index)
          ? getPrixAchat(line, index) * quantity + getTransportLigneGlobal(line, index)
          : null,
      );
    }
  }
  if (type === "contra") {
    for (const line of payload.forfaitsContra ?? []) {
      addLine(line, isOptionLine(line), () => Number(line.montantGlobal));
    }
  }
  if (type === "stands") {
    (payload.sections ?? []).forEach((section, index) => {
      const name = resolveStandsSectionLabel(section, index);
      const isOption = isStandsOptionSection(section, name);
      for (const line of section.lignes ?? []) {
        addLine(
          line,
          isOption,
          (quantity, quantityIndex) =>
            isLineActiveForQuantity(line, quantityIndex)
              ? Number(line.prixUnitaire) * quantity
              : null,
          name,
        );
      }
    });
  }

  return {
    quantities,
    suppliers: [...suppliers.values()].sort((a, b) => {
      if (!a.name || !b.name) return Number(!a.name) - Number(!b.name);
      return a.name.localeCompare(b.name, "fr-FR");
    }),
  };
}
