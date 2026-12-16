import { useEffect, useMemo, useState } from "react";
import { Clipboard, FileDown, ImagePlus, Mail, X } from "lucide-react";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  pvFromContraSharedRaw,
  resolveContraLineMargePct,
  sanitizeContraInput,
} from "@/lib/calculs/contra";
import {
  getPrixAchat,
  getTransportLigneGlobal,
  getTransportLigneUnit,
  isOptionLine,
  isLineActiveForQuantity,
  normalizeOutillage,
  normalizeTransportPackaging,
  resolveMargePct,
  resolveLineMargePct,
} from "@/lib/calculs/types";
import { formatClientGreetingName } from "@/lib/client-contact";
import { calculateCarbonEstimate, type CarbonEstimateResult } from "@/lib/carbon";
import { fmtEUR } from "@/lib/format";
import { offerCopy, type OfferCopy, type OfferLanguage } from "@/lib/offer-language";
import { getOfferTranslationTexts, translateOfferTexts } from "@/lib/offer-translation";
import { isStandsOptionSection, isStandsTransportSection } from "@/lib/calculs/stands";
import { commercialUnitPriceFor } from "@/lib/calculs/commercial-pricing";
import {
  collectOfferGroupTotals,
  getOfferGroupCodes,
  getOfferGroupTitle,
  normalizeOfferGroupCode,
  type OfferGroupTitles,
} from "@/lib/offer-groups";

type OfferRow = {
  rowKey?: string;
  groupCode?: string;
  section?: { index: number; title?: string };
  designation: string;
  quantity: number;
  unitPrice: number;
  details?: string[];
  isOption?: boolean;
  fixedFeesBasisUnit?: number;
};

type ScenarioItem = {
  scenario: any;
  index: number;
};

type OfferScenarioSummary = {
  quantity: number;
  label: string;
  mainRows: OfferRow[];
  optionRows: OfferRow[];
  mainTotalHT: number;
  optionsTotalHT: number;
  totalHT: number;
  vat: number;
  vatRate: number;
  totalTTC: number;
};

type OfferEmailDialogProps = {
  dossier: any;
  meta: {
    reference: string;
    objet: string;
  };
  payload: any;
  output: any;
  onImageChange?: (image: MailImage | null) => void;
  onCodeLabelChange: (label: string) => void;
};

type OfferGroupSubtotals = { html: string; plainText: string[] };

type MailImage = {
  name: string;
  src: string;
  enabled?: boolean;
};

type OfferPrototype = {
  priceHT: number;
  description: string;
  comment: string;
};

type OfferCommonInfo = {
  title: string;
  text: string;
};

type ToolingPresentation = "distributed" | "global";

const FONT = "'Avenir LT Pro Book 45', 'Avenir LT Pro', Avenir, Arial, Helvetica, sans-serif";
const YETI_ORANGE = "#ff7900";
const MAIL_TEXT = "#222222";
const MAIL_MUTED = "#666666";
const MAIL_BORDER = "#eadfd7";
const MAIL_SOFT = "#fff7f0";
const MAX_MAIL_IMAGE_SIZE = 900;
const MAX_MAIL_IMAGE_BYTES = 8 * 1024 * 1024;

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatDate(copy: OfferCopy, date = new Date()) {
  return date.toLocaleDateString(copy.locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function cleanLabel(value: unknown, fallback: string) {
  const text = String(value ?? "").trim();
  return text.length > 0 ? text : fallback;
}

function normalizeMailImage(value: unknown): MailImage | null {
  if (!value || typeof value !== "object") return null;
  const image = value as Partial<MailImage>;
  if (!image.src || typeof image.src !== "string") return null;
  return {
    name: typeof image.name === "string" && image.name.trim() ? image.name : "image-offre.jpg",
    src: image.src,
    enabled: image.enabled !== false,
  };
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Lecture de l'image impossible"));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Image illisible"));
    image.src = src;
  });
}

async function prepareMailImage(file: File): Promise<MailImage> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Choisissez un fichier image.");
  }
  if (file.size > MAX_MAIL_IMAGE_BYTES) {
    throw new Error("Image trop lourde : utilisez une image de moins de 8 Mo.");
  }

  const source = await readFileAsDataUrl(file);
  const image = await loadImage(source);
  const scale = Math.min(1, MAX_MAIL_IMAGE_SIZE / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Redimensionnement de l'image impossible");
  context.drawImage(image, 0, 0, width, height);

  return {
    name: file.name,
    src: canvas.toDataURL("image/jpeg", 0.86),
  };
}

function buildMailImageRow(image: MailImage | null) {
  if (!image) return "";
  return `<tr>
      <td style="padding:0 0 14px 0;">
        <img src="${escapeHtml(image.src)}" alt="${escapeHtml(image.name)}" style="display:block;width:100%;max-width:620px;height:auto;border:1px solid ${MAIL_BORDER};" />
      </td>
    </tr>`;
}

