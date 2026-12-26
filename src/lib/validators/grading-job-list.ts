import { z } from "zod";

export const gradingJobListViewSchema = z.enum(["jobs", "ids"]).default("jobs");
