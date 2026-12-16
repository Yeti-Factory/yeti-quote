export type OfferLanguage = "fr" | "en";

const french = {
  quote: "Offre de prix",
  greeting: "Bonjour",
  introduction: "Suite à votre demande, vous trouverez ci-dessous notre offre de prix simplifiée.",
  introductionFor:
    "Suite à votre demande, vous trouverez ci-dessous notre offre de prix simplifiée pour :",
  client: "Client",
  reference: "Référence",
  dossier: "Dossier",
  date: "Date",
  email: "Email",
  commonInfo: "Informations communes",
  mainOffer: "Offre principale",
  offerDetails: "Détail de l'offre",
  description: "Descriptif",
  comment: "Commentaire",
  options: "Options",
  option: "Option",
  fixedOption: "Option forfaitaire",
  contraOption: "Option Contra",
  item: "Prestation",
  contraItem: "Prestation Contra",
  fixedFee: "Forfait Contra",
  fixedFees: "Forfaits Contra",
  base: "Base",
  group: "Groupe",
  line: "Ligne",
  qty: "Qté",
  qtyShort: "qté",
  price: "Prix",
  unit: "/ u",
  unitPriceShort: "PU HT",
  unitPrice: "Prix unitaire HT",
  unitPriceInclTax: "Prix unitaire TTC",
  lineTotal: "Sous-total HT",
  codeTitle: "Titre du code",
  netSubtotals: "Sous-totaux HT",
  codeSubtotals: "Sous-totaux par code HT",
  optionCodeSubtotals: "Sous-totaux des options par code HT",
  net: "HT",
  gross: "TTC",
  mainSubtotal: "Sous-total offre principale HT",
  optionsSubtotal: "Sous-total options HT",
  mainTotal: "Total offre principale HT",
  optionsTotal: "Total options HT",
  netTotal: "Total HT",
  grandTotal: "Total général HT",
  vat: "TVA 20 %",
  grossTotal: "Total TTC",
  offerTotal: "Total de l’offre",
  total: "Total",
  priceByQty: "Prix par quantité",
  withoutTooling: " — hors outillage",
  noPrice: "non chiffrée",
  transport: "Transport",
  tooling: "Outillage",
  sourcing: "Commission sourcing",
  globalAmount: "montant global HT",
  transportIncluded: "Transport inclus.",
  toolingIncluded: "Outillage inclus.",
  exWorks: "EXW (départ) nos ateliers.",
  fromWorkshop: "Prix départ nos ateliers",
  prototype: "Prototype",
  prototypePrice: "Prix du prototype",
  carbonTitle: "Estimation prévisionnelle de l’empreinte carbone",
  carbonPerSet: "kg CO₂e par ensemble livré",
  carbonPerOrder: "kg CO₂e pour la commande",
  carbonNote:
    "Estimation indicative réalisée à partir du poids, des matières et des quantités renseignés.",
  terms: "Conditions",
  validity:
    "Offre indicative valable 8 jours, sous réserve de validation technique et de disponibilité.",
  validityPlain:
    "Cette offre est indicative et valable 8 jours, sous réserve de validation technique et de disponibilité.",
  acceptance:
    "Si cette proposition vous convient, nous vous transmettrons ensuite le devis officiel.",
  closing: "Le Yeti vous remercie pour votre confiance.",
};

