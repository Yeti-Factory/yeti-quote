import "@tanstack/react-start/server-only";
import { z } from "zod";

const POS_CONTEXT = [
  "Ce texte est destiné à un devis B2B pour des professionnels de la PLV et du retail.",
  "Il concerne la fabrication de présentoirs et de mobilier commercial, le merchandising visuel,",
  "les corners, les vitrines, la signalétique et les stands de salon.",
  "Le mot PLV désigne les supports et présentoirs physiques au point de vente,",
  "et non les logiciels de caisse. La pose désigne l'installation sur site.",
  "La traduction est rédigée dans le registre professionnel des spécialistes POS,",
  "en respectant les noms propres, les références produit, les cotes et les unités.",
].join(" ");

const TRANSLATION_OPTIONS = {
  source_lang: "FR",
  target_lang: "EN-GB",
  context: POS_CONTEXT,
  preserve_formatting: true,
  custom_instructions: [
    'Translate French "location" meaning temporary paid use as "rental". ' +
      'Use terms such as "car rental", "equipment rental" and "stand rental". Use "rent" as the verb.',
  ],
};

export const offerTranslationRequest = z.object({
  texts: z.array(z.string().trim().min(1).max(24_000)).min(1).max(500),
});

export const MAX_OFFER_TRANSLATION_BYTES = 300_000;

function buildTranslationBatches(texts: string[]) {
  const batches: string[][] = [];
  const requestOverhead = Buffer.byteLength(JSON.stringify({ ...TRANSLATION_OPTIONS, text: [] }));
  let batch: string[] = [];
  let bytes = requestOverhead;
  for (const text of texts) {
    const textBytes = Buffer.byteLength(JSON.stringify(text)) + 1;
    if (batch.length && (batch.length === 50 || bytes + textBytes > 120_000)) {
      batches.push(batch);
      batch = [];
      bytes = requestOverhead;
    }
    batch.push(text);
    bytes += textBytes;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

export class OfferTranslationError extends Error {}

function splitFormattedText(text: string) {
  return text.split(/\r\n|\r|\n/).map((line) => {
    const prefix = line.match(/^[ \t]*(?:(?:[-–—•▪●*]|\d+[.)])[ \t]+)?/)?.[0] ?? "";
    const remainder = line.slice(prefix.length);
    const content = remainder.trimEnd();
    return { prefix, content, suffix: remainder.slice(content.length) };
  });
}

export async function translateOfferToEnglish(texts: string[], signal: AbortSignal) {
  const key = process.env.DEEPL_AUTH_KEY?.trim();
  if (!key) {
    throw new OfferTranslationError("La traduction anglaise n’est pas encore configurée.");
  }
  const host = key.endsWith(":fx") ? "api-free.deepl.com" : "api.deepl.com";
  const formattedTexts = texts.map(splitFormattedText);
  const lines = [...new Set(formattedTexts.flatMap((text) => text.map((line) => line.content)))];
  const translations = new Map<string, string>();
  for (const batch of buildTranslationBatches(lines.filter(Boolean))) {
    const response = await fetch(`https://${host}/v2/translate`, {
      method: "POST",
      headers: { Authorization: `DeepL-Auth-Key ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ...TRANSLATION_OPTIONS, text: batch }),
      signal,
    });
    if (response.status === 456) {
      throw new OfferTranslationError("Le quota du service de traduction est atteint.");
    }
    if (!response.ok) {
      console.error("Échec de la traduction DeepL", response.status);
      throw new OfferTranslationError("Le service de traduction est indisponible.");
    }
    const result = z
      .object({ translations: z.array(z.object({ text: z.string().trim().min(1) })) })
      .safeParse(await response.json());
    if (!result.success || result.data.translations.length !== batch.length) {
      throw new OfferTranslationError("La traduction reçue est incomplète.");
    }
    result.data.translations.forEach(({ text }, index) => {
      translations.set(batch[index], text.replace(/[ \t]*(?:\r\n|\r|\n)[ \t]*/g, " "));
    });
  }
  return formattedTexts.map((text) =>
    text
      .map(
        ({ prefix, content, suffix }) =>
          `${prefix}${translations.get(content) ?? content}${suffix}`,
      )
      .join("\n"),
  );
}
