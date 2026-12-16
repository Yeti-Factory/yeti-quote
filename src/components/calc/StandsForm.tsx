import { Input } from "@/components/ui/input";
import { DuplicateLineButton } from "@/components/calc/DuplicateLineButton";
import { OfferGroupCodeInput } from "@/components/calc/OfferGroupFields";
import {
  resetIndividualMargins,
  resizeMarginColumns,
  syncQuantityMargins,
} from "@/lib/calculs/marginSync";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Plus,
  Trash2,
  Layers,
  LayoutGrid,
  Sigma,
  Settings2,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { QuantitesRow } from "@/components/calc/Common";
import { SectionHeader } from "@/components/calc/SectionHeader";
import { fmtEUR, fmtPct } from "@/lib/format";
import type { StandsInput, StandsParams, StandsSectionLine } from "@/lib/calculs/stands";
import type { Quantite } from "@/lib/calculs/types";
import {
  calculerStands,
  isGenericStandSectionLabel,
  isStandsOptionSection,
  isStandsTransportSection,
  resolveStandsSectionLabel,
  STANDS_SECTIONS_DEFAUT,
} from "@/lib/calculs/stands";

function createStandLine(quantityCount: number): StandsSectionLine {
  return {
    fournisseur: "",
    libelle: "",
    descriptif: "",
    commentaire: "",
    prixUnitaire: 0,
    margePct: null,
    ...(quantityCount
      ? { quantitesActives: Array.from({ length: quantityCount }, () => true) }
      : {}),
  };
}

