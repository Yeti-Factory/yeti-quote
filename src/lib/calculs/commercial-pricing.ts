import type { QuantityResult } from "./types";

/** Applies the existing scenario rates to the base sale price and cost of one line. */
export function commercialUnitPriceFor(
  scenario: Pick<
    QuantityResult,
    "prixVenteNetUnit" | "commissionRapporteurUnit" | "achatsTotal" | "fraisFixes"
  >,
) {
  const commissionRate = scenario.prixVenteNetUnit
    ? (Number(scenario.commissionRapporteurUnit) || 0) / scenario.prixVenteNetUnit
    : 0;
  const fixedFeesRate =
    scenario.achatsTotal > 0 ? (Number(scenario.fraisFixes) || 0) / scenario.achatsTotal : 0;

  return (netUnitPrice: number, costUnit: number) =>
    netUnitPrice + netUnitPrice * commissionRate + costUnit * fixedFeesRate;
}