function formatCarbon(copy: OfferCopy, value: number) {
  return value.toLocaleString(copy.locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

function buildCarbonPlainText(
  copy: OfferCopy,
  carbon: CarbonEstimateResult | null,
  quantities: Array<{ label: string; quantity: number }>,
) {
  if (!carbon) return [];
  return [
    `${copy.carbonTitle} : ${formatCarbon(copy, carbon.kgCo2ePerSet)} ${copy.carbonPerSet}.`,
    ...quantities.map(
      ({ label, quantity }) =>
        `${label} : ${formatCarbon(copy, carbon.kgCo2ePerSet * quantity)} ${copy.carbonPerOrder}.`,
    ),
    copy.carbonNote,
  ];
}

function buildCarbonHtmlRow(
  copy: OfferCopy,
  carbon: CarbonEstimateResult | null,
  quantities: Array<{ label: string; quantity: number }>,
) {
  if (!carbon) return "";
  const totals = quantities
    .map(
      ({ label, quantity }) =>
        `<span style="display:inline-block;margin:4px 8px 0 0;padding:3px 7px;border-radius:999px;background:#ffffff;color:#166534;font-size:10.5px;">${escapeHtml(label)} : ${escapeHtml(formatCarbon(copy, carbon.kgCo2ePerSet * quantity))} kg CO₂e</span>`,
    )
    .join("");
  return `<tr>
    <td style="padding:0 0 14px 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid #a7d7b5;border-left:4px solid #16803c;background:#effaf2;font-family:${FONT};">
        <tr><td style="padding:10px 12px;color:#14532d;">
          <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;">${copy.carbonTitle}</div>
          <div style="margin-top:3px;font-size:15px;font-weight:800;">${escapeHtml(formatCarbon(copy, carbon.kgCo2ePerSet))} ${copy.carbonPerSet}</div>
          <div>${totals}</div>
          <div style="margin-top:6px;color:#3f684b;font-size:10.5px;">${copy.carbonNote}</div>
        </td></tr>
      </table>
    </td>
  </tr>`;
}

function normalizeOfferPrototype(value: unknown): OfferPrototype | null {
  if (!value || typeof value !== "object") return null;
  const prototype = value as {
    enabled?: unknown;
    priceHT?: unknown;
    description?: unknown;
    comment?: unknown;
  };
  if (prototype.enabled !== true) return null;
  return {
    priceHT: Math.max(0, Number(prototype.priceHT) || 0),
    description: String(prototype.description ?? "").trim(),
    comment: String(prototype.comment ?? "").trim(),
  };
}

function multilineHtml(value: string) {
  return escapeHtml(value).replace(/\n/g, "<br />");
}

function normalizeOfferCommonInfo(value: unknown): OfferCommonInfo | null {
  if (!value || typeof value !== "object") return null;
  const info = value as { title?: unknown; text?: unknown };
  const title = String(info.title ?? "").trim();
  const text = String(info.text ?? "").trim();
  if (!title && !text) return null;
  return { title, text };
}

function buildCommonOfferInfoPlainText(copy: OfferCopy, info: OfferCommonInfo | null) {
  if (!info) return [];
  return [(info.title || copy.commonInfo).toUpperCase(), ...(info.text ? [info.text] : [])];
}

function buildCommonOfferInfoHtmlRow(copy: OfferCopy, info: OfferCommonInfo | null) {
  if (!info) return "";
  return `<tr>
    <td style="padding:0 0 14px 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid ${MAIL_BORDER};border-left:4px solid ${YETI_ORANGE};background:#fffaf6;font-family:${FONT};">
        <tr><td style="padding:11px 12px;color:${MAIL_TEXT};">
          <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:${YETI_ORANGE};">${escapeHtml(info.title || copy.commonInfo)}</div>
          ${info.text ? `<div style="margin-top:7px;font-size:12px;line-height:1.45;">${multilineHtml(info.text)}</div>` : ""}
        </td></tr>
      </table>
    </td>
  </tr>`;
}

function buildPrototypePlainText(copy: OfferCopy, prototype: OfferPrototype | null) {
  if (!prototype) return "";
  const lines = [
    copy.prototype.toUpperCase(),
    `${copy.prototypePrice} : ${copy.money(prototype.priceHT)} ${copy.net} (${copy.money(prototype.priceHT * (1 + copy.vatRate))} ${copy.gross})`,
  ];
  if (prototype.description) lines.push(`${copy.description} : ${prototype.description}`);
  if (prototype.comment) lines.push(`${copy.comment} : ${prototype.comment}`);
  return lines.join("\n");
}

function buildPrototypeHtmlRow(copy: OfferCopy, prototype: OfferPrototype | null) {
  if (!prototype) return "";
  return `<tr>
    <td style="padding:16px 0 0 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid ${MAIL_BORDER};border-left:4px solid ${YETI_ORANGE};background:#fffaf6;font-family:${FONT};">
        <tr><td style="padding:11px 12px;color:${MAIL_TEXT};">
          <div style="font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:${YETI_ORANGE};">${copy.prototype}</div>
          <div style="margin-top:3px;font-size:15px;font-weight:800;">${escapeHtml(copy.money(prototype.priceHT))} ${copy.net} <span style="font-size:11px;font-weight:500;color:${MAIL_MUTED};">(${escapeHtml(copy.money(prototype.priceHT * (1 + copy.vatRate)))} ${copy.gross})</span></div>
          ${prototype.description ? `<div style="margin-top:8px;font-size:12px;"><strong>${copy.description} :</strong><br />${multilineHtml(prototype.description)}</div>` : ""}
          ${prototype.comment ? `<div style="margin-top:7px;font-size:11px;color:${MAIL_MUTED};"><strong>${copy.comment} :</strong><br />${multilineHtml(prototype.comment)}</div>` : ""}
        </td></tr>
      </table>
    </td>
  </tr>`;
}

function buildOfferContactName(dossier: any, language: OfferLanguage) {
  return formatClientGreetingName(dossier?.clients ?? {}, dossier?.contact, language);
}

function buildLineDetail(copy: OfferCopy, line: any, fallback: string) {
  const label = cleanLabel(copy.text(line?.libelle), fallback)
    .replace(/\s+composants?$/i, "")
    .trim();
  const description = copy.text(line?.descriptif);
  return description ? `${label}\n${description}` : label;
}

function buildOptionRowDetails(copy: OfferCopy, line: any) {
  const description = copy.text(line?.descriptif);
  return description ? [description] : [];
}

// Keep each option as its own priced row in Standard and Contra offers.

function normalizeSearch(value: unknown) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function cleanDetails(details: string[] = []) {
  const seen = new Set<string>();
  return details
    .map((detail) => detail.trim())
    .filter((detail) => {
      if (!detail || seen.has(detail)) return false;
      seen.add(detail);
      return true;
    });
}

function addRow(
  rows: OfferRow[],
  designation: string,
  quantity: number,
  unitPrice: number,
  details: string[] = [],
  isOption = false,
  fixedFeesBasisUnit = 0,
  rowKey?: string,
  groupCode?: string,
  section?: OfferRow["section"],
) {
  if (!Number.isFinite(unitPrice) || Math.abs(unitPrice) < 0.005) return;
  rows.push({
    rowKey,
    groupCode: normalizeOfferGroupCode(groupCode),
    section,
    designation: cleanLabel(designation, "Prestation"),
    quantity,
    unitPrice,
    details: cleanDetails(details),
    isOption,
    fixedFeesBasisUnit,
  });
}

function buildStandardRows(
  copy: OfferCopy,
  payload: any,
  scenario: any,
  scenarioIndex: number,
  primaryDesignation = copy.base,
  detailedMainRows = false,
): OfferRow[] {
  const rows: OfferRow[] = [];
  const quantite = Number(scenario.quantite) || 0;
  const quantiteMarge = payload?.quantites?.[scenarioIndex]?.margePct ?? null;
  const defaultMarge = Number(payload?.params?.coef_marge_pct) || 0;

  let achatsPrincipauxUnit = 0;
  let achatsPrincipauxBasisUnit = 0;
  const achatsPrincipauxDetails: string[] = [];
  const optionRows: OfferRow[] = [];
  for (const [index, line] of (payload?.achatsPrincipaux ?? []).entries()) {
    if (!isLineActiveForQuantity(line, scenarioIndex)) continue;
    const achat = getPrixAchat(line, scenarioIndex);
    const transportLigneUnit = getTransportLigneUnit(line, scenarioIndex, quantite);
    const lineBase = achat + transportLigneUnit;
    const marge = resolveLineMargePct(line, scenarioIndex, quantiteMarge, defaultMarge);
    const lineUnit = lineBase * (1 + marge / 100);
    const lineDetail = buildLineDetail(copy, line, `${copy.item} ${index + 1}`);
    if (isOptionLine(line)) {
      addRow(
        optionRows,
        cleanLabel(copy.text(line?.libelle), `${copy.option} ${optionRows.length + 1}`),
        quantite,
        lineUnit,
        buildOptionRowDetails(copy, line),
        true,
        lineBase,
        `standard-option-${index}`,
        line.offerGroupCode,
      );
    } else if (detailedMainRows) {
      addRow(
        rows,
        cleanLabel(copy.text(line?.libelle), `${copy.item} ${index + 1}`),
        quantite,
        lineUnit,
        buildOptionRowDetails(copy, line),
        false,
        lineBase,
        `standard-main-${index}`,
        line.offerGroupCode,
      );
    } else {
      achatsPrincipauxUnit += lineUnit;
      achatsPrincipauxBasisUnit += lineBase;
      achatsPrincipauxDetails.push(lineDetail);
    }
  }
  if (!detailedMainRows) {
    addRow(
      rows,
      primaryDesignation,
      quantite,
      achatsPrincipauxUnit,
      achatsPrincipauxDetails,
      false,
      achatsPrincipauxBasisUnit,
      "standard-main-total",
    );
  }
  rows.push(...optionRows);

  const tpUnit = Number(scenario.transportPackagingUnit) || 0;
  const tpMarge = Number(scenario.transportPackagingMargePct) || 0;
  addRow(
    rows,
    copy.transport,
    quantite,
    tpUnit * (1 + tpMarge / 100),
    [],
    false,
    tpUnit,
    "standard-transport-packaging",
  );

  const outillageUnit = Number(scenario.outillageUnit) || 0;
  const outillageMarge = Number(scenario.outillageMargePct) || 0;
  addRow(
    rows,
    copy.tooling,
    quantite,
    outillageUnit * (1 + outillageMarge / 100),
    [],
    false,
    outillageUnit,
    "standard-tooling",
  );

  const sourcingUnit = Number(scenario.commissionSourcingUnit) || 0;
  const sourcingMarge = resolveMargePct(null, quantiteMarge, defaultMarge);
  addRow(
    rows,
    copy.sourcing,
    quantite,
    sourcingUnit * (1 + sourcingMarge / 100),
    [],
    false,
    sourcingUnit,
    "standard-sourcing-commission",
  );

  return rows;
}

function buildContraRows(
  copy: OfferCopy,
  rawPayload: any,
  scenario: any,
  scenarioIndex: number,
  primaryDesignation = copy.base,
  detailedMainRows = false,
): OfferRow[] {
  // Mêmes règles que le calcul : ligne confirmée > quantité confirmée > 25 %.
  const payload = sanitizeContraInput(rawPayload);
  const rows: OfferRow[] = [];
  const quantite = Number(scenario.quantite) || 0;
  const quantiteRow = payload?.quantites?.[scenarioIndex];
  const quantiteMarge = quantiteRow?.margePct ?? null;
  const quantiteConfirmed = quantiteRow?.margeConfirmed;
  const coefContra = Number(payload?.params?.coef_contra_pct) || 0;
  const contraFactor = 1 + coefContra / 100;
  const margeFor = (line: any) =>
    resolveContraLineMargePct(line ?? {}, scenarioIndex, quantiteMarge, quantiteConfirmed);

  let achatsContraUnit = 0;
  let achatsContraBasisUnit = 0;
  const achatsContraDetails: string[] = [];
  const optionsContraRows: OfferRow[] = [];
  for (const [index, line] of (payload?.achatsContra ?? []).entries()) {
    if (!isLineActiveForQuantity(line, scenarioIndex)) continue;
    const raw = getPrixAchat(line, scenarioIndex);
    const transportLigneUnit = getTransportLigneUnit(line, scenarioIndex, quantite);
    const lineBase = raw + transportLigneUnit;
    const margeYeti = resolveContraLineMargePct(
      line,
      scenarioIndex,
      quantiteMarge,
      quantiteConfirmed,
    );
    const lineUnit = pvFromContraSharedRaw(lineBase, coefContra, margeYeti);
    const lineDetail = buildLineDetail(copy, line, `${copy.contraItem} ${index + 1}`);
    if (isOptionLine(line)) {
      addRow(
        optionsContraRows,
        cleanLabel(
          copy.text(line?.libelle),
          `${copy.contraOption} ${optionsContraRows.length + 1}`,
        ),
        quantite,
        lineUnit,
        buildOptionRowDetails(copy, line),
        true,
        lineBase * contraFactor,
        `contra-option-${index}`,
        line.offerGroupCode,
      );
    } else if (detailedMainRows) {
      addRow(
        rows,
        cleanLabel(copy.text(line?.libelle), `${copy.contraItem} ${index + 1}`),
        quantite,
        lineUnit,
        buildOptionRowDetails(copy, line),
        false,
        lineBase * contraFactor,
        `contra-main-${index}`,
        line.offerGroupCode,
      );
    } else {
      achatsContraUnit += lineUnit;
      achatsContraBasisUnit += lineBase * contraFactor;
      achatsContraDetails.push(lineDetail);
    }
  }
  if (!detailedMainRows) {
    addRow(
      rows,
      primaryDesignation,
      quantite,
      achatsContraUnit,
      achatsContraDetails,
      false,
      achatsContraBasisUnit,
      "contra-main-total",
    );
  }
  rows.push(...optionsContraRows);

  let forfaitsContraUnit = 0;
  let forfaitsContraBasisUnit = 0;
  const forfaitsContraDetails: string[] = [];
  const optionsForfaitsRows: OfferRow[] = [];
  for (const [index, line] of (payload?.forfaitsContra ?? []).entries()) {
    const share = quantite > 0 ? (Number(line?.montantGlobal) || 0) / quantite : 0;
    const margeYeti = margeFor(line);
    const lineUnit = pvFromContraSharedRaw(share, coefContra, margeYeti);
    const lineDetail = buildLineDetail(copy, line, `${copy.fixedFee} ${index + 1}`);
    if (isOptionLine(line)) {
      addRow(
        optionsForfaitsRows,
        cleanLabel(
          copy.text(line?.libelle),
          `${copy.fixedOption} ${optionsForfaitsRows.length + 1}`,
        ),
        quantite,
        lineUnit,
        buildOptionRowDetails(copy, line),
        true,
        share * contraFactor,
        `forfait-option-${index}`,
        line.offerGroupCode,
      );
    } else if (detailedMainRows) {
      addRow(
        rows,
        cleanLabel(copy.text(line?.libelle), `${copy.fixedFee} ${index + 1}`),
        quantite,
        lineUnit,
        buildOptionRowDetails(copy, line),
        false,
        share * contraFactor,
        `contra-forfait-${index}`,
        line.offerGroupCode,
      );
    } else {
      forfaitsContraUnit += lineUnit;
      forfaitsContraBasisUnit += share * contraFactor;
      forfaitsContraDetails.push(lineDetail);
    }
  }
  if (!detailedMainRows) {
    addRow(
      rows,
      copy.fixedFees,
      quantite,
      forfaitsContraUnit,
      forfaitsContraDetails,
      false,
      forfaitsContraBasisUnit,
      "contra-forfaits-total",
    );
  }
  rows.push(...optionsForfaitsRows);

  const tpUnit = Number(scenario.transportPackagingUnit) || 0;
  const tpMarge = margeFor(payload?.transportPackaging);
  addRow(
    rows,
    copy.transport,
    quantite,
    pvFromContraSharedRaw(tpUnit, coefContra, tpMarge),
    [],
    false,
    tpUnit * contraFactor,
    "contra-transport-packaging",
  );

  const outillageUnit = Number(scenario.outillageUnit) || 0;
  const outillageMarge = margeFor(payload?.outillage);
  addRow(
    rows,
    copy.tooling,
    quantite,
    pvFromContraSharedRaw(outillageUnit, coefContra, outillageMarge),
    [],
    false,
    outillageUnit * contraFactor,
    "contra-tooling",
  );

  addRow(
    rows,
    copy.sourcing,
    quantite,
    Number(scenario.commissionSourcingUnit) || 0,
    [],
    false,
    Number(scenario.commissionSourcingUnit) || 0,
    "contra-sourcing-commission",
  );
  return rows;
}

function buildStandRows(
  copy: OfferCopy,
  payload: any,
  output: any,
  scenario: any,
  scenarioIndex: number,
  detailedMainRows = false,
  detailGlobalTransport = false,
): OfferRow[] {
  const rows: OfferRow[] = [];
  const quantite = Number(scenario.quantite) || 0;
  const groups = output?.extra?.groupesParQuantite?.[scenarioIndex] ?? output?.extra?.groupes ?? [];

  for (const [index, group] of groups.entries()) {
    const section = payload?.sections?.[index];
    const sectionLines = section?.lignes ?? [];
    const hasInputLines = sectionLines.length > 0;
    if (!hasInputLines && !(Number(group?.pvTotal) > 0)) continue;
    const sourceGroupLabel = cleanLabel(
      group?.libelle || payload?.sections?.[index]?.libelle,
      `${copy.group} ${index + 1}`,
    );
    const groupLabel = copy.standName(sourceGroupLabel, section?.libelle);
    const groupIsOption = isStandsOptionSection(section, sourceGroupLabel);
    const isGlobalTransport =
      section?.transportGlobal === true && isStandsTransportSection(section, sourceGroupLabel);

    if (detailedMainRows && hasInputLines && (!isGlobalTransport || detailGlobalTransport)) {
      for (const [lineIndex, line] of sectionLines.entries()) {
        const result = group?.lignes?.[lineIndex];
        if (result?.active === false) continue;
        const lineLabel = cleanLabel(copy.text(line?.libelle), `${copy.line} ${lineIndex + 1}`);
        addRow(
          rows,
          lineLabel,
          quantite,
          Number(result?.pvTotal) || 0,
          buildOptionRowDetails(copy, line),
          groupIsOption,
          0,
          `stands-${index}-${lineIndex}`,
          line.offerGroupCode,
          { index, title: groupLabel },
        );
      }
      continue;
    }

    const details =
      hasInputLines && !isGlobalTransport
        ? sectionLines
            .map((line: any, lineIndex: number) =>
              group?.lignes?.[lineIndex]?.active === false
                ? null
                : buildLineDetail(copy, line, `${copy.line} ${lineIndex + 1}`),
            )
            .filter((detail: string | null): detail is string => detail !== null)
        : [];

    addRow(
      rows,
      isGlobalTransport ? copy.transport : groupLabel,
      quantite,
      Number(group?.pvTotal) || 0,
      details,
      groupIsOption,
      0,
      isGlobalTransport ? "stands-global-transport" : `stands-group-${index}`,
      undefined,
      isGlobalTransport ? undefined : { index },
    );
  }

  return rows;
}

function buildOfferRows(
  copy: OfferCopy,
  type: string,
  payload: any,
  output: any,
  scenario: any,
  scenarioIndex: number,
  primaryDesignation?: string,
  detailedMainRows = false,
  detailGlobalTransport = false,
) {
  if (type === "stands")
    return buildStandRows(
      copy,
      payload,
      output,
      scenario,
      scenarioIndex,
      detailedMainRows,
      detailGlobalTransport,
    );

  const buildRows =
    type === "standard" ? buildStandardRows : type === "contra" ? buildContraRows : null;
  if (!buildRows) return [];

  const commercialUnitPrice = commercialUnitPriceFor(scenario);
  return buildRows(
    copy,
    payload,
    scenario,
    scenarioIndex,
    primaryDesignation,
    detailedMainRows,
  ).map((row) => ({
    ...row,
    unitPrice: commercialUnitPrice(row.unitPrice, row.fixedFeesBasisUnit ?? 0),
  }));
}

function reconcileRows(rows: OfferRow[], scenario: any) {
  const expectedTotal = Number(scenario.totalCA) || 0;
  const currentTotal = rows.reduce((sum, row) => sum + row.unitPrice * row.quantity, 0);
  const delta = expectedTotal - currentTotal;

  if (Math.abs(delta) <= 0.01) return rows;

  const bases = rows.map((row) => {
    const total = Math.abs(row.unitPrice * row.quantity);
    return Number.isFinite(total) ? total : 0;
  });
  const totalBasis = bases.reduce((sum, value) => sum + value, 0);
  if (totalBasis <= 0) return rows;

  return rows.map((row, index) => {
    const quantity = Number(row.quantity) || 0;
    if (quantity <= 0 || bases[index] <= 0) return row;
    const deltaShare = delta * (bases[index] / totalBasis);
    return {
      ...row,
      unitPrice: row.unitPrice + deltaShare / quantity,
    };
  });
}

function roundCurrency(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function rowTotal(row: OfferRow) {
  const commercialUnitPrice = roundCurrency(row.unitPrice);
  return roundCurrency(commercialUnitPrice * row.quantity);
}

function rowsTotal(rows: OfferRow[]) {
  return roundCurrency(rows.reduce((sum, row) => sum + rowTotal(row), 0));
}

function buildGroupSubtotals(
  copy: OfferCopy,
  titles: OfferGroupTitles | undefined,
  codeLabel: string,
  columns: { label?: string; rows: OfferRow[] }[],
): OfferGroupSubtotals {
  const { main, options } = collectOfferGroupTotals(
    columns.map(({ rows }) =>
      rows.map((row) => ({
        code: row.groupCode ?? "",
        cents: Math.round(rowTotal(row) * 100),
        isOption: row.isOption,
      })),
    ),
  );
  const labels = columns.map(({ label }) => label ?? copy.netTotal);
  const money = (cents: number | null) => (cents === null ? "—" : copy.money(cents / 100));
  const plainText: string[] = [];
  const tables: string[] = [];

  for (const [heading, groups] of [
    [codeLabel ? `${copy.netSubtotals} — ${codeLabel}` : copy.codeSubtotals, main],
    [codeLabel ? `${copy.optionsSubtotal} — ${codeLabel}` : copy.optionCodeSubtotals, options],
  ] as const) {
    if (!groups.size) continue;

    plainText.push(heading);
    const body = [...groups].map(([code, amounts]) => {
      const title = copy.text(getOfferGroupTitle(titles, code)) || code;
      const prices =
        columns.length === 1
          ? money(amounts[0])
          : amounts.map((amount, index) => `${labels[index]} ${money(amount)}`).join(" · ");
      plainText.push(`- ${title} — ${prices}`);

      return `<tr>
        <td style="padding:7px 8px;border-top:1px solid ${MAIL_BORDER};">${escapeHtml(title)}</td>
        ${amounts.map((amount) => `<td style="padding:7px 8px;border-top:1px solid ${MAIL_BORDER};text-align:right;white-space:nowrap;font-weight:700;">${escapeHtml(money(amount))}</td>`).join("")}
      </tr>`;
    });
    tables.push(`<tr>
      <td style="padding:0 0 14px;">
        <p style="margin:0 0 6px;color:${YETI_ORANGE};font-weight:700;">${escapeHtml(heading)}</p>
        <table cellpadding="0" cellspacing="0" style="width:100%;border:1px solid ${MAIL_BORDER};border-collapse:collapse;font-family:${FONT};font-size:12px;">
          <tr style="background:${MAIL_SOFT};">
            <th style="padding:6px 8px;text-align:left;">${escapeHtml(codeLabel || copy.codeTitle)}</th>
            ${labels.map((label) => `<th style="padding:6px 8px;text-align:right;white-space:nowrap;">${escapeHtml(label)}</th>`).join("")}
          </tr>
          ${body.join("")}
        </table>
      </td>
    </tr>`);
  }
  return { html: tables.join(""), plainText };
}

function rowsRawTotal(rows: OfferRow[]) {
  return roundCurrency(rows.reduce((sum, row) => sum + row.unitPrice * row.quantity, 0));
}

function isToolingRow(row: OfferRow) {
  return (
    row.rowKey === "standard-tooling" ||
    row.rowKey === "contra-tooling" ||
    normalizeSearch(row.designation) === "outillage"
  );
}

function isTransportPackagingRow(row: OfferRow) {
  return (
    row.rowKey === "standard-transport-packaging" || row.rowKey === "contra-transport-packaging"
  );
}

function prepareGlobalTransportSummaries(
  summaries: OfferScenarioSummary[],
  globalPresentation: boolean,
) {
  if (!globalPresentation) {
    return { summaries, globalTransportHT: 0 };
  }

  const transportTotals = summaries.map((summary) =>
    rowsRawTotal(summary.mainRows.filter(isTransportPackagingRow)),
  );
  const globalTransportHT = transportTotals.find((value) => Math.abs(value) > 0.005) ?? 0;
  const adjusted = summaries.map((summary) => {
    const mainRows = summary.mainRows.filter((row) => !isTransportPackagingRow(row));
    const mainTotalHT = rowsTotal(mainRows);
    const totalHT = mainTotalHT + summary.optionsTotalHT;
    return {
      ...summary,
      mainRows,
      mainTotalHT,
      totalHT,
      vat: totalHT * summary.vatRate,
      totalTTC: totalHT * (1 + summary.vatRate),
    };
  });

  return { summaries: adjusted, globalTransportHT };
}

function buildGlobalTransportPlainText(copy: OfferCopy, amount: number) {
  return Math.abs(amount) > 0.005
    ? `${copy.transport} : ${copy.globalAmount} ${copy.money(amount)}`
    : "";
}

function buildGlobalTransportHtmlRow(copy: OfferCopy, amount: number) {
  if (Math.abs(amount) <= 0.005) return "";
  return `<tr>
    <td style="padding:0 0 14px 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid ${MAIL_BORDER};border-left:4px solid ${YETI_ORANGE};background:#fffaf6;font-family:${FONT};">
        <tr>
          <td style="padding:10px 12px;color:${MAIL_TEXT};font-size:12px;font-weight:700;">${copy.transport} — ${copy.globalAmount}</td>
          <td style="padding:10px 12px;text-align:right;color:${YETI_ORANGE};font-size:15px;font-weight:800;white-space:nowrap;">${escapeHtml(copy.money(amount))}</td>
        </tr>
      </table>
    </td>
  </tr>`;
}

function prepareToolingSummaries(
  summaries: OfferScenarioSummary[],
  presentation: ToolingPresentation,
) {
  if (presentation !== "global") {
    return { summaries, globalToolingHT: 0 };
  }

  const toolingTotals = summaries.map((summary) =>
    rowsRawTotal(summary.mainRows.filter(isToolingRow)),
  );
  const globalToolingHT = toolingTotals.find((value) => Math.abs(value) > 0.005) ?? 0;
  const adjusted = summaries.map((summary) => {
    const mainRows = summary.mainRows.filter((row) => !isToolingRow(row));
    const mainTotalHT = rowsTotal(mainRows);
    const totalHT = mainTotalHT + summary.optionsTotalHT;
    return {
      ...summary,
      mainRows,
      mainTotalHT,
      totalHT,
      vat: totalHT * summary.vatRate,
      totalTTC: totalHT * (1 + summary.vatRate),
    };
  });

  return { summaries: adjusted, globalToolingHT };
}

function buildGlobalToolingPlainText(copy: OfferCopy, amount: number) {
  return Math.abs(amount) > 0.005
    ? `${copy.tooling} : ${copy.globalAmount} ${copy.money(amount)}`
    : "";
}

function buildGlobalToolingHtmlRow(copy: OfferCopy, amount: number) {
  if (Math.abs(amount) <= 0.005) return "";
  return `<tr>
    <td style="padding:0 0 14px 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid ${MAIL_BORDER};border-left:4px solid ${YETI_ORANGE};background:#fffaf6;font-family:${FONT};">
        <tr>
          <td style="padding:10px 12px;color:${MAIL_TEXT};font-size:12px;font-weight:700;">${copy.tooling} — ${copy.globalAmount}</td>
          <td style="padding:10px 12px;text-align:right;color:${YETI_ORANGE};font-size:15px;font-weight:800;white-space:nowrap;">${escapeHtml(copy.money(amount))}</td>
        </tr>
      </table>
    </td>
  </tr>`;
}

function summarizeRows(copy: OfferCopy, rows: OfferRow[], scenario: any): OfferScenarioSummary {
  const quantity = Number(scenario.quantite) || 0;
  const mainRows = rows.filter((row) => !row.isOption);
  const optionRows = rows.filter((row) => row.isOption);
  const mainTotalHT = rowsTotal(mainRows);
  const optionsTotalHT = rowsTotal(optionRows);
  const totalHT = mainTotalHT + optionsTotalHT;
  const vat = roundCurrency(totalHT * copy.vatRate);
  const totalTTC = totalHT + vat;

  return {
    quantity,
    label: `${copy.qty} ${quantity.toLocaleString(copy.locale)}`,
    mainRows,
    optionRows,
    mainTotalHT,
    optionsTotalHT,
    totalHT,
    vat,
    vatRate: copy.vatRate,
    totalTTC,
  };
}

function buildScenarioSummary(
  copy: OfferCopy,
  type: string,
  payload: any,
  output: any,
  item: ScenarioItem,
  primaryDesignation?: string,
  detailedMainRows = false,
) {
  const rawRows = buildOfferRows(
    copy,
    type,
    payload,
    output,
    item.scenario,
    item.index,
    primaryDesignation,
    detailedMainRows,
  );
  return summarizeRows(copy, reconcileRows(rawRows, item.scenario), item.scenario);
}

function offerSectionHeading(row: OfferRow, previousRow: OfferRow | undefined) {
  if (row.section && row.section.index !== previousRow?.section?.index) return row.section.title;
}

function buildPlainRows(copy: OfferCopy, rows: OfferRow[], showLineSubtotals: boolean) {
  return rows.flatMap((row, index) => {
    const heading = offerSectionHeading(row, rows[index - 1]);
    const indent = row.section?.title ? "  " : "";
    return [
      ...(heading ? ["", heading] : []),
      `${indent}- ${row.designation} - ${copy.qtyShort} ${row.quantity.toLocaleString(copy.locale)} - ${copy.unitPriceShort} ${copy.money(row.unitPrice)}${showLineSubtotals ? ` - ${copy.lineTotal} ${copy.money(rowTotal(row))}` : ""}`,
      ...buildPlainDetailLines(row.details ?? [], `${indent}  `),
    ];
  });
}

function unitPriceFromTotal(summary: OfferScenarioSummary, total: number) {
  return summary.quantity > 0 ? total / summary.quantity : total;
}

function splitDetail(detail: string) {
  const [label = "", ...descriptionLines] = String(detail).split(/\r?\n/);
  return {
    label: label.trim(),
    description: descriptionLines.join("\n").trim(),
  };
}

function buildPlainDetailLines(details: string[], indent = "") {
  return details.flatMap((detail) => {
    const { label, description } = splitDetail(detail);
    if (!label) return [];
    return [
      `${indent}- ${label}`,
      ...description
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => `${indent}  ${line}`),
    ];
  });
}

function buildDetailHtml(detail: string) {
  const { label, description } = splitDetail(detail);
  if (!label) return "";
  const descriptionHtml = escapeHtml(description).replace(/\r?\n/g, "<br />");
  return `<div style="margin:2px 0;">
    <div>&bull;&nbsp;${escapeHtml(label)}</div>
    ${
      description
        ? `<div style="margin:2px 0 0 12px;color:${MAIL_MUTED};line-height:1.35;">${descriptionHtml}</div>`
        : ""
    }
  </div>`;
}

function collectDetails(rowsByScenario: OfferRow[][]) {
  const seen = new Set<string>();
  const details: string[] = [];

  for (const rows of rowsByScenario) {
    for (const row of rows) {
      for (const detail of row.details ?? []) {
        const cleaned = detail.trim();
        if (!cleaned || seen.has(cleaned)) continue;
        seen.add(cleaned);
        details.push(cleaned);
      }
    }
  }

  return details;
}

function collectOptionRows(summaries: OfferScenarioSummary[]) {
  const rowsByKey = new Map<string, OfferRow>();
  for (const summary of summaries) {
    summary.optionRows.forEach((row, index) => {
      const key = row.rowKey ?? `option-${normalizeSearch(row.designation)}-${index}`;
      if (!rowsByKey.has(key)) rowsByKey.set(key, { ...row, rowKey: key });
    });
  }
  return [...rowsByKey.values()];
}

function findOptionForScenario(summary: OfferScenarioSummary, option: OfferRow) {
  return summary.optionRows.find((row, index) => {
    const key = row.rowKey ?? `option-${normalizeSearch(row.designation)}-${index}`;
    return key === option.rowKey;
  });
}

function collectMainRows(summaries: OfferScenarioSummary[]) {
  const rowsByKey = new Map<string, OfferRow>();
  for (const summary of summaries) {
    summary.mainRows.forEach((row, index) => {
      const key = row.rowKey ?? `main-${normalizeSearch(row.designation)}-${index}`;
      if (!rowsByKey.has(key)) rowsByKey.set(key, { ...row, rowKey: key });
    });
  }
  return [...rowsByKey.values()];
}

function collectCombinedRows(
  rowsByScenario: OfferRow[][],
  kind: "main" | "option",
  takeOnce: (row: OfferRow) => boolean = () => false,
) {
  const rowsByKey = new Map<string, OfferRow>();
  for (const rows of rowsByScenario) {
    rows.forEach((row, index) => {
      const key = row.rowKey ?? `${kind}-${normalizeSearch(row.designation)}-${index}`;
      const existing = rowsByKey.get(key);
      if (!existing) {
        rowsByKey.set(key, { ...row, rowKey: key });
        return;
      }
      if (takeOnce(row)) {
        rowsByKey.set(key, {
          ...existing,
          quantity: 1,
          unitPrice: rowTotal(existing),
          fixedFeesBasisUnit: 0,
        });
        return;
      }
      const details = cleanDetails([...(existing.details ?? []), ...(row.details ?? [])]);
      rowsByKey.set(key, {
        ...existing,
        quantity: 1,
        unitPrice: rowTotal(existing) + rowTotal(row),
        details,
        fixedFeesBasisUnit: 0,
      });
    });
  }
  return [...rowsByKey.values()];
}

function findMainForScenario(summary: OfferScenarioSummary, mainRow: OfferRow) {
  return summary.mainRows.find((row, index) => {
    const key = row.rowKey ?? `main-${normalizeSearch(row.designation)}-${index}`;
    return key === mainRow.rowKey;
  });
}

function buildPlainTextEmail(params: {
  copy: OfferCopy;
  groupSubtotals?: OfferGroupSubtotals;
  prototype: OfferPrototype | null;
  subject: string;
  clientName: string;
  contactName: string;
  reference: string;
  objet: string;
  mainRows: OfferRow[];
  optionRows: OfferRow[];
  mainTotalHT: number;
  optionsTotalHT: number;
  totalHT: number;
  vat: number;
  totalTTC: number;
  carbon: CarbonEstimateResult | null;
  commonInfo: OfferCommonInfo | null;
  quantity: number;
  carbonQuantities?: Array<{ label: string; quantity: number }>;
  showGlobalTotals: boolean;
  showLineSubtotals: boolean;
  globalTransportHT?: number;
  globalToolingHT?: number;
  transportCondition?: string;
  outillageIncluded?: boolean;
}) {
  const {
    copy,
    prototype,
    clientName,
    contactName,
    reference,
    objet,
    mainRows,
    optionRows,
    mainTotalHT,
    optionsTotalHT,
    totalHT,
    vat,
    totalTTC,
    carbon,
    commonInfo,
    quantity,
    carbonQuantities,
    showGlobalTotals,
    showLineSubtotals,
    globalTransportHT = 0,
    globalToolingHT = 0,
    transportCondition,
    outillageIncluded = false,
  } = params;
  const greeting = `${copy.greeting}${contactName ? ` ${contactName}` : ""},`;
  const hasOptions = optionRows.length > 0;

  return [
    greeting,
    "",
    `${copy.introductionFor} ${objet}.`,
    clientName ? `${copy.client} : ${clientName}` : "",
    reference ? `${copy.dossier} : ${reference}` : "",
    "",
    ...buildCommonOfferInfoPlainText(copy, commonInfo),
    commonInfo ? "" : "",
    hasOptions ? `${copy.mainOffer} :` : `${copy.offerDetails} :`,
    ...buildPlainRows(copy, mainRows, showLineSubtotals),
    buildGlobalTransportPlainText(copy, globalTransportHT),
    buildGlobalToolingPlainText(copy, globalToolingHT),
    hasOptions && showLineSubtotals ? `${copy.mainSubtotal} : ${copy.money(mainTotalHT)}` : "",
    hasOptions ? `${copy.options} :` : "",
    ...buildPlainRows(copy, optionRows, showLineSubtotals),
    hasOptions && showLineSubtotals
      ? `${copy.optionsSubtotal} : ${copy.money(optionsTotalHT)}`
      : "",
    "",
    ...(params.groupSubtotals?.plainText ?? []),
    showGlobalTotals
      ? hasOptions
        ? `${copy.grandTotal} : ${copy.money(totalHT)}`
        : `${copy.netTotal} : ${copy.money(totalHT)}`
      : "",
    showGlobalTotals ? `${copy.vat} : ${copy.money(vat)}` : "",
    showGlobalTotals ? `${copy.grossTotal} : ${copy.money(totalTTC)}` : "",
    "",
    ...buildCarbonPlainText(
      copy,
      carbon,
      carbonQuantities ?? [{ label: `${copy.qty} ${quantity}`, quantity }],
    ),
    buildPrototypePlainText(copy, prototype),
    copy.validityPlain,
    transportCondition ?? "",
    outillageIncluded ? copy.toolingIncluded : "",
    copy.acceptance,
    "",
    copy.closing,
  ]
    .filter(Boolean)
    .join("\n");
}

function buildHtmlEmail(params: {
  copy: OfferCopy;
  groupSubtotals?: OfferGroupSubtotals;
  prototype: OfferPrototype | null;
  clientName: string;
  contactName: string;
  clientEmail: string;
  reference: string;
  objet: string;
  image: MailImage | null;
  mainRows: OfferRow[];
  optionRows: OfferRow[];
  mainTotalHT: number;
  optionsTotalHT: number;
  totalHT: number;
  vat: number;
  totalTTC: number;
  carbon: CarbonEstimateResult | null;
  commonInfo: OfferCommonInfo | null;
  quantity: number;
  carbonQuantities?: Array<{ label: string; quantity: number }>;
  showGlobalTotals: boolean;
  showLineSubtotals: boolean;
  globalTransportHT?: number;
  globalToolingHT?: number;
  transportCondition?: string;
  outillageIncluded?: boolean;
}) {
  const {
    copy,
    prototype,
    clientName,
    contactName,
    clientEmail,
    reference,
    objet,
    image,
    mainRows,
    optionRows,
    mainTotalHT,
    optionsTotalHT,
    totalHT,
    vat,
    totalTTC,
    carbon,
    commonInfo,
    quantity,
    carbonQuantities,
    showGlobalTotals,
    showLineSubtotals,
    globalTransportHT = 0,
    globalToolingHT = 0,
    transportCondition,
    outillageIncluded = false,
  } = params;
  const greeting = `${copy.greeting}${contactName ? ` ${contactName}` : ""},`;
  const hasOptions = optionRows.length > 0;
  const detailHtml = (row: OfferRow) =>
    row.details?.length
      ? `<div style="margin-top:6px;${row.section && !row.section.title ? "margin-left:16px;" : ""}padding-top:5px;border-top:1px solid ${MAIL_BORDER};color:${MAIL_MUTED};font-size:11px;line-height:1.35;">
          ${row.details.map(buildDetailHtml).join("")}
        </div>`
      : "";
  const rowHtml = (rows: OfferRow[]) =>
    rows
      .map((row, index) => {
        const heading = offerSectionHeading(row, rows[index - 1]);
        return `
        ${
          heading
            ? `<tr style="break-after:avoid;page-break-after:avoid;">
          <td style="padding:8px 12px;background:${MAIL_SOFT};border-bottom:1px solid ${MAIL_BORDER};color:${MAIL_TEXT};">
            <h3 style="margin:0;font-size:12px;font-weight:700;">${escapeHtml(heading)}</h3>
          </td>
        </tr>`
            : ""
        }
        <tr>
          <td style="padding:10px 12px 10px ${row.section?.title ? 28 : 12}px;border-bottom:1px solid ${MAIL_BORDER};color:${MAIL_TEXT};font-size:12px;">
            <div style="font-weight:700;font-size:13px;">${escapeHtml(row.designation)}</div>
            ${detailHtml(row)}
            <table cellpadding="0" cellspacing="0" style="margin-top:10px;width:100%;border-collapse:collapse;border:1px solid ${MAIL_BORDER};font-family:${FONT};">
              <thead>
                <tr>
                  <th style="padding:6px 8px;background:${MAIL_SOFT};color:${MAIL_TEXT};border-bottom:1px solid ${MAIL_BORDER};text-align:right;font-size:10.5px;text-transform:uppercase;width:80px;">${copy.qty}</th>
                  <th style="padding:6px 8px;background:${MAIL_SOFT};color:${MAIL_TEXT};border-bottom:1px solid ${MAIL_BORDER};text-align:right;font-size:10.5px;text-transform:uppercase;width:150px;">${copy.unitPrice}</th>
                  ${showLineSubtotals ? `<th style="padding:6px 8px;background:${MAIL_SOFT};color:${YETI_ORANGE};border-bottom:1px solid ${MAIL_BORDER};text-align:right;font-size:10.5px;text-transform:uppercase;width:150px;">${copy.lineTotal}</th>` : ""}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style="padding:7px 8px;text-align:right;color:${MAIL_TEXT};font-size:12px;">${escapeHtml(row.quantity.toLocaleString(copy.locale))}</td>
                  <td style="padding:7px 8px;text-align:right;color:${MAIL_TEXT};font-size:12px;font-weight:800;white-space:nowrap;">${escapeHtml(copy.money(row.unitPrice))} ${copy.unit}</td>
                  ${showLineSubtotals ? `<td style="padding:7px 8px;text-align:right;color:${MAIL_TEXT};font-size:12px;white-space:nowrap;font-weight:800;">${escapeHtml(copy.money(rowTotal(row)))}</td>` : ""}
                </tr>
              </tbody>
            </table>
          </td>
        </tr>`;
      })
      .join("");
  const offerTable = (title: string, rows: OfferRow[]) =>
    rows.length
      ? `<tr>
      <td style="padding:0 0 14px 0;">
        <div style="padding:0 0 6px 0;color:${YETI_ORANGE};font-weight:700;text-transform:uppercase;font-size:11px;">${escapeHtml(title)}</div>
        <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid ${MAIL_BORDER};font-family:${FONT};">
          <thead>
            <tr>
              <th style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_TEXT};border-bottom:1px solid ${MAIL_BORDER};text-align:left;font-size:11px;text-transform:uppercase;">${copy.description}</th>
            </tr>
          </thead>
          <tbody>
            ${rowHtml(rows)}
          </tbody>
        </table>
      </td>
    </tr>`
      : "";

  const globalTotalsTable = `
    <tr>
      <td style="padding:0 0 16px 0;">
        <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-family:${FONT};">
          ${
            hasOptions
              ? `<tr>
            <td style="padding:5px 10px;text-align:right;color:${MAIL_MUTED};font-size:12px;">${copy.mainTotal}</td>
            <td style="padding:5px 10px;text-align:right;color:${MAIL_TEXT};font-size:12px;width:145px;font-weight:700;">${escapeHtml(copy.money(mainTotalHT))}</td>
          </tr>
          <tr>
            <td style="padding:5px 10px;text-align:right;color:${MAIL_MUTED};font-size:12px;">${copy.optionsTotal}</td>
            <td style="padding:5px 10px;text-align:right;color:${MAIL_TEXT};font-size:12px;font-weight:700;">${escapeHtml(copy.money(optionsTotalHT))}</td>
          </tr>`
              : ""
          }
          <tr>
            <td style="padding:5px 10px;text-align:right;color:${MAIL_MUTED};font-size:12px;">${hasOptions ? copy.grandTotal : copy.netTotal}</td>
            <td style="padding:5px 10px;text-align:right;color:${MAIL_TEXT};font-size:12px;width:145px;font-weight:700;">${escapeHtml(copy.money(totalHT))}</td>
          </tr>
          <tr>
            <td style="padding:5px 10px;text-align:right;color:${MAIL_MUTED};font-size:12px;">${copy.vat}</td>
            <td style="padding:5px 10px;text-align:right;color:${MAIL_TEXT};font-size:12px;font-weight:700;">${escapeHtml(copy.money(vat))}</td>
          </tr>
          <tr>
            <td style="padding:9px 10px;text-align:right;border-top:2px solid ${YETI_ORANGE};color:${MAIL_TEXT};font-size:12px;font-weight:700;">${copy.grossTotal}</td>
            <td style="padding:9px 10px;text-align:right;border-top:2px solid ${YETI_ORANGE};color:${YETI_ORANGE};font-size:15px;font-weight:800;">${escapeHtml(copy.money(totalTTC))}</td>
          </tr>
        </table>
      </td>
    </tr>
`;

  return `
<div style="margin:0;padding:0;background:#ffffff;color:${MAIL_TEXT};font-family:${FONT};font-size:12.5px;line-height:1.4;">
  <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;max-width:760px;border-collapse:collapse;font-family:${FONT};">
    <tr>
      <td style="padding:0 0 12px 0;color:${MAIL_TEXT};">
        <p style="margin:0 0 8px 0;">${escapeHtml(greeting)}</p>
        <p style="margin:0;">${copy.introduction}</p>
      </td>
    </tr>
    ${buildCarbonHtmlRow(copy, carbon, carbonQuantities ?? [{ label: `${copy.qty} ${quantity}`, quantity }])}
    <tr>
      <td style="padding:0 0 14px 0;">
        <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid ${MAIL_BORDER};border-left:3px solid ${YETI_ORANGE};">
          <tr>
            <td style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_MUTED};font-size:11px;font-weight:700;width:130px;">${copy.client}</td>
            <td style="padding:7px 10px;background:#ffffff;color:${MAIL_TEXT};font-size:12px;">${escapeHtml(clientName || "-")}</td>
          </tr>
          ${
            clientEmail
              ? `<tr><td style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_MUTED};font-size:11px;font-weight:700;">${copy.email}</td><td style="padding:7px 10px;background:#ffffff;color:${MAIL_TEXT};font-size:12px;">${escapeHtml(clientEmail)}</td></tr>`
              : ""
          }
          <tr>
            <td style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_MUTED};font-size:11px;font-weight:700;">${copy.reference}</td>
            <td style="padding:7px 10px;background:#ffffff;color:${MAIL_TEXT};font-size:12px;">${escapeHtml(objet || "-")}</td>
          </tr>
          <tr>
            <td style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_MUTED};font-size:11px;font-weight:700;">${copy.date}</td>
            <td style="padding:7px 10px;background:#ffffff;color:${MAIL_TEXT};font-size:12px;">${escapeHtml(formatDate(copy))}</td>
          </tr>
          ${
            reference
              ? `<tr><td style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_MUTED};font-size:11px;font-weight:700;">${copy.dossier}</td><td style="padding:7px 10px;background:#ffffff;color:${MAIL_TEXT};font-size:12px;">${escapeHtml(reference)}</td></tr>`
              : ""
          }
        </table>
      </td>
    </tr>
    ${buildMailImageRow(image)}
    ${buildCommonOfferInfoHtmlRow(copy, commonInfo)}
    ${offerTable(hasOptions ? copy.mainOffer : copy.offerDetails, mainRows)}
    ${buildGlobalTransportHtmlRow(copy, globalTransportHT)}
    ${buildGlobalToolingHtmlRow(copy, globalToolingHT)}
    ${offerTable(copy.options, optionRows)}
    ${params.groupSubtotals?.html ?? ""}
    ${showGlobalTotals ? globalTotalsTable : ""}
    ${buildPrototypeHtmlRow(copy, prototype)}
    <tr>
      <td style="padding:10px 12px;border:1px solid ${MAIL_BORDER};border-left:3px solid ${YETI_ORANGE};background:#fffaf6;color:${MAIL_TEXT};font-size:12px;">
        <p style="margin:0 0 6px 0;color:${YETI_ORANGE};font-weight:700;">${copy.terms}</p>
        <p style="margin:0 0 5px 0;">${copy.validity}</p>
        ${transportCondition ? `<p style="margin:0 0 5px 0;">${escapeHtml(transportCondition)}</p>` : ""}
        ${outillageIncluded ? `<p style="margin:0 0 5px 0;">${copy.toolingIncluded}</p>` : ""}
        <p style="margin:0 0 5px 0;">${copy.acceptance}</p>
        <p style="margin:0;">${copy.closing}</p>
      </td>
    </tr>
  </table>
