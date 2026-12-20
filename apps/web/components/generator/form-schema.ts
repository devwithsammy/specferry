import { z } from "zod";
import { HTTP_METHODS, isHttpUrl, type ConversionOptions, type HttpMethod, type OutputFormat } from "@specferry/shared";

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

export const generatorFormSchema = z
  .object({
    mode: z.enum(["url", "paste", "upload"]),
    url: z.string().trim(),
    document: z.string(),
    fileName: z.string().optional(),
    postman: z.boolean(),
    bruno: z.boolean(),
    collectionName: z.string().trim().max(200),
    collectionDescription: z.string().max(20_000),
    groupBy: z.enum(["tag", "path", "none"]),
    splitByService: z.boolean(),
    includeDeprecated: z.boolean(),
    includeRequestExamples: z.boolean(),
    includeResponseExamples: z.boolean(),
    includeDescriptions: z.boolean(),
    baseUrl: z.string().trim().max(2048),
    variables: z.string().max(20_000),
    authType: z.enum(["inherit", "none", "bearer", "basic", "apiKey"]),
    authToken: z.string().max(4096),
    authUsername: z.string().max(512),
    authPassword: z.string().max(512),
    apiKeyName: z.string().max(256),
    apiKeyIn: z.enum(["header", "query"]),
    apiKeyValue: z.string().max(4096),
    methods: z.array(z.enum(HTTP_METHODS)),
  })
  .superRefine((value, ctx) => {
    if (value.mode === "url") {
      if (!value.url) ctx.addIssue({ code: "custom", path: ["url"], message: "Paste a Swagger UI or OpenAPI URL." });
      else if (!isHttpUrl(value.url)) ctx.addIssue({ code: "custom", path: ["url"], message: "Use a full URL starting with http:// or https://." });
      else {
        try {
          new URL(value.url);
        } catch {
          ctx.addIssue({ code: "custom", path: ["url"], message: "That doesn't look like a valid URL." });
        }
      }
    } else if (!value.document.trim()) {
      ctx.addIssue({ code: "custom", path: ["document"], message: value.mode === "upload" ? "Choose a JSON or YAML file." : "Paste a JSON or YAML specification." });
    } else if (new Blob([value.document]).size > MAX_DOCUMENT_BYTES) {
      ctx.addIssue({ code: "custom", path: ["document"], message: "Specifications larger than 5 MB need the CLI." });
    }
    if (!value.postman && !value.bruno) ctx.addIssue({ code: "custom", path: ["postman"], message: "Choose at least one format." });
    if (value.authType === "apiKey" && !value.apiKeyName.trim()) ctx.addIssue({ code: "custom", path: ["apiKeyName"], message: "Name the header or query parameter." });
    for (const line of value.variables.split("\n")) {
      if (line.trim() && !/^\s*[A-Za-z_][A-Za-z0-9_.-]*\s*=/.test(line)) {
        ctx.addIssue({ code: "custom", path: ["variables"], message: `Use name=value on each line ("${line.trim().slice(0, 30)}").` });
        break;
      }
    }
  });

export type GeneratorForm = z.infer<typeof generatorFormSchema>;

export const defaultFormValues: GeneratorForm = {
  mode: "url",
  url: "",
  document: "",
  fileName: undefined,
  postman: true,
  bruno: true,
  collectionName: "",
  collectionDescription: "",
  groupBy: "tag",
  splitByService: false,
  includeDeprecated: true,
  includeRequestExamples: true,
  includeResponseExamples: true,
  includeDescriptions: true,
  baseUrl: "",
  variables: "",
  authType: "inherit",
  authToken: "",
  authUsername: "",
  authPassword: "",
  apiKeyName: "",
  apiKeyIn: "header",
  apiKeyValue: "",
  methods: [],
};

export function formatsFrom(values: GeneratorForm): OutputFormat[] {
  return [...(values.postman ? ["postman" as const] : []), ...(values.bruno ? ["bruno" as const] : [])];
}

/** Translates form values into engine `ConversionOptions` (only non-defaults are sent). */
export function optionsFrom(values: GeneratorForm): ConversionOptions {
  const options: ConversionOptions = {
    groupBy: values.groupBy,
    splitByService: values.splitByService,
    includeDeprecated: values.includeDeprecated,
    includeRequestExamples: values.includeRequestExamples,
    includeResponseExamples: values.includeResponseExamples,
    includeDescriptions: values.includeDescriptions,
  };
  if (values.collectionName) options.collectionName = values.collectionName;
  if (values.collectionDescription.trim()) options.collectionDescription = values.collectionDescription;
  if (values.baseUrl) options.baseUrl = values.baseUrl;
  if (values.methods.length) options.methods = values.methods as HttpMethod[];

  const variables: Record<string, string> = {};
  for (const line of values.variables.split("\n")) {
    const index = line.indexOf("=");
    if (index > 0) variables[line.slice(0, index).trim()] = line.slice(index + 1).trim();
  }
  if (Object.keys(variables).length) options.variables = variables;

  switch (values.authType) {
    case "none":
      options.auth = { type: "none" };
      break;
    case "bearer":
      options.auth = { type: "bearer", token: values.authToken || undefined };
      break;
    case "basic":
      options.auth = { type: "basic", username: values.authUsername || undefined, password: values.authPassword || undefined };
      break;
    case "apiKey":
      options.auth = { type: "apiKey", name: values.apiKeyName.trim(), in: values.apiKeyIn, value: values.apiKeyValue || undefined };
      break;
  }
  return options;
}

/** CLI flags equivalent to the form, for the localhost hand-off. */
export function cliCommand(url: string, values: Pick<GeneratorForm, "postman" | "bruno" | "collectionName" | "groupBy">): string {
  const format = values.postman && values.bruno ? "both" : values.postman ? "postman" : "bruno";
  const parts = ["npx specferry convert", url, "--format", format];
  if (values.groupBy !== "tag") parts.push("--group-by", values.groupBy);
  if (values.collectionName) parts.push("--name", JSON.stringify(values.collectionName));
  return parts.join(" ");
}
