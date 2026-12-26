"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Download, ListChecks, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { Pagination } from "@/components/ui/pagination";
import type { ReportJobDetail, ReportJobSummary } from "@/lib/report-grading";
import { retryReportJob, type ReportReviewFilterValue } from "@/hooks/useReportGrading";
import { cn } from "@/lib/utils";
import { useCsvExport, useRowSelection } from "@/hooks/useGradingCsvExport";
import { reportJobsToCsv } from "@/lib/grading-csv";
import { JobListFilters, type JobListFilterProps } from "@/components/presentation-grading/JobListFilters";
import {
  REPORT_STATUS_BADGE_VARIANTS,
  REPORT_STATUS_LABELS,
  formatDuration,
  formatTimestamp,
} from "./report-job-format";

function RetryButton({ jobId, onDone }: { jobId: string; onDone: () => void }) {
  const [retrying, setRetrying] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={retrying}
      onClick={async (e) => {
        e.preventDefault();
        setRetrying(true);
        try {
          await retryReportJob(jobId);
          onDone();
        } catch (error) {
          toast.error((error as Error).message);
        } finally {
          setRetrying(false);
        }
      }}
    >
      {retrying ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
      <span className="ml-1">Retry</span>
    </Button>
  );
}

export function ReportJobList({
  jobs,
  loading,
  page,
  totalPages,
  totalCount,
  reviewFilter = "all",
  onReviewFilterChange,
  onPageChange,
  onRefresh,
  ...filterProps
}: JobListFilterProps & {
  jobs: ReportJobSummary[];
  loading: boolean;
  page: number;
  totalPages: number;
  totalCount: number;
  reviewFilter?: ReportReviewFilterValue;
  onReviewFilterChange?: (filter: ReportReviewFilterValue) => void;
  onPageChange: (page: number) => void;
  onRefresh: () => void;
}) {
  const { selected, toggle, setPageSelection } = useRowSelection();
  const { exporting, exportIds } = useCsvExport<ReportJobDetail>(
    "/api/report-grading/jobs",
    "report-grading.csv",
    reportJobsToCsv
  );
  const allSelected = jobs.length > 0 && jobs.every((job) => selected.has(job.id));

  const filtered =
    filterProps.search !== "" || filterProps.group !== null || reviewFilter !== "all";
  const reviewFilterPills = onReviewFilterChange ? (
    <div
      role="group"
      aria-label="Filter by grading status"
      className="inline-flex rounded-md border border-gray-200 p-0.5 text-xs dark:border-gray-800"
    >
      {(
        [
          ["all", "All"],
          ["my_ungraded", "Not graded by me"],
          ["none_graded", "No scores yet"],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          onClick={() => onReviewFilterChange(value)}
          className={cn(
            "rounded px-2.5 py-1 font-medium transition-colors",
            reviewFilter === value
              ? "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900"
              : "text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
          )}
        >
          {label}
        </button>
      ))}
    </div>
  ) : null;
  const filters = (
    <div className="flex flex-wrap items-center gap-2">
      {reviewFilterPills}
      <JobListFilters
        {...filterProps}
        searchPlaceholder="Search title, author, student ID, group, or date…"
        searchLabel="Search by report title, author name, student ID, group, or presentation date"
      />
    </div>
  );

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <LoadingSpinner />
      </div>
    );
  }

  if (jobs.length === 0) {
    return (
      <div className="space-y-4">
        {filters}
        <EmptyState
          icon={ListChecks}
          title={filtered ? "No matching results" : "No grading jobs yet"}
          description={
            filtered
              ? "Try another group, title, author, student ID or date (“9/15”)."
              : "Submit a report above — results will appear here."
          }
        />
      </div>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-base">
          Results <span className="text-sm font-normal text-gray-500">({totalCount})</span>
        </CardTitle>
        <div className="flex w-full flex-1 flex-wrap items-center justify-end gap-2 sm:w-auto">
          {filters}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPageSelection(jobs.map((job) => job.id), !allSelected)}
          >
            {allSelected ? "Clear this page" : "Select all on this page"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={selected.size === 0 || exporting}
            onClick={() => void exportIds(Array.from(selected))}
          >
            {exporting ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-1.5 h-4 w-4" />
            )}
            Export CSV{selected.size > 0 ? ` (${selected.size})` : ""}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
          {jobs.map((job) => (
            <li key={job.id} className="flex items-center">
              <label className="flex shrink-0 cursor-pointer items-center self-stretch pl-4 pr-1">
                <input
                  type="checkbox"
                  aria-label={`Select ${job.title} for CSV export`}
                  className="h-4 w-4 accent-blue-600"
                  checked={selected.has(job.id)}
                  onChange={() => toggle(job.id)}
                />
              </label>
              <Link
                href={`/report-grading/${job.id}`}
                className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 px-3 py-3 hover:bg-gray-50 dark:hover:bg-gray-900 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-sm">
                    {job.title}
                    {job.authors ? (
                      <span className="font-normal text-gray-500"> — {job.authors}</span>
                    ) : null}
                  </p>
                  <p className="text-xs text-gray-500">
                    {[
                      job.studentId ? `ID ${job.studentId}` : "no student ID",
                      job.englishName,
                      job.groupLabel,
                      job.presentationDate,
                      `effort ${job.reasoningEffort}`,
                      job.rubricVersion !== null ? `instructions v${job.rubricVersion}` : null,
                      formatTimestamp(job.createdAt),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {job.status === "FAILED" && job.error ? (
                    <p className="mt-0.5 truncate text-xs text-red-500">{job.error}</p>
                  ) : null}
                </div>
                {job.gradingDurationMs !== null ? (
                  <span className="text-xs text-gray-500 tabular-nums">
                    {formatDuration(job.gradingDurationMs)}
                  </span>
                ) : null}
                {job.status === "DONE" ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={job.myGradedAt ? "success" : "outline"}>
                      {job.myGradedAt ? "You graded" : "Unscored by you"}
                    </Badge>
                    <Badge
                      variant={
                        (job.humanReviewCount ?? 0) === 0 ? "warning" : "secondary"
                      }
                    >
                      {(job.humanReviewCount ?? 0) === 0
                        ? "No scores yet"
                        : `${job.humanReviewCount} graded`}
                    </Badge>
                  </div>
                ) : null}
                <Badge variant={REPORT_STATUS_BADGE_VARIANTS[job.status]}>
                  {REPORT_STATUS_LABELS[job.status]}
                  {job.status === "GRADING" ? (
                    <Loader2 className="ml-1 h-3 w-3 animate-spin" />
                  ) : null}
                </Badge>
                {job.status === "FAILED" ? <RetryButton jobId={job.id} onDone={onRefresh} /> : null}
              </Link>
            </li>
          ))}
        </ul>
        {totalPages > 1 ? (
          <div className="border-t border-gray-100 dark:border-gray-800 p-3">
            <Pagination currentPage={page} totalPages={totalPages} onPageChange={onPageChange} />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