</div>`;
}

function hasLineTransport(payload: any, scenarioItems: ScenarioItem[]) {
  const lines = payload?.achatsPrincipaux ?? payload?.achatsContra ?? [];
  return lines.some((line: any) =>
    scenarioItems.some(
      (item) =>
        isLineActiveForQuantity(line, item.index) &&
        Math.abs(getTransportLigneGlobal(line, item.index)) > 0.005,
    ),
  );
}

function buildTransportCondition(copy: OfferCopy, payload: any, scenarioItems: ScenarioItem[]) {
  const tp = normalizeTransportPackaging(payload?.transportPackaging, scenarioItems.length);
  if (tp.mode === "depart_ateliers") {
    const dept = String(tp.departementDepart ?? "").trim();
    return dept ? `${copy.fromWorkshop} (${dept}).` : `${copy.fromWorkshop}.`;
  }
  if (
    tp.transportInclus === true ||
    scenarioItems.some((item) => {
      const transportGlobal = Number(item.scenario.transportPackagingGlobal) || 0;
      const transportUnit = Number(item.scenario.transportPackagingUnit) || 0;
      return Math.abs(transportGlobal) > 0.005 || Math.abs(transportUnit) > 0.005;
    }) ||
    hasLineTransport(payload, scenarioItems)
  ) {
    return copy.transportIncluded;
  }
  return copy.exWorks;
}

function usesQuantitiesSelectedPerArticle(
  type: string,
  payload: any,
  scenarioItems: ScenarioItem[],
) {
  if ((type !== "standard" && type !== "contra") || scenarioItems.length < 2) return false;
  const lines =
    type === "contra" ? (payload?.achatsContra ?? []) : (payload?.achatsPrincipaux ?? []);
  const pricedLines = lines.filter((line: any) =>
    scenarioItems.some(
      (item) =>
        isLineActiveForQuantity(line, item.index) &&
        Math.abs(getPrixAchat(line, item.index)) > 0.005,
    ),
  );
  if (pricedLines.length === 0) return false;
  const hasExplicitSelection = pricedLines.some((line: any) =>
    Array.isArray(line?.quantitesActives),
  );
  if (!hasExplicitSelection) return false;
  return pricedLines.every((line: any) => {
    const activePricedQuantities = scenarioItems.filter(
      (item) =>
        isLineActiveForQuantity(line, item.index) &&
        Math.abs(getPrixAchat(line, item.index)) > 0.005,
    );
    return activePricedQuantities.length <= 1;
  });
}

function buildPlainPricingRows(
  copy: OfferCopy,
  unitSummaries: OfferScenarioSummary[],
  totalSummaries: OfferScenarioSummary[],
  hasOptions: boolean,
  showGlobalTotals: boolean,
  toolingPresentation: ToolingPresentation,
) {
  const rows = [
    `${copy.priceByQty}${toolingPresentation === "global" ? copy.withoutTooling : ""} :`,
  ];
  rows.push(
    `${copy.unitPrice} : ` +
      unitSummaries
        .map(
          (summary) =>
            `${summary.label} ${copy.money(unitPriceFromTotal(summary, summary.totalHT))} ${copy.unit}`,
        )
        .join(" | "),
  );
  rows.push(
    `${copy.unitPriceInclTax} : ` +
      unitSummaries
        .map(
          (summary) =>
            `${summary.label} ${copy.money(unitPriceFromTotal(summary, summary.totalTTC))} ${copy.unit}`,
        )
        .join(" | "),
  );
  if (!showGlobalTotals) return rows;
  rows.push(...buildPlainGlobalTotalRows(copy, totalSummaries, hasOptions));
  return rows;
}

function buildPlainGlobalTotalRows(
  copy: OfferCopy,
  summaries: OfferScenarioSummary[],
  hasOptions: boolean,
) {
  return [
    `${hasOptions ? copy.grandTotal : copy.netTotal} : ` +
      summaries.map((summary) => `${summary.label} ${copy.money(summary.totalHT)}`).join(" | "),
    `${copy.vat} : ` +
      summaries.map((summary) => `${summary.label} ${copy.money(summary.vat)}`).join(" | "),
    `${copy.grossTotal} : ` +
      summaries.map((summary) => `${summary.label} ${copy.money(summary.totalTTC)}`).join(" | "),
  ];
}

function buildPlainTextMultiQuantityEmail(params: {
  copy: OfferCopy;
  groupSubtotals?: OfferGroupSubtotals;
  prototype: OfferPrototype | null;
  clientName: string;
  contactName: string;
  reference: string;
  objet: string;
  summaries: OfferScenarioSummary[];
  transportCondition: string;
  outillageIncluded: boolean;
  carbon: CarbonEstimateResult | null;
  commonInfo: OfferCommonInfo | null;
  showGlobalTotals: boolean;
  showLineSubtotals: boolean;
  toolingPresentation: ToolingPresentation;
  globalTransportPresentation: boolean;
}) {
  const {
    copy,
    prototype,
    clientName,
    contactName,
    reference,
    objet,
    summaries: sourceSummaries,
    transportCondition,
    outillageIncluded,
    carbon,
    commonInfo,
    showGlobalTotals,
    showLineSubtotals,
    toolingPresentation,
    globalTransportPresentation,
  } = params;
  const { summaries: summariesWithoutGlobalTransport, globalTransportHT } =
    prepareGlobalTransportSummaries(sourceSummaries, globalTransportPresentation);
  const { summaries, globalToolingHT } = prepareToolingSummaries(
    summariesWithoutGlobalTransport,
    toolingPresentation,
  );
  const greeting = `${copy.greeting}${contactName ? ` ${contactName}` : ""},`;
  const mainDetails = collectDetails(summaries.map((summary) => summary.mainRows));
  const mainRows = collectMainRows(summaries);
  const optionRows = collectOptionRows(summaries);
  const showDetailedLines = showLineSubtotals;
  const hasOptions = summaries.some((summary) => summary.optionsTotalHT > 0);

  return [
    greeting,
    "",
    `${copy.introductionFor} ${objet}.`,
    clientName ? `${copy.client} : ${clientName}` : "",
    reference ? `${copy.dossier} : ${reference}` : "",
    "",
    ...buildCommonOfferInfoPlainText(copy, commonInfo),
    commonInfo ? "" : "",
    ...(showDetailedLines
      ? mainRows.flatMap((mainRow) => {
          const prices = summaries.map((summary) => {
            const row = findMainForScenario(summary, mainRow);
            return row
              ? `${summary.label} : ${copy.unitPriceShort} ${copy.money(row.unitPrice)} ${copy.unit} - ${copy.lineTotal} ${copy.money(rowTotal(row))}`
              : `${summary.label} : ${copy.noPrice}`;
          });
          return [
            `- ${mainRow.designation}`,
            ...buildPlainDetailLines(mainRow.details ?? [], "  "),
            ...prices.map((price) => `  ${price}`),
          ];
        })
      : [objet, ...buildPlainDetailLines(mainDetails)]),
    buildGlobalTransportPlainText(copy, globalTransportHT),
    toolingPresentation === "global" ? buildGlobalToolingPlainText(copy, globalToolingHT) : "",
    hasOptions ? "" : "",
    hasOptions ? `${copy.options} :` : "",
    ...optionRows.flatMap((option) => {
      const prices = summaries.map((summary) => {
        const row = findOptionForScenario(summary, option);
        return row
          ? `${summary.label} : ${copy.unitPriceShort} ${copy.money(row.unitPrice)} ${copy.unit}${showLineSubtotals ? ` - ${copy.lineTotal} ${copy.money(rowTotal(row))}` : ""}`
          : `${summary.label} : ${copy.noPrice}`;
      });
      return [
        `- ${option.designation}`,
        ...buildPlainDetailLines(option.details ?? [], "  "),
        ...prices.map((price) => `  ${price}`),
      ];
    }),
    "",
    ...(params.groupSubtotals?.plainText ?? []),
    ...(!showDetailedLines
      ? buildPlainPricingRows(
          copy,
          summaries,
          sourceSummaries,
          hasOptions,
          showGlobalTotals,
          toolingPresentation,
        )
      : showGlobalTotals
        ? buildPlainGlobalTotalRows(copy, sourceSummaries, hasOptions)
        : []),
    "",
    ...buildCarbonPlainText(
      copy,
      carbon,
      summaries.map((summary) => ({ label: summary.label, quantity: summary.quantity })),
    ),
    buildPrototypePlainText(copy, prototype),
    `${copy.terms} :`,
    copy.validity,
    transportCondition,
    outillageIncluded ? copy.toolingIncluded : "",
    copy.acceptance,
    "",
    copy.closing,
  ]
    .filter(Boolean)
    .join("\n");
}

function getMultiQuantityMailLayout(quantityCount: number) {
  const columnWidth = 170;
  const mailWidth = Math.max(920, 340 + Math.max(1, quantityCount) * columnWidth);
  return { columnWidth, mailWidth };
}

function buildHtmlMultiQuantityEmail(params: {
  copy: OfferCopy;
  groupSubtotals?: OfferGroupSubtotals;
  prototype: OfferPrototype | null;
  clientName: string;
  contactName: string;
  clientEmail: string;
  reference: string;
  objet: string;
  image: MailImage | null;
  summaries: OfferScenarioSummary[];
  transportCondition: string;
  outillageIncluded: boolean;
  carbon: CarbonEstimateResult | null;
  commonInfo: OfferCommonInfo | null;
  showGlobalTotals: boolean;
  showLineSubtotals: boolean;
  toolingPresentation: ToolingPresentation;
  globalTransportPresentation: boolean;
}) {
  const {
    copy,
    prototype,
    clientName,
    contactName,
    clientEmail,
    reference,
    objet,
    image,
    summaries: sourceSummaries,
    transportCondition,
    outillageIncluded,
    carbon,
    commonInfo,
    showGlobalTotals,
    showLineSubtotals,
    toolingPresentation,
    globalTransportPresentation,
  } = params;
  const { summaries: summariesWithoutGlobalTransport, globalTransportHT } =
    prepareGlobalTransportSummaries(sourceSummaries, globalTransportPresentation);
  const { summaries, globalToolingHT } = prepareToolingSummaries(
    summariesWithoutGlobalTransport,
    toolingPresentation,
  );
  const greeting = `${copy.greeting}${contactName ? ` ${contactName}` : ""},`;
  const mainDetails = collectDetails(summaries.map((summary) => summary.mainRows));
  const mainRows = collectMainRows(summaries);
  const optionRows = collectOptionRows(summaries);
  const showDetailedLines = showLineSubtotals;
  const hasOptions = summaries.some((summary) => summary.optionsTotalHT > 0);
  const { columnWidth, mailWidth } = getMultiQuantityMailLayout(summaries.length);

  const detailHtml = (details: string[] | undefined) =>
    details?.length
      ? `<div style="margin-top:6px;padding-top:5px;border-top:1px solid ${MAIL_BORDER};color:${MAIL_MUTED};font-size:11px;line-height:1.35;">
          ${details.map(buildDetailHtml).join("")}
        </div>`
      : "";

  const descriptionBlock = (title: string, details: string[]) =>
    summaries.length
      ? `<tr>
      <td style="padding:0 0 14px 0;">
        <div style="padding:0 0 6px 0;color:${YETI_ORANGE};font-weight:700;text-transform:uppercase;font-size:11px;">${escapeHtml(title)}</div>
        <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid ${MAIL_BORDER};font-family:${FONT};">
          <thead>
            <tr>
              <th style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_TEXT};border-bottom:1px solid ${MAIL_BORDER};text-align:left;font-size:11px;text-transform:uppercase;">${copy.description}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style="padding:10px 12px;color:${MAIL_TEXT};font-size:12px;vertical-align:top;overflow-wrap:break-word;">
                ${details.length ? details.map(buildDetailHtml).join("") : `<div style="color:${MAIL_MUTED};">—</div>`}
              </td>
            </tr>
          </tbody>
        </table>
      </td>
    </tr>`
      : "";

  const totalsRow = (label: string, valueForSummary: (summary: OfferScenarioSummary) => number) => `
    <tr>
      <td style="padding:6px 10px;border-bottom:1px solid ${MAIL_BORDER};color:${MAIL_MUTED};font-size:12px;font-weight:700;">${escapeHtml(label)}</td>
      ${sourceSummaries
        .map(
          (summary) =>
            `<td style="padding:6px 10px;border-bottom:1px solid ${MAIL_BORDER};text-align:right;color:${MAIL_TEXT};font-size:12px;font-weight:700;white-space:nowrap;width:${columnWidth}px;box-sizing:border-box;vertical-align:top;">${escapeHtml(copy.money(valueForSummary(summary)))}</td>`,
        )
        .join("")}
    </tr>`;

  const pricingTable = `
    <tr>
      <td style="padding:0 0 14px 0;">
        <div style="padding:0 0 6px 0;color:${YETI_ORANGE};font-weight:700;text-transform:uppercase;font-size:11px;">${copy.priceByQty}${toolingPresentation === "global" ? copy.withoutTooling : ""}</div>
        <table cellpadding="0" cellspacing="0" style="width:100%;table-layout:fixed;border-collapse:collapse;border:1px solid ${MAIL_BORDER};font-family:${FONT};">
          <thead>
            <tr>
              <th style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_TEXT};border-bottom:1px solid ${MAIL_BORDER};text-align:left;font-size:11px;text-transform:uppercase;">${copy.price}</th>
              ${sourceSummaries.map((summary) => `<th style="padding:7px 10px;background:${MAIL_SOFT};color:${YETI_ORANGE};border-bottom:1px solid ${MAIL_BORDER};text-align:right;font-size:11px;text-transform:uppercase;width:${columnWidth}px;box-sizing:border-box;vertical-align:top;">${escapeHtml(summary.label)}</th>`).join("")}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td bgcolor="#fff4c2" style="background-color:#fff4c2 !important;padding:8px 10px;border-bottom:1px solid ${MAIL_BORDER};color:${MAIL_TEXT} !important;font-size:12px;font-weight:700;">${copy.unitPrice}</td>
              ${summaries.map((summary) => `<td bgcolor="#fff4c2" style="background-color:#fff4c2 !important;padding:8px 10px;border-bottom:1px solid ${MAIL_BORDER};text-align:right;color:${MAIL_TEXT} !important;font-size:13px;font-weight:800;white-space:nowrap;width:${columnWidth}px;box-sizing:border-box;vertical-align:top;">${escapeHtml(copy.money(unitPriceFromTotal(summary, summary.totalHT)))} ${copy.unit}</td>`).join("")}
            </tr>
            <tr>
              <td bgcolor="#fff4c2" style="background-color:#fff4c2 !important;padding:8px 10px;color:${MAIL_TEXT} !important;font-size:12px;font-weight:700;">${copy.unitPriceInclTax}</td>
              ${summaries.map((summary) => `<td bgcolor="#fff4c2" style="background-color:#fff4c2 !important;padding:8px 10px;text-align:right;color:${MAIL_TEXT} !important;font-size:14px;font-weight:800;white-space:nowrap;width:${columnWidth}px;box-sizing:border-box;vertical-align:top;">${escapeHtml(copy.money(unitPriceFromTotal(summary, summary.totalTTC)))} ${copy.unit}</td>`).join("")}
            </tr>
            ${showGlobalTotals ? totalsRow(hasOptions ? copy.grandTotal : copy.netTotal, (summary) => summary.totalHT) : ""}
            ${showGlobalTotals ? totalsRow(copy.vat, (summary) => summary.vat) : ""}
            ${
              showGlobalTotals
                ? `<tr>
              <td style="padding:9px 10px;border-top:2px solid ${YETI_ORANGE};color:${MAIL_TEXT};font-size:12px;font-weight:700;">${copy.grossTotal}</td>
              ${sourceSummaries
                .map(
                  (summary) =>
                    `<td style="padding:9px 10px;border-top:2px solid ${YETI_ORANGE};text-align:right;color:${YETI_ORANGE};font-size:14px;font-weight:800;white-space:nowrap;width:${columnWidth}px;box-sizing:border-box;vertical-align:top;">${escapeHtml(copy.money(summary.totalTTC))}</td>`,
                )
                .join("")}
            </tr>`
                : ""
            }
          </tbody>
        </table>
      </td>
    </tr>`;

  const globalTotalsOnlyTable = `
    <tr>
      <td style="padding:0 0 14px 0;">
        <div style="padding:0 0 6px 0;color:${YETI_ORANGE};font-weight:700;text-transform:uppercase;font-size:11px;">${copy.offerTotal}</div>
        <table cellpadding="0" cellspacing="0" style="width:100%;table-layout:fixed;border-collapse:collapse;border:1px solid ${MAIL_BORDER};font-family:${FONT};">
          <thead>
            <tr>
              <th style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_TEXT};border-bottom:1px solid ${MAIL_BORDER};text-align:left;font-size:11px;text-transform:uppercase;">${copy.total}</th>
              ${sourceSummaries.map((summary) => `<th style="padding:7px 10px;background:${MAIL_SOFT};color:${YETI_ORANGE};border-bottom:1px solid ${MAIL_BORDER};text-align:right;font-size:11px;text-transform:uppercase;width:${columnWidth}px;box-sizing:border-box;">${escapeHtml(summary.label)}</th>`).join("")}
            </tr>
          </thead>
          <tbody>
            ${totalsRow(hasOptions ? copy.grandTotal : copy.netTotal, (summary) => summary.totalHT)}
            ${totalsRow(copy.vat, (summary) => summary.vat)}
            <tr>
              <td style="padding:9px 10px;border-top:2px solid ${YETI_ORANGE};color:${MAIL_TEXT};font-size:12px;font-weight:700;">${copy.grossTotal}</td>
              ${sourceSummaries
                .map(
                  (summary) =>
                    `<td style="padding:9px 10px;border-top:2px solid ${YETI_ORANGE};text-align:right;color:${YETI_ORANGE};font-size:14px;font-weight:800;white-space:nowrap;width:${columnWidth}px;box-sizing:border-box;">${escapeHtml(copy.money(summary.totalTTC))}</td>`,
                )
                .join("")}
            </tr>
          </tbody>
        </table>
      </td>
    </tr>`;

  const linePriceTable = (
    title: string,
    rows: OfferRow[],
    findRow: (summary: OfferScenarioSummary, row: OfferRow) => OfferRow | undefined,
  ) =>
    rows.length
      ? `<tr>
      <td style="padding:0 0 14px 0;">
        <div style="padding:0 0 6px 0;color:${YETI_ORANGE};font-weight:700;text-transform:uppercase;font-size:11px;">${escapeHtml(title)}</div>
        <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid ${MAIL_BORDER};font-family:${FONT};">
          <thead><tr>
            <th style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_TEXT};border-bottom:1px solid ${MAIL_BORDER};text-align:left;font-size:11px;text-transform:uppercase;">${copy.description}</th>
          </tr></thead>
          <tbody>
            ${rows
              .map(
                (offerRow) => `<tr>
              <td style="padding:10px 12px;border-bottom:1px solid ${MAIL_BORDER};color:${MAIL_TEXT};font-size:12px;vertical-align:top;overflow-wrap:break-word;">
                <div style="font-weight:700;font-size:13px;">${escapeHtml(offerRow.designation)}</div>
                ${detailHtml(offerRow.details)}
                <table cellpadding="0" cellspacing="0" style="margin-top:10px;width:100%;table-layout:fixed;border-collapse:collapse;border:1px solid ${MAIL_BORDER};font-family:${FONT};">
                  <thead><tr>
                    <th style="padding:6px 8px;background:${MAIL_SOFT};color:${MAIL_TEXT};border-bottom:1px solid ${MAIL_BORDER};text-align:left;font-size:10.5px;text-transform:uppercase;">${copy.price}</th>
                    ${summaries.map((summary) => `<th style="padding:6px 8px;background:${MAIL_SOFT};color:${YETI_ORANGE};border-bottom:1px solid ${MAIL_BORDER};text-align:right;font-size:10.5px;text-transform:uppercase;width:${columnWidth}px;box-sizing:border-box;">${escapeHtml(summary.label)}</th>`).join("")}
                  </tr></thead>
                  <tbody>
                    <tr>
                      <td style="padding:6px 8px;border-bottom:1px solid ${MAIL_BORDER};font-weight:700;">${copy.unitPrice}</td>
                      ${summaries
                        .map((summary) => {
                          const row = findRow(summary, offerRow);
                          return `<td style="padding:6px 8px;border-bottom:1px solid ${MAIL_BORDER};text-align:right;font-weight:800;white-space:nowrap;width:${columnWidth}px;box-sizing:border-box;">${row ? `${escapeHtml(copy.money(row.unitPrice))} ${copy.unit}` : "—"}</td>`;
                        })
                        .join("")}
                    </tr>
                    ${
                      showLineSubtotals
                        ? `<tr>
                      <td style="padding:6px 8px;color:${MAIL_MUTED};font-weight:700;">${copy.lineTotal}</td>
                      ${summaries
                        .map((summary) => {
                          const row = findRow(summary, offerRow);
                          return `<td style="padding:6px 8px;text-align:right;font-weight:700;white-space:nowrap;width:${columnWidth}px;box-sizing:border-box;">${row ? escapeHtml(copy.money(rowTotal(row))) : "—"}</td>`;
                        })
                        .join("")}
                    </tr>`
                        : ""
                    }
                  </tbody>
                </table>
              </td>
            </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </td>
    </tr>`
      : "";

  const mainLinePriceTable = () =>
    linePriceTable(objet || copy.offerDetails, mainRows, findMainForScenario);
  const optionPriceTable = () => linePriceTable(copy.options, optionRows, findOptionForScenario);

  return `
<div style="margin:0;padding:0;background:#ffffff;color:${MAIL_TEXT};font-family:${FONT};font-size:12.5px;line-height:1.4;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="${mailWidth}" style="width:${mailWidth}px;max-width:${mailWidth}px;border-collapse:collapse;font-family:${FONT};">
    <tr>
      <td style="padding:0 0 12px 0;color:${MAIL_TEXT};">
        <p style="margin:0 0 8px 0;">${escapeHtml(greeting)}</p>
        <p style="margin:0;">${copy.introduction}</p>
      </td>
    </tr>
    ${buildCarbonHtmlRow(
      copy,
      carbon,
      summaries.map((summary) => ({ label: summary.label, quantity: summary.quantity })),
    )}
    <tr>
      <td style="padding:0 0 14px 0;">
        <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid ${MAIL_BORDER};border-left:3px solid ${YETI_ORANGE};">
          <tr>
            <td style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_MUTED};font-size:11px;font-weight:700;width:130px;">${copy.client}</td>
            <td style="padding:7px 10px;background:#ffffff;color:${MAIL_TEXT};font-size:12px;">${escapeHtml(clientName || "-")}</td>
          </tr>
          ${
            clientEmail
              ? `<tr><td style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_MUTED};font-size:11px;font-weight:700;">${copy.email}</td><td style="padding:7px 10px;background:#ffffff;color:${MAIL_TEXT};font-size:12px;">${escapeHtml(clientEmail)}</td></tr>`
              : ""
          }
          <tr>
            <td style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_MUTED};font-size:11px;font-weight:700;">${copy.reference}</td>
            <td style="padding:7px 10px;background:#ffffff;color:${MAIL_TEXT};font-size:12px;">${escapeHtml(objet || "-")}</td>
          </tr>
          <tr>
            <td style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_MUTED};font-size:11px;font-weight:700;">${copy.date}</td>
            <td style="padding:7px 10px;background:#ffffff;color:${MAIL_TEXT};font-size:12px;">${escapeHtml(formatDate(copy))}</td>
          </tr>
          ${
            reference
              ? `<tr><td style="padding:7px 10px;background:${MAIL_SOFT};color:${MAIL_MUTED};font-size:11px;font-weight:700;">${copy.dossier}</td><td style="padding:7px 10px;background:#ffffff;color:${MAIL_TEXT};font-size:12px;">${escapeHtml(reference)}</td></tr>`
              : ""
          }
        </table>
      </td>
    </tr>
    ${buildMailImageRow(image)}
    ${buildCommonOfferInfoHtmlRow(copy, commonInfo)}
    ${showDetailedLines ? mainLinePriceTable() : descriptionBlock(objet || copy.mainOffer, mainDetails)}
    ${buildGlobalTransportHtmlRow(copy, globalTransportHT)}
    ${toolingPresentation === "global" ? buildGlobalToolingHtmlRow(copy, globalToolingHT) : ""}
    ${hasOptions ? optionPriceTable() : ""}
    ${params.groupSubtotals?.html ?? ""}
    ${showDetailedLines ? "" : pricingTable}
    ${showDetailedLines && showGlobalTotals ? globalTotalsOnlyTable : ""}
    ${buildPrototypeHtmlRow(copy, prototype)}
    <tr>
      <td style="padding:10px 12px;border:1px solid ${MAIL_BORDER};border-left:3px solid ${YETI_ORANGE};background:#fffaf6;color:${MAIL_TEXT};font-size:12px;">
        <p style="margin:0 0 6px 0;color:${YETI_ORANGE};font-weight:700;">${copy.terms}</p>
        <p style="margin:0 0 5px 0;">${copy.validity}</p>
        <p style="margin:0 0 5px 0;">${escapeHtml(transportCondition)}</p>
        ${outillageIncluded ? `<p style="margin:0 0 5px 0;">${copy.toolingIncluded}</p>` : ""}
        <p style="margin:0 0 5px 0;">${copy.acceptance}</p>
        <p style="margin:0;">${copy.closing}</p>
      </td>
    </tr>
  </table>
