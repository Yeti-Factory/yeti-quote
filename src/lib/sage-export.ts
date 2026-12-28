import { getQuoteTax } from "@/lib/quote-tax";
import {
  pvFromContraSharedRaw,
  resolveContraLineMargePct,
  sanitizeContraInput,
} from "@/lib/calculs/contra";
import {
  getPrixAchat,
  getTransportLigneUnit,
  isOptionLine,
  isLineActiveForQuantity,
  normalizeOutillage,
  normalizeTransportPackaging,
  resolveLineMargePct,
  resolveMargePct,
} from "@/lib/calculs/types";
import { saveFileToDossierWorkspace } from "@/lib/dossier-workspace";
import { isStandsOptionSection, isStandsTransportSection } from "@/lib/calculs/stands";
import { commercialUnitPriceFor } from "@/lib/calculs/commercial-pricing";

type SageStandSection = {
  index: number;
  title?: string;
  articleIndex?: number;
};

export type SageExportRow = {
  reference: string;
  dateDevis: string;
  codeClientSage: string;
  client: string;
  contact: string;
  email: string;
  objet: string;
  typeDossier: string;
  numeroLigne: number;
  codeArticle: string;
  designation: string;
  description: string;
  quantite: number;
  prixUnitaireHT: number;
  tauxTVA: number;
  montantHT: number;
  option: string;
  standSection?: SageStandSection;
};

export type SageExportOptions = {
  sageClientCode?: string;
  defaultArticleCode?: string;
  depotCode?: string;
  includeDescriptions?: boolean;
  selectedLineNumbers?: number[];
  selectedRows?: SageExportRow[];
  lineMode?: SageLineMode;
};

export type SageQuoteRowVariant = {
  scenarioIndex: number;
  quantity: number;
  row: SageExportRow;
};

export type SageQuoteRowGroup = {
  key: string;
  designation: string;
  option: boolean;
  variants: SageQuoteRowVariant[];
};

export type SageLineMode = "detailed" | "main_and_options" | "single_total";

type SageSaveResult = "saved";

const SAGE_PIECE_HEADERS = [
  "Type de Ligne",
  "Type pièce",
  "Numero",
  "Date",
  "Code_cli",
  "Nom_Cli",
  "Code article",
  "Depot",
  "Désignation",
  "Quantite",
  "PU HT",
  "Taux TVA",
  "Option",
  "Référence devis",
  "Commentaire",
  "Remarque",
  "Code TVA",
] as const;

function cleanText(value: unknown) {
  return String(value ?? "")
    .replace(/\r?\n+/g, " - ")
    .replace(/\s+/g, " ")
    .trim();
}

