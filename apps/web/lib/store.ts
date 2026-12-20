"use client";

import { create } from "zustand";
import { CONVERSION_STAGES, type ConversionOptions, type ConversionStage, type OutputFormat, type ProgressEvent } from "@specferry/shared";
import type { Analysis, ApiError, RemoteSource } from "./api";

export type StageState = { status: "pending" | "active" | "done" | "failed"; message?: string };
export type Phase = "idle" | "analyzing" | "ready" | "error" | "local";

const freshStages = (): Record<ConversionStage, StageState> =>
  Object.fromEntries(CONVERSION_STAGES.map((s) => [s, { status: "pending" }])) as Record<ConversionStage, StageState>;

interface GeneratorState {
  phase: Phase;
  source?: RemoteSource;
  /** Options used for the current analysis (reused for generation). */
  options: ConversionOptions;
  formats: OutputFormat[];
  stages: Record<ConversionStage, StageState>;
  analysis?: Analysis;
  error?: ApiError;
  /** URL the user entered that only the CLI can reach. */
  localUrl?: string;
  selected: Set<string>;

  startAnalysis(source: RemoteSource, options: ConversionOptions, formats: OutputFormat[]): void;
  progress(event: ProgressEvent): void;
  finishAnalysis(analysis: Analysis): void;
  fail(error: ApiError): void;
  showLocal(url: string, formats: OutputFormat[]): void;
  setFormats(formats: OutputFormat[]): void;
  toggle(ids: string[], on: boolean): void;
  selectAll(on: boolean): void;
  reset(): void;
}

export const useGenerator = create<GeneratorState>((set, get) => ({
  phase: "idle",
  options: {},
  formats: ["postman", "bruno"],
  stages: freshStages(),
  selected: new Set(),

  startAnalysis: (source, options, formats) =>
    set({ phase: "analyzing", source, options, formats, stages: freshStages(), analysis: undefined, error: undefined, localUrl: undefined }),

  progress: (event) =>
    set((state) => {
      const stages = { ...state.stages };
      stages[event.stage] = { status: event.status === "started" ? "active" : "done", message: event.message };
      // When cached results skip "started", earlier stages are implicitly done.
      if (event.status === "completed") {
        for (const stage of CONVERSION_STAGES) {
          if (stage === event.stage) break;
          if (stages[stage].status !== "done") stages[stage] = { ...stages[stage], status: "done" };
        }
      }
      return { stages };
    }),

  finishAnalysis: (analysis) => set({ phase: "ready", analysis, selected: new Set(analysis.endpoints.map((e) => e.id)) }),

  fail: (error) =>
    set((state) => {
      const stages = { ...state.stages };
      const active = CONVERSION_STAGES.find((s) => stages[s].status === "active") ?? CONVERSION_STAGES.find((s) => stages[s].status === "pending");
      if (active) stages[active] = { status: "failed", message: error.message };
      return { phase: state.phase === "ready" ? "ready" : "error", error, stages };
    }),

  showLocal: (url, formats) => set({ phase: "local", localUrl: url, formats, analysis: undefined, error: undefined }),

  setFormats: (formats) => set({ formats }),

  toggle: (ids, on) =>
    set((state) => {
      const selected = new Set(state.selected);
      for (const id of ids) (on ? selected.add(id) : selected.delete(id));
      return { selected };
    }),

  selectAll: (on) => set({ selected: on ? new Set(get().analysis?.endpoints.map((e) => e.id) ?? []) : new Set() }),

  reset: () => set({ phase: "idle", stages: freshStages(), analysis: undefined, error: undefined, localUrl: undefined, source: undefined }),
}));