</div>`;
}

function compactEmailTypography(html: string) {
  return html.replace(/ style="([^"]*)"/g, (_attribute, declarations: string) => {
    const compact = declarations.replace(
      /(^|;)font-size:\s*(\d+(?:\.\d+)?)px\b/g,
      (_declaration, separator: string, pixels: string) => {
        const points = Math.round(((Number(pixels) * 2) / 3) * 4) / 4;
        return `${separator}font-size:${Math.min(10, Math.max(7.5, points))}pt`;
      },
    );
    return ` style="${compact}"`;
  });
}

async function copyRichEmail(html: string, plainText: string) {
  const nav = navigator as Navigator & {
    clipboard?: Clipboard & {
      write?: (items: ClipboardItem[]) => Promise<void>;
    };
  };

  if (nav.clipboard?.write && "ClipboardItem" in window) {
    const ClipboardItemCtor = (window as any).ClipboardItem;
    await nav.clipboard.write([
      new ClipboardItemCtor({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([plainText], { type: "text/plain" }),
      }),
    ]);
    return;
  }

  await navigator.clipboard.writeText(plainText);
}

function buildPdfDocument(
  offer: { subject: string; html: string; previewWidth: number; language: OfferLanguage },
  logoUrl: string,
) {
  const printableWidth = 715;
  const scale = Math.min(1, printableWidth / offer.previewWidth);
  const title = offer.subject
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return `<!doctype html>
<html lang="${offer.language}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title || `${offerCopy(offer.language).quote} Yeti Factory`)}</title>
    <style>
      @page { size: A4 portrait; margin: 10mm; }
      * { box-sizing: border-box; }
      html, body { margin: 0; background: #fff; color: #222; }
      body {
        font-family: ${FONT};
        print-color-adjust: exact;
        -webkit-print-color-adjust: exact;
      }
      .pdf-actions {
        position: sticky;
        top: 0;
        z-index: 10;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding: 12px 18px;
        border-bottom: 1px solid #ddd;
        background: #fff;
        font: 14px Arial, sans-serif;
      }
      .pdf-actions button {
        border: 0;
        border-radius: 6px;
        padding: 10px 16px;
        background: ${YETI_ORANGE};
        color: #fff;
        font-weight: 700;
        cursor: pointer;
      }
      .offer-print-root {
        width: ${offer.previewWidth}px;
        margin: 18px auto;
        transform-origin: top left;
      }
      .offer-print-logo {
        display: block;
        width: 156px;
        height: auto;
        margin: 0 0 16px;
      }
      img { max-width: 100%; }
      @media print {
        .pdf-actions { display: none !important; }
        .offer-print-root {
          margin: 0;
          zoom: ${scale.toFixed(4)};
        }
        img {
          break-inside: avoid;
          page-break-inside: avoid;
        }
      }
    </style>
  </head>
  <body>
    <div class="pdf-actions">
      <span>Choisissez « Enregistrer au format PDF » dans la fenêtre d’impression.</span>
      <button type="button" onclick="window.print()">Enregistrer le PDF</button>
    </div>
    <div class="offer-print-root"><img class="offer-print-logo" src="${escapeHtml(logoUrl)}" alt="Yeti Factory" />${offer.html}</div>
  </body>
</html>`;
}

async function waitForPrintContent(printWindow: Window) {
  const doc = printWindow.document;
  const images = Array.from(doc.images);
  await Promise.all(
    images.map(
      (image) =>
        new Promise<void>((resolve) => {
          if (image.complete) {
            resolve();
            return;
          }
          image.addEventListener("load", () => resolve(), { once: true });
          image.addEventListener("error", () => resolve(), { once: true });
        }),
    ),
  );
  await doc.fonts?.ready;
}

export function OfferEmailDialog({
  dossier,
  meta,
  payload,
  output,
  onImageChange,
  onCodeLabelChange,
}: OfferEmailDialogProps) {
  const scenarioItems: ScenarioItem[] = (output?.scenarios ?? [])
    .map((scenario: any, index: number) => ({ scenario, index }))
    .filter((item: ScenarioItem) => Number(item.scenario.quantite) > 0);
  const isStandOffer = dossier?.type === "stands";
  const isCombinedLineQuantityOffer = usesQuantitiesSelectedPerArticle(
    dossier?.type,
    payload,
    scenarioItems,
  );
  const [scenarioIndex, setScenarioIndex] = useState("0");
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<OfferLanguage>("fr");
  const savedMailImage = useMemo(
    () => normalizeMailImage(payload?.offerMailImage),
    [payload?.offerMailImage],
  );
  const [mailImage, setMailImage] = useState<MailImage | null>(savedMailImage);
  const [imageEnabled, setImageEnabled] = useState(
    savedMailImage?.enabled !== false && !!savedMailImage,
  );
  const [isPreparingImage, setIsPreparingImage] = useState(false);
  const [showGlobalTotals, setShowGlobalTotals] = useState(true);
  const [showLineSubtotals, setShowLineSubtotals] = useState(true);
  const [groupByCode, setGroupByCode] = useState(false);
  const [toolingPresentation, setToolingPresentation] =
    useState<ToolingPresentation>("distributed");
  const selectedIndex = Math.min(Number(scenarioIndex) || 0, Math.max(0, scenarioItems.length - 1));
  const selectedItem = scenarioItems[selectedIndex];
  const scenario = selectedItem?.scenario;
  const hasTooling =
    Math.abs(Number(payload?.outillage?.montantGlobal) || 0) > 0.005 ||
    scenarioItems.some((item) => Math.abs(Number(item.scenario.outillageGlobal) || 0) > 0.005);

  const sourceQuoteReference = cleanLabel(meta.objet, dossier?.objet || "");
  const sourceProjectName = cleanLabel(meta.reference, "");
  const sourceCodeLabel = cleanLabel(payload?.offerCodeLabel, "");
  const groupCodes = getOfferGroupCodes(dossier?.type, payload);
  const untitledCodes = groupCodes.filter(
    (code) => !getOfferGroupTitle(payload.offerGroupTitles, code),
  );
  const canGroupByCode = groupCodes.length > 0 && untitledCodes.length === 0;
  const showGroupSubtotals = groupByCode && canGroupByCode;
  const texts = useMemo(
    () =>
      language === "en"
        ? getOfferTranslationTexts(
            dossier?.type,
            payload,
            sourceQuoteReference,
            sourceProjectName,
            showGroupSubtotals,
          )
        : [],
    [dossier?.type, language, payload, sourceQuoteReference, sourceProjectName, showGroupSubtotals],
  );
  const translation = useQuery({
    queryKey: ["offer-translation-en", dossier?.id, texts],
    queryFn: ({ signal }) => translateOfferTexts(texts, signal),
    enabled: open && language === "en" && texts.length > 0,
    staleTime: Infinity,
    retry: false,
  });
  const needsTranslation = language === "en" && texts.length > 0 && !translation.data;

  useEffect(() => {
    setMailImage(savedMailImage);
    setImageEnabled(savedMailImage?.enabled !== false && !!savedMailImage);
  }, [savedMailImage]);

  async function handleImageChange(file: File | undefined) {
    if (!file || isPreparingImage) return;
    setIsPreparingImage(true);
    try {
      const image = { ...(await prepareMailImage(file)), enabled: true };
      setMailImage(image);
      setImageEnabled(true);
      onImageChange?.(image);
      toast.success("Image ajoutée à l'offre mail");
    } catch (error: any) {
      toast.error(error?.message ?? "Impossible d'ajouter l'image");
    } finally {
      setIsPreparingImage(false);
    }
  }

  function toggleImage(enabled: boolean) {
    setImageEnabled(enabled);
    if (mailImage) {
      const image = { ...mailImage, enabled };
      setMailImage(image);
      onImageChange?.(image);
    }
  }

  const offer = useMemo(() => {
    if (scenarioItems.length === 0 || needsTranslation) return null;

    const copy = offerCopy(
      language,
      language === "en" ? translation.data : undefined,
      payload?.vatExempt === true,
    );
    const clientName = cleanLabel(dossier?.clients?.entreprise, "");
    const contactName = buildOfferContactName(dossier, language);
    const clientEmail = cleanLabel(dossier?.email || dossier?.clients?.email, "");
    const reference = copy.text(sourceProjectName);
    const objet = copy.text(sourceQuoteReference) || copy.quote;
    const codeLabel = copy.text(sourceCodeLabel);
    const subject = `${copy.quote} - ${clientName || copy.client} - ${objet}`;
    const carbon = calculateCarbonEstimate(payload?.carbonEstimate);
    const sourcePrototype = normalizeOfferPrototype(payload?.offerPrototype);
    const prototype = sourcePrototype && {
      ...sourcePrototype,
      description: copy.text(sourcePrototype.description),
      comment: copy.text(sourcePrototype.comment),
    };
    const sourceCommonInfo = normalizeOfferCommonInfo(payload?.offerCommonInfo);
    const commonInfo = sourceCommonInfo && {
      title: copy.text(sourceCommonInfo.title),
      text: copy.text(sourceCommonInfo.text),
    };

    if (dossier?.type !== "stands") {
      const detailedMainRows = showLineSubtotals;
      const buildSummaries = (detailed: boolean) =>
        scenarioItems.map((item) =>
          buildScenarioSummary(copy, dossier?.type, payload, output, item, copy.base, detailed),
        );
      const summaries = buildSummaries(detailedMainRows);
      const groupedSummaries =
        showGroupSubtotals && !detailedMainRows ? buildSummaries(true) : summaries;
      const transportPackaging = normalizeTransportPackaging(
        payload?.transportPackaging,
        scenarioItems.length,
      );
      const globalTransportPresentation = transportPackaging.pricingMode === "global";
      const transportCondition = buildTransportCondition(copy, payload, scenarioItems);
      const outillageIncluded =
        Math.abs(Number(payload?.outillage?.montantGlobal) || 0) > 0.005 ||
        scenarioItems.some((item) => {
          const outillageGlobal = Number(item.scenario.outillageGlobal) || 0;
          const outillageUnit = Number(item.scenario.outillageUnit) || 0;
          return Math.abs(outillageGlobal) > 0.005 || Math.abs(outillageUnit) > 0.005;
        });
      if (isCombinedLineQuantityOffer) {
        const { summaries: summariesWithoutGlobalTransport, globalTransportHT } =
          prepareGlobalTransportSummaries(summaries, globalTransportPresentation);
        const outillage = normalizeOutillage(payload?.outillage, scenarioItems.length);
        const combinedToolingPresentation =
          outillage.pricingMode === "global" ? "global" : toolingPresentation;
        const { summaries: combinedSummaries, globalToolingHT } = prepareToolingSummaries(
          summariesWithoutGlobalTransport,
          combinedToolingPresentation,
        );
        const takeGlobalRowOnce = (row: OfferRow) =>
          row.rowKey?.startsWith("contra-forfait-") === true ||
          row.rowKey?.startsWith("forfait-option-") === true;
        const mainRows = collectCombinedRows(
          combinedSummaries.map((summary) => summary.mainRows),
          "main",
          takeGlobalRowOnce,
        );
        const optionRows = collectCombinedRows(
          combinedSummaries.map((summary) => summary.optionRows),
          "option",
          takeGlobalRowOnce,
        );
        const groupSubtotals = showGroupSubtotals
          ? buildGroupSubtotals(copy, payload.offerGroupTitles, codeLabel, [
              {
                rows:
                  groupedSummaries === summaries
                    ? [...mainRows, ...optionRows]
                    : [
                        ...collectCombinedRows(
                          groupedSummaries.map((summary) => summary.mainRows),
                          "main",
                          takeGlobalRowOnce,
                        ),
                        ...optionRows,
                      ],
              },
            ])
          : undefined;
        const mainTotalHT = rowsTotal(mainRows) + globalTransportHT + globalToolingHT;
        const optionsTotalHT = rowsTotal(optionRows);
        const totalHT = mainTotalHT + optionsTotalHT;
        const vat = roundCurrency(totalHT * copy.vatRate);
        const totalTTC = totalHT + vat;
        const carbonQuantities = scenarioItems.map((item) => ({
          label: `${copy.qty} ${Number(item.scenario.quantite).toLocaleString(copy.locale)}`,
          quantity: Number(item.scenario.quantite) || 0,
        }));
        const totalQuantity = mainRows.reduce((sum, row) => sum + row.quantity, 0);
        const plainText = buildPlainTextEmail({
          copy,
          groupSubtotals,
          prototype,
          subject,
          clientName,
          contactName,
          reference,
          objet,
          mainRows,
          optionRows,
          mainTotalHT,
          optionsTotalHT,
          totalHT,
          vat,
          totalTTC,
          carbon,
          commonInfo,
          quantity: totalQuantity,
          carbonQuantities,
          showGlobalTotals,
          showLineSubtotals,
          globalTransportHT,
          globalToolingHT,
          transportCondition,
          outillageIncluded,
        });
        const html = buildHtmlEmail({
          copy,
          groupSubtotals,
          prototype,
          clientName,
          contactName,
          clientEmail,
          reference,
          objet,
          image: imageEnabled ? mailImage : null,
          mainRows,
          optionRows,
          mainTotalHT,
          optionsTotalHT,
          totalHT,
          vat,
          totalTTC,
          carbon,
          commonInfo,
          quantity: totalQuantity,
          carbonQuantities,
          showGlobalTotals,
          showLineSubtotals,
          globalTransportHT,
          globalToolingHT,
          transportCondition,
          outillageIncluded,
        });
        return {
          subject,
          plainText,
          html,
          language,
          previewWidth: 760,
        };
      }
      const groupSubtotals = showGroupSubtotals
        ? buildGroupSubtotals(
            copy,
            payload.offerGroupTitles,
            codeLabel,
            groupedSummaries.map((summary) => ({
              label: groupedSummaries.length > 1 ? summary.label : undefined,
              rows: [...summary.mainRows, ...summary.optionRows],
            })),
          )
        : undefined;
      const plainText = buildPlainTextMultiQuantityEmail({
        copy,
        groupSubtotals,
        prototype,
        clientName,
        contactName,
        reference,
        objet,
        summaries,
        transportCondition,
        outillageIncluded,
        carbon,
        commonInfo,
        showGlobalTotals,
        showLineSubtotals,
        toolingPresentation,
        globalTransportPresentation,
      });
      const html = buildHtmlMultiQuantityEmail({
        copy,
        groupSubtotals,
        prototype,
        clientName,
        contactName,
        clientEmail,
        reference,
        objet,
        image: imageEnabled ? mailImage : null,
        summaries,
        transportCondition,
        outillageIncluded,
        carbon,
        commonInfo,
        showGlobalTotals,
        showLineSubtotals,
        toolingPresentation,
        globalTransportPresentation,
      });
      const { mailWidth: previewWidth } = getMultiQuantityMailLayout(scenarioItems.length);

      return {
        subject,
        plainText,
        html,
        language,
        previewWidth,
      };
    }

    if (!scenario || !selectedItem) return null;

    const detailedMainRows = showLineSubtotals;
    const rawRows = buildOfferRows(
      copy,
      dossier?.type,
      payload,
      output,
      scenario,
      selectedItem.index,
      copy.base,
      detailedMainRows,
    );
    const rows = reconcileRows(rawRows, scenario);
    const groupSubtotals = showGroupSubtotals
      ? buildGroupSubtotals(copy, payload.offerGroupTitles, codeLabel, [
          {
            rows: reconcileRows(
              buildOfferRows(
                copy,
                dossier.type,
                payload,
                output,
                scenario,
                selectedItem.index,
                copy.base,
                true,
                true,
              ),
              scenario,
            ),
          },
        ])
      : undefined;
    const mainRows = rows.filter((row) => !row.isOption);
    const optionRows = rows.filter((row) => row.isOption);
    const mainTotalHT = rowsTotal(mainRows);
    const optionsTotalHT = rowsTotal(optionRows);
    const totalHT = mainTotalHT + optionsTotalHT;
    const vat = roundCurrency(totalHT * copy.vatRate);
    const totalTTC = totalHT + vat;
    const plainText = buildPlainTextEmail({
      copy,
      groupSubtotals,
      prototype,
      subject,
      clientName,
      contactName,
      reference,
      objet,
      mainRows,
      optionRows,
      mainTotalHT,
      optionsTotalHT,
      totalHT,
      vat,
      totalTTC,
      carbon,
      commonInfo,
      quantity: Number(scenario.quantite) || 0,
      showGlobalTotals,
      showLineSubtotals,
    });
    const html = buildHtmlEmail({
      copy,
      groupSubtotals,
      prototype,
      clientName,
      contactName,
      clientEmail,
      reference,
      objet,
      image: imageEnabled ? mailImage : null,
      mainRows,
      optionRows,
      mainTotalHT,
      optionsTotalHT,
      totalHT,
      vat,
      totalTTC,
      carbon,
      commonInfo,
      quantity: Number(scenario.quantite) || 0,
      showGlobalTotals,
      showLineSubtotals,
    });
    const previewWidth = 760;

    return {
      subject,
      plainText,
      html,
      language,
      previewWidth,
    };
  }, [
    dossier,
    language,
    mailImage,
    imageEnabled,
    isCombinedLineQuantityOffer,
    needsTranslation,
    output,
    payload,
    scenario,
    scenarioItems,
    selectedItem,
    showGroupSubtotals,
    showGlobalTotals,
    showLineSubtotals,
    sourceCodeLabel,
    sourceProjectName,
    sourceQuoteReference,
    toolingPresentation,
    translation.data,
  ]);
  const emailHtml = offer ? compactEmailTypography(offer.html) : "";

  async function copyBody() {
    if (!offer) return;
    try {
      await copyRichEmail(emailHtml, offer.plainText);
      toast.success("Offre mail copiée");
    } catch (error: any) {
      toast.error(error?.message ?? "Impossible de copier l'offre mail");
    }
  }

  async function copySubject() {
    if (!offer) return;
    try {
      await navigator.clipboard.writeText(offer.subject);
      toast.success("Objet copié");
    } catch (error: any) {
      toast.error(error?.message ?? "Impossible de copier l'objet");
    }
  }

  function createPdf() {
    if (!offer) return;

    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      toast.error(
        "Le navigateur a bloqué l’ouverture du PDF. Autorisez les fenêtres pop-up puis réessayez.",
      );
      return;
    }

    printWindow.opener = null;
    printWindow.document.open();
    const logoUrl = new URL("/yeti-logo.png", window.location.origin).href;
    printWindow.document.write(buildPdfDocument(offer, logoUrl));
    printWindow.document.close();

    void waitForPrintContent(printWindow)
      .then(() => {
        printWindow.focus();
        printWindow.print();
      })
      .catch(() => {
        toast.error("Impossible de préparer le PDF de l’offre");
      });
  }

  function removeImage() {
    setMailImage(null);
    onImageChange?.(null);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" disabled={scenarioItems.length === 0}>
          <Mail className="w-4 h-4 mr-1.5" />
          Générer offre mail
        </Button>
      </DialogTrigger>
      <DialogContent
        className="h-[96vh] w-[98vw] max-w-none overflow-y-auto p-6"
        onPaste={(event) => {
          if (!imageEnabled || isPreparingImage) return;
          const item = Array.from(event.clipboardData.items).find(
            (item) => item.kind === "file" && item.type.startsWith("image/"),
          );
          const file = item?.getAsFile();
          if (file) {
            event.preventDefault();
            void handleImageChange(file);
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Offre à coller dans le mail</DialogTitle>
          <DialogDescription>
            Le corps du mail est généré depuis le calcul. Copiez-le puis collez-le directement dans
            Outlook, Gmail ou votre client mail. Les compositions sont affichées sans fournisseur et
            sans prix de détail.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-5 xl:grid-cols-[300px_minmax(0,1fr)]">
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="offer-language">Langue de l’offre</Label>
              <Select
                value={language}
                onValueChange={(value) => setLanguage(value === "en" ? "en" : "fr")}
              >
                <SelectTrigger id="offer-language">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fr">Français</SelectItem>
                  <SelectItem value="en">English</SelectItem>
                </SelectContent>
              </Select>
              {needsTranslation && translation.isError && (
                <div className="space-y-1 text-xs text-destructive" role="alert">
                  <p>{translation.error.message}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void translation.refetch()}
                  >
                    Réessayer
                  </Button>
                </div>
              )}
              {needsTranslation && !translation.isError && (
                <p className="text-xs text-muted-foreground" role="status">
                  Traduction de l’offre en cours…
                </p>
              )}
            </div>
            {isStandOffer ? (
              <div className="space-y-2">
                <Label>Quantité proposée</Label>
                <Select value={String(selectedIndex)} onValueChange={setScenarioIndex}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {scenarioItems.map((item, index: number) => (
                      <SelectItem key={item.index} value={String(index)}>
                        Qté {Number(item.scenario.quantite).toLocaleString("fr-FR")} -{" "}
                        {fmtEUR(item.scenario.totalCA)} HT
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
                {isCombinedLineQuantityOffer
                  ? "Chaque article utilise sa quantité retenue. L’offre présente un seul total pour l’ensemble des lignes."
                  : "Toutes les quantités saisies seront intégrées dans l’offre, avec une colonne par quantité."}
              </div>
            )}

            <div className="space-y-2">
              <Label>Objet du mail</Label>
              <Textarea readOnly value={offer?.subject ?? ""} className="min-h-20 text-sm" />
            </div>

            <div className="space-y-3 rounded-md border bg-muted/20 p-3">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="offer-image-enabled"
                  checked={imageEnabled}
                  disabled={isPreparingImage}
                  onCheckedChange={(checked) => toggleImage(checked === true)}
                />
                <Label htmlFor="offer-image-enabled" className="cursor-pointer">
                  Ajouter une image à l'offre
                </Label>
              </div>
              {imageEnabled && (
                <div className="space-y-3">
                  <div
                    role="group"
                    aria-label="Ajouter un plan ou une photo à l'offre"
                    tabIndex={0}
                    className="space-y-2 rounded-md border-2 border-dashed p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onDragOver={(event) => {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = isPreparingImage ? "none" : "copy";
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      if (isPreparingImage) return;
                      const files = Array.from(event.dataTransfer.files);
                      const file = files.find((file) => file.type.startsWith("image/")) ?? files[0];
                      void handleImageChange(file);
                    }}
                  >
                    <ImagePlus className="h-6 w-6 text-muted-foreground" />
                    <Label htmlFor="offer-image" className="block cursor-pointer">
                      Glissez un plan ou une photo ici
                    </Label>
                    <Input
                      id="offer-image"
                      type="file"
                      accept="image/*"
                      disabled={isPreparingImage}
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = "";
                        void handleImageChange(file);
                      }}
                    />
                    <p className="text-xs text-muted-foreground">
                      Ou collez une image avec Ctrl+V (⌘V sur Mac) dans cette fenêtre. Le visuel
                      sera intégré à l'offre, avant les prix.
                    </p>
                    {isPreparingImage && (
                      <p role="status" className="text-xs">
                        Préparation de l'image…
                      </p>
                    )}
                  </div>
                  {mailImage && (
                    <div className="space-y-2">
                      <div className="overflow-hidden rounded-md border bg-white">
                        <img
                          src={mailImage.src}
                          alt={mailImage.name}
                          className="max-h-32 w-full object-contain"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="truncate">{mailImage.name}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2"
                          disabled={isPreparingImage}
                          onClick={removeImage}
                        >
                          <X className="mr-1 h-3.5 w-3.5" />
                          Retirer
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {!isStandOffer && hasTooling && (
              <div className="space-y-2 rounded-md border bg-muted/20 p-3">
                <Label htmlFor="offer-tooling-presentation">Présentation de l’outillage</Label>
                <Select
                  value={toolingPresentation}
                  onValueChange={(value) => setToolingPresentation(value as ToolingPresentation)}
                >
                  <SelectTrigger id="offer-tooling-presentation">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="distributed">Dispatcher par quantité</SelectItem>
                    <SelectItem value="global">Présenter en montant global</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  En montant global, l’outillage apparaît une seule fois et n’est plus intégré aux
                  prix unitaires présentés.
                </p>
              </div>
            )}

            <div className="space-y-2 rounded-md border bg-muted/20 p-3">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="offer-global-totals"
                  checked={showGlobalTotals}
                  onCheckedChange={(checked) => setShowGlobalTotals(checked === true)}
                />
                <Label htmlFor="offer-global-totals" className="cursor-pointer">
                  Afficher le budget global
                </Label>
              </div>
              <p className="text-xs text-muted-foreground">
                Décochez cette option lorsque plusieurs versions sont proposées et que le client
                doit d’abord en choisir une. Les prix détaillés et unitaires restent affichés.
              </p>
              {!showGlobalTotals && (
                <div className="mt-3 border-t pt-3">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="offer-line-subtotals"
                      checked={showLineSubtotals}
                      onCheckedChange={(checked) => setShowLineSubtotals(checked === true)}
                    />
                    <Label htmlFor="offer-line-subtotals" className="cursor-pointer">
                      Afficher les sous-totaux de chaque ligne
                    </Label>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Chaque ligne conserve son prix unitaire et peut afficher son propre sous-total
                    HT, sans total général.
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <div className="space-y-1 rounded-md border bg-muted/20 p-3">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="offer-group-by-code"
                    checked={showGroupSubtotals}
                    disabled={!canGroupByCode}
                    onCheckedChange={(checked) => setGroupByCode(checked === true)}
                  />
                  <Label htmlFor="offer-group-by-code">Grouper par code</Label>
                </div>
                {!groupCodes.length && (
                  <p className="text-xs text-muted-foreground">
                    Renseignez un code sur les articles à regrouper.
                  </p>
                )}
                {untitledCodes.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Renseignez le titre de chaque code dans le dossier ({untitledCodes.join(", ")}).
                  </p>
                )}
                {showGroupSubtotals && (
                  <div className="space-y-1 pt-2">
                    <Label htmlFor="offer-code-label">Libellé à la place de « code »</Label>
                    <Input
                      key={sourceCodeLabel}
                      id="offer-code-label"
                      defaultValue={sourceCodeLabel}
                      maxLength={100}
                      placeholder="Ex. Exposant, Lot, Société"
                      onBlur={(event) => {
                        const label = event.currentTarget.value.trim();
                        if (label !== sourceCodeLabel) onCodeLabelChange(label);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          event.currentTarget.blur();
                        }
                      }}
                    />
                  </div>
                )}
              </div>
              <Button onClick={copyBody} disabled={!offer}>
                <Clipboard className="w-4 h-4 mr-1.5" />
                Copier le corps du mail
              </Button>
              <Button variant="outline" onClick={createPdf} disabled={!offer}>
                <FileDown className="w-4 h-4 mr-1.5" />
                Créer le PDF de l’offre
              </Button>
              <Button variant="outline" onClick={copySubject} disabled={!offer}>
                Copier l'objet
              </Button>
            </div>

            <p className="text-xs text-muted-foreground">
              Le PDF reprend l’offre affichée et peut être joint à un message WhatsApp. Dans la
              fenêtre d’impression, choisissez « Enregistrer au format PDF ». Le collage riche garde
              la mise en forme quand le navigateur l'autorise. Sinon, le texte simple est copié
              automatiquement.
            </p>
          </div>

          <div className="min-w-0 rounded-md border bg-muted/20 p-4 shadow-inner overflow-x-auto">
            <p className="mb-3 text-xs text-muted-foreground">
              Aperçu du contenu copié dans le mail, à taille réelle. Faites défiler horizontalement
              si toutes les quantités ne tiennent pas à l’écran.
            </p>
            <iframe
              title="Aperçu du mail"
              sandbox="allow-same-origin"
              className="block border-0 bg-white"
              style={{ width: offer?.previewWidth ?? 920, maxWidth: "none", height: 320 }}
              srcDoc={`<!doctype html><html lang="${language}"><head><meta charset="utf-8" /><title>Aperçu du mail</title></head><body style="margin:0;background:#fff;">${emailHtml}</body></html>`}
              onLoad={(event) => {
                const frame = event.currentTarget;
                frame.style.height = "320px";
                const contentHeight = frame.contentDocument?.documentElement.scrollHeight;
                if (contentHeight) frame.style.height = `${Math.max(320, contentHeight)}px`;
              }}
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
