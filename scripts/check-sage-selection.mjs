import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  optimizeDeps: { noDiscovery: true, entries: [] },
});

try {
  const {
    buildSageQuoteRowGroups,
    buildSageQuoteRows,
    createSageCsvBlob,
    makeSageQuoteCsv,
    prepareSageQuoteRows,
  } = await server.ssrLoadModule("/src/lib/sage-export.ts");
  const params = {
    dossier: {
      type: "standard",
      reference: "DOS-42",
      objet: "REF-CLIENT",
      clients: { entreprise: "Client test", code_sage: "C42" },
    },
    meta: { reference: "DOS-42", objet: "REF-CLIENT" },
    payload: {
      offerCommonInfo: { title: "Titre de l'offre", text: "Informations complémentaires" },
      params: { coef_marge_pct: 0 },
      quantites: [{ margePct: 0 }],
      achatsPrincipaux: [
        { libelle: "Structure", descriptif: "Structure aluminium", prixParQuantite: [100] },
        { libelle: "Éclairage", prixParQuantite: [50] },
        { libelle: "Option écran", prixParQuantite: [25], isOption: true },
      ],
    },
    output: { scenarios: [{ quantite: 2, totalCA: 350 }] },
    scenarioIndex: 0,
  };

  const rows = buildSageQuoteRows(params);
  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.map((row) => row.designation),
    ["Structure", "Éclairage", "Option écran"],
  );
  assert.equal(rows[2].option, "Oui");
  assert.equal(
    rows.reduce((sum, row) => sum + row.montantHT, 0),
    350,
  );

  const selectedMain = [rows[0].numeroLigne, rows[1].numeroLigne];
  const grouped = prepareSageQuoteRows({
    ...params,
    options: { selectedLineNumbers: selectedMain, lineMode: "main_and_options" },
  });
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].designation, "REF-CLIENT");
  assert.equal(grouped[0].montantHT, 300);

  const withOption = prepareSageQuoteRows({
    ...params,
    options: {
      selectedLineNumbers: rows.map((row) => row.numeroLigne),
      lineMode: "main_and_options",
    },
  });
  assert.equal(withOption.length, 2);
  assert.equal(withOption[1].designation, "Options retenues");
  assert.equal(
    withOption.reduce((sum, row) => sum + row.montantHT, 0),
    350,
  );

  const csv = makeSageQuoteCsv({
    ...params,
    options: { selectedLineNumbers: selectedMain, lineMode: "single_total" },
  });
  const dataLines = csv.split("\r\n").filter(Boolean);
  assert.ok(dataLines.every((line) => line.split("\t").length === 17));
  assert.equal(dataLines.filter((line) => line.startsWith("L\t")).length, 2);
  const headerFields = dataLines[1].split("\t");
  assert.equal(headerFields[13], "REF-CLIENT");
  assert.equal(headerFields[14], "");
  assert.equal(headerFields[15], "Titre de l'offre");
  const articleFields = dataLines[2].split("\t");
  const commentFields = dataLines[3].split("\t");
  assert.equal(articleFields[8], "REF-CLIENT");
  assert.equal(articleFields[14], "");
  assert.equal(articleFields[15], "");
  assert.equal(commentFields[6], "ARTDIVERS");
  assert.equal(commentFields[7], "");
  assert.match(commentFields[8], /Structure : Structure aluminium/);
  assert.equal(commentFields[9], "");
  assert.equal(commentFields[14], "T");
  assert.equal(commentFields[15], "");
  assert.match(dataLines[2], /\t1\.000\t300\.00\t20\.00\t\t/);

  const encodedBlob = createSageCsvBlob("Été – 10 €");
  assert.equal(encodedBlob.type, "text/plain");
  assert.deepEqual(
    Array.from(new Uint8Array(await encodedBlob.arrayBuffer())),
    [0xc9, 0x74, 0xe9, 0x20, 0x96, 0x20, 0x31, 0x30, 0x20, 0x80],
  );

  const mixedQuantityParams = {
    dossier: params.dossier,
    meta: params.meta,
    payload: {
      params: { coef_marge_pct: 0 },
      quantites: [{ margePct: 0 }, { margePct: 0 }, { margePct: 0 }],
      achatsPrincipaux: [
        {
          libelle: "Grand meuble",
          descriptif: "Famille grand meuble",
          prixParQuantite: [100, 90, 0],
        },
        {
          libelle: "Meuble colonne",
          descriptif: "Famille colonne",
          prixParQuantite: [0, 0, 80],
        },
      ],
    },
    output: {
      scenarios: [
        { quantite: 15, totalCA: 1500 },
        { quantite: 50, totalCA: 4500 },
        { quantite: 9, totalCA: 720 },
      ],
    },
  };
  const groups = buildSageQuoteRowGroups(mixedQuantityParams);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups.map((group) => ({
      designation: group.designation,
      quantities: group.variants.map((variant) => variant.quantity),
    })),
    [
      { designation: "Grand meuble", quantities: [15, 50] },
      { designation: "Meuble colonne", quantities: [9] },
    ],
  );

  const mixedRows = [groups[0].variants[0].row, groups[1].variants[0].row];
  const mixedPrepared = prepareSageQuoteRows({
    ...mixedQuantityParams,
    scenarioIndex: 0,
    options: { selectedRows: mixedRows, lineMode: "detailed" },
  });
  assert.deepEqual(
    mixedPrepared.map((row) => [row.designation, row.quantite, row.montantHT]),
    [
      ["Grand meuble", 15, 1500],
      ["Meuble colonne", 9, 720],
    ],
  );

  const { calculerStandard, STANDARD_DEFAULTS } = await server.ssrLoadModule(
    "/src/lib/calculs/standard.ts",
  );
  const { calculerContra, CONTRA_DEFAULTS } = await server.ssrLoadModule(
    "/src/lib/calculs/contra.ts",
  );
  const { calculerStands, STANDS_DEFAULTS } = await server.ssrLoadModule(
    "/src/lib/calculs/stands.ts",
  );
  const commissionCases = [
    {
      type: "standard",
      calculate: calculerStandard,
      payload: {
        quantites: [{ qty: 2 }],
        achatsPrincipaux: params.payload.achatsPrincipaux,
        params: { ...STANDARD_DEFAULTS, coef_marge_pct: 0, commission_sourcing: false },
      },
    },
    {
      type: "contra",
      calculate: calculerContra,
      payload: {
        quantites: [{ qty: 2 }],
        achatsContra: params.payload.achatsPrincipaux,
        forfaitsContra: [{ libelle: "Forfait montage", montantGlobal: 500 }],
        params: { ...CONTRA_DEFAULTS, commission_sourcing: false },
      },
    },
    {
      type: "stands",
      calculate: calculerStands,
      payload: {
        quantites: [{ qty: 2 }, { qty: 3 }],
        sections: [
          {
            libelle: "Structure",
            lignes: [
              { libelle: "Structure", prixUnitaire: 100 },
              { libelle: "Éclairage", prixUnitaire: 50, quantitesActives: [true, false] },
            ],
          },
          {
            libelle: "Options",
            lignes: [{ libelle: "Écran", prixUnitaire: 25 }],
          },
        ],
        params: { ...STANDS_DEFAULTS, coef_marge_pct: 0 },
      },
    },
  ];
  for (const { type, calculate, payload } of commissionCases) {
    const quote = { ...params, dossier: { ...params.dossier, type } };
    const withCommission = (rate) => {
      const input = {
        ...payload,
        params: { ...payload.params, frais_fixes_pct: 4, commission_rapporteur_pct: rate },
      };
      return { ...quote, payload: input, output: calculate(input) };
    };
    const withoutCommission = buildSageQuoteRows(withCommission(0));
    const pricedQuote = withCommission(10);
    const withCommissionRows = buildSageQuoteRows(pricedQuote);
    assert.deepEqual(
      withCommissionRows.map((row) => row.designation),
      withoutCommission.map((row) => row.designation),
      type,
    );
    withCommissionRows.forEach((row, index) => {
      assert.ok(row.prixUnitaireHT > withoutCommission[index].prixUnitaireHT, row.designation);
    });
    const total = withCommissionRows.reduce((sum, row) => sum + row.montantHT, 0);
    assert.ok(Math.abs(total - pricedQuote.output.scenarios[0].totalCA) < 1e-8, type);

    const csv = makeSageQuoteCsv({
      ...pricedQuote,
      options: { selectedLineNumbers: [1], includeDescriptions: false },
    });
    const article = csv
      .split("\r\n")
      .filter((line) => line.startsWith("L\t") && line.split("\t")[14] !== "T");
    assert.equal(article.length, 1, type);
    assert.equal(
      Number(article[0].split("\t")[10]),
      Number(withCommissionRows[0].prixUnitaireHT.toFixed(2)),
      type,
    );
  }

  const standPayload = {
    quantites: [{ qty: 2 }, { qty: 3 }],
    params: {
      ...STANDS_DEFAULTS,
      coef_marge_pct: 0,
      frais_fixes_pct: 0,
      commission_rapporteur_pct: 0,
    },
    sections: [
      {
        libelle: "Décors / Communication",
        lignes: [
          {
            libelle: "Forfait",
            descriptif: "Éclairage de la vitrine",
            prixUnitaire: 80,
            quantitesActives: [false, true],
          },
          {
            libelle: "Forfait",
            prixUnitaire: 100,
            quantitesActives: [true, false],
          },
        ],
      },
      { libelle: "Pose", lignes: [{ libelle: "Forfait", prixUnitaire: 150 }] },
      {
        libelle: "Transport",
        transportGlobal: true,
        lignes: [{ libelle: "Livraison", prixUnitaire: 20 }],
      },
      {
        libelle: "Options",
        lignes: [{ libelle: "Écran", prixUnitaire: 25 }],
      },
    ],
  };
  const standQuote = {
    ...params,
    dossier: { ...params.dossier, type: "stands" },
    payload: standPayload,
    output: calculerStands(standPayload),
  };
  const standGroups = buildSageQuoteRowGroups(standQuote);
  assert.deepEqual(
    standGroups.map(({ designation, variants }) => [designation, variants.map((v) => v.quantity)]),
    [
      ["Forfait", [3]],
      ["Forfait", [2]],
      ["Forfait", [2, 3]],
      ["Transport", [2, 3]],
      ["Écran", [2, 3]],
    ],
  );
  const selectedStandRows = standGroups.map(({ variants }) => variants[0].row);
  const standFields = (options) =>
    makeSageQuoteCsv({ ...standQuote, options })
      .split("\r\n")
      .filter((line) => line.startsWith("L\t"))
      .map((line) => line.split("\t"));
  const fields = standFields({ selectedRows: selectedStandRows });
  assert.deepEqual(
    fields.map((row) => [row[8], row[9], row[10], row[14]]),
    [
      ["Décors / Communication", "", "", "T"],
      ["Forfait", "3.000", "80.00", ""],
      ["Éclairage de la vitrine", "", "", "T"],
      ["Forfait", "2.000", "100.00", ""],
      ["Pose", "", "", "T"],
      ["Forfait", "2.000", "150.00", ""],
      ["Transport", "2.000", "20.00", ""],
      ["Options", "", "", "T"],
      ["Écran", "2.000", "25.00", ""],
    ],
  );
  assert.ok(
    fields
      .filter((row) => row[14] === "T")
      .every((row) => row[6] === "ARTDIVERS" && row[11] === "" && row[16] === ""),
  );
  const withoutDescriptions = standFields({
    selectedRows: selectedStandRows.slice(0, 2).reverse(),
    includeDescriptions: false,
  });
  assert.deepEqual(
    withoutDescriptions.map((row) => [row[8], row[10], row[14]]),
    [
      ["Décors / Communication", "", "T"],
      ["Forfait", "80.00", ""],
      ["Forfait", "100.00", ""],
    ],
  );
  assert.deepEqual(
    standFields({
      selectedRows: selectedStandRows,
      includeDescriptions: false,
      lineMode: "single_total",
    }).map((row) => row[8]),
    ["REF-CLIENT"],
  );

  console.log("Sage selection export checks passed.");
} finally {
  await server.close();
}
