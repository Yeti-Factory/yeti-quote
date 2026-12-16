import { Card } from "@/components/ui/card";
import { fmtEUR } from "@/lib/format";
import { getSupplierPurchases } from "@/lib/supplier-purchases";

function amountCells(amountsCents: (number | null)[]) {
  return amountsCents.map((amount, index) => (
    <td key={index} className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
      {amount === null ? "—" : fmtEUR(amount / 100)}
    </td>
  ));
}

export function SupplierPurchasesPanel({
  type,
  payload,
}: {
  type: string;
  payload: Parameters<typeof getSupplierPurchases>[1];
}) {
  const { quantities, suppliers } = getSupplierPurchases(type, payload);
  if (!suppliers.length) return null;

  return (
    <Card className="mt-4 space-y-3 p-4">
      <div>
        <h2 className="text-lg font-semibold">Achats par fournisseur</h2>
        <p className="text-sm text-muted-foreground">
          Prix d’achat et transport saisis sur les lignes, HT. Les options sont incluses et
          signalées.
        </p>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm" aria-label="Achats par fournisseur">
          <thead className="bg-muted/40">
            <tr className="border-b">
              <th scope="col" className="px-3 py-2 text-left">
                Fournisseur / article
              </th>
              {quantities.map(({ qty, index }) => (
                <th scope="col" key={index} className="whitespace-nowrap px-3 py-2 text-right">
                  Qté {qty.toLocaleString("fr-FR")}
                  {quantities.some((other) => other.index !== index && other.qty === qty) && (
                    <span className="ml-1 font-normal text-muted-foreground">Col. {index + 1}</span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          {suppliers.map((supplier) => (
            <tbody key={supplier.name}>
              <tr className="border-y bg-muted/40 font-semibold">
                <th scope="row" className="px-3 py-2 text-left">
                  {supplier.name || "Fournisseur non renseigné"}
                </th>
                {amountCells(supplier.totalsCents)}
              </tr>
              {supplier.lines.map((line, index) => (
                <tr key={index} className="border-t">
                  <th scope="row" className="px-3 py-2 pl-6 text-left font-normal">
                    {line.title}
                    {line.isOption && (
                      <span className="ml-2 text-xs text-muted-foreground">Option</span>
                    )}
                  </th>
                  {amountCells(line.amountsCents)}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </Card>
  );
}