export function StandsForm({
  value,
  onChange,
}: {
  value: StandsInput;
  onChange: (v: StandsInput) => void;
}) {
  function setParams(p: Partial<StandsParams>) {
    const reset =
      p.coef_marge_pct !== undefined && p.coef_marge_pct !== value.params.coef_marge_pct;
    onChange({
      ...value,
      params: { ...value.params, ...p },
      ...(reset
        ? {
            quantites: value.quantites.map((q) => ({ ...q, margePct: null })),
            sections: value.sections.map((section) => ({
              ...section,
              margePct: null,
              margeParQuantite: undefined,
              lignes: section.lignes.map(resetIndividualMargins),
            })),
          }
        : {}),
    });
  }

  function moveSection(from: number, to: number) {
    if (to < 0 || to >= value.sections.length) return;
    const next = [...value.sections];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange({ ...value, sections: next });
  }

  function handleQuantitesChange(nextQuantites: Quantite[]) {
    const oldQuantites = value.quantites;
    let removedIndex = -1;
    if (nextQuantites.length < oldQuantites.length) {
      removedIndex = oldQuantites.length - 1;
      for (let index = 0; index < nextQuantites.length; index += 1) {
        if (oldQuantites[index] !== nextQuantites[index]) {
          removedIndex = index;
          break;
        }
      }
    }
    const sections = value.sections.map((section) => ({
      ...syncQuantityMargins(
        oldQuantites,
        nextQuantites,
        [resizeMarginColumns(oldQuantites, nextQuantites, section)],
        value.params.coef_marge_pct,
      )[0],
      lignes: syncQuantityMargins(
        oldQuantites,
        nextQuantites,
        section.lignes.map((line) => {
          const wasExplicit = Array.isArray(line.quantitesActives);
          const active = wasExplicit
            ? line.quantitesActives!.slice(0, oldQuantites.length).map((item) => item === true)
            : Array.from({ length: oldQuantites.length }, () => true);
          if (nextQuantites.length > oldQuantites.length) {
            while (active.length < nextQuantites.length) active.push(wasExplicit ? false : true);
          } else if (removedIndex >= 0) {
            active.splice(removedIndex, 1);
          }
          active.length = nextQuantites.length;
          const margins = [...(line.margeParQuantite ?? [])];
          if (removedIndex >= 0) margins.splice(removedIndex, 1);
          return { ...line, quantitesActives: active, margeParQuantite: margins };
        }),
        value.params.coef_marge_pct,
      ),
    }));
    onChange({ ...value, quantites: nextQuantites, sections });
  }

  const out = calculerStands(value);
  const primaryScenario = out.scenarios.find((s) => s.quantite > 0);

  return (
    <div className="space-y-4">
      <Card className="p-4 calc-section emphasis">
        <SectionHeader
          title="Quantités disponibles"
          subtitle="à rattacher ensuite à chaque article"
          tone="orange"
          icon={<Layers className="w-3.5 h-3.5" />}
        />
        <QuantitesRow
          quantites={value.quantites}
          onChange={handleQuantitesChange}
          defaultMargePct={value.params.coef_marge_pct}
          scenarios={out.scenarios}
        />
      </Card>

      {value.sections.map((sec, si) => {
        const groupe = out.extra.groupes[si];
        const groupTitle = resolveStandsSectionLabel(sec, si);
        const isTransportSection = isStandsTransportSection(sec, groupTitle);
        const inheritedGroupMargin = groupe?.margePct ?? value.params.coef_marge_pct;
        // An empty group shows a first editable row without changing the saved quote.
        const lines = sec.lignes.length ? sec.lignes : [createStandLine(value.quantites.length)];
        const setLines = (lignes: StandsSectionLine[]) =>
          onChange({
            ...value,
            sections: value.sections.map((section, index) =>
              index === si ? { ...section, lignes } : section,
            ),
          });
        const updateLine = (index: number, patch: Partial<StandsSectionLine>) =>
          setLines(lines.map((line, li) => (li === index ? { ...line, ...patch } : line)));
        const moveLine = (from: number, to: number) => {
          if (to < 0 || to >= sec.lignes.length) return;
          const next = [...sec.lignes];
          const [moved] = next.splice(from, 1);
          next.splice(to, 0, moved);
          setLines(next);
        };

        return (
          <Card key={si} className="p-4 calc-section">
            <SectionHeader
              title={groupTitle}
              subtitle={`Groupe ${si + 1}`}
              tone="dark"
              icon={<LayoutGrid className="w-3.5 h-3.5" />}
            />
            <div className="grid grid-cols-1 md:grid-cols-[1fr_140px_120px_140px_auto] gap-3 items-center mb-3">
              <Input
                value={isGenericStandSectionLabel(sec.libelle) ? groupTitle : sec.libelle}
                placeholder={STANDS_SECTIONS_DEFAUT[si] || `Groupe ${si + 1}`}
                className="font-bold border-2"
                onChange={(e) => {
                  const next = [...value.sections];
                  next[si] = { ...sec, libelle: e.target.value };
                  onChange({ ...value, sections: next });
                }}
              />
              <div>
                <div className="text-[10px] uppercase text-muted-foreground">Achat</div>
                <div className="font-medium tabular-nums">{fmtEUR(groupe?.achatTotal ?? 0)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-muted-foreground">Marge groupe %</div>
                <Input
                  type="number"
                  step="0.01"
                  className="h-8"
                  placeholder={`Héritée : ${Number(value.params.coef_marge_pct).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`}
                  value={sec.margeParQuantite?.[0] ?? sec.margePct ?? ""}
                  onChange={(e) => {
                    const next = [...value.sections];
                    next[si] = {
                      ...sec,
                      margePct: e.target.value === "" ? null : Number(e.target.value),
                      margeParQuantite: undefined,
                      lignes: sec.lignes.map(resetIndividualMargins),
                    };
                    onChange({ ...value, sections: next });
                  }}
                />
              </div>
              <div>
                <div className="text-[10px] uppercase text-muted-foreground">Prix vente</div>
                <div className="font-semibold tabular-nums">{fmtEUR(groupe?.pvTotal ?? 0)}</div>
              </div>
              <div className="flex gap-1 justify-end">
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  title="Monter la section"
                  aria-label="Monter la section"
                  disabled={si === 0}
                  onClick={() => moveSection(si, si - 1)}
                >
                  <ArrowUp className="w-4 h-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  title="Descendre la section"
                  aria-label="Descendre la section"
                  disabled={si === value.sections.length - 1}
                  onClick={() => moveSection(si, si + 1)}
                >
                  <ArrowDown className="w-4 h-4" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setLines([...sec.lignes, createStandLine(value.quantites.length)])}
                >
                  <Plus className="w-3.5 h-3.5 mr-1" /> Ligne
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive"
                  onClick={() =>
                    onChange({ ...value, sections: value.sections.filter((_, i) => i !== si) })
                  }
                >
                  Suppr.
                </Button>
              </div>
            </div>
            <div
              className={`mb-3 flex items-center gap-2 rounded-md border px-3 py-2 ${isStandsOptionSection(sec, groupTitle) ? "border-primary/50 bg-primary/5" : "bg-muted/30"}`}
            >
              <Checkbox
                checked={isStandsOptionSection(sec, groupTitle)}
                aria-label="Afficher ce groupe dans les options de l'offre"
                onCheckedChange={(checked) => {
                  const next = [...value.sections];
                  next[si] = { ...sec, isOption: checked === true };
                  onChange({ ...value, sections: next });
                }}
              />
              <div>
                <div className="text-xs font-semibold">Option dans l’offre</div>
                <div className="text-[11px] text-muted-foreground">
                  Ce groupe apparaîtra séparément après l’offre principale.
                </div>
              </div>
            </div>
            {isTransportSection && (
              <div
                className={`mb-3 flex items-center gap-2 rounded-md border px-3 py-2 ${sec.transportGlobal === true ? "border-primary/50 bg-primary/5" : "bg-muted/30"}`}
              >
                <Checkbox
                  checked={sec.transportGlobal === true}
                  aria-label="Afficher un transport global"
                  onCheckedChange={(checked) => {
                    const next = [...value.sections];
                    next[si] = { ...sec, transportGlobal: checked === true };
                    onChange({ ...value, sections: next });
                  }}
                />
                <div>
                  <div className="text-xs font-semibold">Transport global</div>
                  <div className="text-[11px] text-muted-foreground">
                    Additionne toutes les lignes de ce groupe et affiche une seule ligne « Transport
                    » dans l’offre et dans Sage.
                  </div>
                </div>
              </div>
            )}
            <div className="ml-3 rounded-md border-2 overflow-x-auto calc-table sm:ml-5">
              <div className="grid min-w-[1020px] grid-cols-[1fr_160px_140px_130px_140px_128px] gap-2 px-2 py-1.5 border-b-2 bg-muted/40 text-xs uppercase font-bold text-primary">
                <div>Libellé</div>
                <div>Fournisseur</div>
                <div className="text-right">Prix achat</div>
                <div className="text-right">Marge ligne %</div>
                <div className="text-right">Prix vente HT</div>
                <div />
              </div>
              <div className="divide-y">
                {lines.map((l, li) => (
                  <div
                    key={li}
                    className="calc-row grid min-w-[1020px] grid-cols-[1fr_160px_140px_130px_140px_128px] gap-2 px-2 py-1.5 items-center border-b-2 last:border-b-0"
                  >
                    <Input
                      value={l.libelle}
                      placeholder="Libellé"
                      className="font-bold border-2"
                      onChange={(e) => updateLine(li, { libelle: e.target.value })}
                    />
                    <Input
                      value={l.fournisseur ?? ""}
                      placeholder="Fournisseur"
                      maxLength={20}
                      onChange={(e) => updateLine(li, { fournisseur: e.target.value })}
                    />
                    <Input
                      type="number"
                      step="0.01"
                      value={l.prixUnitaire || ""}
                      placeholder="Prix achat"
                      onChange={(e) =>
                        updateLine(li, { prixUnitaire: Number(e.target.value) || 0 })
                      }
                    />
                    <Input
                      type="number"
                      step="0.01"
                      value={l.margeParQuantite?.[0] ?? l.margePct ?? ""}
                      placeholder={`Héritée : ${Number(inheritedGroupMargin).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`}
                      className="text-right tabular-nums"
                      onChange={(e) =>
                        updateLine(li, {
                          margePct: e.target.value === "" ? null : Number(e.target.value),
                          margeParQuantite: undefined,
                        })
                      }
                    />
                    <div className="h-9 rounded-md border bg-primary/5 px-3 py-2 text-right font-semibold tabular-nums text-primary">
                      {fmtEUR(groupe?.lignes?.[li]?.pvTotal ?? 0)}
                    </div>
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        title="Monter l’article"
                        aria-label={`Monter l’article ${li + 1} du groupe ${groupTitle}`}
                        disabled={li === 0}
                        onClick={() => moveLine(li, li - 1)}
                      >
                        <ArrowUp className="w-4 h-4" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        title="Descendre l’article"
                        aria-label={`Descendre l’article ${li + 1} du groupe ${groupTitle}`}
                        disabled={li >= sec.lignes.length - 1}
                        onClick={() => moveLine(li, li + 1)}
                      >
                        <ArrowDown className="w-4 h-4" />
                      </Button>
                      <DuplicateLineButton
                        lines={sec.lignes}
                        index={li}
                        onChange={setLines}
                        groupTitle={groupTitle}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Supprimer la ligne ${li + 1} du groupe ${groupTitle}`}
                        disabled={!sec.lignes.length}
                        onClick={() => setLines(sec.lignes.filter((_, i) => i !== li))}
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
                      {value.quantites.map((quantity, quantityIndex) => {
                        const active =
                          !Array.isArray(l.quantitesActives) ||
                          l.quantitesActives[quantityIndex] === true;
                        return (
                          <label
                            key={quantityIndex}
                            className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-semibold ${active ? "border-primary bg-background text-primary" : "bg-muted/50 text-muted-foreground"}`}
                          >
                            <Checkbox
                              checked={active}
                              aria-label={`Proposer la quantité ${quantity.qty} pour cet article`}
                              onCheckedChange={(checked) => {
                                const quantitesActives = Array.isArray(l.quantitesActives)
                                  ? l.quantitesActives
                                      .slice(0, value.quantites.length)
                                      .map((item) => item === true)
                                  : Array.from({ length: value.quantites.length }, () => true);
                                quantitesActives[quantityIndex] = checked === true;
                                updateLine(li, { quantitesActives });
                              }}
                            />
                            Qté {(Number(quantity.qty) || 0).toLocaleString("fr-FR")}
                          </label>
                        );
                      })}
                      <div className="ml-auto">
                        <OfferGroupCodeInput
                          value={l.offerGroupCode}
                          onChange={(offerGroupCode) => updateLine(li, { offerGroupCode })}
                        />
                      </div>
                    </div>
                    <Textarea
                      autoResize
                      value={l.descriptif ?? ""}
                      placeholder="Descriptif client : visible dans l'offre mail si rempli..."
                      className="min-h-14 text-sm"
                      style={{ gridColumn: "1 / -1" }}
                      onChange={(e) => updateLine(li, { descriptif: e.target.value })}
                    />
                    <Textarea
                      autoResize
                      value={l.commentaire ?? ""}
                      placeholder="Commentaire interne : note de calcul, hypothèse, rappel..."
                      className="min-h-16 text-sm"
                      style={{ gridColumn: "1 / -1" }}
                      onChange={(e) => updateLine(li, { commentaire: e.target.value })}
                    />
                  </div>
                ))}
              </div>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Les quantités sont choisies article par article. Une marge de ligne vide hérite de la
              marge du groupe ; une marge de groupe vide hérite de la marge générique du dossier.
            </p>
          </Card>
        );
      })}

      <Button
        variant="outline"
        onClick={() =>
          onChange({
            ...value,
            sections: [
              ...value.sections,
              { libelle: "Nouvelle section", lignes: [], margePct: null },
            ],
          })
        }
      >
        <Plus className="w-4 h-4 mr-1.5" /> Ajouter une section
      </Button>

      <Card className="p-4 calc-section emphasis">
        <SectionHeader
          title="Totaux stand"
          tone="orange"
          icon={<Sigma className="w-3.5 h-3.5" />}
        />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase text-muted-foreground border-b-2">
              <tr>
                <th className="text-left px-3 py-2">Groupe</th>
                <th className="text-right px-3 py-2">Achat</th>
                <th className="text-right px-3 py-2">Coef. marge</th>
                <th className="text-right px-3 py-2">Prix vente</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {out.extra.groupes.map((g, i) => (
                <tr key={i} className="hover:bg-accent/40">
                  <td className="px-3 py-2">{g.libelle}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtEUR(g.achatTotal)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtPct(g.margePct / 100)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-medium">
                    {fmtEUR(g.pvTotal)}
                  </td>
                </tr>
              ))}
              <tr className="bg-primary/5 font-semibold border-t-2 border-primary/40">
                <td className="px-3 py-2.5">Sous-total groupes</td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {fmtEUR(out.extra.totalAchatGroupes)}
                </td>
                <td />
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {fmtEUR(out.extra.totalPvGroupes)}
                </td>
              </tr>
              {primaryScenario && (
                <tr className="bg-primary/10 font-bold border-t-2 border-primary/40">
                  <td className="px-3 py-2.5">Total HT</td>
                  <td />
                  <td />
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {fmtEUR(primaryScenario.totalCA)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-4 calc-section">
        <SectionHeader
          title="Paramètres"
          tone="muted"
          icon={<Settings2 className="w-3.5 h-3.5" />}
        />
        <div className="grid grid-cols-2 gap-4">
          <div>
            <Label>Coefficient de marge par défaut (%)</Label>
            <Input
              type="number"
              step="0.01"
              value={value.params.coef_marge_pct}
              onChange={(e) => setParams({ coef_marge_pct: Number(e.target.value) })}
            />
          </div>
          <div>
            <Label>Marge créa supplémentaire (%)</Label>
            <Input
              type="number"
              step="0.01"
              value={value.params.marge_crea_pct}
              onChange={(e) => setParams({ marge_crea_pct: Number(e.target.value) })}
            />
          </div>
          <div>
            <Label>Frais fixes (%)</Label>
            <Input
              type="number"
              step="0.01"
              value={value.params.frais_fixes_pct}
              onChange={(e) => setParams({ frais_fixes_pct: Number(e.target.value) })}
            />
          </div>
          <div>
            <Label>Comm. rapporteur (% du PV)</Label>
            <Input
              type="number"
              step="0.01"
              value={value.params.commission_rapporteur_pct}
              onChange={(e) => setParams({ commission_rapporteur_pct: Number(e.target.value) })}
            />
          </div>
        </div>
      </Card>
    </div>
  );
}
