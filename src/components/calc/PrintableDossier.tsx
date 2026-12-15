import { Fragment } from "react";
import { fmtEUR, fmtPct, fmtDate } from "@/lib/format";
import {
  resolveMargePct,
  normalizeQuantites,
  normalizeTransportPackaging,
  normalizeOutillage,
  getPrixAchat,
  getMargeParQuantite,
  getTransportLigneGlobal,
  getTransportLigneUnit,
  resolveLineMargePct,
  isLineActiveForQuantity,
  getTransportPackagingGlobal,
  getOutillageGlobal,
  type Quantite,
  type TransportPackaging,
  type Outillage,
} from "@/lib/calculs/types";
import type { StandardInput } from "@/lib/calculs/standard";
import type { ContraInput } from "@/lib/calculs/contra";
import type { StandsInput } from "@/lib/calculs/stands";
import { calculerStandard } from "@/lib/calculs/standard";
import {
  calculerContra,
  pvFromContraSharedRaw,
  resolveContraLineMargePct,
  sanitizeContraInput,
} from "@/lib/calculs/contra";

import { calculerStands } from "@/lib/calculs/stands";

type Meta = {
  reference: string;
  objet: string;
  clientName: string;
  userName?: string;
  type: string;
  onedriveNote?: string;
};

function TypeLabel(t: string) {
  if (t === "standard") return "Standard";
  if (t === "contra") return "Contra";
  if (t === "stands") return "Stand";
  if (t === "kits") return "Kits";
  return t;
}

function Header({ meta }: { meta: Meta }) {
  return (
    <div className="header">
      <div style={{ display: "flex", alignItems: "center", gap: "10pt" }}>
        <img src="/yeti-logo.png" alt="Yeti Factory" />
        <div>
          <h1>Feuille de calcul — {TypeLabel(meta.type)}</h1>
          <div style={{ fontSize: "9pt", color: "#333" }}>
            <strong>{meta.reference || "(sans dossier)"}</strong> ·{" "}
            {meta.objet || "(sans référence)"}
          </div>
        </div>
      </div>
      <div className="meta">
        <div>
          <strong>Client :</strong> {meta.clientName || "—"}
        </div>
        <div>
          <strong>Imprimé le :</strong> {fmtDate(new Date())}
        </div>
        {meta.userName && (
          <div>
            <strong>Utilisateur :</strong> {meta.userName}
          </div>
        )}
      </div>
    </div>
  );
}

function fixedFeeUnitShare(scenario: any, baseUnit: number, totalBasisUnit: number) {
  const fixedFees = Number(scenario?.fraisFixes) || 0;
  const quantity = Number(scenario?.quantite) || 0;
  if (quantity <= 0 || baseUnit <= 0 || totalBasisUnit <= 0) return 0;
  return (fixedFees * (baseUnit / totalBasisUnit)) / quantity;
}

