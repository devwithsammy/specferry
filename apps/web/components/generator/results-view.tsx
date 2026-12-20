"use client";

import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, ChevronRight, Download, LoaderCircle, RotateCcw } from "lucide-react";
import { useState } from "react";
import { formatBytes, type HttpMethod, type OutputFormat } from "@specferry/shared";
import { Button } from "@/components/ui/button";
import { ApiError, generateCollections, saveFile, type Analysis } from "@/lib/api";
import { METHOD_ORDER, METHOD_STYLE } from "@/lib/methods";
import { useGenerator } from "@/lib/store";
import { cn, pluralize } from "@/lib/utils";
import { EndpointExplorer } from "./endpoint-explorer";

function MethodBar({ methods, total }: { methods: Partial<Record<HttpMethod, number>>; total: number }) {
  const entries = METHOD_ORDER.filter((m) => methods[m]).map((m) => [m, methods[m]!] as const);
  return (
    <div className="space-y-2.5">
      <div className="flex h-2 overflow-hidden rounded-full bg-sunken" role="img" aria-label={entries.map(([m, n]) => `${n} ${m}`).join(", ")}>
        {entries.map(([method, count]) => (
          <span key={method} className={METHOD_STYLE[method].bar} style={{ width: `${(count / Math.max(total, 1)) * 100}%` }} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
        {entries.map(([method, count]) => (
          <li key={method} className="flex items-baseline gap-1.5">
            <span className={cn("font-mono text-xs font-medium", METHOD_STYLE[method].text)}>{method}</span>
            <span className="tabular-nums">{count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <div>
      <p className="font-display text-[28px] leading-none font-semibold tabular-nums sm:text-[34px]">{value}</p>
      <p className="mt-1.5 text-[13px] text-graphite">{label}</p>
    </div>
  );
}

const FORMAT_LABEL: Record<OutputFormat, string> = { postman: "Postman", bruno: "Bruno" };

export function ResultsView({ analysis }: { analysis: Analysis }) {
  const { source, options, formats, setFormats, selected, progress, reset } = useGenerator();
  const [warningsOpen, setWarningsOpen] = useState(false);
  const [saved, setSaved] = useState<{ filename: string; size: number } | null>(null);
  const { metadata, statistics, servers, warnings } = analysis;
  const selectedCount = selected.size;
  const total = analysis.endpoints.length;

  const download = useMutation({
    mutationFn: async () => {
      if (!source) throw new ApiError("NO_SOURCE", "Start a new conversion.", 0);
      progress({ stage: "generating", status: "started", message: "Generating collections" });
      const endpointIds = selectedCount === total ? undefined : [...selected];
      return generateCollections(source, formats, { ...options, ...(endpointIds ? { endpointIds } : {}) });
    },
    onSuccess: (file) => {
      progress({ stage: "generating", status: "completed", message: `Generated ${file.filename}` });
      saveFile(file);
      setSaved({ filename: file.filename, size: file.blob.size });
    },
  });

  const toggleFormat = (format: OutputFormat) => {
    const next = formats.includes(format) ? formats.filter((f) => f !== format) : [...formats, format];
    if (next.length) setFormats(next);
  };
  const error = download.error instanceof ApiError ? download.error : download.error ? new ApiError("UNKNOWN", (download.error as Error).message, 0) : null;

  return (
    <div className="space-y-8">
      {/* API summary */}
      <header className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="font-display text-3xl font-semibold tracking-[-0.01em] sm:text-4xl">{metadata.title}</h2>
            <span className="rounded border border-rule px-1.5 py-0.5 font-mono text-xs text-graphite">v{metadata.version}</span>
            <span className="text-sm text-graphite">{metadata.rawSpecVersion.startsWith("2") ? `Swagger ${metadata.rawSpecVersion}` : `OpenAPI ${metadata.rawSpecVersion}`}</span>
          </div>
          {metadata.description && <p className="line-clamp-3 max-w-[72ch] text-[15px] whitespace-pre-line text-graphite">{metadata.description}</p>}
          {servers[0] && (
            <p className="text-[13px] text-graphite">
              Base URL <code className="text-ink">{options.baseUrl || servers[0].url}</code>
            </p>
          )}
        </div>
        <Button variant="secondary" size="sm" onClick={reset} className="self-start">
          <RotateCcw /> Start over
        </Button>
      </header>

      {/* Numbers */}
      <div className="grid grid-cols-3 gap-6 border-y border-rule py-6 sm:grid-cols-[auto_auto_auto_1fr] sm:gap-12">
        <Stat value={statistics.totalEndpoints} label={statistics.totalEndpoints === 1 ? "endpoint" : "endpoints"} />
        <Stat value={statistics.totalServices} label={statistics.totalServices === 1 ? "service" : "services"} />
        <Stat value={statistics.securitySchemes} label={statistics.securitySchemes === 1 ? "auth scheme" : "auth schemes"} />
        <div className="col-span-3 self-center sm:col-span-1">
          <MethodBar methods={statistics.methods} total={statistics.totalEndpoints} />
        </div>
      </div>

      {warnings.length > 0 && (
        <div className="rounded-md border border-amber/40 bg-amber/5">
          <button type="button" onClick={() => setWarningsOpen((v) => !v)} aria-expanded={warningsOpen} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm">
            <AlertTriangle className="size-4 text-amber" />
            <span className="flex-1">{pluralize(warnings.length, "note")} about this specification</span>
            <ChevronRight className={cn("size-4 text-graphite transition-transform", warningsOpen && "rotate-90")} />
          </button>
          {warningsOpen && (
            <ul className="space-y-1 border-t border-amber/30 px-4 py-3 text-[13px] text-graphite">
              {warnings.map((w, i) => (
                <li key={i}>{w.message}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <EndpointExplorer analysis={analysis} />

      {/* Export */}
      <div className="sticky bottom-4 z-20">
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-rule-strong bg-surface/95 p-3 shadow-panel backdrop-blur sm:flex-nowrap sm:gap-4 sm:pl-5">
          <div className="min-w-0 flex-1 text-sm">
            {error ? (
              <p className="text-danger" role="alert">
                {error.message}
              </p>
            ) : saved && !download.isPending ? (
              <p>
                Downloaded <span className="font-mono text-[13px]">{saved.filename}</span> <span className="text-graphite">({formatBytes(saved.size)})</span>
              </p>
            ) : (
              <>
                <p>
                  <span className="font-medium tabular-nums">{selectedCount}</span> <span className="text-graphite">of {pluralize(total, "endpoint")} selected</span>
                </p>
                {formats.length === 2 && <p className="hidden text-xs text-graphite md:block">Both formats arrive in one .zip with a postman and a bruno folder.</p>}
              </>
            )}
          </div>
          <div className="flex items-center gap-2" role="group" aria-label="Formats">
            {(["postman", "bruno"] as const).map((format) => (
              <button
                key={format}
                type="button"
                aria-pressed={formats.includes(format)}
                onClick={() => toggleFormat(format)}
                className={cn(
                  "h-9 rounded-md border px-3 text-[13px] font-medium transition-colors",
                  formats.includes(format) ? "border-cobalt bg-cobalt-wash/60 text-ink" : "border-rule text-graphite hover:border-rule-strong",
                )}
              >
                {FORMAT_LABEL[format]}
              </button>
            ))}
          </div>
          <Button size="lg" disabled={selectedCount === 0 || download.isPending} onClick={() => download.mutate()} className="w-full sm:w-auto sm:min-w-52">
            {download.isPending ? <LoaderCircle className="animate-spin" /> : <Download />}
            {download.isPending ? "Generating" : formats.length === 2 ? "Download both" : `Download ${FORMAT_LABEL[formats[0]!]}`}
          </Button>
        </div>
      </div>
    </div>
  );
}
