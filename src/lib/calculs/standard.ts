import type {
  LineItem,
  LineForfait,
  QuantityResult,
  CalcOutput,
  Quantite,
  TransportPackaging,
  Outillage,
} from "./types";
import {
  normalizeQuantites,
  normalizeTransportPackaging,
  normalizeOutillage,
  resolveMargePct,
  resolveLineMargePct,
  getPrixAchat,
  getMargeParQuantite,
  getTransportLigneGlobal,
  getTransportLigneUnit,
  isLineActiveForQuantity,
  getTransportPackagingGlobal,
  getOutillageGlobal,
} from "./types";

export type StandardParams = {
  coef_marge_pct: number;
  frais_fixes_pct: number;
  commission_sourcing: boolean;
  commission_sourcing_pct: number;
  commission_sourcing_min_eur: number;
  commission_rapporteur_pct: number;
  seuil_alerte_marge_pct: number;
};

export type StandardInput = {
  quantites: Quantite[];
  achatsPrincipaux: LineItem[];
  transportPackaging?: TransportPackaging;
  outillage?: Outillage;
  /** @deprecated legacy field kept for old dossiers — ignored by calc. */
  achatsAnnexes?: LineForfait[];
  params: StandardParams;
};

export const STANDARD_DEFAULTS: StandardParams = {
  coef_marge_pct: 33.33,
  frais_fixes_pct: 4,
  commission_sourcing: true,
  commission_sourcing_pct: 5,
  commission_sourcing_min_eur: 200,
  commission_rapporteur_pct: 0,
  seuil_alerte_marge_pct: 20,
};

export function calculerStandard(input: StandardInput): CalcOutput {
  const { achatsPrincipaux, params } = input;
  const quantites = normalizeQuantites(input.quantites);
  const tp = normalizeTransportPackaging(input.transportPackaging, quantites.length);
  const outillage = normalizeOutillage(input.outillage, quantites.length);

  const scenarios: QuantityResult[] = quantites.map((quant, qi) => {
    const Q = Number(quant.qty) || 0;
    const mq = quant.margePct;
    const transportLignesGlobal = achatsPrincipaux.reduce(
      (s, l) => s + (isLineActiveForQuantity(l, qi) ? getTransportLigneGlobal(l, qi) : 0),
      0,
    );
    const transportLignesUnit = achatsPrincipaux.reduce(
      (s, l) => s + (isLineActiveForQuantity(l, qi) ? getTransportLigneUnit(l, qi, Q) : 0),
      0,
    );
    const sumPrincipaux = achatsPrincipaux.reduce(
      (s, l) => s + (isLineActiveForQuantity(l, qi) ? getPrixAchat(l, qi) : 0),
      0,
    );
    const tpGlobal = getTransportPackagingGlobal(tp, qi);
    const tpUnit = Q > 0 ? tpGlobal / Q : 0;
    const outillageGlobal = getOutillageGlobal(outillage, qi);
    const outillageUnit = Q > 0 ? outillageGlobal / Q : 0;
    const baseAchatUnit = sumPrincipaux + transportLignesUnit + tpUnit + outillageUnit;

    let commSourcingUnit = 0;
    if (params.commission_sourcing && Q > 0) {
      const pct = params.commission_sourcing_pct / 100;
      const commTotal = baseAchatUnit * pct * Q;
      commSourcingUnit =
        commTotal >= params.commission_sourcing_min_eur
          ? baseAchatUnit * pct
          : params.commission_sourcing_min_eur / Q;
    }

    const prixUnitaireAchat = baseAchatUnit + commSourcingUnit;

    // Per-line PV using effective margin (line > quantity > default).
    let pvUnit = 0;
    for (const l of achatsPrincipaux) {
      if (!isLineActiveForQuantity(l, qi)) continue;
      const m = resolveLineMargePct(l, qi, mq, params.coef_marge_pct);
      const lineBase = getPrixAchat(l, qi) + getTransportLigneUnit(l, qi, Q);
      pvUnit += lineBase * (1 + m / 100);
    }
    // Transport / Packaging: margin is OPT-IN. Without an explicit margin, it is
    // billed to the client at cost (sans marge).
    const tpHasMargin =
      getMargeParQuantite(tp, qi) !== null || (tp.margePct !== null && tp.margePct !== undefined);
    const mTP = getMargeParQuantite(tp, qi) ?? (tpHasMargin ? Number(tp.margePct) : 0);
    pvUnit += tpUnit * (1 + mTP / 100);
    const outillageHasMargin =
      getMargeParQuantite(outillage, qi) !== null ||
      (outillage.margePct !== null && outillage.margePct !== undefined);
    const mOutillage =
      getMargeParQuantite(outillage, qi) ?? (outillageHasMargin ? Number(outillage.margePct) : 0);
    pvUnit += outillageUnit * (1 + mOutillage / 100);
    // Sourcing commission → marge par défaut (quantité > défaut) — comportement historique.
    const mSourcing = resolveMargePct(null, mq, params.coef_marge_pct);
    pvUnit += commSourcingUnit * (1 + mSourcing / 100);

    const prixVenteNetUnit = pvUnit;
    const achatsTotal = prixUnitaireAchat * Q;
    const fraisFixes = achatsTotal * (params.frais_fixes_pct / 100);
    const budgetNet = prixVenteNetUnit * Q;
    const commRapUnit = prixVenteNetUnit * (params.commission_rapporteur_pct / 100);
    const commRapTotal = commRapUnit * Q;
    const totalPrixUnitaire = prixVenteNetUnit + commRapUnit + (Q > 0 ? fraisFixes / Q : 0);
    const totalCA = totalPrixUnitaire * Q;
    // Les frais fixes sont un bonus ajouté au prix final : ils ne dégradent pas la marge affichée.
    const totalDepenses = achatsTotal + commRapTotal;
    const margeNet = budgetNet - achatsTotal;
    const margePct = budgetNet > 0 ? margeNet / budgetNet : 0;

    return {
      quantite: Q,
      prixUnitaireAchat,
      prixVenteNetUnit,
      achatsTotal,
      fraisFixes,
      commissionSourcingUnit: commSourcingUnit,
      commissionRapporteurUnit: commRapUnit,
      commissionRapporteurTotal: commRapTotal,
      transportPackagingUnit: tpUnit,
      transportPackagingGlobal: tpGlobal,
      transportPackagingSansMarge: !tpHasMargin,
      transportPackagingMargePct: mTP,
      transportLignesUnit,
      transportLignesGlobal,
      outillageUnit,
      outillageGlobal,
      outillageSansMarge: !outillageHasMargin,
      outillageMargePct: mOutillage,
      totalPrixUnitaire,
      totalCA,
      totalDepenses,
      margeNet,
      margePct,
      alerteMarge: margePct < params.seuil_alerte_marge_pct / 100,
    };
  });

  return {
    scenarios,
    totalMargeNet: scenarios.reduce((s, r) => s + r.margeNet, 0),
    totalCA: scenarios.reduce((s, r) => s + r.totalCA, 0),
  };
}
