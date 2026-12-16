import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

export function DuplicateLineButton<Line>({
  lines,
  index,
  onChange,
  groupTitle,
}: {
  lines: readonly Line[];
  index: number;
  onChange: (lines: Line[]) => void;
  groupTitle?: string;
}) {
  const label = `Dupliquer la ligne ${index + 1}${groupTitle ? ` du groupe ${groupTitle}` : ""}`;

  return (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      className="h-8 w-8"
      title="Dupliquer la ligne"
      aria-label={label}
      disabled={index >= lines.length}
      onClick={() => {
        const next = [...lines];
        next.splice(index + 1, 0, structuredClone(lines[index]));
        onChange(next);
      }}
    >
      <Copy className="text-muted-foreground" />
    </Button>
  );
}
