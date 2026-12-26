import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface GradingCsvActionsProps {
  selectedCount: number;
  canSelect: boolean;
  selecting: boolean;
  exporting: boolean;
  onSelectAll: () => Promise<void>;
  onClear: () => void;
  onExport: () => void;
}

export function GradingCsvActions({
  selectedCount, canSelect, selecting, exporting, onSelectAll, onClear, onExport,
}: GradingCsvActionsProps) {
  return (
    <>
      <Button variant="outline" size="sm" disabled={!canSelect || selecting} onClick={() => void onSelectAll()}>
        {selecting ? "Selecting…" : "Select all"}
      </Button>
      {(selecting || selectedCount > 0) && (
        <Button variant="outline" size="sm" onClick={onClear}>Clear selection</Button>
      )}
      <Button
        variant="outline"
        size="sm"
        disabled={selectedCount === 0 || selecting || exporting}
        onClick={onExport}
      >
        {exporting ? (
          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
        ) : (
          <Download className="mr-1.5 h-4 w-4" />
        )}
        Export CSV{selectedCount > 0 ? ` (${selectedCount})` : ""}
      </Button>
    </>
  );
}
