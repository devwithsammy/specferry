import { slugify, type EndpointDefinition, type GroupBy, type ServiceDefinition } from "@specferry/shared";

export const DEFAULT_SERVICE = "Default";
export const ALL_ENDPOINTS_SERVICE = "Endpoints";

/** Strips segments shared by every path (e.g. `/api/v1`) so path grouping uses the resource name. */
function commonPrefixLength(paths: string[]): number {
  const split = paths.map((p) => p.split("/").filter(Boolean));
  if (split.length < 2) return 0;
  let length = 0;
  for (;;) {
    const segment = split[0]![length];
    if (!segment || segment.startsWith("{")) return length;
    if (!split.every((parts) => parts[length] === segment && parts.length > length + 1)) return length;
    length++;
  }
}

function pathService(path: string, skip: number): string {
  const segments = path.split("/").filter(Boolean).slice(skip);
  const first = segments.find((s) => !s.startsWith("{"));
  return first ?? "Root";
}

/**
 * Assigns each endpoint to a service (folder) and returns services in a stable
 * order: declared tag order first, then order of first appearance.
 */
export function groupEndpoints(
  endpoints: EndpointDefinition[],
  groupBy: GroupBy,
  tagDefinitions: Array<{ name: string; description?: string }> = [],
): { endpoints: EndpointDefinition[]; services: ServiceDefinition[] } {
  const skip = groupBy === "path" ? commonPrefixLength(endpoints.map((e) => e.path)) : 0;
  const services = new Map<string, ServiceDefinition>();
  const descriptions = new Map(tagDefinitions.map((t) => [t.name, t.description]));
  const order = new Map(tagDefinitions.map((t, i) => [t.name, i]));

  const assigned = endpoints.map((endpoint) => {
    const service =
      groupBy === "none" ? ALL_ENDPOINTS_SERVICE : groupBy === "path" ? pathService(endpoint.path, skip) : endpoint.tags[0] ?? DEFAULT_SERVICE;
    let entry = services.get(service);
    if (!entry) {
      entry = {
        name: service,
        slug: slugify(service, "service"),
        description: groupBy === "tag" ? descriptions.get(service) : undefined,
        endpointIds: [],
      };
      services.set(service, entry);
    }
    entry.endpointIds.push(endpoint.id);
    return { ...endpoint, service };
  });

  const appearance = [...services.keys()];
  const sorted = [...services.values()].sort((a, b) => {
    const oa = order.get(a.name) ?? Number.MAX_SAFE_INTEGER;
    const ob = order.get(b.name) ?? Number.MAX_SAFE_INTEGER;
    return oa === ob ? appearance.indexOf(a.name) - appearance.indexOf(b.name) : oa - ob;
  });
  return { endpoints: assigned, services: sorted };
}
