import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function QuoteTaxForm({
  exempt,
  onChange,
}: {
  exempt: boolean;
  onChange: (exempt: boolean) => void;
}) {
  return (
    <Card className="p-4 space-y-2">
      <Label>TVA du devis</Label>
      <Select
        value={exempt ? "exempt" : "standard"}
        onValueChange={(value) => onChange(value === "exempt")}
      >
        <SelectTrigger aria-label="TVA du devis">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="standard">TVA 20 % — code Sage 5</SelectItem>
          <SelectItem value="exempt">Sans TVA / exonéré — code Sage 0</SelectItem>
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">
        Ce choix s’applique à l’offre mail, au PDF et à l’export Sage. L’exonération se sélectionne
        pour chaque devis concerné.
      </p>
    </Card>
  );
}
