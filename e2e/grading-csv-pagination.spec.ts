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
const jobs = Array.from({ length: 22 }, (_, index) => ({
  name: `${prefix} row ${index + 1}`,
  createdAt: new Date(Date.UTC(2020, 0, 1, 0, 0, -index)),
}));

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
    prisma.presentationRoster.create({ data: { sourceUrl: DEFAULT_ROSTER_SHEET_URL, importedById: createdById } }),
  ]);
  await Promise.all([
    prisma.presentationGradingJob.createMany({ data: jobs.map(({ name: topic, createdAt }) => ({
      topic, createdAt, createdById, status: "DONE", rubricId: presentationRubric.id,
    })) }),
    prisma.reportGradingJob.createMany({ data: jobs.map(({ name: title, createdAt }) => ({
      title, createdAt, createdById, status: "DONE", rubricId: reportRubric.id,
    })) }),
  ]);
});

test.afterAll(async () => {
  await prisma.$disconnect();
});

for (const [kind, csvColumn] of [["presentation", "Topic"], ["report", "Title"]] as const) {
  test(`${kind}: bulk selection is page-scoped and export spans pages`, async ({ page, context, baseURL }, testInfo) => {
    test.setTimeout(90_000);
    await context.addCookies([{ name: "e2e-test-user-email", value: email, url: baseURL! }]);
    await page.goto(`/${kind}-grading`);
    const searched = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === `/api/${kind}-grading/jobs` && url.searchParams.get("q") === prefix;
    });
    await page.getByRole("textbox", { name: /^Search by/ }).fill(prefix);
    expect((await searched).ok()).toBe(true);
    await expect(page.getByText("Results (22)", { exact: true })).toBeVisible();

    const selectPage = page.getByRole("button", { name: "Select all on this page", exact: true });
    const clearPage = page.getByRole("button", { name: "Clear this page", exact: true });
    const exportNone = page.getByRole("button", { name: "Export CSV", exact: true });
    const row = (index: number) => page.getByRole("checkbox", {
      name: `Select ${jobs[index].name} for CSV export`, exact: true,
    });
    const exportCombined = page.getByRole("button", { name: "Export CSV (22)", exact: true });
    await expect(exportNone).toBeDisabled();
    await row(0).check();
    await selectPage.click();
    await expect(page.getByRole("button", { name: "Export CSV (20)", exact: true })).toBeEnabled();

    await page.getByRole("button", { name: "2", exact: true }).click();
    await expect(row(20)).not.toBeChecked();
    await selectPage.click();
    await expect(row(21)).toBeChecked();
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

    await clearPage.click();
    await expect(row(20)).not.toBeChecked();
    await expect(row(21)).not.toBeChecked();
    await expect(page.getByRole("button", { name: "Export CSV (20)", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "1", exact: true }).click();
    await expect(row(0)).toBeChecked();
    await expect(row(19)).toBeChecked();
    await clearPage.click();
    await expect(exportNone).toBeDisabled();
  });
}
