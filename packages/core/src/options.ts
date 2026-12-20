import {
  ERROR_CODES,
  SpecferryError,
  conversionOptionsSchema,
  type ConversionOptions,
  type ResolvedConversionOptions,
} from "@specferry/shared";

export const DEFAULT_OPTIONS: Omit<ResolvedConversionOptions, "collectionName" | "collectionDescription" | "baseUrl" | "methods" | "services" | "endpointIds"> = {
  groupBy: "tag",
  splitByService: false,
  includeDeprecated: true,
  includeRequestExamples: true,
  includeResponseExamples: true,
  includeDescriptions: true,
  variables: {},
  auth: { type: "inherit" },
  environmentName: "Default",
};

/** Validates user options and fills in defaults. */
export function resolveOptions(options: ConversionOptions = {}): ResolvedConversionOptions {
  const parsed = conversionOptionsSchema.safeParse(options);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new SpecferryError(ERROR_CODES.INVALID_OPTIONS, `Invalid option ${issue?.path.join(".") || ""}: ${issue?.message ?? "invalid value"}`.replace("option : ", "options: "), {
      details: { issues: parsed.error.issues },
    });
  }
  const value = parsed.data;
  const clean = <T>(v: T | undefined | "") => (v === "" ? undefined : v);
  return {
    ...DEFAULT_OPTIONS,
    ...Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)),
    collectionName: clean(value.collectionName),
    collectionDescription: clean(value.collectionDescription),
    baseUrl: clean(value.baseUrl)?.replace(/\/+$/, ""),
    variables: value.variables ?? {},
    auth: value.auth ?? DEFAULT_OPTIONS.auth,
  } as ResolvedConversionOptions;
}
