"use client";

import { ChevronRight, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { Analysis } from "@/lib/api";
import { useGenerator } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { EndpointDetail } from "./endpoint-detail";
import { MethodBadge } from "./method-badge";

function checkState(ids: string[], selected: Set<string>): boolean | "indeterminate" {
  const count = ids.filter((id) => selected.has(id)).length;
  return count === 0 ? false : count === ids.length ? true : "indeterminate";
}

export function EndpointExplorer({ analysis }: { analysis: Analysis }) {
  const { selected, toggle, selectAll } = useGenerator();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [activeService, setActiveService] = useState<string | null>(null);

  const byId = useMemo(() => new Map(analysis.endpoints.map((e) => [e.id, e])), [analysis]);
  const q = query.trim().toLowerCase();
  const matches = (id: string) => {
    if (!q) return true;
    const e = byId.get(id)!;
    return `${e.method} ${e.path} ${e.name} ${e.operationId ?? ""}`.toLowerCase().includes(q);
  };
  const visibleServices = analysis.services
    .filter((s) => !activeService || s.name === activeService)
    .map((s) => ({ ...s, visible: s.endpointIds.filter(matches) }))
    .filter((s) => s.visible.length > 0);
  const allIds = analysis.endpoints.map((e) => e.id);

  return (
    <div className="grid grid-cols-1 overflow-hidden rounded-lg border border-rule bg-surface lg:grid-cols-[240px_1fr]">
      {/* Service rail */}
      <aside className="border-b border-rule lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <h3 className="text-[13px] font-medium">Services</h3>
          <button type="button" className="text-xs text-cobalt hover:underline" onClick={() => selectAll(selected.size !== allIds.length)}>
            {selected.size === allIds.length ? "Select none" : "Select all"}
          </button>
        </div>
        <ul className="scrollbar-thin flex gap-1 overflow-x-auto px-2 pb-3 lg:max-h-[560px] lg:flex-col lg:overflow-y-auto">
          {analysis.services.map((service) => {
            const state = checkState(service.endpointIds, selected);
            const active = activeService === service.name;
            return (
              <li key={service.name} className="shrink-0">
                <div className={cn("flex items-center gap-2.5 rounded-md px-2 py-1.5", active ? "bg-cobalt-wash" : "hover:bg-sunken")}>
                  <Checkbox checked={state} onCheckedChange={(v) => toggle(service.endpointIds, v === true)} aria-label={`Include ${service.name}`} />
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left text-sm"
                    onClick={() => setActiveService(active ? null : service.name)}
                    aria-pressed={active}
                    title={active ? "Show all services" : `Show only ${service.name}`}
                  >
                    <span className="truncate">{service.name}</span>
                    <span className="text-xs text-graphite tabular-nums">{service.endpointIds.length}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </aside>

      {/* Endpoint list */}
      <div className="min-w-0">
        <div className="flex items-center gap-2 border-b border-rule px-4 py-2.5">
          <Search className="size-4 text-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by path, name or operation ID"
            aria-label="Filter endpoints"
            className="h-8 flex-1 bg-transparent text-sm placeholder:text-faint focus:outline-none"
          />
          {activeService && (
            <button type="button" className="text-xs text-cobalt hover:underline" onClick={() => setActiveService(null)}>
              Show all services
            </button>
          )}
        </div>

        <div className="scrollbar-thin max-h-[640px] overflow-y-auto">
          {visibleServices.length === 0 && <p className="px-4 py-10 text-center text-sm text-graphite">No endpoints match “{query}”.</p>}
          {visibleServices.map((service) => (
            <section key={service.name} aria-label={service.name}>
              <header className="sticky top-0 z-10 flex items-baseline gap-3 border-b border-rule bg-surface/95 px-4 py-2 backdrop-blur">
                <h4 className="text-[13px] font-semibold">{service.name}</h4>
                {service.description && <p className="truncate text-xs text-graphite">{service.description}</p>}
              </header>
              <ul>
                {service.visible.map((id) => {
                  const endpoint = byId.get(id)!;
                  const expanded = open.has(id);
                  return (
                    <li key={id} className="border-b border-rule/70 last:border-0">
                      <div className={cn("flex items-center gap-3 px-4 py-2", !selected.has(id) && "opacity-55")}>
                        <Checkbox checked={selected.has(id)} onCheckedChange={(v) => toggle([id], v === true)} aria-label={`Include ${endpoint.method} ${endpoint.path}`} />
                        <button
                          type="button"
                          onClick={() =>
                            setOpen((prev) => {
                              const next = new Set(prev);
                              if (next.has(id)) next.delete(id);
                              else next.add(id);
                              return next;
                            })
                          }
                          aria-expanded={expanded}
                          className="group flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <MethodBadge method={endpoint.method} />
                          <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3">
                            <code className={cn("block truncate text-[13px] text-ink", endpoint.deprecated && "line-through decoration-faint")}>{endpoint.path}</code>
                            <span className="block truncate text-xs text-graphite sm:text-[13px]">{endpoint.name !== `${endpoint.method} ${endpoint.path}` ? endpoint.name : ""}</span>
                          </span>
                          {endpoint.deprecated && <span className="hidden rounded border border-rule px-1.5 text-[11px] text-graphite sm:inline">deprecated</span>}
                          <ChevronRight className={cn("size-4 shrink-0 text-faint transition-transform group-hover:text-graphite", expanded && "rotate-90")} />
                        </button>
                      </div>
                      {expanded && <EndpointDetail endpoint={endpoint} schemes={analysis.securitySchemes} />}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
