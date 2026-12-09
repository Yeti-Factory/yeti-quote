import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { pool } from "@/lib/db.server";
import { getIdentity } from "@/lib/session.server";

const transferInput = z.object({
  clientId: z.uuid(),
  sourceClientId: z.uuid(),
  sourceReference: z.string(),
  updatedAt: z.iso.datetime(),
  objet: z.string().trim().min(1),
  reference: z.string().trim(),
});

async function transfer(request: Request, id: string) {
  if (!(await getIdentity(request))) {
    return Response.json({ error: "Session expirée." }, { status: 401 });
  }
  const parsed = transferInput.safeParse(await request.json().catch(() => null));
  if (!z.uuid().safeParse(id).success || !parsed.success) {
    return Response.json({ error: "Vérifiez le client et le libellé du devis." }, { status: 400 });
  }
  const { clientId, sourceClientId, sourceReference, updatedAt, objet, reference } = parsed.data;
  if (clientId === sourceClientId) {
    return Response.json({ error: "Choisissez un autre client." }, { status: 400 });
  }
  if (reference && reference === sourceReference) {
    return Response.json({ error: "Choisissez un nouveau numéro de dossier." }, { status: 400 });
  }

  try {
    const result = await pool.query(
      `UPDATE dossiers d
       SET client_id = c.id,
           contact = c.contact,
           email = c.email,
           objet = $6,
           reference = COALESCE(NULLIF($7, ''), NULLIF(next_dossier_reference(), d.reference), next_dossier_reference()),
           statut = 'brouillon',
           onedrive_note = NULL,
           workspace_drive_id = NULL,
           workspace_folder_id = NULL,
           workspace_folder_name = NULL,
           workspace_web_url = NULL
       FROM clients c
       WHERE d.id = $1 AND c.id = $2 AND d.client_id = $3 AND d.client_id <> c.id
         AND date_trunc('milliseconds', d.updated_at) = $4::timestamptz
         AND d.reference = $5
       RETURNING d.*, row_to_json(c) AS clients`,
      [id, clientId, sourceClientId, updatedAt, sourceReference, objet, reference],
    );
    if (!result.rows.length) {
      return Response.json(
        { error: "Le devis ou le client a changé. Actualisez la page avant de réessayer." },
        { status: 409 },
      );
    }
    return Response.json({ dossier: result.rows[0] });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") {
      return Response.json(
        {
          error: reference
            ? "Ce numéro de dossier est déjà utilisé."
            : "Le numéro automatique est déjà utilisé. Réessayez ou saisissez un autre numéro.",
        },
        { status: 409 },
      );
    }
    console.error("Déplacement du devis impossible", error);
    return Response.json({ error: "Déplacement du devis impossible." }, { status: 500 });
  }
}

export const Route = createFileRoute("/api/dossiers/$id/transfer")({
  server: { handlers: { POST: ({ request, params }) => transfer(request, params.id) } },
});
