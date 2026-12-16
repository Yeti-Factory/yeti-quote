import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import type { OfferGroupTitles } from "@/lib/offer-groups";

export function OfferGroupCodeInput({
  value,
  onChange,
}: {
  value?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-xs font-medium">
      Code de groupe
      <Input
        className="h-8 w-24 uppercase"
        maxLength={16}
        placeholder="Ex. A"
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value.toUpperCase())}
      />
    </label>
  );
}

export function OfferGroupTitlesForm({
  codes,
  titles,
  onChange,
}: {
  codes: string[];
  titles?: OfferGroupTitles;
  onChange: (titles: OfferGroupTitles) => void;
}) {
  if (!codes.length) return null;

  return (
    <Card className="calc-section space-y-3 p-4">
      <h3 className="text-sm font-semibold">Titres des groupes d’articles dans l’offre</h3>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {codes.map((code) => (
          <label key={code} className="flex items-center gap-2 text-sm font-medium">
            <span className="min-w-10">{code}</span>
            <Input
              aria-label={`Titre du groupe ${code}`}
              maxLength={120}
              placeholder="Titre affiché dans l’offre"
              value={Object.hasOwn(titles ?? {}, code) ? (titles?.[code] ?? "") : ""}
              onChange={(event) => onChange({ ...titles, [code]: event.target.value })}
            />
          </label>
        ))}
      </div>
    </Card>
  );
}
