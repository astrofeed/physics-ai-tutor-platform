"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { downloadCsv } from "@/lib/grading-csv";
import { gradingJobFilterParams } from "@/lib/presentation-roster";

const EXPORT_BATCH_SIZE = 8;

/** Row-checkbox selection state for the grading job lists. */
export function useRowSelection(endpoint: string, search: string, group: number | null, review?: string) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [selecting, setSelecting] = useState(false);
  const request = useRef<AbortController | null>(null);
  const params = gradingJobFilterParams(search, group, review);
  params.set("view", "ids");
  const selectionUrl = `${endpoint}?${params}`;

  useEffect(() => () => request.current?.abort(), [selectionUrl]);

  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const selectAll = useCallback(async () => {
    const controller = new AbortController();
    request.current?.abort();
    request.current = controller;
    setSelecting(true);
    try {
      const res = await fetch(selectionUrl, { signal: controller.signal });
      if (!res.ok) throw new Error(`Failed to select grading jobs (${res.status})`);
      const { data }: { data: { ids: string[] } } = await res.json();
      if (!controller.signal.aborted) setSelected(new Set(data.ids));
    } catch (error) {
      if (!controller.signal.aborted) {
        console.error("[grading-csv] select all failed:", error);
        toast.error("Could not select all matching jobs. Please try again.");
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setSelecting(false);
      }
    }
  }, [selectionUrl]);

  const clear = useCallback(() => {
    request.current?.abort();
    setSelected(new Set());
  }, []);

  return { selected, selecting, toggle, selectAll, clear };
}

/**
 * Fetches each selected job's detail and downloads them as one CSV.
 * `endpoint` is the jobs API base (e.g. "/api/report-grading/jobs").
 */
export function useCsvExport<TDetail>(
  endpoint: string,
  filename: string,
  build: (details: TDetail[]) => string
) {
  const [exporting, setExporting] = useState(false);

  const exportIds = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      setExporting(true);
      try {
        const details: TDetail[] = [];
        for (let i = 0; i < ids.length; i += EXPORT_BATCH_SIZE) {
          const batch = await Promise.all(
            ids.slice(i, i + EXPORT_BATCH_SIZE).map(async (id) => {
              const res = await fetch(`${endpoint}/${id}`);
              if (!res.ok) throw new Error(`Failed to load job ${id} (${res.status})`);
              const body = await res.json();
              return body.data as TDetail;
            })
          );
          details.push(...batch);
        }
        downloadCsv(filename, build(details));
        toast.success(`Exported ${details.length} result${details.length === 1 ? "" : "s"}`);
      } catch (error) {
        console.error("[grading-csv] export failed:", error);
        toast.error((error as Error).message || "CSV export failed");
      } finally {
        setExporting(false);
      }
    },
    [endpoint, filename, build]
  );

  return { exporting, exportIds };
}