function safeFilenamePart(value: unknown, fallback: string) {
  const cleaned = cleanText(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return cleaned || fallback;
}

function csvText(value: unknown, delimiter = ";") {
  const text = cleanText(value);
  if (text.includes(delimiter) || /["\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvNumber(value: unknown, decimals = 2, decimalSeparator: "comma" | "dot" = "comma") {
  const n = Number(value) || 0;
  const formatted = n.toLocaleString("fr-FR", {
    useGrouping: false,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return decimalSeparator === "dot" ? formatted.replace(",", ".") : formatted;
}

function selectedScenario(output: any, scenarioIndex: number) {
  const scenarios = Array.isArray(output?.scenarios) ? output.scenarios : [];
  return (
    scenarios[scenarioIndex] ?? scenarios.find((scenario: any) => Number(scenario?.quantite) > 0)
  );
}

function scenarioQuantity(scenario: any) {
  return Number(scenario?.quantite) || 0;
}

function rowUnitFromTotal(total: number, quantity: number) {
  return quantity > 0 ? total / quantity : total;
}

function hasTransport(payload: any, scenario: any) {
  return (
    payload?.transportPackaging?.transportInclus === true ||
    Math.abs(Number(scenario?.transportPackagingGlobal) || 0) > 0.005 ||
    Math.abs(Number(scenario?.transportPackagingUnit) || 0) > 0.005 ||
    Math.abs(Number(scenario?.transportLignesGlobal) || 0) > 0.005 ||
    Math.abs(Number(scenario?.transportLignesUnit) || 0) > 0.005
  );
}

function hasOutillage(payload: any, scenario: any) {
  return (
    Math.abs(Number(payload?.outillage?.montantGlobal) || 0) > 0.005 ||
    Math.abs(Number(scenario?.outillageGlobal) || 0) > 0.005 ||
    Math.abs(Number(scenario?.outillageUnit) || 0) > 0.005
  );
}

function commercialConditions(payload: any, scenario: any) {
  const tp = normalizeTransportPackaging(payload?.transportPackaging, 1);
  if (tp.mode === "depart_ateliers") {
    const dept = cleanText(tp.departementDepart);
    return [dept ? `Prix depart nos ateliers (${dept})` : "Prix depart nos ateliers"];
  }
  const hasSeparateTransportLine =
    tp.mode === "global" &&
    (Math.abs(Number(scenario?.transportPackagingGlobal) || 0) > 0.005 ||
      Math.abs(Number(scenario?.transportPackagingUnit) || 0) > 0.005);
  const transportCondition = hasSeparateTransportLine
    ? ""
    : hasTransport(payload, scenario)
      ? "Transport inclus"
      : "EXW depart nos ateliers";
  return [transportCondition, hasOutillage(payload, scenario) ? "Outillage inclus" : ""].filter(
    Boolean,
  );
}

function commonRowBase(params: {
  dossier: any;
  meta: { reference: string; objet: string };
  lineNumber: number;
  codeArticle: string;
  designation: string;
  description: string;
  quantity: number;
  unitPrice: number;
  option?: boolean;
  standSection?: SageStandSection;
}): SageExportRow {
  const { dossier, meta, lineNumber, codeArticle, designation, description, quantity, unitPrice } =
    params;
  const client = dossier?.clients ?? {};
  const reference = cleanText(meta.reference || dossier?.reference);
  return {
    reference,
    dateDevis: new Date().toLocaleDateString("fr-FR"),
    codeClientSage: cleanText(client.code_sage ?? client.codeSage ?? ""),
    client: cleanText(client.entreprise),
    contact: cleanText(dossier?.contact || client.contact),
    email: cleanText(dossier?.email || client.email),
    objet: cleanText(meta.objet || dossier?.objet),
    typeDossier: cleanText(dossier?.type),
    numeroLigne: lineNumber,
    codeArticle,
    designation: cleanText(designation),
    description: cleanText(description),
    quantite: Number(quantity) || 0,
    prixUnitaireHT: Number(unitPrice) || 0,
    tauxTVA: 20,
    montantHT: (Number(quantity) || 0) * (Number(unitPrice) || 0),
    option: params.option ? "Oui" : "Non",
    standSection: params.standSection,
  };
}

export function getSageClientCode(dossier: any) {
  const client = dossier?.clients ?? {};
  return cleanText(client.code_sage ?? client.codeSage ?? client.code_client_sage ?? "");
}

export function getDefaultSageArticleCode(dossier: any) {
  void dossier;
  return "ARTDIVERS";
}

export function getDefaultSageDepotCode() {
  return "";
}

function addCalculatedRow(
  rows: SageExportRow[],
  params: Omit<Parameters<typeof commonRowBase>[0], "lineNumber">,
) {
  if (!Number.isFinite(params.unitPrice) || Math.abs(params.unitPrice) < 0.005) return;
  rows.push(commonRowBase({ ...params, lineNumber: rows.length + 1 }));
}

function reconcileRowsToTotal(
  rows: SageExportRow[],
  expectedTotal: number,
  fallback: Parameters<typeof commonRowBase>[0],
) {
  if (rows.length === 0) {
    if (Math.abs(expectedTotal) <= 0.005) return rows;
    return [
      commonRowBase({
        ...fallback,
        unitPrice: rowUnitFromTotal(expectedTotal, fallback.quantity),
      }),
    ];
  }

  const currentTotal = rows.reduce((sum, row) => sum + row.montantHT, 0);
  const delta = expectedTotal - currentTotal;
  if (Math.abs(delta) <= 0.01) return rows;

  const bases = rows.map((row) => Math.abs(row.montantHT));
  const totalBasis = bases.reduce((sum, value) => sum + value, 0);
  if (totalBasis <= 0) return rows;

  return rows.map((row, index) => {
    const deltaShare = delta * (bases[index] / totalBasis);
    const montantHT = row.montantHT + deltaShare;
    return {
      ...row,
      prixUnitaireHT: rowUnitFromTotal(montantHT, row.quantite),
      montantHT,
    };
  });
}

function renumberRows(rows: SageExportRow[]) {
  return rows.map((row, index) => ({ ...row, numeroLigne: index + 1 }));
}

function compareStandRows(first: SageExportRow, second: SageExportRow) {
  const firstSection = first.standSection;
  const secondSection = second.standSection;
  return (
    Number(first.option === "Oui") - Number(second.option === "Oui") ||
    (firstSection?.index ?? Number.MAX_SAFE_INTEGER) -
      (secondSection?.index ?? Number.MAX_SAFE_INTEGER) ||
    (firstSection?.articleIndex ?? 0) - (secondSection?.articleIndex ?? 0)
  );
}

function buildStandardRows(params: {
  dossier: any;
  meta: { reference: string; objet: string };
  payload: any;
  output: any;
  scenarioIndex: number;
}) {
  const { dossier, meta, payload, output, scenarioIndex } = params;
  const scenario = selectedScenario(output, scenarioIndex);
  if (!scenario) return [];

  const quantity = scenarioQuantity(scenario);
  const quantiteMarge = payload?.quantites?.[scenarioIndex]?.margePct ?? null;
  const defaultMarge = Number(payload?.params?.coef_marge_pct) || 0;
  const commercialUnitPrice = commercialUnitPriceFor(scenario);
  let mainRows: SageExportRow[] = [];
  const optionRows: SageExportRow[] = [];

  for (const [index, line] of (payload?.achatsPrincipaux ?? []).entries()) {
    if (!isLineActiveForQuantity(line, scenarioIndex)) continue;
    const achat = getPrixAchat(line, scenarioIndex);
    const transportLigneUnit = getTransportLigneUnit(line, scenarioIndex, quantity);
    const lineBase = achat + transportLigneUnit;
    const marge = resolveLineMargePct(line, scenarioIndex, quantiteMarge, defaultMarge);
    const unit = lineBase * (1 + marge / 100);
    const isOption = isOptionLine(line);
    addCalculatedRow(isOption ? optionRows : mainRows, {
      dossier,
      meta,
      codeArticle: isOption ? "YQ-OPTION" : "YQ-PRESTATION",
      designation: cleanText(line?.libelle || `${isOption ? "Option" : "Prestation"} ${index + 1}`),
      description: cleanText(line?.descriptif),
      quantity,
      unitPrice: commercialUnitPrice(unit, lineBase),
      option: isOption,
    });
  }

  const tpUnit = Number(scenario.transportPackagingUnit) || 0;
  const tpMarge = Number(scenario.transportPackagingMargePct) || 0;
  addCalculatedRow(mainRows, {
    dossier,
    meta,
    codeArticle: "YQ-TRANSPORT",
    designation: "Transport",
    description: "",
    quantity,
    unitPrice: commercialUnitPrice(tpUnit * (1 + tpMarge / 100), tpUnit),
  });

  const outillageUnit = Number(scenario.outillageUnit) || 0;
  const outillageMarge = Number(scenario.outillageMargePct) || 0;
  addCalculatedRow(mainRows, {
    dossier,
    meta,
    codeArticle: "YQ-OUTILLAGE",
    designation: "Outillage",
    description: "",
    quantity,
    unitPrice: commercialUnitPrice(outillageUnit * (1 + outillageMarge / 100), outillageUnit),
  });

  const sourcingUnit = Number(scenario.commissionSourcingUnit) || 0;
  const sourcingMarge = resolveMargePct(null, quantiteMarge, defaultMarge);
  addCalculatedRow(mainRows, {
    dossier,
    meta,
    codeArticle: "YQ-SOURCING",
    designation: "Commission sourcing",
    description: "",
    quantity,
    unitPrice: commercialUnitPrice(sourcingUnit * (1 + sourcingMarge / 100), sourcingUnit),
  });

  const optionsTotal = optionRows.reduce((sum, row) => sum + row.montantHT, 0);
  const mainTotal = (Number(scenario.totalCA) || 0) - optionsTotal;
  mainRows = reconcileRowsToTotal(mainRows, mainTotal, {
    dossier,
    meta,
    lineNumber: 1,
    codeArticle: "YQ-PRESTATION",
    designation: cleanText(meta.objet || dossier?.objet || "Prestation"),
    description: "",
    quantity,
    unitPrice: rowUnitFromTotal(mainTotal, quantity),
  });

  if (mainRows[0]) {
    mainRows[0] = {
      ...mainRows[0],
      description: [mainRows[0].description, ...commercialConditions(payload, scenario)]
        .filter(Boolean)
        .join(" | "),
    };
  }
  return renumberRows([...mainRows, ...optionRows]);
}

function buildContraRows(params: {
  dossier: any;
  meta: { reference: string; objet: string };
  payload: any;
  output: any;
  scenarioIndex: number;
}) {
  const { dossier, meta, output, scenarioIndex } = params;
  const payload = sanitizeContraInput(params.payload);
  const scenario = selectedScenario(output, scenarioIndex);
  if (!scenario) return [];

  const quantity = scenarioQuantity(scenario);
  const quantiteRow = payload?.quantites?.[scenarioIndex];
  const quantiteMarge = quantiteRow?.margePct ?? null;
  const quantiteConfirmed = quantiteRow?.margeConfirmed;
  const coefContra = Number(payload?.params?.coef_contra_pct) || 0;
  const contraFactor = 1 + coefContra / 100;
  const commercialUnitPrice = commercialUnitPriceFor(scenario);
  const margeFor = (line: any) =>
    resolveContraLineMargePct(line ?? {}, scenarioIndex, quantiteMarge, quantiteConfirmed);
  let mainRows: SageExportRow[] = [];
  const optionRows: SageExportRow[] = [];

  for (const [index, line] of (payload?.achatsContra ?? []).entries()) {
    if (!isLineActiveForQuantity(line, scenarioIndex)) continue;
    const raw = getPrixAchat(line, scenarioIndex);
    const transportLigneUnit = getTransportLigneUnit(line, scenarioIndex, quantity);
    const lineBase = raw + transportLigneUnit;
    const unit = pvFromContraSharedRaw(
      lineBase,
      coefContra,
      resolveContraLineMargePct(line, scenarioIndex, quantiteMarge, quantiteConfirmed),
    );
    const isOption = isOptionLine(line);
    addCalculatedRow(isOption ? optionRows : mainRows, {
      dossier,
      meta,
      codeArticle: isOption ? "YQ-OPTION" : "YQ-PRESTATION",
      designation: cleanText(
        line?.libelle || `${isOption ? "Option" : "Prestation Contra"} ${index + 1}`,
      ),
      description: cleanText(line?.descriptif),
      quantity,
      unitPrice: commercialUnitPrice(unit, lineBase * contraFactor),
      option: isOption,
    });
  }

  for (const [index, line] of (payload?.forfaitsContra ?? []).entries()) {
    const share = quantity > 0 ? (Number(line?.montantGlobal) || 0) / quantity : 0;
    const unit = pvFromContraSharedRaw(share, coefContra, margeFor(line));
    const isOption = isOptionLine(line);
    addCalculatedRow(isOption ? optionRows : mainRows, {
      dossier,
      meta,
      codeArticle: isOption ? "YQ-OPTION" : "YQ-FORFAIT",
      designation: cleanText(
        line?.libelle || `${isOption ? "Option forfaitaire" : "Forfait Contra"} ${index + 1}`,
      ),
      description: cleanText(line?.descriptif),
      quantity,
      unitPrice: commercialUnitPrice(unit, share * contraFactor),
      option: isOption,
    });
  }

  const tpUnit = Number(scenario.transportPackagingUnit) || 0;
  const tpMarge = margeFor(payload?.transportPackaging);
  addCalculatedRow(mainRows, {
    dossier,
    meta,
    codeArticle: "YQ-TRANSPORT",
    designation: "Transport",
    description: "",
    quantity,
    unitPrice: commercialUnitPrice(
      pvFromContraSharedRaw(tpUnit, coefContra, tpMarge),
      tpUnit * contraFactor,
    ),
  });

  const outillageUnit = Number(scenario.outillageUnit) || 0;
  const outillageMarge = margeFor(payload?.outillage);
  addCalculatedRow(mainRows, {
    dossier,
    meta,
    codeArticle: "YQ-OUTILLAGE",
    designation: "Outillage",
    description: "",
    quantity,
    unitPrice: commercialUnitPrice(
      pvFromContraSharedRaw(outillageUnit, coefContra, outillageMarge),
      outillageUnit * contraFactor,
    ),
  });
  const sourcingUnit = Number(scenario.commissionSourcingUnit) || 0;
  addCalculatedRow(mainRows, {
    dossier,
    meta,
    codeArticle: "YQ-SOURCING",
    designation: "Commission sourcing",
    description: "",
    quantity,
    unitPrice: commercialUnitPrice(sourcingUnit, sourcingUnit),
  });

  const optionsTotal = optionRows.reduce((sum, row) => sum + row.montantHT, 0);
  const mainTotal = (Number(scenario.totalCA) || 0) - optionsTotal;
  mainRows = reconcileRowsToTotal(mainRows, mainTotal, {
    dossier,
    meta,
    lineNumber: 1,
    codeArticle: "YQ-PRESTATION",
    designation: cleanText(meta.objet || dossier?.objet || "Prestation"),
    description: "",
    quantity,
    unitPrice: rowUnitFromTotal(mainTotal, quantity),
  });
  if (mainRows[0]) {
    mainRows[0] = {
      ...mainRows[0],
      description: [mainRows[0].description, ...commercialConditions(payload, scenario)]
        .filter(Boolean)
        .join(" | "),
    };
  }
  return renumberRows([...mainRows, ...optionRows]);
}

function buildStandRows(params: {
  dossier: any;
  meta: { reference: string; objet: string };
  payload: any;
  output: any;
  scenarioIndex: number;
}) {
  const { dossier, meta, payload, output, scenarioIndex } = params;
  const scenario = selectedScenario(output, scenarioIndex);
  if (!scenario) return [];
  const quantity = Number(scenario.quantite) || 1;
  const scenarioGroups = output?.extra?.groupesParQuantite?.[scenarioIndex];
  const groups = Array.isArray(scenarioGroups)
    ? scenarioGroups
    : Array.isArray(output?.extra?.groupes)
      ? output.extra.groupes
      : [];
  let mainRows: SageExportRow[] = [];
  const optionRows: SageExportRow[] = [];

  groups.forEach((group: any, index: number) => {
    const section = payload?.sections?.[index];
    const hasLines = Array.isArray(section?.lignes) && section.lignes.length > 0;
    const isOption = isStandsOptionSection(section, group?.libelle);
    const isGlobalTransport =
      section?.transportGlobal === true && isStandsTransportSection(section, group?.libelle);
    const groupLabel = cleanText(group?.libelle || section?.libelle || `Section ${index + 1}`);
    if (isGlobalTransport) {
      addCalculatedRow(isOption ? optionRows : mainRows, {
        dossier,
        meta,
        codeArticle: isOption ? "YQ-OPTION" : "YQ-TRANSPORT",
        designation: "Transport",
        description: "",
        quantity,
        unitPrice: Number(group?.pvTotal) || 0,
        option: isOption,
        standSection: { index },
      });
      return;
    }

    if (hasLines) {
      section.lignes.forEach((line: any, lineIndex: number) => {
        const result = group?.lignes?.[lineIndex];
        if (result?.active === false) return;
        addCalculatedRow(isOption ? optionRows : mainRows, {
          dossier,
          meta,
          codeArticle: isOption ? "YQ-OPTION" : "YQ-STAND",
          designation: cleanText(line?.libelle) || `Ligne ${lineIndex + 1}`,
          description: cleanText(line?.descriptif),
          quantity,
          unitPrice: Number(result?.pvTotal) || 0,
          option: isOption,
          standSection: { index, title: groupLabel, articleIndex: lineIndex },
        });
      });
      return;
    }

    addCalculatedRow(isOption ? optionRows : mainRows, {
      dossier,
      meta,
      codeArticle: isOption ? "YQ-OPTION" : "YQ-STAND",
      designation: groupLabel,
      description: "",
      quantity,
      unitPrice: Number(group?.pvTotal) || 0,
      option: isOption,
      standSection: { index },
    });
  });

  const optionsTotal = optionRows.reduce((sum, row) => sum + row.montantHT, 0);
  const mainTotal = (Number(scenario.totalCA) || 0) - optionsTotal;
  mainRows = reconcileRowsToTotal(mainRows, mainTotal, {
    dossier,
    meta,
    lineNumber: 1,
    codeArticle: "YQ-STAND",
    designation: cleanText(meta.objet || dossier?.objet || "Stand"),
    description: "",
    quantity,
    unitPrice: rowUnitFromTotal(mainTotal, quantity),
  });
  return renumberRows([...mainRows, ...optionRows]);
}

export function buildSageQuoteRows(params: {
  dossier: any;
  meta: { reference: string; objet: string };
  payload: any;
  output: any;
  scenarioIndex: number;
}) {
  if (params.dossier?.type === "stands") return buildStandRows(params);
  if (params.dossier?.type === "standard") return buildStandardRows(params);
  if (params.dossier?.type === "contra") return buildContraRows(params);
  return [];
}

/**
 * Builds one stable entry per quote line, with every quantity for which that
 * line has a price. This lets the final Sage quote mix quantities from
 * different product families (for example furniture at qty 15 and columns at
 * qty 9) instead of forcing one global scenario on the whole quote.
 */
export function buildSageQuoteRowGroups(params: {
  dossier: any;
  meta: { reference: string; objet: string };
  payload: any;
  output: any;
}): SageQuoteRowGroup[] {
  const groups = new Map<string, SageQuoteRowGroup>();
  const scenarios = Array.isArray(params.output?.scenarios) ? params.output.scenarios : [];

  scenarios.forEach((scenario: any, scenarioIndex: number) => {
    const quantity = scenarioQuantity(scenario);
    if (quantity <= 0) return;

    const occurrences = new Map<string, number>();
    const rows = buildSageQuoteRows({ ...params, scenarioIndex });
    rows.forEach((row) => {
      const baseKey = row.standSection
        ? [row.codeArticle, row.standSection.index, row.standSection.articleIndex ?? ""].join(
            "\u001f",
          )
        : [row.codeArticle, row.option, row.designation].join("\u001f");
      const occurrence = occurrences.get(baseKey) ?? 0;
      occurrences.set(baseKey, occurrence + 1);
      const key = `${baseKey}\u001f${occurrence}`;
      const variant = { scenarioIndex, quantity, row };
      const existing = groups.get(key);
      if (existing) {
        existing.variants.push(variant);
      } else {
        groups.set(key, {
          key,
          designation: row.designation,
          option: row.option === "Oui",
          variants: [variant],
        });
      }
    });
  });

  const dossierType = params.dossier?.type;
  const usesSharedAmounts = dossierType === "standard" || dossierType === "contra";
  const globalFixedCodes = new Set<string>();
  if (
    usesSharedAmounts &&
    normalizeTransportPackaging(params.payload?.transportPackaging, scenarios.length)
      .pricingMode === "global"
  ) {
    globalFixedCodes.add("YQ-TRANSPORT");
  }
  if (
    usesSharedAmounts &&
    normalizeOutillage(params.payload?.outillage, scenarios.length).pricingMode === "global"
  ) {
    globalFixedCodes.add("YQ-OUTILLAGE");
  }

  const regularGroups: SageQuoteRowGroup[] = [];
  const fixedGroups: SageQuoteRowGroup[] = [];
  const optionGroups: SageQuoteRowGroup[] = [];

  groups.forEach((group) => {
    const firstVariant = group.variants[0];
    const isGlobalFixedAmount =
      firstVariant && globalFixedCodes.has(firstVariant.row.codeArticle) && !group.option;

    if (isGlobalFixedAmount) {
      const source =
        group.variants.find((variant) => Math.abs(variant.row.montantHT) >= 0.005) ?? firstVariant;
      const amount = source.row.montantHT;
      fixedGroups.push({
        ...group,
        variants: [
          {
            ...source,
            quantity: 1,
            row: {
              ...source.row,
              quantite: 1,
              prixUnitaireHT: amount,
              montantHT: amount,
            },
          },
        ],
      });
    } else if (group.option) {
      optionGroups.push(group);
    } else {
      regularGroups.push(group);
    }
  });

  const rowGroups = [...regularGroups, ...fixedGroups, ...optionGroups];
  if (dossierType === "stands") {
    rowGroups.sort((first, second) =>
      compareStandRows(first.variants[0].row, second.variants[0].row),
    );
  }
  return rowGroups;
}

function combineRows(
  rows: SageExportRow[],
  designation: string,
  option: boolean,
): SageExportRow | null {
  if (rows.length === 0) return null;
  const amount = rows.reduce((sum, row) => sum + row.montantHT, 0);
  const first = rows[0];
  return {
    ...first,
    numeroLigne: 1,
    codeArticle: option ? "YQ-OPTION" : "YQ-PRESTATION",
    designation: cleanText(designation),
    description: rows
      .map((row) => {
        const title = row.standSection?.title;
        const label =
          title && title.toLocaleLowerCase("fr-FR") !== row.designation.toLocaleLowerCase("fr-FR")
            ? `${title} — ${row.designation}`
            : row.designation;
        return [label, row.description].filter(Boolean).join(" : ");
      })
      .filter(Boolean)
      .join(" | "),
    quantite: 1,
    prixUnitaireHT: amount,
    montantHT: amount,
    option: option ? "Oui" : "Non",
    standSection: undefined,
  };
}

function roundCurrency(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function applySageCommercialRounding(rows: SageExportRow[]) {
  return rows.map((row) => {
    const unitPrice = roundCurrency(row.prixUnitaireHT);
    return {
      ...row,
      prixUnitaireHT: unitPrice,
      montantHT: roundCurrency(unitPrice * row.quantite),
    };
  });
}

export function prepareSageQuoteRows(params: {
  dossier: any;
  meta: { reference: string; objet: string };
  payload: any;
  output: any;
  scenarioIndex: number;
  options?: SageExportOptions;
}) {
  const allRows = params.options?.selectedRows ?? buildSageQuoteRows(params);
  const selectedLineNumbers = params.options?.selectedLineNumbers;
  const selectedRows = Array.isArray(selectedLineNumbers)
    ? allRows.filter((row) => selectedLineNumbers.includes(row.numeroLigne))
    : allRows;
  const commercialRows = applySageCommercialRounding(selectedRows).map((row) => ({
    ...row,
    tauxTVA: getQuoteTax(params.payload).rate,
  }));
  const lineMode = params.options?.lineMode ?? "detailed";

  if (lineMode === "detailed") {
    if (params.dossier?.type === "stands") commercialRows.sort(compareStandRows);
    return renumberRows(commercialRows);
  }

  const quoteReference = cleanText(params.meta.objet || params.dossier?.objet || "Prestation");
  if (lineMode === "single_total") {
    const totalRow = combineRows(commercialRows, quoteReference, false);
    return totalRow ? [totalRow] : [];
  }

  const mainRows = commercialRows.filter((row) => row.option !== "Oui");
  const optionRows = commercialRows.filter((row) => row.option === "Oui");
  return renumberRows(
    [
      combineRows(mainRows, quoteReference, false),
      combineRows(optionRows, "Options retenues", true),
    ].filter((row): row is SageExportRow => row !== null),
  );
}

export function makeSageQuoteCsv(params: {
  dossier: any;
  meta: { reference: string; objet: string };
  payload: any;
  output: any;
  scenarioIndex: number;
  options?: SageExportOptions;
}) {
  const rows = prepareSageQuoteRows(params);
  const client = params.dossier?.clients ?? {};
  const datePiece = new Date().toLocaleDateString("fr-FR");
  const sageClientCode = cleanText(
    params.options?.sageClientCode || getSageClientCode(params.dossier),
  );
  const defaultArticleCode = cleanText(
    params.options?.defaultArticleCode || getDefaultSageArticleCode(params.dossier),
  );
  const depotCode = cleanText(params.options?.depotCode || getDefaultSageDepotCode());
  const delimiter = "\t";
  const header = SAGE_PIECE_HEADERS.map((label) => csvText(label, delimiter)).join(delimiter);
  const pieceHeader = [
    "E",
    "Devis",
    "",
    datePiece,
    sageClientCode,
    // The Sage customer card is the source of truth. Supplying a name here can
    // make the import build the document header from YetiQuote instead of
    // applying the address, payment terms and representative stored in Sage.
    sageClientCode ? "" : cleanText(client.entreprise),
    "",
    "",
    "",
    "",
    "",
    "",
    "-NoStock",
    cleanText(params.meta.objet || params.dossier?.objet),
    "",
    cleanText(params.payload?.offerCommonInfo?.title),
    "",
  ]
    .map((value) => csvText(value, delimiter))
    .join(delimiter);
  const commentLine = (text: string) =>
    ["L", "", "", "", "", "", defaultArticleCode, depotCode, text, "", "", "", "", "", "T", "", ""]
      .map((value) => csvText(value, delimiter))
      .join(delimiter);
  const detailRows = rows.flatMap((row, index) => {
    const section = row.standSection;
    const sectionTitle =
      section?.title && section.index !== rows[index - 1]?.standSection?.index ? section.title : "";
    const articleLine = [
      "L",
      "",
      "",
      "",
      "",
      "",
      defaultArticleCode,
      depotCode,
      cleanText(row.designation),
      csvNumber(row.quantite, 3, "dot"),
      csvNumber(row.prixUnitaireHT, 2, "dot"),
      csvNumber(row.tauxTVA, 2, "dot"),
      "",
      "",
      "",
      "",
      getQuoteTax(params.payload).sageCode,
    ]
      .map((value, index) =>
        [9, 10, 11].includes(index) ? String(value) : csvText(value, delimiter),
      )
      .join(delimiter);
    const description = cleanText(row.description);
    return [
      ...(sectionTitle ? [commentLine(sectionTitle)] : []),
      articleLine,
      ...(params.options?.includeDescriptions !== false && description
        ? [commentLine(description)]
        : []),
    ];
  });
  const lines = [header, pieceHeader, ...detailRows];
  return lines.join("\r\n") + "\r\n";
}

export function makeSageQuoteFilename(params: {
  dossier: any;
  meta: { reference: string; objet: string };
}) {
  const dossierNumber = safeFilenamePart(
    params.meta.reference || params.dossier?.reference,
    "sans-dossier",
  );
  const client = safeFilenamePart(params.dossier?.clients?.entreprise, "client");
  const quoteReference = safeFilenamePart(params.meta.objet || params.dossier?.objet, "devis");
  return `sage-devis-${dossierNumber}-${client}-${quoteReference}.txt`;
}

function encodeWindows1252(text: string) {
  const special = new Map<number, number>([
    [0x20ac, 0x80],
    [0x201a, 0x82],
    [0x0192, 0x83],
    [0x201e, 0x84],
    [0x2026, 0x85],
    [0x2020, 0x86],
    [0x2021, 0x87],
    [0x02c6, 0x88],
    [0x2030, 0x89],
    [0x0160, 0x8a],
    [0x2039, 0x8b],
    [0x0152, 0x8c],
    [0x017d, 0x8e],
    [0x2018, 0x91],
    [0x2019, 0x92],
    [0x201c, 0x93],
    [0x201d, 0x94],
    [0x2022, 0x95],
    [0x2013, 0x96],
    [0x2014, 0x97],
    [0x02dc, 0x98],
    [0x2122, 0x99],
    [0x0161, 0x9a],
    [0x203a, 0x9b],
    [0x0153, 0x9c],
    [0x017e, 0x9e],
    [0x0178, 0x9f],
  ]);
  return Uint8Array.from(Array.from(text), (character) => {
    const code = character.codePointAt(0) ?? 0x3f;
    if (code <= 0xff) return code;
    return special.get(code) ?? 0x3f;
  });
}

export function createSageCsvBlob(csv: string) {
  return new Blob([encodeWindows1252(csv)], { type: "text/plain" });
}

export async function saveSageQuoteCsv(params: {
  dossier: any;
  meta: { reference: string; objet: string };
  payload: any;
  output: any;
  scenarioIndex: number;
  options?: SageExportOptions;
}): Promise<SageSaveResult> {
  const csv = makeSageQuoteCsv(params);
  const filename = makeSageQuoteFilename(params);
  const blob = createSageCsvBlob(csv);
  await saveFileToDossierWorkspace(params.dossier.id, filename, blob, params.dossier.client_id);
  return "saved";
}
