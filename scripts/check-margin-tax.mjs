import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  optimizeDeps: { noDiscovery: true, entries: [] },
  plugins: [
    {
      name: "offer-test-helpers",
      enforce: "pre",
      transform(code, id) {
        if (id.replaceAll("\\", "/").endsWith("/calc/OfferEmailDialog.tsx")) {
          return (
            code +
            "\nexport { buildScenarioSummary, buildPlainTextMultiQuantityEmail, buildHtmlMultiQuantityEmail, buildPrototypePlainText };"
          );
        }
      },
    },
  ],
});

try {
  const { syncQuantityMargins, resizeMarginColumns, resetIndividualMargins } =
    await server.ssrLoadModule("/src/lib/calculs/marginSync.ts");
  const { calculerStandard, STANDARD_DEFAULTS } = await server.ssrLoadModule(
    "/src/lib/calculs/standard.ts",
  );
  const { calculerContra, CONTRA_DEFAULTS, resolveContraLineMargePct } = await server.ssrLoadModule(
    "/src/lib/calculs/contra.ts",
  );
  const { calculerStands, STANDS_DEFAULTS } = await server.ssrLoadModule(
    "/src/lib/calculs/stands.ts",
  );
  const { getQuoteTax } = await server.ssrLoadModule("/src/lib/quote-tax.ts");
  const { offerCopy } = await server.ssrLoadModule("/src/lib/offer-language.ts");
  const { makeSageQuoteCsv, prepareSageQuoteRows } =
    await server.ssrLoadModule("/src/lib/sage-export.ts");
  const offer = await server.ssrLoadModule("/src/components/calc/OfferEmailDialog.tsx");

  const oldQ = [
    { qty: 2, margePct: 25, margeConfirmed: false },
    { qty: 10, margePct: 30, margeConfirmed: true },
  ];
  const newQ = [{ ...oldQ[0], margePct: 40, margeConfirmed: true }, oldQ[1]];
  const original = [
    {
      libelle: "Article",
      prixParQuantite: [100, 100],
      prixUnitaire: 100,
      margePct: 60,
      margeConfirmed: true,
      margeParQuantite: [70, 50],
      margeParQuantiteConfirmed: [true, true],
      descriptif: "Description",
    },
  ];
  const changed = syncQuantityMargins(oldQ, newQ, original, 25);
  assert.deepEqual(changed[0].margeParQuantite, [40, 50]);
  assert.equal(original[0].margePct, 60, "must not mutate saved data");
  assert.equal(
    syncQuantityMargins(oldQ, [{ ...oldQ[0], qty: 3 }, oldQ[1]], original, 25),
    original,
    "quantity edits must not reset margins",
  );
  assert.deepEqual(resizeMarginColumns(oldQ, [oldQ[1]], changed[0]).margeParQuantite, [50]);
  const standard = {
    quantites: newQ,
    achatsPrincipaux: changed,
    params: {
      ...STANDARD_DEFAULTS,
      frais_fixes_pct: 0,
      commission_sourcing: false,
      commission_rapporteur_pct: 0,
    },
  };
  assert.equal(calculerStandard(standard).scenarios[0].prixVenteNetUnit, 140);
  assert.equal(calculerStandard(standard).scenarios[1].prixVenteNetUnit, 150);
  const individual = { ...resetIndividualMargins(changed[0]), margePct: 15, margeConfirmed: true };
  assert.ok(
    Math.abs(
      calculerStandard({ ...standard, achatsPrincipaux: [individual] }).scenarios[0]
        .prixVenteNetUnit - 115,
    ) < 1e-8,
  );
  const standardShared = {
    ...standard,
    transportPackaging: {
      montantGlobal: 100,
      pricingMode: "global",
      montantsGlobaux: [],
      ...changed[0],
    },
    outillage: { montantGlobal: 100, ...changed[0] },
  };
  assert.equal(calculerStandard(standardShared).scenarios[0].transportPackagingMargePct, 40);
  assert.equal(calculerStandard(standardShared).scenarios[0].outillageMargePct, 40);

  const contra = {
    quantites: newQ,
    achatsContra: changed,
    forfaitsContra: [{ ...changed[0], montantGlobal: 200 }],
    params: { ...CONTRA_DEFAULTS, frais_fixes_pct: 0 },
  };
  assert.equal(resolveContraLineMargePct(changed[0], 0, 40, true), 40);
  assert.equal(resolveContraLineMargePct(individual, 0, 40, true), 15);
  const restored = syncQuantityMargins(newQ, oldQ, changed, 25);
  assert.equal(
    resolveContraLineMargePct(restored[0], 0, 25, false),
    25,
    "return to standard must clear previous confirmed override",
  );
  assert.ok(calculerContra(contra).scenarios[0].prixVenteNetUnit > 0);

  const stands = {
    quantites: newQ,
    params: { ...STANDS_DEFAULTS, frais_fixes_pct: 0, commission_rapporteur_pct: 0 },
    sections: [{ libelle: "Sol", margePct: 80, lignes: changed }],
  };
  assert.equal(calculerStands(stands).extra.groupesParQuantite[0][0].lignes[0].margePct, 40);
  assert.equal(calculerStands(stands).extra.groupesParQuantite[1][0].lignes[0].margePct, 50);
  assert.equal(
    calculerStands({ ...stands, sections: [{ ...stands.sections[0], lignes: [individual] }] }).extra
      .groupes[0].lignes[0].margePct,
    15,
  );
  assert.equal(
    calculerStands({
      ...stands,
      sections: [{ libelle: "Sol", lignes: [{ libelle: "Article", prixUnitaire: 100 }] }],
    }).extra.groupes[0].margePct,
    40,
    "stands must use the quantity margin",
  );

  const models = [
    ["standard", standard, calculerStandard],
    ["contra", contra, calculerContra],
    ["stands", stands, calculerStands],
  ];
  for (const [type, source, calculate] of models) {
    for (const vatExempt of [false, true]) {
      const payload = { ...source, vatExempt };
      const output = calculate(payload);
      const tax = getQuoteTax(payload);
      assert.equal(tax.sageCode, vatExempt ? "0" : "5");
      for (const lineMode of ["detailed", "main_and_options", "single_total"]) {
        const params = {
          dossier: { type, clients: { code_sage: "147" } },
          meta: { reference: "TEST", objet: "Référence" },
          payload,
          output,
          scenarioIndex: 0,
          options: { lineMode },
        };
        const csv = makeSageQuoteCsv(params).trimEnd().split("\r\n");
        const articles = csv
          .slice(2)
          .map((line) => line.split("\t"))
          .filter((fields) => fields[0] === "L" && fields[14] !== "T");
        assert.ok(articles.length > 0);
        for (const article of articles) {
          assert.equal(article[11], vatExempt ? "0.00" : "20.00");
          assert.equal(article[16], tax.sageCode);
        }
        // Do not trim records individually: empty trailing columns are significant.
        assert.ok(csv.slice(0, -1).every((line) => line.split("\t").length === 17));
        const selected = prepareSageQuoteRows({
          ...params,
          options: {
            selectedRows: prepareSageQuoteRows({
              ...params,
              payload: { ...source, vatExempt: false },
            }),
            lineMode,
          },
        });
        assert.ok(
          selected.every((row) => row.tauxTVA === tax.rate),
          "selected rows must not carry a stale VAT rate",
        );
      }
      for (const language of ["fr", "en"]) {
        const copy = offerCopy(language, undefined, vatExempt);
        const summaries = output.scenarios.map((scenario, index) =>
          offer.buildScenarioSummary(
            copy,
            type,
            payload,
            output,
            { scenario, index },
            "Test",
            true,
          ),
        );
        for (const summary of summaries) {
          assert.equal(
            summary.vat,
            Math.round((summary.totalHT * tax.multiplier + Number.EPSILON) * 100) / 100,
          );
          if (vatExempt) assert.equal(summary.totalTTC, summary.totalHT);
        }
        const view = {
          copy,
          summaries,
          clientName: "Client test",
          contactName: "",
          reference: "TEST",
          objet: "Test",
          image: null,
          prototype: null,
          carbon: null,
          commonInfo: null,
          transportCondition: "",
          outillageIncluded: false,
          showGlobalTotals: true,
          showLineSubtotals: true,
          toolingPresentation: "distributed",
          globalTransportPresentation: false,
        };
        const plain = offer.buildPlainTextMultiQuantityEmail(view);
        const html = offer.buildHtmlMultiQuantityEmail(view);
        assert.ok(plain.includes(copy.vat) && html.includes(copy.vat));
        if (vatExempt) {
          assert.doesNotMatch(plain + html, /TVA 20|VAT 20/);
          const prototype = offer.buildPrototypePlainText(copy, {
            priceHT: 100,
            description: "Prototype",
            comment: "",
          });
          assert.doesNotMatch(prototype, /120/);
        }
      }
    }
  }
  assert.equal(getQuoteTax({}).rate, 20, "legacy quotes must retain VAT 20%");
  console.log(
    "Margin propagation, individual overrides and FR/EN/Sage tax checks passed for all three models.",
  );
} finally {
  await server.close();
}
