import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { DEFAULT_ROSTER_SHEET_URL, parseCsv } from "../src/lib/presentation-roster";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const runId = randomUUID();
const email = `csv-pagination-${runId}@e2e.local`;
const prefix = `CSV pagination ${runId}`;
const groupOneStudent = "991200001";
const groupTwoStudent = "991200002";
const jobs = Array.from({ length: 22 }, (_, index) => ({
  name: `${prefix} row ${index + 1}`,
  createdAt: new Date(Date.UTC(2020, 0, 1, 0, 0, -index)),
  studentId: groupOneStudent,
}));
const decoys = [
  { ...jobs[0], name: `Other search ${runId}` },
  { ...jobs[0], name: `${prefix} other group`, studentId: groupTwoStudent },
];

test.beforeAll(async () => {
  const { id: createdById } = await prisma.user.create({
    data: { name: "CSV Pagination QA", email, role: "PROFESSOR" },
  });
  const [presentationVersion, reportVersion] = await Promise.all([
    prisma.presentationRubric.aggregate({ _max: { version: true } }),
    prisma.reportRubric.aggregate({ _max: { version: true } }),
  ]);
  const [presentationRubric, reportRubric] = await Promise.all([
    prisma.presentationRubric.create({ data: {
      version: (presentationVersion._max.version ?? 0) + 1, content: "CSV QA", updatedById: createdById,
    } }),
    prisma.reportRubric.create({ data: {
      version: (reportVersion._max.version ?? 0) + 1, content: "### Physics (100%)", updatedById: createdById,
    } }),
    prisma.presentationRoster.create({
      data: {
        sourceUrl: DEFAULT_ROSTER_SHEET_URL,
        importedById: createdById,
        entries: { create: [
          { studentId: groupOneStudent, groupLabel: "Group 1" },
          { studentId: groupTwoStudent, groupLabel: "Group 2" },
        ] },
      },
    }),
  ]);
  await Promise.all([
    prisma.presentationGradingJob.createMany({ data: [...jobs, ...decoys].map(({ name: topic, createdAt, studentId }) => ({
      topic, createdAt, studentIds: studentId, createdById, status: "DONE", rubricId: presentationRubric.id,
    })) }),
    prisma.reportGradingJob.createMany({ data: [...jobs, ...decoys].map(({ name: title, createdAt, studentId }) => ({
      title, createdAt, studentId, createdById, status: "DONE", rubricId: reportRubric.id,
    })) }),
    prisma.reportGradingJob.create({ data: {
      title: `${prefix} reviewed report`,
      createdAt: jobs[0].createdAt,
      studentId: groupOneStudent,
      createdById,
      status: "DONE",
      rubricId: reportRubric.id,
      humanReviews: { create: {
        graderId: createdById, slotKey: `user:${createdById}`, gradedAt: new Date(), total: 8,
      } },
    } }),
  ]);
});

test.afterAll(async () => {
  await prisma.$disconnect();
});

for (const [kind, csvColumn] of [["presentation", "Topic"], ["report", "Title"]] as const) {
  test(`${kind}: Select all exports every matching job across pages`, async ({ page, context, request, baseURL }, testInfo) => {
    test.setTimeout(90_000);
    await context.addCookies([{ name: "e2e-test-user-email", value: email, url: baseURL! }]);
    const endpoint = `/api/${kind}-grading/jobs`;
    expect((await request.get(`${endpoint}?view=ids`)).status()).toBe(401);
    expect((await context.request.get(`${endpoint}?view=invalid`)).status()).toBe(400);
    const empty = await context.request.get(`${endpoint}?view=ids&q=missing-${runId}`);
    expect(await empty.json()).toEqual({ data: { ids: [] } });

    await page.goto(`/${kind}-grading`);
    const searched = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === endpoint && url.searchParams.get("q") === prefix;
    });
    await page.getByRole("textbox", { name: /^Search by/ }).fill(prefix);
    expect((await searched).ok()).toBe(true);
    await page.getByRole("combobox", { name: "Filter by group" }).click();
    await page.getByRole("option", { name: "Group 1", exact: true }).click();
    if (kind === "report") {
      await page.getByRole("button", { name: "No scores yet", exact: true }).click();
    }
    await expect(page.getByText("Results (22)", { exact: true })).toBeVisible();

    const selectAll = page.getByRole("button", { name: "Select all", exact: true });
    const clearSelection = page.getByRole("button", { name: "Clear selection", exact: true });
    const exportNone = page.getByRole("button", { name: "Export CSV", exact: true });
    const row = (index: number) => page.getByRole("checkbox", {
      name: `Select ${jobs[index].name} for CSV export`, exact: true,
    });
    const exportCombined = page.getByRole("button", { name: "Export CSV (22)", exact: true });
    await expect(exportNone).toBeDisabled();

    const selectionRequest = (url: URL) => url.pathname === endpoint && url.searchParams.get("view") === "ids";
    await page.route(selectionRequest, (route) => route.fulfill({ status: 503 }));
    await selectAll.click();
    await expect(page.getByText("Could not select all matching jobs. Please try again.")).toBeVisible();
    await expect(exportNone).toBeDisabled();
    await page.unroute(selectionRequest);
    await selectAll.click();
    await expect(exportCombined).toBeEnabled();
    await expect(row(0)).toBeChecked();

    await page.getByRole("button", { name: "2", exact: true }).click();
    await expect(row(20)).toBeChecked();
    await expect(row(21)).toBeChecked();
    await row(20).uncheck();
    await expect(page.getByRole("button", { name: "Export CSV (21)", exact: true })).toBeEnabled();
    await row(20).check();
    await expect(exportCombined).toBeEnabled();
    await exportCombined.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`${kind}-page-2-cross-page-selection.png`) });

    const failedDetails = new RegExp(`/api/${kind}-grading/jobs/[^/]+$`);
    await page.route(failedDetails, (route) => route.fulfill({ status: 503 }));
    await exportCombined.click();
    await expect(page.getByText(/Failed to load job .+ \(503\)/)).toBeVisible();
    await page.unroute(failedDetails);

    const downloading = page.waitForEvent("download");
    await exportCombined.click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(`${kind}-grading.csv`);
    const csv = await readFile(await download.path(), "utf8");
    const [header, ...rows] = parseCsv(csv.replace(/^\uFEFF/, ""));
    expect(rows.map((cells) => cells[header.indexOf(csvColumn)]).sort()).toEqual(jobs.map(({ name }) => name).sort());

    await clearSelection.click();
    await expect(row(20)).not.toBeChecked();
    await expect(row(21)).not.toBeChecked();
    await expect(exportNone).toBeDisabled();
    await page.getByRole("button", { name: "1", exact: true }).click();
    await expect(row(0)).not.toBeChecked();
    await expect(row(19)).not.toBeChecked();
    await expect(exportNone).toBeDisabled();
  });
}