function QuantitesTable({
  quantites,
  defaultMargePct,
}: {
  quantites: Quantite[];
  defaultMargePct: number;
}) {
  const qs = normalizeQuantites(quantites);
  if (qs.length === 0) return null;
  return (
    <section>
      <h2>Quantités</h2>
      <table>
        <thead>
          <tr>
            <th>Colonne</th>
            <th className="num">Quantité</th>
            <th className="num">Marge quantité %</th>
          </tr>
        </thead>
        <tbody>
          {qs.map((q, i) => (
            <tr key={i}>
              <td>Col. {i + 1}</td>
              <td className="num">{q.qty.toLocaleString("fr-FR")}</td>
              <td className="num">
                {(q.margePct ?? defaultMargePct).toLocaleString("fr-FR", {
                  maximumFractionDigits: 2,
                })}{" "}
                %
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function LineTable({
  title,
  lines,
  field,
  quantites,
  defaultMargePct,
  contraCoefPct,
  fixedFeeUnitShare,
}: {
  title: string;
  lines: any[];
  field: "prixUnitaire" | "montantGlobal";
  quantites: Quantite[];
  defaultMargePct: number;
  /** If provided (Contra), PV follows the historical Excel shared-margin coefficient. */
  contraCoefPct?: number;
  fixedFeeUnitShare?: (line: any, quantityIndex: number, baseUnit: number) => number;
}) {
  const qs = normalizeQuantites(quantites);
  const isGrid = field === "prixUnitaire";
  const isContra = contraCoefPct !== undefined;
  return (
    <section>
      <h2>{title}</h2>
      <table>
        <thead>
          <tr>
            <th>Libellé</th>
            <th style={{ width: "12%" }}>Fournisseur</th>
            {isGrid ? (
              qs.map((q, i) => (
                <th key={`a${i}`} className="num">
                  {isContra ? "Achat brut" : "Achat"} qté {q.qty.toLocaleString("fr-FR")}
                </th>
              ))
            ) : (
              <th className="num" style={{ width: "12%" }}>
                Montant global
              </th>
            )}
            <th className="num" style={{ width: "8%" }}>
              {isContra ? "Marge Yeti %" : "Marge %"}
            </th>
            {qs.map((q, i) => (
              <th key={`pv${i}`} className="num">
                PV qté {q.qty.toLocaleString("fr-FR")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.length === 0 && (
            <tr>
              <td
                colSpan={3 + qs.length + (isGrid ? qs.length : 1)}
                style={{ textAlign: "center", color: "#666" }}
              >
                Aucune ligne.
              </td>
            </tr>
          )}
          {lines.map((l, i) => {
            const globalAmount = Number(l.montantGlobal) || 0;
            const hasLineTransport =
              isGrid &&
              qs.some(
                (_q, qi) =>
                  isLineActiveForQuantity(l, qi) &&
                  Math.abs(getTransportLigneGlobal(l, qi)) > 0.005,
              );
            return (
              <Fragment key={i}>
                <tr>
                  <td className="strong">{l.libelle}</td>
                  <td>{l.fournisseur ?? ""}</td>
                  {isGrid ? (
                    qs.map((_q, qi) => (
                      <td key={`a${qi}`} className="num">
                        {isLineActiveForQuantity(l, qi) ? fmtEUR(getPrixAchat(l, qi)) : "—"}
                      </td>
                    ))
                  ) : (
                    <td className="num">{fmtEUR(globalAmount)}</td>
                  )}
                  <td className="num">
                    {(l.margeParQuantite?.[0] ?? l.margePct ?? defaultMargePct).toLocaleString(
                      "fr-FR",
                      {
                        maximumFractionDigits: 2,
                      },
                    )}{" "}
                    %
                  </td>
                  {qs.map((q, qi) => {
                    if (isGrid && !isLineActiveForQuantity(l, qi)) {
                      return (
                        <td key={`pv${qi}`} className="num">
                          —
                        </td>
                      );
                    }
                    const m = isContra
                      ? resolveContraLineMargePct(l, qi, q.margePct, q.margeConfirmed)
                      : isGrid
                        ? resolveLineMargePct(l, qi, q.margePct, defaultMargePct)
                        : resolveMargePct(l.margePct, q.margePct, defaultMargePct);
                    const transportUnit = isGrid ? getTransportLigneUnit(l, qi, q.qty) : 0;
                    const base = isGrid
                      ? getPrixAchat(l, qi) + transportUnit
                      : q.qty > 0
                        ? globalAmount / q.qty
                        : globalAmount;
                    const pv = isContra
                      ? pvFromContraSharedRaw(base, contraCoefPct ?? 0, m)
                      : base * (1 + m / 100);
                    return (
                      <td key={`pv${qi}`} className="num">
                        {fmtEUR(pv + (fixedFeeUnitShare?.(l, qi, base) ?? 0))}
                      </td>
                    );
                  })}
                </tr>
                {hasLineTransport && (
                  <tr>
                    <td style={{ color: "#666", fontSize: "8pt" }}>Transport ligne</td>
                    <td />
                    {qs.map((_q, qi) => (
                      <td key={`tl${qi}`} className="num" style={{ color: "#666" }}>
                        {isLineActiveForQuantity(l, qi)
                          ? fmtEUR(getTransportLigneGlobal(l, qi))
                          : "—"}
                      </td>
                    ))}
                    <td />
                    {qs.map((q, qi) => (
                      <td key={`tlu${qi}`} className="num" style={{ color: "#666" }}>
                        {isLineActiveForQuantity(l, qi) && q.qty > 0
                          ? fmtEUR(getTransportLigneUnit(l, qi, q.qty)) + " /u"
                          : "—"}
                      </td>
                    ))}
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function TransportPackagingTable({
  quantites,
  transportPackaging,
  contraCoefPct,
  defaultMargePct,
  useDefaultMarginWhenEmpty = false,
  fixedFeeUnitShare,
}: {
  quantites: Quantite[];
  transportPackaging?: TransportPackaging;
  /** If provided (Contra), the Contra markup is applied on top of the unit cost. */
  contraCoefPct?: number;
  defaultMargePct?: number;
  useDefaultMarginWhenEmpty?: boolean;
  fixedFeeUnitShare?: (quantityIndex: number, baseUnit: number) => number;
}) {
  const qs = normalizeQuantites(quantites);
  if (qs.length === 0) return null;
  const tp = normalizeTransportPackaging(transportPackaging, qs.length);
  const hasMargin = tp.margePct !== null && tp.margePct !== undefined;
  const defaultMargin = defaultMargePct ?? 0;
  const marginLabel = hasMargin
    ? `Marge ${Number(tp.margePct).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`
    : useDefaultMarginWhenEmpty
      ? `Marge quantité / défaut ${defaultMargin.toLocaleString("fr-FR", {
          maximumFractionDigits: 2,
        })} %`
      : "Sans marge (refacturé au coût)";
  return (
    <section>
      <h2>
        Transport {tp.pricingMode === "global" ? "— montant global" : "— détaillé par quantité"}
        {" — "}
        {marginLabel}
      </h2>
      <table>
        <thead>
          <tr>
            <th style={{ width: "16%" }}>Quantité</th>
            <th className="num" style={{ width: "20%" }}>
              Montant global
            </th>
            <th className="num" style={{ width: "20%" }}>
              Coût unitaire
            </th>
            <th className="num">PV unitaire répercuté</th>
          </tr>
        </thead>
        <tbody>
          {qs.map((q, i) => {
            const g = getTransportPackagingGlobal(tp, i);
            const unit = q.qty > 0 ? g / q.qty : 0;
            const effectiveMargin =
              contraCoefPct !== undefined
                ? resolveContraLineMargePct(tp, i, q.margePct, q.margeConfirmed)
                : (getMargeParQuantite(tp, i) ?? (hasMargin ? Number(tp.margePct) : 0));
            const pv =
              contraCoefPct !== undefined
                ? pvFromContraSharedRaw(unit, contraCoefPct, effectiveMargin)
                : unit * (1 + effectiveMargin / 100);
            return (
              <tr key={i}>
                <td>Qté {q.qty.toLocaleString("fr-FR")}</td>
                <td className="num">{fmtEUR(g)}</td>
                <td className="num">{q.qty > 0 ? fmtEUR(unit) : "—"}</td>
                <td className="num">
                  {q.qty > 0 ? fmtEUR(pv + (fixedFeeUnitShare?.(i, unit) ?? 0)) : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function OutillageTable({
  quantites,
  outillage,
  contraCoefPct,
  defaultMargePct,
  useDefaultMarginWhenEmpty = false,
  fixedFeeUnitShare,
}: {
  quantites: Quantite[];
  outillage?: Outillage;
  /** If provided (Contra), PV follows the historical Excel shared-margin coefficient. */
  contraCoefPct?: number;
  defaultMargePct?: number;
  useDefaultMarginWhenEmpty?: boolean;
  fixedFeeUnitShare?: (quantityIndex: number, baseUnit: number) => number;
}) {
  const qs = normalizeQuantites(quantites);
  const out = normalizeOutillage(outillage, qs.length);
  if (
    qs.length === 0 ||
    !qs.some((_quantity, index) => Math.abs(getOutillageGlobal(out, index)) >= 0.005)
  )
    return null;
  const hasMargin = out.margePct !== null && out.margePct !== undefined;
  const isContra = contraCoefPct !== undefined;
  const defaultMargin = defaultMargePct ?? 0;
  const marginLabel = hasMargin
    ? `Marge ${Number(out.margePct).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`
    : useDefaultMarginWhenEmpty
      ? `Marge quantité / défaut ${defaultMargin.toLocaleString("fr-FR", {
          maximumFractionDigits: 2,
        })} %`
      : "Sans marge (refacturé au coût)";

  return (
    <section>
      <h2>Outillage — {marginLabel}</h2>
      <table>
        <thead>
          <tr>
            <th>Ligne</th>
            {qs.map((q, i) => (
              <th key={i} className="num">
                Qté {q.qty.toLocaleString("fr-FR")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Montant global fixe</td>
            {qs.map((_q, i) => (
              <td key={i} className="num">
                {fmtEUR(getOutillageGlobal(out, i))}
              </td>
            ))}
          </tr>
          <tr>
            <td>Coût unitaire</td>
            {qs.map((q, i) => {
              const unit = q.qty > 0 ? getOutillageGlobal(out, i) / q.qty : 0;
              return (
                <td key={i} className="num">
                  {q.qty > 0 ? fmtEUR(unit) : "—"}
                </td>
              );
            })}
          </tr>
          <tr>
            <td>PV unitaire répercuté</td>
            {qs.map((q, i) => {
              const unit = q.qty > 0 ? getOutillageGlobal(out, i) / q.qty : 0;
              const effectiveMargin = isContra
                ? resolveContraLineMargePct(out, i, q.margePct, q.margeConfirmed)
                : (getMargeParQuantite(out, i) ?? (hasMargin ? Number(out.margePct) : 0));
              const pv = isContra
                ? pvFromContraSharedRaw(unit, contraCoefPct ?? 0, effectiveMargin)
                : unit * (1 + effectiveMargin / 100);
              return (
                <td key={i} className="num">
                  {q.qty > 0 ? fmtEUR(pv + (fixedFeeUnitShare?.(i, unit) ?? 0)) : "—"}
                </td>
              );
            })}
          </tr>
        </tbody>
      </table>
    </section>
  );
}

function BonCommandeContraTable({ output, coefPct }: { output: any; coefPct: number }) {
  const scenarios = (output?.scenarios ?? []).filter((s: any) => s.quantite > 0);
  if (scenarios.length === 0) return null;
  return (
    <section>
      <h2 className="orange">Bon de commande Contra — coefficient {coefPct} %</h2>
      <table>
        <thead>
          <tr>
            <th>Ligne</th>
            {scenarios.map((s: any, i: number) => (
              <th key={i} className="num">
                Qté {s.quantite.toLocaleString("fr-FR")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Prix achat brut Contra /u</td>
            {scenarios.map((s: any, i: number) => (
              <td key={i} className="num">
                {fmtEUR(s.contraAchatBrutUnit ?? 0)}
              </td>
            ))}
          </tr>
          <tr>
            <td>Forfaits Contra /u</td>
            {scenarios.map((s: any, i: number) => (
              <td key={i} className="num">
                {fmtEUR(s.contraForfaitUnit ?? 0)}
              </td>
            ))}
          </tr>
          <tr>
            <td>Transport global /u</td>
            {scenarios.map((s: any, i: number) => (
              <td key={i} className="num">
                {fmtEUR(s.contraTransportUnit ?? 0)}
              </td>
            ))}
          </tr>
          <tr>
            <td>Outillage /u</td>
            {scenarios.map((s: any, i: number) => (
              <td key={i} className="num">
                {fmtEUR(s.contraOutillageUnit ?? 0)}
              </td>
            ))}
          </tr>
          <tr className="total-row">
            <td className="strong">Base unitaire avant marge Contra</td>
            {scenarios.map((s: any, i: number) => (
              <td key={i} className="num strong">
                {fmtEUR(s.contraBaseUnit ?? 0)}
              </td>
            ))}
          </tr>
          <tr className="total-row" style={{ background: "#FFF3E0" }}>
            <td className="strong">Unit price Contra (facturé)</td>
            {scenarios.map((s: any, i: number) => (
              <td key={i} className="num strong" style={{ color: "#E65100", fontWeight: 700 }}>
                {fmtEUR(s.contraPrixFactureUnit ?? 0)}
              </td>
            ))}
          </tr>
          <tr className="total-row" style={{ background: "#FFF3E0" }}>
            <td className="strong">Global for Contra</td>
            {scenarios.map((s: any, i: number) => (
              <td key={i} className="num strong" style={{ color: "#E65100", fontWeight: 700 }}>
                {fmtEUR(s.contraPrixFactureGlobal ?? 0)}
              </td>
            ))}
          </tr>
          <tr>
            <td>Marge Contra encaissée</td>
            {scenarios.map((s: any, i: number) => (
              <td key={i} className="num">
                {fmtEUR(s.margeContra ?? 0)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <div style={{ fontSize: "8pt", color: "#555", marginTop: "3pt" }}>
        Base unitaire = achat brut + forfaits + transport global + outillage. Prix facturé Contra =
        base × {(1 + coefPct / 100).toLocaleString("fr-FR", { maximumFractionDigits: 4 })}. Ce prix
        facturé est le prix d'achat final utilisé par Yeti pour calculer le prix de vente client
        (marge résiduelle Yeti).
      </div>
    </section>
  );
}

function ParamsBlock({ entries }: { entries: [string, string][] }) {
  return (
    <section>
      <h2>Paramètres utilisés</h2>
      <div className="params-grid">
        {entries.map(([k, v]) => (
          <div key={k}>
            <strong>{k} :</strong> {v}
          </div>
        ))}
      </div>
    </section>
  );
}

function ResultsTable({ output }: { output: any }) {
  const scenarios = (output?.scenarios ?? []).filter((s: any) => s.quantite > 0);
  if (scenarios.length === 0) return null;
  const rows: {
    label: string;
    key: string;
    fmt?: (v: number) => string;
    strong?: boolean;
    highlight?: boolean;
    optional?: boolean;
  }[] = [
    { label: "Prix unitaire achat", key: "prixUnitaireAchat", fmt: fmtEUR },
    {
      label: "Transport global /u",
      key: "transportPackagingUnit",
      fmt: fmtEUR,
      optional: true,
    },
    {
      label: "Transport lignes /u",
      key: "transportLignesUnit",
      fmt: fmtEUR,
      optional: true,
    },
    { label: "Outillage /u", key: "outillageUnit", fmt: fmtEUR, optional: true },
    {
      label: "Prix vente net unitaire",
      key: "prixVenteNetUnit",
      fmt: fmtEUR,
      strong: true,
      highlight: true,
    },
    { label: "Achats total", key: "achatsTotal", fmt: fmtEUR },
    { label: "Frais fixes ventilés", key: "fraisFixes", fmt: fmtEUR },
    { label: "Comm. sourcing /u", key: "commissionSourcingUnit", fmt: fmtEUR },
    { label: "Comm. rapporteur /u", key: "commissionRapporteurUnit", fmt: fmtEUR },
    { label: "Comm. rapporteur total", key: "commissionRapporteurTotal", fmt: fmtEUR },
    {
      label: "Total prix unitaire",
      key: "totalPrixUnitaire",
      fmt: fmtEUR,
      strong: true,
      highlight: true,
    },
    { label: "Total CA", key: "totalCA", fmt: fmtEUR, strong: true },
    { label: "Total dépenses", key: "totalDepenses", fmt: fmtEUR },
    { label: "Marge nette", key: "margeNet", fmt: fmtEUR, strong: true },
    { label: "% Marge", key: "margePct", fmt: fmtPct, strong: true },
  ];
  const visibleRows = rows.filter(
    (r) => !r.optional || scenarios.some((s: any) => Math.abs(Number(s[r.key]) || 0) > 0.005),
  );
  const critical = scenarios.filter((s: any) => s.margePct < 0.2).length;
  const alert = scenarios.some((s: any) => s.alerteMarge);
  return (
    <section>
      <h2 className="orange">Résultats — Synthèse prix de vente</h2>
      <table>
        <thead>
          <tr>
            <th>Quantité</th>
            <th className="num">Prix vente unitaire</th>
            <th className="num">Marge résiduelle</th>
            <th className="num">Marge nette</th>
            <th className="num">CA total</th>
          </tr>
        </thead>
        <tbody>
          {scenarios.map((s: any, i: number) => {
            const isCritical = s.margePct < 0.2;
            return (
              <tr key={i} className="total-row">
                <td className="strong">Qté {s.quantite.toLocaleString("fr-FR")}</td>
                <td className="num strong" style={{ fontSize: "13pt", color: "#E65100" }}>
                  {fmtEUR(s.totalPrixUnitaire)} / u
                </td>
                <td
                  className="num strong"
                  style={isCritical ? { color: "#b00", fontWeight: 700 } : undefined}
                >
                  {fmtPct(s.margePct)}
                </td>
                <td
                  className="num"
                  style={isCritical ? { color: "#b00", fontWeight: 700 } : undefined}
                >
                  {fmtEUR(s.margeNet)}
                </td>
                <td className="num">{fmtEUR(s.totalCA)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2 style={{ marginTop: "8pt" }}>Détail des indicateurs</h2>
      <table>
        <thead>
          <tr>
            <th>Indicateur</th>
            {scenarios.map((s: any, i: number) => (
              <th key={i} className="num">
                Qté {s.quantite.toLocaleString("fr-FR")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((r) => (
            <tr
              key={r.key}
              className={r.strong ? "total-row" : ""}
              style={r.highlight ? { background: "#FFF3E0" } : undefined}
            >
              <td className={r.strong ? "strong" : ""}>{r.label}</td>
              {scenarios.map((s: any, i: number) => (
                <td
                  key={i}
                  className="num"
                  style={
                    r.highlight
                      ? { color: "#E65100", fontWeight: 700 }
                      : (r.key === "margePct" || r.key === "margeNet") && s.margePct < 0.2
                        ? { color: "#b00", fontWeight: 700 }
                        : undefined
                  }
                >
                  {r.fmt ? r.fmt(s[r.key] as number) : (s[r.key] as number)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {critical > 0 && (
        <div className="alert">
          ⚠ Attention : marge résiduelle inférieure à 20 % sur {critical} scénario
          {critical > 1 ? "s" : ""}.
        </div>
      )}
      {alert && critical === 0 && (
        <div className="alert">Attention : marge insuffisante sur au moins un scénario.</div>
      )}
    </section>
  );
}

function StandardPrint({ payload }: { payload: StandardInput }) {
  const p = payload.params;
  const output = calculerStandard(payload);
  const qs = normalizeQuantites(payload.quantites);
  const tp = normalizeTransportPackaging(payload.transportPackaging, qs.length);
  const outillage = normalizeOutillage(payload.outillage, qs.length);
  const fixedFeeBasisUnit = (qi: number) => {
    const q = qs[qi]?.qty ?? 0;
    const achats = (payload.achatsPrincipaux ?? []).reduce(
      (sum, line) =>
        sum +
        (isLineActiveForQuantity(line, qi)
          ? getPrixAchat(line, qi) + getTransportLigneUnit(line, qi, q)
          : 0),
      0,
    );
    const tpUnit = q > 0 ? getTransportPackagingGlobal(tp, qi) / q : 0;
    const outillageUnit = q > 0 ? getOutillageGlobal(outillage, qi) / q : 0;
    return achats + tpUnit + outillageUnit;
  };
  return (
    <>
      <QuantitesTable quantites={payload.quantites} defaultMargePct={p.coef_marge_pct} />
      <LineTable
        title="Achats principaux"
        lines={payload.achatsPrincipaux}
        field="prixUnitaire"
        quantites={payload.quantites}
        defaultMargePct={p.coef_marge_pct}
        fixedFeeUnitShare={(_line, qi, base) =>
          fixedFeeUnitShare(output.scenarios[qi], base, fixedFeeBasisUnit(qi))
        }
      />
      <TransportPackagingTable
        quantites={payload.quantites}
        transportPackaging={payload.transportPackaging}
        fixedFeeUnitShare={(qi, base) =>
          fixedFeeUnitShare(output.scenarios[qi], base, fixedFeeBasisUnit(qi))
        }
      />
      <OutillageTable
        quantites={payload.quantites}
        outillage={payload.outillage}
        defaultMargePct={p.coef_marge_pct}
        fixedFeeUnitShare={(qi, base) =>
          fixedFeeUnitShare(output.scenarios[qi], base, fixedFeeBasisUnit(qi))
        }
      />
      <ParamsBlock
        entries={[
          ["Marge par défaut", `${p.coef_marge_pct} %`],
          ["Frais fixes", `${p.frais_fixes_pct} %`],
          ["Commission sourcing", p.commission_sourcing ? "Oui" : "Non"],
          ["Sourcing %", `${p.commission_sourcing_pct} %`],
          ["Sourcing mini", fmtEUR(p.commission_sourcing_min_eur)],
          ["Comm. rapporteur", `${p.commission_rapporteur_pct} %`],
          ["Seuil alerte marge", `${p.seuil_alerte_marge_pct} %`],
        ]}
      />
      <ResultsTable output={output} />
    </>
  );
}

function ContraPrint({ payload: rawPayload }: { payload: ContraInput }) {
  // Mêmes règles que le calcul : marges non confirmées ramenées à l'accord standard.
  const payload = sanitizeContraInput(rawPayload);
  const p = payload.params;
  const output = calculerContra(payload);
  const qs = normalizeQuantites(payload.quantites);
  const tp = normalizeTransportPackaging(payload.transportPackaging, qs.length);
  const outillage = normalizeOutillage(payload.outillage, qs.length);
  const contraFactor = 1 + (Number(p.coef_contra_pct) || 0) / 100;
  const fixedFeeBasisUnit = (qi: number) => {
    const q = qs[qi]?.qty ?? 0;
    const achats = (payload.achatsContra ?? []).reduce(
      (sum, line) =>
        sum +
        (isLineActiveForQuantity(line, qi)
          ? (getPrixAchat(line, qi) + getTransportLigneUnit(line, qi, q)) * contraFactor
          : 0),
      0,
    );
    const forfaits =
      q > 0
        ? (payload.forfaitsContra ?? []).reduce(
            (sum, line) => sum + ((Number(line?.montantGlobal) || 0) / q) * contraFactor,
            0,
          )
        : 0;
    const tpUnit = q > 0 ? (getTransportPackagingGlobal(tp, qi) / q) * contraFactor : 0;
    const outillageUnit = q > 0 ? (getOutillageGlobal(outillage, qi) / q) * contraFactor : 0;
    return achats + forfaits + tpUnit + outillageUnit;
  };

  return (
    <>
      <QuantitesTable quantites={payload.quantites} defaultMargePct={p.coef_contra_pct} />
      <LineTable
        title="Achats CHEZ CONTRA (prix brut transmis)"
        lines={payload.achatsContra}
        field="prixUnitaire"
        quantites={payload.quantites}
        defaultMargePct={p.coef_contra_pct}
        contraCoefPct={p.coef_contra_pct}
        fixedFeeUnitShare={(_line, qi, base) =>
          fixedFeeUnitShare(output.scenarios[qi], base * contraFactor, fixedFeeBasisUnit(qi))
        }
      />
      <LineTable
        title="Forfaits Contra (montants bruts)"
        lines={payload.forfaitsContra}
        field="montantGlobal"
        quantites={payload.quantites}
        defaultMargePct={p.coef_contra_pct}
        contraCoefPct={p.coef_contra_pct}
        fixedFeeUnitShare={(_line, qi, base) =>
          fixedFeeUnitShare(output.scenarios[qi], base * contraFactor, fixedFeeBasisUnit(qi))
        }
      />
      <TransportPackagingTable
        quantites={payload.quantites}
        transportPackaging={payload.transportPackaging}
        contraCoefPct={p.coef_contra_pct}
        defaultMargePct={p.coef_contra_pct}
        useDefaultMarginWhenEmpty
        fixedFeeUnitShare={(qi, base) =>
          fixedFeeUnitShare(output.scenarios[qi], base * contraFactor, fixedFeeBasisUnit(qi))
        }
      />
      <OutillageTable
        quantites={payload.quantites}
        outillage={payload.outillage}
        contraCoefPct={p.coef_contra_pct}
        defaultMargePct={p.coef_contra_pct}
        useDefaultMarginWhenEmpty
        fixedFeeUnitShare={(qi, base) =>
          fixedFeeUnitShare(output.scenarios[qi], base * contraFactor, fixedFeeBasisUnit(qi))
        }
      />
      <BonCommandeContraTable output={output} coefPct={p.coef_contra_pct} />
      <ParamsBlock
        entries={[
          ["Coef. Contra (markup Contra + cible Yeti)", `${p.coef_contra_pct} %`],
          ["Frais fixes", `${p.frais_fixes_pct} %`],
          ["Commission sourcing", p.commission_sourcing ? "Oui" : "Non"],
          ["Sourcing %", `${p.commission_sourcing_pct} %`],
          ["Sourcing mini", fmtEUR(p.commission_sourcing_min_eur)],
          ["Comm. rapporteur", `${p.commission_rapporteur_pct} %`],
        ]}
      />
      <ResultsTable output={output} />
    </>
  );
}

function StandsPrint({ payload }: { payload: StandsInput }) {
  const p = payload.params;
  const out = calculerStands(payload);
  return (
    <>
      {payload.sections.map((sec, si) => {
        const g = out.extra.groupes[si];
        return (
          <section key={si}>
            <h2>
              {sec.libelle} — Marge héritée du groupe{" "}
              {(g?.margePct ?? p.coef_marge_pct).toLocaleString("fr-FR", {
                maximumFractionDigits: 2,
              })}{" "}
              %
            </h2>
            <table>
              <thead>
                <tr>
                  <th>Libellé</th>
                  <th style={{ width: "18%" }}>Fournisseur</th>
                  <th className="num" style={{ width: "14%" }}>
                    Prix achat
                  </th>
                  <th className="num" style={{ width: "12%" }}>
                    Marge
                  </th>
                  <th className="num" style={{ width: "14%" }}>
                    Prix vente HT
                  </th>
                </tr>
              </thead>
              <tbody>
                {sec.lignes.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: "center", color: "#666" }}>
                      Aucune ligne.
                    </td>
                  </tr>
                )}
                {sec.lignes.map((l, li) => (
                  <tr key={li}>
                    <td className="strong">{l.libelle}</td>
                    <td>{l.fournisseur ?? ""}</td>
                    <td className="num">{fmtEUR(Number(l.prixUnitaire) || 0)}</td>
                    <td className="num">{fmtPct((g?.lignes?.[li]?.margePct ?? 0) / 100)}</td>
                    <td className="num">{fmtEUR(g?.lignes?.[li]?.pvTotal ?? 0)}</td>
                  </tr>
                ))}
                <tr className="total-row">
                  <td colSpan={2}>Total groupe</td>
                  <td className="num">{fmtEUR(g?.achatTotal ?? 0)}</td>
                  <td />
                  <td className="num">{fmtEUR(g?.pvTotal ?? 0)}</td>
                </tr>
                <tr className="total-row">
                  <td colSpan={4}>Marge héritée du groupe</td>
                  <td className="num">{fmtPct((g?.margePct ?? p.coef_marge_pct) / 100)}</td>
                </tr>
              </tbody>
            </table>
          </section>
        );
      })}

      <section>
        <h2 className="orange">Prix de vente HT par ligne</h2>
        <table>
          <thead>
            <tr>
              <th style={{ width: "16%" }}>Groupe</th>
              <th>Libellé</th>
              <th style={{ width: "16%" }}>Fournisseur</th>
              <th className="num" style={{ width: "14%" }}>
                Prix achat
              </th>
              <th className="num" style={{ width: "12%" }}>
                Marge
              </th>
              <th className="num" style={{ width: "14%" }}>
                Prix vente HT
              </th>
            </tr>
          </thead>
          <tbody>
            {payload.sections.flatMap((sec, si) =>
              sec.lignes.map((line, li) => {
                const g = out.extra.groupes[si];
                return (
                  <tr key={`${si}-${li}`}>
                    <td>{sec.libelle}</td>
                    <td className="strong">{line.libelle}</td>
                    <td>{line.fournisseur ?? ""}</td>
                    <td className="num">{fmtEUR(Number(line.prixUnitaire) || 0)}</td>
                    <td className="num">{fmtPct((g?.lignes?.[li]?.margePct ?? 0) / 100)}</td>
                    <td className="num strong" style={{ color: "#E65100" }}>
                      {fmtEUR(g?.lignes?.[li]?.pvTotal ?? 0)}
                    </td>
                  </tr>
                );
              }),
            )}
            <tr className="total-row">
              <td colSpan={3}>Total stand</td>
              <td className="num">{fmtEUR(out.extra.totalAchatGroupes)}</td>
              <td />
              <td className="num">{fmtEUR(out.extra.totalPvGroupes)}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section>
        <h2>Récapitulatif stand</h2>
        <table>
          <thead>
            <tr>
              <th>Groupe</th>
              <th className="num">Achat</th>
              <th className="num">Marge %</th>
              <th className="num">Prix de vente</th>
            </tr>
          </thead>
          <tbody>
            {out.extra.groupes.map((g, i) => (
              <tr key={i}>
                <td>{g.libelle}</td>
                <td className="num">{fmtEUR(g.achatTotal)}</td>
                <td className="num">{fmtPct(g.margePct / 100)}</td>
                <td className="num">{fmtEUR(g.pvTotal)}</td>
              </tr>
            ))}
            <tr className="total-row">
              <td>Total stand</td>
              <td className="num">{fmtEUR(out.extra.totalAchatGroupes)}</td>
              <td />
              <td className="num">{fmtEUR(out.extra.totalPvGroupes)}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <ParamsBlock
        entries={[
          ["Marge par défaut", `${p.coef_marge_pct} %`],
          ["Marge créa supplémentaire", `${p.marge_crea_pct} %`],
          ["Frais fixes", `${p.frais_fixes_pct} %`],
          ["Comm. rapporteur", `${p.commission_rapporteur_pct} %`],
        ]}
      />

      <ResultsTable output={out} />
    </>
  );
}

export function PrintableDossier({
  meta,
  type,
  payload,
}: {
  meta: Meta;
  type: string;
  payload: any;
}) {
  return (
    <div className="print-only print-sheet">
      <Header meta={meta} />
      {type === "standard" && <StandardPrint payload={payload} />}
      {type === "contra" && <ContraPrint payload={payload} />}
      {type === "stands" && <StandsPrint payload={payload} />}
      {meta.onedriveNote && (
        <section>
          <h2>Note</h2>
          <div style={{ whiteSpace: "pre-wrap", fontSize: "9pt" }}>{meta.onedriveNote}</div>
        </section>
      )}
    </div>
  );
}
