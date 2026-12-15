/** Explicit quote choice: never infer exemption from the customer's country. */
export function getQuoteTax(payload: { vatExempt?: boolean } | null | undefined) {
  const exempt = payload?.vatExempt === true;
  return {
    exempt,
    rate: exempt ? 0 : 20,
    multiplier: exempt ? 0 : 0.2,
    sageCode: exempt ? "0" : "5",
  };
}