const english: typeof french = {
  quote: "Quotation",
  greeting: "Hello",
  introduction: "Thank you for your enquiry. Please find our preliminary quotation below.",
  introductionFor: "Thank you for your enquiry. Please find our preliminary quotation for",
  client: "Client",
  reference: "Reference",
  dossier: "Project",
  date: "Date",
  email: "Email",
  commonInfo: "General information",
  mainOffer: "Main offer",
  offerDetails: "Quotation details",
  description: "Description",
  comment: "Comment",
  options: "Options",
  option: "Option",
  fixedOption: "Fixed-price option",
  contraOption: "Contra option",
  item: "Item",
  contraItem: "Contra item",
  fixedFee: "Contra fixed fee",
  fixedFees: "Contra fixed fees",
  base: "Base offer",
  group: "Group",
  line: "Line",
  qty: "Qty",
  qtyShort: "qty",
  price: "Price",
  unit: "/ unit",
  unitPriceShort: "Unit price excl. VAT",
  unitPrice: "Unit price excl. VAT",
  unitPriceInclTax: "Unit price incl. VAT",
  lineTotal: "Subtotal excl. VAT",
  codeTitle: "Code title",
  netSubtotals: "Subtotals excl. VAT",
  codeSubtotals: "Subtotals by code excl. VAT",
  optionCodeSubtotals: "Option subtotals by code excl. VAT",
  net: "excl. VAT",
  gross: "incl. VAT",
  mainSubtotal: "Main offer subtotal excl. VAT",
  optionsSubtotal: "Options subtotal excl. VAT",
  mainTotal: "Main offer total excl. VAT",
  optionsTotal: "Options total excl. VAT",
  netTotal: "Total excl. VAT",
  grandTotal: "Grand total excl. VAT",
  vat: "VAT 20%",
  grossTotal: "Total incl. VAT",
  offerTotal: "Quotation total",
  total: "Total",
  priceByQty: "Pricing by quantity",
  withoutTooling: " — excluding tooling",
  noPrice: "not quoted",
  transport: "Delivery",
  tooling: "Tooling",
  sourcing: "Sourcing fee",
  globalAmount: "fixed amount excl. VAT",
  transportIncluded: "Delivery included.",
  toolingIncluded: "Tooling included.",
  exWorks: "EXW (ex works from our workshop).",
  fromWorkshop: "Prices are ex works from our workshop",
  prototype: "Prototype",
  prototypePrice: "Prototype price",
  carbonTitle: "Estimated carbon footprint",
  carbonPerSet: "kg CO₂e per set delivered",
  carbonPerOrder: "kg CO₂e for the order",
  carbonNote: "This estimate is based on the weights, materials and quantities provided.",
  terms: "Terms",
  validity:
    "This preliminary quotation is valid for 8 days, subject to technical approval and availability.",
  validityPlain:
    "This preliminary quotation is valid for 8 days, subject to technical approval and availability.",
  acceptance: "If you are happy with this proposal, we will send you our formal quotation.",
  closing: "Thank you for choosing Yeti Factory.",
};

const englishStandNames: Record<string, string> = {
  Sol: "Flooring",
  Menuiseries: "Joinery",
  Éclairage: "Lighting",
  Mobilier: "Furniture",
  "Décors / Communication": "Décor / signage",
  Transport: "Delivery",
  Pose: "Installation",
  Options: "Options",
};

export function offerCopy(
  language: OfferLanguage,
  translations?: ReadonlyMap<string, string>,
  vatExempt = false,
) {
  const locale = language === "en" ? "en-GB" : "fr-FR";
  return {
    ...(language === "en" ? english : french),
    language,
    locale,
    vatRate: vatExempt ? 0 : 0.2,
    vat: vatExempt
      ? language === "en"
        ? "VAT exempt (0%)"
        : "TVA exonérée (0 %)"
      : language === "en"
        ? english.vat
        : french.vat,
    text(value: unknown) {
      const text = String(value ?? "").trim();
      return translations?.get(text) ?? text;
    },
    formattedText(value: unknown) {
      const source = String(value ?? "");
      const text = source.trim();
      if (!text) return "";
      const translation = translations?.get(text);
      return translation ? source.replace(text, () => translation) : source;
    },
    money: (amount: number) =>
      Number.isFinite(amount)
        ? amount.toLocaleString(locale, {
            style: "currency",
            currency: "EUR",
            maximumFractionDigits: 2,
          })
        : "—",
    standName(name: string, enteredName?: string) {
      if (language === "fr") return name;
      if (Object.hasOwn(englishStandNames, name)) return englishStandNames[name];
      const generatedName = /^Groupe (\d+)$/i.exec(name);
      if (generatedName) return `Group ${generatedName[1]}`;
      return translations?.get(enteredName?.trim() || name) ?? name;
    },
  };
}

export type OfferCopy = ReturnType<typeof offerCopy>;
