export type OfferGroupTitles = Record<string, string>;

type GroupedLine = { offerGroupCode?: string };

export type OfferGroupPayload = {
  achatsPrincipaux?: GroupedLine[];
  achatsContra?: GroupedLine[];
  forfaitsContra?: GroupedLine[];
  sections?: { lignes?: GroupedLine[] }[];
  offerGroupTitles?: OfferGroupTitles;
};

export function normalizeOfferGroupCode(code: unknown) {
  return typeof code === "string" ? code.trim().toUpperCase() : "";
}

export function getOfferGroupCodes(type: string, payload: OfferGroupPayload) {
  const lines =
    type === "stands"
      ? (payload.sections ?? []).flatMap((section) => section.lignes ?? [])
      : type === "contra"
        ? [...(payload.achatsContra ?? []), ...(payload.forfaitsContra ?? [])]
        : type === "standard"
          ? (payload.achatsPrincipaux ?? [])
          : [];
  return [
    ...new Set(lines.map((line) => normalizeOfferGroupCode(line.offerGroupCode)).filter(Boolean)),
  ];
}

export function getOfferGroupTitle(titles: OfferGroupTitles | undefined, code: string) {
  if (!titles || !Object.hasOwn(titles, code)) return "";
  const title = titles[code];
  return typeof title === "string" ? title.trim() : "";
}

export function collectOfferGroupTotals(
  columns: readonly (readonly { code: string; cents: number; isOption?: boolean }[])[],
) {
  const main = new Map<string, (number | null)[]>();
  const options = new Map<string, (number | null)[]>();
  columns.forEach((rows, column) => {
    for (const { code, cents, isOption } of rows) {
      if (!code) continue;
      const groups = isOption ? options : main;
      const amounts = groups.get(code) ?? Array<number | null>(columns.length).fill(null);
      amounts[column] = (amounts[column] ?? 0) + cents;
      groups.set(code, amounts);
    }
  });
  return { main, options };
}
