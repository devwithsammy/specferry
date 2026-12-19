import { z } from "zod";
import { HTTP_METHODS, OUTPUT_FORMATS } from "./types";

/**
 * Zod schemas shared by the API (request validation), the web app (forms) and
 * the core engine (option validation). Keeping them in one place guarantees
 * every surface accepts exactly the same options.
 */

export const httpMethodSchema = z.enum(HTTP_METHODS);
export const outputFormatSchema = z.enum(OUTPUT_FORMATS);

export const urlSourceSchema = z.object({
  type: z.literal("url"),
  url: z
    .string()
    .trim()
    .min(1, "Enter a URL")
    .max(2048, "URL is too long")
    .refine((value) => /^https?:\/\//i.test(value), "URL must start with http:// or https://"),
});

export const documentSourceSchema = z.object({
  type: z.literal("document"),
  content: z.union([z.string().min(2, "Specification is empty"), z.record(z.unknown())]),
  baseUrl: z.string().url().optional(),
});

export const fileSourceSchema = z.object({
  type: z.literal("file"),
  path: z.string().min(1),
});

/** Sources accepted over HTTP. File sources are intentionally excluded. */
export const remoteSourceSchema = z.discriminatedUnion("type", [urlSourceSchema, documentSourceSchema]);

export const authConfigurationSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("inherit") }),
  z.object({ type: z.literal("none") }),
  z.object({ type: z.literal("bearer"), token: z.string().max(4096).optional() }),
  z.object({ type: z.literal("basic"), username: z.string().max(512).optional(), password: z.string().max(512).optional() }),
  z.object({
    type: z.literal("apiKey"),
    name: z.string().min(1).max(256),
    in: z.enum(["header", "query"]),
    value: z.string().max(4096).optional(),
  }),
]);

const variableNameSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z_][A-Za-z0-9_.-]*$/, "Variable names may contain letters, digits, _, - and .");

export const conversionOptionsSchema = z
  .object({
    collectionName: z.string().trim().max(200).optional(),
    collectionDescription: z.string().max(20_000).optional(),
    groupBy: z.enum(["tag", "path", "none"]).optional(),
    splitByService: z.boolean().optional(),
    includeDeprecated: z.boolean().optional(),
    includeRequestExamples: z.boolean().optional(),
    includeResponseExamples: z.boolean().optional(),
    includeDescriptions: z.boolean().optional(),
    baseUrl: z.string().trim().max(2048).optional(),
    variables: z.record(variableNameSchema, z.string().max(4096)).optional(),
    auth: authConfigurationSchema.optional(),
    methods: z.array(httpMethodSchema).max(HTTP_METHODS.length).optional(),
    services: z.array(z.string().max(200)).max(1000).optional(),
    endpointIds: z.array(z.string().max(2048)).max(20_000).optional(),
    environmentName: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const formatsSchema = z.array(outputFormatSchema).min(1, "Select at least one format").max(OUTPUT_FORMATS.length);

/* ------------------------------ HTTP payloads ------------------------------ */

export const discoverRequestSchema = z.object({ url: urlSourceSchema.shape.url });

export const analyzeRequestSchema = z.object({
  source: remoteSourceSchema,
  options: conversionOptionsSchema.optional(),
});

export const generateRequestSchema = z.object({
  source: remoteSourceSchema,
  formats: formatsSchema,
  options: conversionOptionsSchema.optional(),
});

export type DiscoverRequest = z.infer<typeof discoverRequestSchema>;
export type AnalyzeRequest = z.infer<typeof analyzeRequestSchema>;
export type GenerateRequest = z.infer<typeof generateRequestSchema>;
