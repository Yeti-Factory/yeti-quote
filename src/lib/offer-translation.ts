import { getOfferGroupCodes, getOfferGroupTitle, type OfferGroupTitles } from "./offer-groups";

type QuoteLineText = { libelle?: unknown; descriptif?: unknown; offerGroupCode?: string };

/** Collect only customer-facing free text. Prices, client identity and internal notes stay local. */
export function getOfferTranslationTexts(
  type: string,
  payload: {
    achatsPrincipaux?: QuoteLineText[];
    achatsContra?: QuoteLineText[];
    forfaitsContra?: QuoteLineText[];
    sections?: (QuoteLineText & { lignes?: QuoteLineText[] })[];
    offerCommonInfo?: { title?: unknown; text?: unknown };
    offerPrototype?: { enabled?: boolean; description?: unknown; comment?: unknown };
    offerGroupTitles?: OfferGroupTitles;
    offerCodeLabel?: string;
  },
  quoteReference: string,
  projectName: string,
  includeGroupTitles = false,
) {
  const texts = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value === "string" && value.trim()) texts.add(value.trim());
  };
  const addLine = (line: QuoteLineText) => {
    add(line.libelle);
    add(line.descriptif);
  };
  add(quoteReference);
  add(projectName);
  add(payload.offerCommonInfo?.title);
  add(payload.offerCommonInfo?.text);
  if (payload.offerPrototype?.enabled === true) {
    add(payload.offerPrototype.description);
    add(payload.offerPrototype.comment);
  }
  if (type === "standard") payload.achatsPrincipaux?.forEach(addLine);
  if (type === "contra") {
    payload.achatsContra?.forEach(addLine);
    payload.forfaitsContra?.forEach(addLine);
  }
  if (type === "stands") {
    payload.sections?.forEach((section) => {
      add(section.libelle);
      section.lignes?.forEach(addLine);
    });
  }
  if (includeGroupTitles) {
    add(payload.offerCodeLabel);
    getOfferGroupCodes(type, payload).forEach((code) =>
      add(getOfferGroupTitle(payload.offerGroupTitles, code)),
    );
  }
  return Array.from(texts);
}

export async function translateOfferTexts(texts: string[], signal: AbortSignal) {
  const response = await fetch("/api/offer-translation", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ texts }),
    signal,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.error ?? "Le service de traduction est indisponible.");
  }
  const translations: unknown = body?.translations;
  if (
    !Array.isArray(translations) ||
    translations.length !== texts.length ||
    !translations.every((text) => typeof text === "string" && text.trim())
  ) {
    throw new Error("La traduction reçue est incomplète.");
  }
  return new Map(texts.map((text, index) => [text, translations[index] as string]));
}
