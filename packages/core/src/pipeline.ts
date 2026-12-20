import { groupEndpoints } from "@specferry/openapi";
import type { ApiDefinition, ConversionStatistics, EndpointDefinition, HttpMethod, ResolvedConversionOptions } from "@specferry/shared";

/** Applies method / service / endpoint / deprecation filters and regroups the remaining endpoints. */
export function selectEndpoints(api: ApiDefinition, options: ResolvedConversionOptions): ApiDefinition {
  const methods = options.methods?.length ? new Set(options.methods) : undefined;
  const services = options.services?.length ? new Set(options.services.map((s) => s.toLowerCase())) : undefined;
  const ids = options.endpointIds ? new Set(options.endpointIds) : undefined;
  // `api` is grouped by tag (extraction default); keep tag order/descriptions for regrouping.
  const tagDefinitions = api.services.map((s) => ({ name: s.name, description: s.description }));
  // Group first so service filters match the folders the user saw in the preview.
  const grouped = groupEndpoints(api.endpoints, options.groupBy, tagDefinitions);
  const slugOf = new Map(grouped.services.map((s) => [s.name, s.slug]));

  const kept = grouped.endpoints.filter((endpoint) => {
    if (!options.includeDeprecated && endpoint.deprecated) return false;
    if (methods && !methods.has(endpoint.method)) return false;
    if (services && !services.has(endpoint.service.toLowerCase()) && !services.has((slugOf.get(endpoint.service) ?? "").toLowerCase())) return false;
    if (ids && !ids.has(endpoint.id)) return false;
    return true;
  });

  const keptIds = new Set(kept.map((e) => e.id));
  const keptServices = grouped.services
    .map((s) => ({ ...s, endpointIds: s.endpointIds.filter((id) => keptIds.has(id)) }))
    .filter((s) => s.endpointIds.length > 0);
  return { ...api, endpoints: kept, services: keptServices };
}

export function computeStatistics(api: ApiDefinition, original: ApiDefinition = api): ConversionStatistics {
  const methods: Partial<Record<HttpMethod, number>> = {};
  for (const endpoint of api.endpoints) methods[endpoint.method] = (methods[endpoint.method] ?? 0) + 1;
  return {
    totalEndpoints: api.endpoints.length,
    totalServices: api.services.length,
    deprecatedEndpoints: api.endpoints.filter((e: EndpointDefinition) => e.deprecated).length,
    methods,
    excludedEndpoints: original.endpoints.length - api.endpoints.length,
    securitySchemes: api.securitySchemes.filter((s) => s.type !== "unsupported").length,
  };
}

/** Restricts an API definition to a single service (for split collections). */
export function onlyService(api: ApiDefinition, serviceName: string): ApiDefinition {
  const service = api.services.find((s) => s.name === serviceName);
  if (!service) return { ...api, endpoints: [], services: [] };
  const ids = new Set(service.endpointIds);
  return { ...api, services: [service], endpoints: api.endpoints.filter((e) => ids.has(e.id)) };
}
