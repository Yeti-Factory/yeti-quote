import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRightLeft, Check } from "lucide-react";
import { backend } from "@/integrations/native/client";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Client = {
  id: string;
  entreprise: string;
  contact: string | null;
  email: string | null;
  telephone: string | null;
  adresse: string | null;
};

type Dossier = {
  id: string;
  client_id: string;
  reference: string;
  objet: string;
  updated_at: string;
  clients: { entreprise: string } | null;
};

type MovedDossier = Dossier & {
  clients: Client;
  contact: string | null;
  email: string | null;
  statut: "brouillon";
  onedrive_note: null;
  workspace_drive_id: null;
  workspace_folder_id: null;
  workspace_folder_name: null;
  workspace_web_url: null;
};

export function MoveDossierDialog({
  dossier,
  hasUnsavedChanges,
  onMoved,
}: {
  dossier: Dossier;
  hasUnsavedChanges: boolean;
  onMoved: (moved: MovedDossier, sourceClientId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState(dossier);
  const [clientId, setClientId] = useState("");
  const [objet, setObjet] = useState("");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const {
    data: clients = [],
    isPending,
    isError,
  } = useQuery({
    queryKey: ["clients-select", "move-dossier"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await backend
        .from("clients")
        .select("id, entreprise, contact, email, telephone, adresse")
        .order("entreprise");
      if (error) throw new Error(error.message);
      return (data ?? []) as Client[];
    },
  });
  const targetClients = clients.filter((client) => client.id !== source.client_id);
  const selectedClient = targetClients.find((client) => client.id === clientId);
  const sourceChanged = source.updated_at !== dossier.updated_at;
  const sameNumber = reference.trim() !== "" && reference.trim() === source.reference;
  const canMove =
    !!selectedClient && !!objet.trim() && !sameNumber && !hasUnsavedChanges && !sourceChanged;

  function changeOpen(next: boolean) {
    if (busy) return;
    if (next) {
      setSource(dossier);
      setClientId("");
      setObjet(dossier.objet);
      setReference("");
      setError("");
    }
    setOpen(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !canMove) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/dossiers/${encodeURIComponent(source.id)}/transfer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId,
          sourceClientId: source.client_id,
          sourceReference: source.reference,
          updatedAt: source.updated_at,
          objet,
          reference,
        }),
      });
      const result = (await response.json().catch(() => null)) as {
        dossier?: MovedDossier;
        error?: string;
      } | null;
      if (!response.ok || !result?.dossier) {
        throw new Error(result?.error ?? "Déplacement du devis impossible.");
      }
      onMoved(result.dossier, source.client_id);
      setOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Déplacement du devis impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline">
          <ArrowRightLeft className="mr-1.5 size-4" aria-hidden="true" />
          Déplacer vers un autre client
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Déplacer le devis</DialogTitle>
          <DialogDescription>
            Le devis {source.reference} ({source.clients?.entreprise ?? "client actuel"}) sera
            rattaché à la fiche choisie et repassera en brouillon. Ses lignes et ses calculs seront
            conservés.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <div className="space-y-1.5">
            <Label htmlFor="move-dossier-client">Nouveau client</Label>
            <Command className="rounded-md border" label="Nouveau client">
              <CommandInput
                id="move-dossier-client"
                placeholder="Rechercher une entreprise…"
                disabled={busy}
              />
              <CommandList className="max-h-36 overscroll-contain" label="Clients disponibles">
                <CommandEmpty>
                  {isPending
                    ? "Chargement…"
                    : isError
                      ? "Liste des clients indisponible."
                      : "Aucun autre client trouvé."}
                </CommandEmpty>
                {targetClients.map((client) => (
                  <CommandItem
                    key={client.id}
                    value={client.id}
                    keywords={[client.entreprise, client.contact ?? "", client.email ?? ""]}
                    disabled={busy}
                    onSelect={setClientId}
                  >
                    <span className="min-w-0 flex-1 truncate">{client.entreprise}</span>
                    {client.contact && (
                      <span className="truncate text-muted-foreground">{client.contact}</span>
                    )}
                    {client.id === clientId && <Check aria-label="Client retenu" />}
                  </CommandItem>
                ))}
              </CommandList>
            </Command>
            {selectedClient && (
              <div className="rounded-md bg-muted/50 px-3 py-2 text-sm" aria-live="polite">
                <p className="font-medium">{selectedClient.entreprise}</p>
                <p className="break-words text-muted-foreground">
                  {[
                    selectedClient.contact,
                    selectedClient.email,
                    selectedClient.telephone,
                    selectedClient.adresse,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Aucune coordonnée renseignée dans la fiche client."}
                </p>
              </div>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="move-dossier-objet">Libellé du devis</Label>
              <Input
                id="move-dossier-objet"
                value={objet}
                onChange={(event) => setObjet(event.target.value)}
                required
                disabled={busy}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="move-dossier-reference">Nouveau numéro de dossier</Label>
              <Input
                id="move-dossier-reference"
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder="Attribution automatique"
                aria-invalid={sameNumber}
                disabled={busy}
              />
              {sameNumber && (
                <p className="text-xs text-destructive">Choisissez un numéro différent.</p>
              )}
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            Les fichiers existants restent dans le dossier OneDrive d’origine. Associez le dossier
            de travail du nouveau client après le transfert pour y enregistrer les prochains
            exports.
          </p>
          {(error || sourceChanged || hasUnsavedChanges) && (
            <p role="alert" className="text-sm text-destructive">
              {error ||
                (sourceChanged
                  ? "Le devis a changé. Fermez cette fenêtre et rouvrez-la pour réessayer."
                  : "Enregistrez les modifications en cours avant de déplacer le devis.")}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => changeOpen(false)}
              disabled={busy}
            >
              Annuler
            </Button>
            <Button type="submit" disabled={!canMove || busy}>
              {busy ? "Déplacement…" : "Déplacer le devis"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
