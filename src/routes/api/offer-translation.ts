import { createFileRoute } from "@tanstack/react-router";
import {
  MAX_OFFER_TRANSLATION_BYTES,
  OfferTranslationError,
  offerTranslationRequest,
  translateOfferToEnglish,
} from "@/lib/offer-translation.server";
import { getIdentity } from "@/lib/session.server";

async function translate(request: Request) {
  if (!(await getIdentity(request))) {
    return Response.json({ error: "Session expirée." }, { status: 401 });
  }
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Format de demande non pris en charge." }, { status: 415 });
  }
  if (Number(request.headers.get("content-length")) > MAX_OFFER_TRANSLATION_BYTES) {
    return Response.json({ error: "Le texte de l’offre est trop volumineux." }, { status: 413 });
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_OFFER_TRANSLATION_BYTES) {
    return Response.json({ error: "Le texte de l’offre est trop volumineux." }, { status: 413 });
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Demande de traduction invalide." }, { status: 400 });
  }
  const input = offerTranslationRequest.safeParse(json);
  if (!input.success) {
    return Response.json(
      { error: "Demande de traduction invalide ou trop longue." },
      { status: 400 },
    );
  }

  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(45_000)]);
    const translations = await translateOfferToEnglish(input.data.texts, signal);
    return Response.json({ translations }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json(
      { error: error instanceof OfferTranslationError ? error.message : "La traduction a échoué." },
      { status: 502 },
    );
  }
}

export const Route = createFileRoute("/api/offer-translation")({
  server: { handlers: { POST: ({ request }) => translate(request) } },
});
