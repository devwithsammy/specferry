"use client";

import { Check, LoaderCircle, X } from "lucide-react";
import { CONVERSION_STAGES, type ConversionStage } from "@specferry/shared";
import type { StageState } from "@/lib/store";
import { cn } from "@/lib/utils";

const LABELS: Record<ConversionStage, string> = {
  discovering: "Discovering specification",
  parsing: "Parsing API documentation",
  extracting: "Extracting endpoints",
  organizing: "Organising services",
  generating: "Generating collections",
};

/** Stage list driven only by events the engine actually emits. */
export function ProgressStages({ stages, include = CONVERSION_STAGES }: { stages: Record<ConversionStage, StageState>; include?: readonly ConversionStage[] }) {
  return (
    <ol className="relative space-y-0" aria-live="polite">
      {include.map((stage, index) => {
        const state = stages[stage];
        const last = index === include.length - 1;
        return (
          <li key={stage} className="relative flex gap-3 pb-4 last:pb-0">
            {!last && <span aria-hidden="true" className={cn("absolute top-6 left-[11px] h-[calc(100%-20px)] w-px", state.status === "done" ? "bg-cobalt" : "bg-rule")} />}
            <span
              className={cn(
                "relative z-10 grid size-6 shrink-0 place-items-center rounded-full border text-[11px] font-medium",
                state.status === "done" && "border-cobalt bg-cobalt text-on-cobalt",
                state.status === "active" && "border-cobalt bg-surface text-cobalt",
                state.status === "pending" && "border-rule bg-surface text-faint",
                state.status === "failed" && "border-danger bg-danger text-paper",
              )}
            >
              {state.status === "done" ? (
                <Check className="size-3.5" strokeWidth={2.5} />
              ) : state.status === "active" ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : state.status === "failed" ? (
                <X className="size-3.5" strokeWidth={2.5} />
              ) : (
                index + 1
              )}
            </span>
            <div className="min-w-0 pt-0.5">
              <p className={cn("text-sm font-medium", state.status === "pending" ? "text-faint" : "text-ink")}>{LABELS[stage]}</p>
              {state.message && state.status !== "pending" && (
                <p className={cn("truncate text-xs", state.status === "failed" ? "text-danger" : "text-graphite")} title={state.message}>
                  {state.message}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
