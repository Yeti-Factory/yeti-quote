import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DuplicateLineButton } from "@/components/calc/DuplicateLineButton";
import { OfferGroupCodeInput } from "@/components/calc/OfferGroupFields";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Trash2, Plus } from "lucide-react";
import type {
  Quantite,
  LineItem,
  LineForfait,
  TransportPackaging,
  Outillage,
  QuantityResult,
} from "@/lib/calculs/types";
import {
  reshapePrixParQuantite,
  reshapeTransportParQuantite,
  reshapeMargeParQuantite,
  reshapeMargeParQuantiteConfirmed,
  reshapeQuantitesActives,
  isLineActiveForQuantity,
  isOptionLine,
} from "@/lib/calculs/types";

/**
 * Margin guard (Contra): the standard agreement is 25 % / 25 %.
 * Any other value must be explicitly confirmed by the user, otherwise the
 * standard value is displayed and used.
 */
export type MargeGuard = { standardPct: number };

function inheritedMarginPlaceholder(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === "") return "Marge héritée";
  return `Héritée : ${Number(value).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`;
}

export function GuardedMargeInput({
  margePct,
  margeConfirmed,
  guard,
  className,
  placeholder = "marge %",
  disabled = false,
  fallbackPct,
  clearValue,
  onCommit,
}: {
  margePct?: number | null;
  margeConfirmed?: boolean;
  guard: MargeGuard;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  fallbackPct?: number;
  clearValue?: number | null;
  onCommit: (margePct: number | null, margeConfirmed: boolean) => void;
}) {
  const fallback = fallbackPct ?? guard.standardPct;
  const effective =
    margeConfirmed === true &&
    margePct !== null &&
    margePct !== undefined &&
    !Number.isNaN(margePct)
      ? Number(margePct)
      : fallback;
  const [draft, setDraft] = useState<string>(String(effective));

  useEffect(() => {
    setDraft(String(effective));
  }, [effective]);

  function commit() {
    const parsed = draft.trim() === "" ? fallback : Number(draft);
    const next = Number.isFinite(parsed) ? parsed : fallback;
    if (next === effective) {
      setDraft(String(effective));
      return;
    }
    if (next === fallback) {
      onCommit(clearValue ?? guard.standardPct, false);
      return;
    }
    const ok = window.confirm(
      `L'accord standard Contra/Yeti est de ${guard.standardPct} %.\n` +
        `Confirmez-vous cette modification à ${next} % ?`,
    );
    if (ok) onCommit(next, true);
    else setDraft(String(effective));
  }

  return (
    <Input
      type="number"
      step="0.01"
      value={draft}
      placeholder={placeholder}
      className={className}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

/**
 * Dynamic quantity columns with a per-quantity margin (%).
 * No pre-filled default quantities.
 */
export function QuantitesRow({
  quantites,
  onChange,
  defaultMargePct,
  margeGuard,
  scenarios,
}: {
  quantites: Quantite[];
  onChange: (v: Quantite[]) => void;
  defaultMargePct?: number;
  margeGuard?: MargeGuard;
  scenarios?: QuantityResult[];
}) {
  function fmtEuro(n: number) {
    if (!Number.isFinite(n)) return "—";
    return n.toLocaleString("fr-FR", {
      style: "currency",
      currency: "EUR",
      maximumFractionDigits: 2,
    });
  }

  function add() {
    onChange([
      ...quantites,
      margeGuard
        ? { qty: 0, margePct: margeGuard.standardPct, margeConfirmed: false }
        : { qty: 0, margePct: null },
    ]);
  }
  function remove(i: number) {
    onChange(quantites.filter((_, idx) => idx !== i));
  }
  function updateQty(i: number, qty: number) {
    const next = [...quantites];
    next[i] = { ...next[i], qty };
    onChange(next);
  }
  function updateMarge(i: number, margePct: number | null, margeConfirmed?: boolean) {
    const next = [...quantites];
    next[i] = { ...next[i], margePct, ...(margeGuard ? { margeConfirmed: margeConfirmed } : {}) };
    onChange(next);
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <Label>Colonnes de quantité</Label>
        <Button type="button" size="sm" variant="ghost" onClick={add}>
          <Plus className="w-3.5 h-3.5 mr-1" /> Ajouter une quantité
        </Button>
      </div>
      <p className="mb-2 text-xs text-muted-foreground">
        Modifier la marge d’une quantité l’applique à toutes ses lignes. Vous pouvez ensuite ajuster
        la marge de chaque article individuellement.
      </p>
      {quantites.length === 0 ? (
        <div className="border rounded-md px-3 py-4 text-xs text-muted-foreground text-center">
          Aucune quantité. Cliquez sur « Ajouter une quantité ».
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {quantites.map((q, i) => (
            <div key={i} className="border rounded-md p-2 space-y-1.5 w-40">
              <div className="flex items-center justify-between">
                <span className="text-xs uppercase text-muted-foreground">Col. {i + 1}</span>
                <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => remove(i)}>
                  <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
                </Button>
              </div>
              <Input
                type="number"
                min={0}
                placeholder="Quantité"
                value={q.qty || ""}
                onChange={(e) => updateQty(i, e.target.value === "" ? 0 : Number(e.target.value))}
              />
              {margeGuard ? (
                <GuardedMargeInput
                  margePct={q.margePct}
                  margeConfirmed={q.margeConfirmed}
                  guard={margeGuard}
                  placeholder="Marge %"
                  onCommit={(m, c) => updateMarge(i, m, c)}
                />
              ) : (
                <Input
                  type="number"
                  step="0.01"
                  placeholder={inheritedMarginPlaceholder(defaultMargePct)}
                  value={q.margePct ?? ""}
                  onChange={(e) =>
                    updateMarge(i, e.target.value === "" ? null : Number(e.target.value))
                  }
                />
              )}
              {scenarios?.[i] && Number(scenarios[i].quantite) > 0 && (
                <div className="rounded-md border border-primary/30 bg-primary/10 px-2 py-1.5">
                  <div className="text-[10px] uppercase text-muted-foreground">Total HT</div>
                  <div className="text-sm font-bold tabular-nums text-primary">
                    {fmtEuro(scenarios[i].totalCA)}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    {fmtEuro(scenarios[i].totalPrixUnitaire)} / u
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground mt-2">
        La marge par quantité s’applique aux lignes qui n’ont pas de marge propre.
      </p>
    </div>
  );
}

/**
 * Lines table with optional per-line margin (%).
 * Backward-compatible with rows that don't have `margePct`.
 */
export function LinesTable({
  title,
  lines,
  onChange,
  field,
  defaultMargePct,
  margeGuard,
}: {
  title: string;
  lines: (LineItem | LineForfait)[];
  onChange: (lines: any[]) => void;
  field: "prixUnitaire" | "montantGlobal";
  defaultMargePct?: number;
  margeGuard?: MargeGuard;
}) {
  function createLine(isOption = false): LineItem | LineForfait {
    return {
      fournisseur: "",
      libelle: "",
      descriptif: "",
      commentaire: "",
      isOption,
      ...(field === "prixUnitaire" ? { prixUnitaire: 0 } : { montantGlobal: 0 }),
      margePct: margeGuard ? margeGuard.standardPct : null,
      ...(margeGuard ? { margeConfirmed: false } : {}),
    };
  }
  const editableLines = lines.length ? lines : [createLine()];

  function update(i: number, key: string, value: any) {
    const next = editableLines.map((l, idx) =>
      idx === i
        ? {
            ...l,
            [key]: value,
            ...(key === "margePct"
              ? { margeParQuantite: undefined, margeParQuantiteConfirmed: undefined }
              : {}),
          }
        : l,
    );
    onChange(next);
  }
  function updateMarge(i: number, margePct: number | null, margeConfirmed: boolean) {
    onChange(
      editableLines.map((l, idx) =>
        idx === i
          ? {
              ...l,
              margePct,
              margeConfirmed,
              margeParQuantite: undefined,
              margeParQuantiteConfirmed: undefined,
            }
          : l,
      ),
    );
  }
  function addLine(isOption = false) {
    onChange([...lines, createLine(isOption)]);
  }
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <Label className="text-sm font-semibold">{title}</Label>
        <div className="flex flex-wrap items-center gap-1">
          <Button type="button" size="sm" variant="ghost" onClick={() => addLine()}>
            <Plus className="w-3.5 h-3.5 mr-1" /> Ajouter une ligne
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => addLine(true)}>
            <Plus className="w-3.5 h-3.5 mr-1" /> Ajouter une option
          </Button>
        </div>
      </div>
      <div className="border-2 rounded-md overflow-x-auto calc-table">
        <div className="grid min-w-[780px] grid-cols-[minmax(240px,1fr)_160px_140px_120px_64px] gap-2 px-3 py-2 border-b-2 bg-muted text-primary text-[11px] uppercase font-bold tracking-wider">
          <div>Libellé</div>
          <div>Fournisseur</div>
          <div className="text-right">
            {field === "prixUnitaire" ? "Prix unitaire" : "Montant global"}
          </div>
          <div className="text-right">Marge ligne %</div>
          <div />
        </div>
        <div>
          {editableLines.map((l: any, i) => (
            <div
              key={i}
              className="calc-row grid min-w-[780px] grid-cols-[minmax(240px,1fr)_160px_140px_120px_64px] gap-2 px-3 py-2 items-center border-b-2 last:border-b-0"
            >
              <Input
                value={l.libelle}
                placeholder="Libellé"
                className="font-bold border-2"
                onChange={(e) => update(i, "libelle", e.target.value)}
              />
              <Input
                value={l.fournisseur ?? ""}
                placeholder="Fournisseur"
                maxLength={20}
                onChange={(e) => update(i, "fournisseur", e.target.value)}
              />
              <Input
                type="number"
                step="0.01"
                value={l[field] ?? ""}
                placeholder="—"
                className="text-right tabular-nums"
                onChange={(e) =>
                  update(i, field, e.target.value === "" ? 0 : Number(e.target.value))
                }
              />
              {margeGuard ? (
                <GuardedMargeInput
                  margePct={l.margeParQuantite?.[0] ?? l.margePct}
                  margeConfirmed={
                    l.margeParQuantite?.[0] != null
                      ? l.margeParQuantiteConfirmed?.[0]
                      : l.margeConfirmed
                  }
                  guard={margeGuard}
                  className="text-right tabular-nums"
                  onCommit={(m, c) => updateMarge(i, m, c)}
                />
              ) : (
                <Input
                  type="number"
                  step="0.01"
                  value={l.margeParQuantite?.[0] ?? l.margePct ?? ""}
                  placeholder={inheritedMarginPlaceholder(defaultMargePct)}
                  className="text-right tabular-nums"
                  onChange={(e) =>
                    update(i, "margePct", e.target.value === "" ? null : Number(e.target.value))
                  }
                />
              )}

              <div className="flex justify-end">
                <DuplicateLineButton lines={lines} index={i} onChange={onChange} />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  aria-label={`Supprimer la ligne ${i + 1}`}
                  disabled={!lines.length}
                  onClick={() => onChange(lines.filter((_, idx) => idx !== i))}
                >
                  <Trash2 className="w-4 h-4 text-muted-foreground" />
                </Button>
              </div>
              <div className="col-span-full flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 px-3 py-2">
                <Checkbox
                  checked={isOptionLine(l)}
                  aria-label="Afficher cette ligne dans les options de l'offre"
                  onCheckedChange={(checked) => update(i, "isOption", checked === true)}
                />
                <div>
                  <div className="text-xs font-semibold">Option dans l'offre</div>
                  <div className="text-[11px] text-muted-foreground">
                    Affichée en détail après l'offre principale.
                  </div>
                </div>
                <div className="ml-auto">
                  <OfferGroupCodeInput
                    value={l.offerGroupCode}
                    onChange={(code) => update(i, "offerGroupCode", code)}
                  />
                </div>
              </div>
              <Textarea
                autoResize
                value={l.descriptif ?? ""}
                placeholder="Descriptif client : visible dans l'offre mail si rempli..."
                className="col-span-full min-h-14 text-sm"
                onChange={(e) => update(i, "descriptif", e.target.value)}
              />
              <Textarea
                autoResize
                value={l.commentaire ?? ""}
                placeholder="Commentaire interne : note de calcul, hypothèse, rappel..."
                className="col-span-full min-h-16 text-sm"
                onChange={(e) => update(i, "commentaire", e.target.value)}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Price grid: one purchase-price cell per quantity column.
 * Backward compatible with lines that only have `prixUnitaire`.
 */
export function LinesGridTable({
  title,
  lines,
  onChange,
  quantites,
  defaultMargePct,
  margeGuard,
}: {
  title: string;
  lines: LineItem[];
  onChange: (lines: LineItem[]) => void;
  quantites: Quantite[];
  defaultMargePct?: number;
  margeGuard?: MargeGuard;
}) {
  const qCount = quantites.length;

  function createLine(isOption = false): LineItem {
    return {
      fournisseur: "",
      libelle: "",
      descriptif: "",
      commentaire: "",
      isOption,
      prixUnitaire: 0,
      prixParQuantite: Array.from({ length: qCount }, () => 0),
      transportParQuantite: Array.from({ length: qCount }, () => 0),
      margeParQuantite: Array.from({ length: qCount }, () => null),
      margeParQuantiteConfirmed: Array.from({ length: qCount }, () => false),
      ...(qCount ? { quantitesActives: Array.from({ length: qCount }, () => true) } : {}),
      margePct: margeGuard ? margeGuard.standardPct : null,
      ...(margeGuard ? { margeConfirmed: false } : {}),
    };
  }
  const editableLines = lines.length ? lines : [createLine()];

  function ensureArr(l: LineItem): number[] {
    return reshapePrixParQuantite(l, qCount);
  }

  function ensureTransportArr(l: LineItem): number[] {
    return reshapeTransportParQuantite(l, qCount);
  }

  function ensureMargeArr(l: LineItem): Array<number | null> {
    return reshapeMargeParQuantite(l, qCount);
  }

  function ensureMargeConfirmedArr(l: LineItem): boolean[] {
    return reshapeMargeParQuantiteConfirmed(l, qCount);
  }

  function ensureActiveArr(l: LineItem): boolean[] {
    return reshapeQuantitesActives(l, qCount);
  }

  function update(i: number, patch: Partial<LineItem>) {
    onChange(
      editableLines.map((l, idx) =>
        idx === i
          ? {
              ...l,
              ...patch,
              ...(Object.hasOwn(patch, "margePct")
                ? {
                    margeParQuantite: undefined,
                    margeParQuantiteConfirmed: undefined,
                  }
                : {}),
            }
          : l,
      ),
    );
  }

  function updatePrice(i: number, col: number, value: number) {
    const line = editableLines[i];
    const arr = ensureArr(line);
    arr[col] = value;
    update(i, { prixParQuantite: arr, prixUnitaire: arr[0] ?? 0 });
  }

  function updateTransport(i: number, col: number, value: number) {
    const line = editableLines[i];
    const arr = ensureTransportArr(line);
    arr[col] = value;
    update(i, { transportParQuantite: arr });
  }

  function updateMargeForQuantity(
    i: number,
    col: number,
    margePct: number | null,
    margeConfirmed = false,
  ) {
    const line = editableLines[i];
    const arr = ensureMargeArr(line);
    const confirmedArr = ensureMargeConfirmedArr(line);
    arr[col] = margePct;
    confirmedArr[col] = margeConfirmed;
    update(i, { margeParQuantite: arr, margeParQuantiteConfirmed: confirmedArr });
  }

  function toggleQuantity(i: number, col: number, checked: boolean) {
    const arr = ensureActiveArr(editableLines[i]);
    arr[col] = checked;
    update(i, { quantitesActives: arr });
  }

  function effectiveFallbackMarge(l: LineItem, col: number) {
    const rawLineMarge =
      l.margePct !== null && l.margePct !== undefined && !Number.isNaN(l.margePct)
        ? Number(l.margePct)
        : null;
    const lineMarge = rawLineMarge;
    const quantityMarge = quantites[col]?.margePct;
    return (
      lineMarge ??
      (quantityMarge !== null && quantityMarge !== undefined && !Number.isNaN(quantityMarge)
        ? Number(quantityMarge)
        : (defaultMargePct ?? ""))
    );
  }

  function guardedFallbackMarge(l: LineItem, col: number) {
    const lineMarge =
      l.margeConfirmed === true &&
      l.margePct !== null &&
      l.margePct !== undefined &&
      !Number.isNaN(l.margePct)
        ? Number(l.margePct)
        : null;
    const q = quantites[col];
    const quantityMarge =
      q?.margeConfirmed === true &&
      q.margePct !== null &&
      q.margePct !== undefined &&
      !Number.isNaN(q.margePct)
        ? Number(q.margePct)
        : null;
    return lineMarge ?? quantityMarge ?? margeGuard?.standardPct ?? defaultMargePct ?? 0;
  }

  function addLine(isOption = false) {
    onChange([...lines, createLine(isOption)]);
  }

  // Column widths
  const tmpl = `minmax(260px,1fr) 160px ${Array.from({ length: qCount }, () => "110px").join(" ")} 110px 64px`;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <Label className="text-sm font-semibold">{title}</Label>
        <div className="flex flex-wrap items-center gap-1">
          <Button type="button" size="sm" variant="ghost" onClick={() => addLine()}>
            <Plus className="w-3.5 h-3.5 mr-1" /> Ajouter une ligne
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => addLine(true)}>
            <Plus className="w-3.5 h-3.5 mr-1" /> Ajouter une option
          </Button>
        </div>
      </div>
      {qCount === 0 && (
        <p className="mb-2 rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          Ajoutez au moins une quantité pour saisir les prix d’achat.
        </p>
      )}
      <div className="border-2 rounded-md overflow-hidden calc-table">
        <div className="overflow-x-auto">
          <div style={{ minWidth: 420 + qCount * 110 + 110 + 64 + (qCount + 3) * 8 + 24 }}>
            <div
              className="grid gap-2 px-3 py-2 border-b-2 bg-muted text-primary text-[11px] uppercase font-bold tracking-wider"
              style={{ gridTemplateColumns: tmpl }}
            >
              <div>Libellé</div>
              <div>Fournisseur</div>
              {quantites.map((q, i) => (
                <div key={i} className="text-right">
                  Achat qté {(Number(q.qty) || 0).toLocaleString("fr-FR")}
                </div>
              ))}
              <div className="text-right">Marge ligne %</div>
              <div />
            </div>
            {editableLines.map((l, i) => {
              const arr = ensureArr(l);
              const transportArr = ensureTransportArr(l);
              const margeArr = ensureMargeArr(l);
              const margeConfirmedArr = ensureMargeConfirmedArr(l);
              const activeArr = ensureActiveArr(l);
              return (
                <div
                  key={i}
                  className="calc-row grid gap-2 px-3 py-2 items-center border-b-2 last:border-b-0"
                  style={{ gridTemplateColumns: tmpl }}
                >
                  <Input
                    value={l.libelle}
                    placeholder="Libellé"
                    className="font-bold border-2"
                    onChange={(e) => update(i, { libelle: e.target.value })}
                  />
                  <Input
                    value={l.fournisseur ?? ""}
                    placeholder="Fournisseur"
                    maxLength={20}
                    onChange={(e) => update(i, { fournisseur: e.target.value })}
                  />
                  {arr.map((v, col) => (
                    <Input
                      key={col}
                      type="number"
                      step="0.01"
                      value={v || ""}
                      placeholder="—"
                      className="text-right tabular-nums"
                      disabled={!isLineActiveForQuantity(l, col)}
                      onChange={(e) =>
                        updatePrice(i, col, e.target.value === "" ? 0 : Number(e.target.value))
                      }
                    />
                  ))}
                  {margeGuard ? (
                    <GuardedMargeInput
                      margePct={l.margeParQuantite?.[0] ?? l.margePct}
                      margeConfirmed={l.margeConfirmed}
                      guard={margeGuard}
                      className="text-right tabular-nums"
                      onCommit={(m, c) => update(i, { margePct: m, margeConfirmed: c })}
                    />
                  ) : (
                    <Input
                      type="number"
                      step="0.01"
                      value={l.margeParQuantite?.[0] ?? l.margePct ?? ""}
                      placeholder={inheritedMarginPlaceholder(defaultMargePct)}
                      className="text-right tabular-nums"
                      onChange={(e) =>
                        update(i, {
                          margePct: e.target.value === "" ? null : Number(e.target.value),
                          margeParQuantite: undefined,
                          margeParQuantiteConfirmed: undefined,
                        })
                      }
                    />
                  )}

                  <div className="flex justify-end">
                    <DuplicateLineButton lines={lines} index={i} onChange={onChange} />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      aria-label={`Supprimer la ligne ${i + 1}`}
                      disabled={!lines.length}
                      onClick={() => onChange(lines.filter((_, idx) => idx !== i))}
                    >
                      <Trash2 className="w-4 h-4 text-muted-foreground" />
                    </Button>
                  </div>
                  <div
                    className="flex flex-wrap items-center gap-3 rounded-md border border-primary/30 bg-primary/5 px-3 py-2"
                    style={{ gridColumn: "1 / -1" }}
                  >
                    <div className="mr-2">
                      <div className="text-xs font-semibold">Quantités de cet article</div>
                      <div className="text-[11px] text-muted-foreground">
                        Seules les quantités cochées seront proposées et exportées.
                      </div>
                    </div>
                    {quantites.map((q, col) => (
                      <label
                        key={col}
                        className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-semibold ${activeArr[col] ? "border-primary bg-background text-primary" : "bg-muted/50 text-muted-foreground"}`}
                      >
                        <Checkbox
                          checked={activeArr[col]}
                          aria-label={`Proposer la quantité ${q.qty} pour cet article`}
                          onCheckedChange={(checked) => toggleQuantity(i, col, checked === true)}
                        />
                        Qté {(Number(q.qty) || 0).toLocaleString("fr-FR")}
                      </label>
                    ))}
                  </div>
                  <div
                    className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 px-3 py-2"
                    style={{ gridColumn: "1 / -1" }}
                  >
                    <Checkbox
                      checked={isOptionLine(l)}
                      aria-label="Afficher cette ligne dans les options de l'offre"
                      onCheckedChange={(checked) => update(i, { isOption: checked === true })}
                    />
                    <div>
                      <div className="text-xs font-semibold">Option dans l'offre</div>
                      <div className="text-[11px] text-muted-foreground">
                        Affichée en détail après l'offre principale.
                      </div>
                    </div>
                    <div className="ml-auto">
                      <OfferGroupCodeInput
                        value={l.offerGroupCode}
                        onChange={(offerGroupCode) => update(i, { offerGroupCode })}
                      />
                    </div>
                  </div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Transport ligne
                  </div>
                  <div className="text-[11px] text-muted-foreground">Montant global optionnel</div>
                  {transportArr.map((v, col) => (
                    <Input
                      key={col}
                      type="number"
                      step="0.01"
                      value={v || ""}
                      placeholder="0"
                      className="text-right tabular-nums"
                      disabled={!isLineActiveForQuantity(l, col)}
                      onChange={(e) =>
                        updateTransport(i, col, e.target.value === "" ? 0 : Number(e.target.value))
                      }
                    />
                  ))}
                  <div />
                  <div />
                  <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
                    Marge par quantité
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Optionnel · sinon ligne/quantité
                  </div>
                  {margeArr.map((v, col) =>
                    margeGuard ? (
                      <GuardedMargeInput
                        key={col}
                        margePct={v}
                        margeConfirmed={margeConfirmedArr[col]}
                        guard={margeGuard}
                        fallbackPct={guardedFallbackMarge(l, col)}
                        clearValue={null}
                        placeholder="marge %"
                        className="text-right tabular-nums"
                        disabled={!isLineActiveForQuantity(l, col)}
                        onCommit={(m, c) => updateMargeForQuantity(i, col, m, c)}
                      />
                    ) : (
                      <Input
                        key={col}
                        type="number"
                        step="0.01"
                        value={v ?? ""}
                        placeholder={inheritedMarginPlaceholder(effectiveFallbackMarge(l, col))}
                        className="text-right tabular-nums"
                        disabled={!isLineActiveForQuantity(l, col)}
                        onChange={(e) =>
                          updateMargeForQuantity(
                            i,
                            col,
                            e.target.value === "" ? null : Number(e.target.value),
                          )
                        }
                      />
                    ),
                  )}
                  <div />
                  <div />
                  <Textarea
                    autoResize
                    value={l.descriptif ?? ""}
                    placeholder="Descriptif client : visible dans l'offre mail si rempli..."
                    className="min-h-14 text-sm"
                    style={{ gridColumn: "1 / -1" }}
                    onChange={(e) => update(i, { descriptif: e.target.value })}
                  />
                  <Textarea
                    autoResize
                    value={l.commentaire ?? ""}
                    placeholder="Commentaire interne : note de calcul, hypothèse, rappel..."
                    className="min-h-16 text-sm"
                    style={{ gridColumn: "1 / -1" }}
                    onChange={(e) => update(i, { commentaire: e.target.value })}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground mt-2">
        Les quantités sont choisies article par article. Chaque quantité active utilise son propre
        prix d’achat ; une marge vide hérite de la marge de la ligne, de la quantité, puis du
        dossier.
      </p>
    </div>
  );
}

/**
 * Global transport block: one amount for the whole quote per quantity column.
 * Displays computed unit cost read-only. Optional margin (%) override.
 */
export function TransportPackagingBlock({
  quantites,
  value,
  onChange,
  defaultMargePct,
  useDefaultMarginWhenEmpty = false,
  margeGuard,
}: {
  quantites: Quantite[];
  value: TransportPackaging;
  onChange: (v: TransportPackaging) => void;
  defaultMargePct?: number;
  useDefaultMarginWhenEmpty?: boolean;
  margeGuard?: MargeGuard;
}) {
  const qCount = quantites.length;
  const arr = Array.from({ length: qCount }, (_, i) => Number(value?.montantsGlobaux?.[i]) || 0);
  const montantGlobal = Number(value?.montantGlobal) || 0;
  const pricingMode = value?.pricingMode ?? "per_quantity";
  const mode = value?.mode ?? (value?.transportInclus ? "inclus" : "global");
  const isDepartAteliers = mode === "depart_ateliers";
  const isPricingDisabled = mode !== "global";

  function updateMontant(i: number, montant: number) {
    const next = [...arr];
    next[i] = montant;
    onChange({ ...value, montantsGlobaux: next });
  }

  function updateMode(nextMode: "global" | "inclus" | "depart_ateliers") {
    onChange({
      ...value,
      mode: nextMode,
      transportInclus: nextMode === "inclus",
      montantsGlobaux: arr,
    });
  }

  function fmtEuro(n: number) {
    if (!Number.isFinite(n)) return "—";
    return n.toLocaleString("fr-FR", {
      style: "currency",
      currency: "EUR",
      maximumFractionDigits: 2,
    });
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-2 gap-2">
        <div>
          <Label className="text-sm font-semibold">Transport</Label>
          <p className="text-xs text-muted-foreground">
            {margeGuard
              ? `Participe au partage Contra/Yeti — marge standard ${margeGuard.standardPct} %.`
              : useDefaultMarginWhenEmpty
                ? "Marge vide : priorité marge quantité, puis marge par défaut."
                : "Marge optionnelle — laissée vide, le transport est refacturé sans marge."}
          </p>
          <p className="text-xs text-muted-foreground">
            {pricingMode === "global"
              ? "Un seul montant pour l’ensemble des articles."
              : "Un montant distinct peut être saisi pour chaque quantité."}{" "}
            L’offre affiche toujours une seule ligne « Transport ».
          </p>
        </div>

        <div className="flex flex-wrap items-start justify-end gap-3">
          <div className="w-56 space-y-1">
            <Select value={mode} onValueChange={(v) => updateMode(v as any)}>
              <SelectTrigger className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="global">Transport à chiffrer</SelectItem>
                <SelectItem value="inclus">Transport inclus</SelectItem>
                <SelectItem value="depart_ateliers">Prix départ ateliers</SelectItem>
              </SelectContent>
            </Select>
            {isDepartAteliers && (
              <Input
                value={value?.departementDepart ?? ""}
                maxLength={3}
                placeholder="Dépt. ex : 77"
                onChange={(e) =>
                  onChange({
                    ...value,
                    mode,
                    montantsGlobaux: arr,
                    departementDepart: e.target.value,
                  })
                }
              />
            )}
          </div>
          {mode === "global" && (
            <div className="w-52 space-y-1">
              <Select
                value={pricingMode}
                onValueChange={(next) =>
                  onChange({
                    ...value,
                    montantsGlobaux: arr,
                    pricingMode: next as "global" | "per_quantity",
                  })
                }
              >
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="global">Montant global</SelectItem>
                  <SelectItem value="per_quantity">Détaillé par quantité</SelectItem>
                </SelectContent>
              </Select>
              {pricingMode === "global" && (
                <Input
                  type="number"
                  step="0.01"
                  value={montantGlobal || ""}
                  placeholder="Montant global (€)"
                  className="text-right tabular-nums"
                  onChange={(e) =>
                    onChange({
                      ...value,
                      montantsGlobaux: arr,
                      montantGlobal: e.target.value === "" ? 0 : Number(e.target.value),
                      pricingMode: "global",
                    })
                  }
                />
              )}
            </div>
          )}
          <div className="w-48">
            {margeGuard ? (
              <>
                <GuardedMargeInput
                  margePct={value?.margeParQuantite?.[0] ?? value?.margePct}
                  margeConfirmed={
                    value?.margeParQuantite?.[0] != null
                      ? value?.margeParQuantiteConfirmed?.[0]
                      : value?.margeConfirmed
                  }
                  guard={margeGuard}
                  placeholder="Marge %"
                  className="text-right tabular-nums"
                  disabled={isPricingDisabled}
                  onCommit={(m, c) =>
                    onChange({
                      ...value,
                      montantsGlobaux: arr,
                      margePct: m,
                      margeConfirmed: c,
                      margeParQuantite: undefined,
                      margeParQuantiteConfirmed: undefined,
                    })
                  }
                />
                <p className="text-[10px] text-muted-foreground mt-1 text-right">
                  {value?.margeConfirmed === true
                    ? `Marge confirmée ${Number(value.margePct)} %`
                    : `Marge standard ${margeGuard.standardPct} %`}
                </p>
              </>
            ) : (
              <>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="Marge % (facultatif)"
                  value={value?.margeParQuantite?.[0] ?? value?.margePct ?? ""}
                  disabled={isPricingDisabled}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      montantsGlobaux: arr,
                      margePct: e.target.value === "" ? null : Number(e.target.value),
                      margeParQuantite: undefined,
                      margeParQuantiteConfirmed: undefined,
                    })
                  }
                  className="text-right tabular-nums"
                />
                <p className="text-[10px] text-muted-foreground mt-1 text-right">
                  {value?.margePct === null || value?.margePct === undefined
                    ? useDefaultMarginWhenEmpty
                      ? "Marge quantité / défaut"
                      : "Sans marge (au coût)"
                    : `Marge ${Number(value.margePct)} %`}
                  {defaultMargePct !== undefined ? ` · déf. ${defaultMargePct} %` : ""}
                </p>
              </>
            )}
          </div>
        </div>
      </div>
      {mode !== "global" ? (
        <div className="rounded-md border-2 bg-muted/30 px-3 py-4 text-center text-xs text-muted-foreground">
          {mode === "inclus"
            ? "Aucun montant à saisir : le transport est déjà inclus."
            : "Aucun montant à saisir : l’offre est établie départ ateliers."}
        </div>
      ) : qCount === 0 ? (
        <div className="border-2 rounded-md px-3 py-4 text-xs text-muted-foreground text-center bg-muted/30">
          Ajoutez au moins une quantité pour saisir le transport global.
        </div>
      ) : pricingMode === "global" ? (
        <div className="border-2 rounded-md overflow-hidden calc-table">
          <div className="grid grid-cols-[1fr_1fr] gap-2 px-3 py-2 border-b-2 bg-muted text-primary text-[11px] uppercase font-bold tracking-wider">
            <div>Quantité</div>
            <div className="text-right">Coût unitaire calculé</div>
          </div>
          {quantites.map((q, index) => {
            const quantity = Number(q.qty) || 0;
            const unit = quantity > 0 ? montantGlobal / quantity : 0;
            return (
              <div
                key={index}
                className="calc-row grid grid-cols-[1fr_1fr] gap-2 px-3 py-2 items-center border-b last:border-b-0"
              >
                <div className="text-sm tabular-nums">
                  {quantity ? quantity.toLocaleString("fr-FR") : "—"}
                </div>
                <div className="text-right text-sm font-medium tabular-nums text-muted-foreground">
                  {quantity > 0 ? fmtEuro(unit) : "—"}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="border-2 rounded-md overflow-hidden calc-table">
          <div className="grid grid-cols-[110px_1fr_1fr] gap-2 px-3 py-2 border-b-2 bg-muted text-primary text-[11px] uppercase font-bold tracking-wider">
            <div>Quantité</div>
            <div className="text-right">Montant global (€)</div>
            <div className="text-right">Coût unitaire</div>
          </div>
          {quantites.map((q, i) => {
            const Q = Number(q.qty) || 0;
            const montant = arr[i] || 0;
            const unit = Q > 0 ? montant / Q : 0;
            return (
              <div
                key={i}
                className="calc-row grid grid-cols-[110px_1fr_1fr] gap-2 px-3 py-2 items-center border-b last:border-b-0"
              >
                <div className="text-sm tabular-nums">{Q ? Q.toLocaleString("fr-FR") : "—"}</div>
                <Input
                  type="number"
                  step="0.01"
                  value={montant || ""}
                  placeholder="0"
                  className="text-right tabular-nums"
                  onChange={(e) =>
                    updateMontant(i, e.target.value === "" ? 0 : Number(e.target.value))
                  }
                />
                <div className="text-right text-sm font-medium tabular-nums text-muted-foreground">
                  {isDepartAteliers ? "—" : Q > 0 ? fmtEuro(unit) : "—"}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {mode === "global" && (
        <p className="text-xs text-muted-foreground mt-2">
          {pricingMode === "global"
            ? "Le montant unique est divisé automatiquement par chaque quantité."
            : "Chaque montant de scénario est divisé par sa quantité."}{" "}
          Le coût unitaire obtenu est ajouté au prix de vente.
        </p>
      )}
    </div>
  );
}

/**
 * Outillage block: one global amount or one amount per quantity scenario.
 * Displays computed unit cost read-only. Optional margin (%) override.
 */
export function OutillageBlock({
  quantites,
  value,
  onChange,
  defaultMargePct,
  useDefaultMarginWhenEmpty = false,
  margeGuard,
}: {
  quantites: Quantite[];
  value: Outillage;
  onChange: (v: Outillage) => void;
  defaultMargePct?: number;
  useDefaultMarginWhenEmpty?: boolean;
  margeGuard?: MargeGuard;
}) {
  const montantGlobal = Number(value?.montantGlobal) || 0;
  const pricingMode = value?.pricingMode ?? "global";
  const amounts = Array.from(
    { length: quantites.length },
    (_, index) => Number(value?.montantsParQuantite?.[index]) || 0,
  );

  function updateDetailedAmount(index: number, amount: number) {
    const next = [...amounts];
    next[index] = amount;
    onChange({ ...value, pricingMode: "per_quantity", montantsParQuantite: next });
  }

  function fmtEuro(n: number) {
    if (!Number.isFinite(n)) return "—";
    return n.toLocaleString("fr-FR", {
      style: "currency",
      currency: "EUR",
      maximumFractionDigits: 2,
    });
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-2 gap-2">
        <div>
          <Label className="text-sm font-semibold">Outillage</Label>
          <p className="text-xs text-muted-foreground">
            {margeGuard
              ? `Frais fixe partagé Contra/Yeti — marge standard ${margeGuard.standardPct} %.`
              : useDefaultMarginWhenEmpty
                ? "Marge vide : priorité marge quantité, puis marge par défaut."
                : "Marge optionnelle — laissée vide, l'outillage est refacturé sans marge."}
          </p>
        </div>

        <div className="flex flex-wrap items-start justify-end gap-3">
          <div className="w-52 space-y-1">
            <Select
              value={pricingMode}
              onValueChange={(next) =>
                onChange({
                  ...value,
                  pricingMode: next as "global" | "per_quantity",
                  montantsParQuantite: amounts,
                })
              }
            >
              <SelectTrigger className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="global">Montant global</SelectItem>
                <SelectItem value="per_quantity">Détaillé par quantité</SelectItem>
              </SelectContent>
            </Select>
            {pricingMode === "global" && (
              <Input
                type="number"
                step="0.01"
                placeholder="Montant global (€)"
                value={montantGlobal || ""}
                onChange={(e) =>
                  onChange({
                    ...value,
                    pricingMode: "global",
                    montantGlobal: e.target.value === "" ? 0 : Number(e.target.value),
                    montantsParQuantite: amounts,
                  })
                }
                className="text-right tabular-nums"
              />
            )}
          </div>
          <div className="w-48">
            {margeGuard ? (
              <>
                <GuardedMargeInput
                  margePct={value?.margeParQuantite?.[0] ?? value?.margePct}
                  margeConfirmed={
                    value?.margeParQuantite?.[0] != null
                      ? value?.margeParQuantiteConfirmed?.[0]
                      : value?.margeConfirmed
                  }
                  guard={margeGuard}
                  placeholder="Marge %"
                  className="text-right tabular-nums"
                  onCommit={(m, c) =>
                    onChange({
                      ...value,
                      montantGlobal,
                      montantsParQuantite: amounts,
                      margePct: m,
                      margeConfirmed: c,
                      margeParQuantite: undefined,
                      margeParQuantiteConfirmed: undefined,
                    })
                  }
                />
                <p className="text-[10px] text-muted-foreground mt-1 text-right">
                  {value?.margeConfirmed === true
                    ? `Marge confirmée ${Number(value.margePct)} %`
                    : `Marge standard ${margeGuard.standardPct} %`}
                </p>
              </>
            ) : (
              <>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="Marge % (facultatif)"
                  value={value?.margeParQuantite?.[0] ?? value?.margePct ?? ""}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      montantGlobal,
                      montantsParQuantite: amounts,
                      margePct: e.target.value === "" ? null : Number(e.target.value),
                      margeParQuantite: undefined,
                      margeParQuantiteConfirmed: undefined,
                    })
                  }
                  className="text-right tabular-nums"
                />
                <p className="text-[10px] text-muted-foreground mt-1 text-right">
                  {value?.margePct === null || value?.margePct === undefined
                    ? useDefaultMarginWhenEmpty
                      ? "Marge quantité / défaut"
                      : "Sans marge (au coût)"
                    : `Marge ${Number(value.margePct)} %`}
                  {defaultMargePct !== undefined ? ` · déf. ${defaultMargePct} %` : ""}
                </p>
              </>
            )}
          </div>
        </div>
      </div>

      {quantites.length === 0 ? (
        <div className="border-2 rounded-md px-3 py-4 text-xs text-muted-foreground text-center bg-muted/30">
          Ajoutez au moins une quantité pour calculer le coût unitaire de l'outillage.
        </div>
      ) : pricingMode === "per_quantity" ? (
        <div className="border-2 rounded-md overflow-hidden calc-table">
          <div className="grid grid-cols-[110px_1fr_1fr] gap-2 px-3 py-2 border-b-2 bg-muted text-primary text-[11px] uppercase font-bold tracking-wider">
            <div>Quantité</div>
            <div className="text-right">Montant outillage (€)</div>
            <div className="text-right">Coût unitaire</div>
          </div>
          {quantites.map((q, index) => {
            const quantity = Number(q.qty) || 0;
            const amount = amounts[index] || 0;
            const unit = quantity > 0 ? amount / quantity : 0;
            return (
              <div
                key={index}
                className="calc-row grid grid-cols-[110px_1fr_1fr] gap-2 px-3 py-2 items-center border-b last:border-b-0"
              >
                <div className="text-sm tabular-nums">
                  {quantity ? quantity.toLocaleString("fr-FR") : "—"}
                </div>
                <Input
                  type="number"
                  step="0.01"
                  value={amount || ""}
                  placeholder="0"
                  className="text-right tabular-nums"
                  onChange={(e) =>
                    updateDetailedAmount(index, e.target.value === "" ? 0 : Number(e.target.value))
                  }
                />
                <div className="text-right text-sm font-medium tabular-nums text-muted-foreground">
                  {quantity > 0 ? fmtEuro(unit) : "—"}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="border-2 rounded-md overflow-hidden calc-table">
          <div className="grid grid-cols-[1fr_1fr] gap-2 px-3 py-2 border-b-2 bg-muted text-primary text-[11px] uppercase font-bold tracking-wider">
            <div>Scénario</div>
            <div className="text-right">Coût unitaire</div>
          </div>
          {quantites.map((q, i) => {
            const Q = Number(q.qty) || 0;
            const unit = Q > 0 ? montantGlobal / Q : 0;
            return (
              <div
                key={i}
                className="calc-row grid grid-cols-[1fr_1fr] gap-2 px-3 py-2 items-center border-b last:border-b-0"
              >
                <div className="text-sm">
                  Col. {i + 1} · Qté {Q ? Q.toLocaleString("fr-FR") : "—"}
                </div>
                <div className="text-right text-sm font-medium tabular-nums text-muted-foreground">
                  {Q > 0 ? fmtEuro(unit) : "—"}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-xs text-muted-foreground mt-2">
        {pricingMode === "global"
          ? "Le montant unique est divisé automatiquement par chaque quantité."
          : "Chaque montant d’outillage est divisé par la quantité correspondante."}{" "}
        Le coût obtenu est intégré au prix unitaire.
      </p>
    </div>
  );
}
