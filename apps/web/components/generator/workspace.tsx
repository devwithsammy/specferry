"use client";

import { AlertCircle } from "lucide-react";
import { useGenerator } from "@/lib/store";
import { cliCommand, type GeneratorForm } from "./form-schema";
import { LocalMode } from "./local-mode";
import { ProgressStages } from "./progress-stages";
import { ResultsView } from "./results-view";

const ANALYSIS_STAGES = ["discovering", "parsing", "extracting", "organizing"] as const;

/** Everything below the generator: local hand-off, live progress, errors and results. */
export function Workspace({ values }: { values: GeneratorForm }) {
  const { phase, stages, analysis, error, localUrl, source } = useGenerator();

  if (phase === "idle") return null;

  return (
    <section id="workspace" className="scroll-mt-6">
      {phase === "local" && localUrl && <LocalMode url={localUrl} command={cliCommand(localUrl, values)} />}

      {(phase === "analyzing" || phase === "error") && (
        <div className="grid grid-cols-1 gap-6 rounded-lg border border-rule bg-surface p-5 shadow-panel sm:p-6 md:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
          <div>
            <h2 className="mb-4 font-display text-xl font-semibold">{phase === "error" ? "Conversion stopped" : "Reading your API"}</h2>
            <ProgressStages stages={stages} include={ANALYSIS_STAGES} />
          </div>
          {phase === "error" && error && (
            <div className="space-y-4 md:border-l md:border-rule md:pl-6">
              {error.code === "BLOCKED_ADDRESS" && source?.type === "url" ? (
                <LocalMode
                  url={source.url}
                  command={cliCommand(source.url, values)}
                  reason="This URL resolves to a private or internal address, which the hosted service never fetches. Run the conversion on your own machine with the CLI."
                />
              ) : (
                <div className="flex items-start gap-3" role="alert">
                  <AlertCircle className="mt-0.5 size-5 shrink-0 text-danger" />
                  <div className="space-y-1.5">
                    <p className="font-medium">{error.message}</p>
                    {error.hint && <p className="text-sm text-graphite">{error.hint}</p>}
                    <p className="font-mono text-xs text-faint">{error.code}</p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {phase === "ready" && analysis && <ResultsView analysis={analysis} />}
    </section>
  );
}
