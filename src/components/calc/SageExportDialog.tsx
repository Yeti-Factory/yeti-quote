import { getQuoteTax } from "@/lib/quote-tax";
import { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { backend } from "@/integrations/native/client";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { fmtEUR } from "@/lib/format";
import {
  applySageCommercialRounding,
  buildSageQuoteRowGroups,
  getDefaultSageArticleCode,
  getDefaultSageDepotCode,
  getSageClientCode,
  prepareSageQuoteRows,
  saveSageQuoteCsv,
  type SageLineMode,
} from "@/lib/sage-export";

type SageExportDialogProps = {
  dossier: any;
  meta: {
    reference: string;
    objet: string;
  };
  payload: any;
  output: any;
};

export function SageExportDialog({ dossier, meta, payload, output }: SageExportDialogProps) {
  const [open, setOpen] = useState(false);
  const rowGroups = useMemo(
    () => buildSageQuoteRowGroups({ dossier, meta, payload, output }),
    [dossier, meta, output, payload],
  );
  const [selectedVariantByGroup, setSelectedVariantByGroup] = useState<
    Record<string, number | null>
  >({});
  const [sageClientCode, setSageClientCode] = useState(() => getSageClientCode(dossier));
  const [defaultArticleCode, setDefaultArticleCode] = useState(() =>
    getDefaultSageArticleCode(dossier),
  );
  const [depotCode, setDepotCode] = useState(() => getDefaultSageDepotCode());
  const [lineMode, setLineMode] = useState<SageLineMode>("detailed");
  const [includeDescriptions, setIncludeDescriptions] = useState(true);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const embeddedClientCode = getSageClientCode(dossier);
    setSageClientCode(embeddedClientCode);
    const clientId = String(dossier?.client_id ?? dossier?.clients?.id ?? "").trim();
    if (!clientId) return () => void (active = false);

    void (async () => {
      const { data, error } = await backend
        .from("clients")
        .select("code_sage")
        .eq("id", clientId)
        .single();
      if (!active || error) return;
      setSageClientCode(String(data?.code_sage ?? "").trim());
    })();

    return () => {
      active = false;
    };
  }, [dossier, open]);

  useEffect(() => {
    setSelectedVariantByGroup((current) => {
      const next: Record<string, number | null> = {};
      rowGroups.forEach((group) => {
        const previous = current[group.key];
        const hasPrevious = Object.prototype.hasOwnProperty.call(current, group.key);
        const previousStillExists = group.variants.some(
          (variant) => variant.scenarioIndex === previous,
        );
        next[group.key] =
          hasPrevious && previous === null
            ? null
            : previousStillExists
              ? previous
              : group.option
                ? null
                : (group.variants[0]?.scenarioIndex ?? null);
      });
      return next;
    });
  }, [rowGroups]);

  const displayedGroups = useMemo(
    () =>
      rowGroups.map((group) => {
        const selectedScenarioIndex = selectedVariantByGroup[group.key];
        const variant =
          group.variants.find((item) => item.scenarioIndex === selectedScenarioIndex) ??
          group.variants[0];
        return {
          group,
          variant,
          selected: typeof selectedScenarioIndex === "number" && variant != null,
        };
      }),
    [rowGroups, selectedVariantByGroup],
  );
  const selectedRows = useMemo(
    () =>
      applySageCommercialRounding(
        displayedGroups.filter((item) => item.selected).map((item) => item.variant.row),
      ).map((row, index) => ({ ...row, numeroLigne: index + 1 })),
    [displayedGroups],
  );
  const exportedRows = useMemo(
    () =>
      prepareSageQuoteRows({
        dossier,
        meta,
        payload,
        output,
        scenarioIndex: 0,
        options: { selectedRows, lineMode, includeDescriptions },
      }),
    [dossier, includeDescriptions, lineMode, meta, output, payload, selectedRows],
  );
  const totalHT = selectedRows.reduce((sum, row) => sum + row.montantHT, 0);
  const optionCount = rowGroups.filter((group) => group.option).length;

  function toggleGroup(groupKey: string, checked: boolean) {
    setSelectedVariantByGroup((current) => {
      const group = rowGroups.find((item) => item.key === groupKey);
      return {
        ...current,
        [groupKey]: checked
          ? (current[groupKey] ?? group?.variants[0]?.scenarioIndex ?? null)
          : null,
      };
    });
  }

  async function exportCsv() {
    if (selectedRows.length === 0) {
      toast.error("Sélectionnez au moins une ligne à exporter.");
      return;
    }
    if (!sageClientCode.trim()) {
      toast.error("Renseignez le code client Sage.");
      return;
    }
    if (!defaultArticleCode.trim()) {
      toast.error("Renseignez le code article Sage.");
      return;
    }
    try {
      if (sageClientCode.trim() !== getSageClientCode(dossier)) {
        const { error } = await backend
          .from("clients")
          .update({ code_sage: sageClientCode.trim() })
          .eq("id", dossier.client_id);
        if (error) throw error;
      }
      await saveSageQuoteCsv({
        dossier,
        meta,
        payload,
        output,
        scenarioIndex: 0,
        options: {
          sageClientCode,
          defaultArticleCode,
          depotCode,
          includeDescriptions,
          selectedRows,
          lineMode,
        },
      });
      toast.success("Export Sage créé dans le dossier partagé");
    } catch (error: any) {
      toast.error(error?.message ?? "Export Sage impossible");
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <FileSpreadsheet className="w-4 h-4 mr-1.5" />
          Créer l’export Sage
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-5xl max-h-[90vh] p-0 flex flex-col overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-3">
          <DialogTitle>Exporter pour import Sage</DialogTitle>
          <DialogDescription>
            Fichier texte prêt pour « Import des pièces clients » dans Sage 50 / Ciel.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-4 space-y-4">
          <div className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm text-foreground/80">
            Ce fichier reprend le format configuré dans votre Sage : une ligne <strong>E</strong>,
            puis les lignes <strong>L</strong>, séparées par des tabulations. Le dépôt reste vide et
            Sage attribue automatiquement le prochain numéro de devis. Les descriptifs peuvent être
            ajoutés comme commentaires sous les lignes. Le titre des informations communes est
            repris dans la remarque du devis.
          </div>

          <div className="rounded-md border p-3 text-sm">
            {getQuoteTax(payload).exempt
              ? "Sans TVA / exonéré — code Sage 0"
              : "TVA 20 % — code Sage 5"}
            . Le taux correspondant est transmis à Sage ; le code est rappelé en colonne 17 pour
            contrôle.
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Code client Sage *</Label>
              <Input
                value={sageClientCode}
                onChange={(event) => setSageClientCode(event.target.value)}
                placeholder="Ex. 057"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Repris automatiquement depuis la fiche client lorsqu’il y est renseigné. Vous pouvez
                le corriger ici si nécessaire. Seul ce code est envoyé comme identité du client :
                l’adresse, le représentant et les conditions de règlement doivent provenir de la
                fiche client Sage.
              </p>
            </div>
            <div>
              <Label>Code article Sage pour toutes les lignes *</Label>
              <Input
                value={defaultArticleCode}
                onChange={(event) => setDefaultArticleCode(event.target.value)}
                placeholder="ARTDIVERS"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Chaque ligne utilisera votre article générique <strong>ARTDIVERS</strong>.
              </p>
            </div>
            <div>
              <Label>Code dépôt Sage</Label>
              <Input
                value={depotCode}
                onChange={(event) => setDepotCode(event.target.value)}
                placeholder="Laisser vide"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Votre Sage n'utilise pas de liste de dépôts : laissez ce champ vide.
              </p>
            </div>
          </div>

          <div className="rounded-md border border-primary/25 bg-primary/5 px-3 py-2 text-sm">
            <strong>Choisissez la quantité ligne par ligne.</strong> Chaque élément propose
            uniquement les quantités pour lesquelles un prix a été renseigné dans le devis.
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-md border p-3">
            <div>
              <Label>Présentation du devis dans Sage</Label>
              <Select
                value={lineMode}
                onValueChange={(value) => setLineMode(value as SageLineMode)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="detailed">Détail article par article</SelectItem>
                  <SelectItem value="main_and_options">
                    Une ligne offre principale + une ligne options
                  </SelectItem>
                  <SelectItem value="single_total">Une seule ligne — budget global</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end text-sm text-muted-foreground pb-1">
              Le fichier Sage contiendra {exportedRows.length} ligne
              {exportedRows.length > 1 ? "s chiffrées" : " chiffrée"}.
            </div>
            <div className="sm:col-span-2 flex items-start gap-2 border-t pt-3">
              <Checkbox
                id="sage-include-descriptions"
                checked={includeDescriptions}
                onCheckedChange={(checked) => setIncludeDescriptions(checked === true)}
              />
              <div>
                <Label htmlFor="sage-include-descriptions" className="cursor-pointer">
                  Ajouter les descriptifs sous forme de commentaires Sage
                </Label>
                <p className="text-xs text-muted-foreground">
                  {dossier?.type === "stands" && lineMode === "detailed"
                    ? "Les titres des groupes sont ajoutés automatiquement."
                    : "Décochez pour omettre les textes détaillés."}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-medium">Éléments retenus dans le devis final</div>
              <p className="text-xs text-muted-foreground">
                Les prestations sont sélectionnées. Les options doivent être cochées seulement si le
                client les a confirmées.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setSelectedVariantByGroup((current) =>
                    Object.fromEntries(
                      rowGroups.map((group) => [
                        group.key,
                        current[group.key] ?? group.variants[0]?.scenarioIndex ?? null,
                      ]),
                    ),
                  )
                }
              >
                Tout sélectionner
              </Button>
              {optionCount > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setSelectedVariantByGroup((current) =>
                      Object.fromEntries(
                        rowGroups.map((group) => [
                          group.key,
                          group.option
                            ? null
                            : (current[group.key] ?? group.variants[0]?.scenarioIndex ?? null),
                        ]),
                      ),
                    )
                  }
                >
                  Retirer les options
                </Button>
              )}
            </div>
          </div>

          <div className="rounded-md border overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className="bg-muted text-primary">
                  <th className="w-12 px-3 py-2 text-center">
                    <span className="sr-only">Sélection</span>
                  </th>
                  <th className="text-left px-3 py-2 font-bold uppercase text-[11px]">
                    Désignation
                  </th>
                  <th className="min-w-44 text-right px-3 py-2 font-bold uppercase text-[11px]">
                    Quantité retenue
                  </th>
                  <th className="text-right px-3 py-2 font-bold uppercase text-[11px]">PU HT</th>
                  <th className="text-right px-3 py-2 font-bold uppercase text-[11px]">
                    Montant HT
                  </th>
                </tr>
              </thead>
              <tbody>
                {displayedGroups.flatMap(({ group, variant, selected }, index) => {
                  const row = applySageCommercialRounding([variant.row])[0];
                  const section = row.standSection;
                  const previousSection = displayedGroups[index - 1]?.variant.row.standSection;
                  const titleRow = section?.title && section.index !== previousSection?.index && (
                    <tr key={`stand-section-${section.index}`} className="border-t bg-muted/50">
                      <th colSpan={5} className="px-3 py-2 text-left font-semibold">
                        {section.title}
                      </th>
                    </tr>
                  );
                  return [
                    titleRow,
                    <tr
                      key={group.key}
                      className={`${group.option ? "bg-amber-500/5 " : ""}border-t ${selected ? "" : "opacity-60"}`}
                    >
                      <td className="px-3 py-2 text-center">
                        <Checkbox
                          checked={selected}
                          onCheckedChange={(checked) => toggleGroup(group.key, checked === true)}
                          aria-label={`Retenir ${row.designation}`}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap items-center gap-2 font-medium">
                          <span>{row.designation}</span>
                          {group.option && <Badge variant="outline">Option</Badge>}
                        </div>
                        {row.description && (
                          <div className="text-xs text-muted-foreground mt-1">
                            {row.description}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {group.variants.length > 1 ? (
                          <Select
                            value={String(variant.scenarioIndex)}
                            onValueChange={(value) =>
                              setSelectedVariantByGroup((current) => ({
                                ...current,
                                [group.key]: Number(value),
                              }))
                            }
                          >
                            <SelectTrigger className="ml-auto w-40">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {group.variants.map((item) => (
                                <SelectItem
                                  key={item.scenarioIndex}
                                  value={String(item.scenarioIndex)}
                                >
                                  Qté {item.quantity.toLocaleString("fr-FR")}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <span className="tabular-nums">
                            Qté {row.quantite.toLocaleString("fr-FR")}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {fmtEUR(row.prixUnitaireHT)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium">
                        {fmtEUR(row.montantHT)}
                      </td>
                    </tr>,
                  ];
                })}
                {rowGroups.length === 0 && (
                  <tr>
                    <td className="px-3 py-6 text-center text-muted-foreground" colSpan={5}>
                      Aucune ligne à exporter.
                    </td>
                  </tr>
                )}
              </tbody>
              {rowGroups.length > 0 && (
                <tfoot>
                  <tr className="border-t bg-muted/50">
                    <td className="px-3 py-2 font-bold" colSpan={4}>
                      Total HT du devis final ({selectedRows.length} élément
                      {selectedRows.length > 1 ? "s" : ""})
                    </td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums">
                      {fmtEUR(totalHT)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>

        <div className="border-t bg-background px-6 py-4 flex flex-wrap justify-end gap-2">
          <Button onClick={exportCsv} disabled={selectedRows.length === 0}>
            Créer le fichier Sage 50
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
