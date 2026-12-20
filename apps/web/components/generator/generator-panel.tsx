"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { Braces, FileJson, FolderTree, Link2, LoaderCircle, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { looksLikePrivateHost, type ConversionOptions, type OutputFormat } from "@specferry/shared";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { analyzeSpecification, ApiError, type RemoteSource } from "@/lib/api";
import { useGenerator } from "@/lib/store";
import { cn } from "@/lib/utils";
import { AdvancedOptions } from "./advanced-options";
import { defaultFormValues, formatsFrom, generatorFormSchema, MAX_DOCUMENT_BYTES, optionsFrom, type GeneratorForm } from "./form-schema";

export function useGeneratorForm() {
  return useForm<GeneratorForm>({ resolver: zodResolver(generatorFormSchema), defaultValues: defaultFormValues, mode: "onSubmit" });
}

function FormatToggle({ checked, onChange, icon, title, detail }: { checked: boolean; onChange: (v: boolean) => void; icon: React.ReactNode; title: string; detail: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex items-center gap-2.5 rounded-md border px-3 py-2 text-left transition-colors",
        checked ? "border-cobalt bg-cobalt-wash/60" : "border-rule bg-surface hover:border-rule-strong",
      )}
    >
      <span className={cn("grid size-4 place-items-center rounded-[4px] border", checked ? "border-cobalt bg-cobalt text-on-cobalt" : "border-rule-strong")}>
        {checked && (
          <svg viewBox="0 0 12 12" className="size-2.5" aria-hidden="true">
            <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
      <span className={cn("[&_svg]:size-4", checked ? "text-cobalt" : "text-graphite")}>{icon}</span>
      <span className="leading-tight">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-graphite">{detail}</span>
      </span>
    </button>
  );
}

export function GeneratorPanel({ form }: { form: ReturnType<typeof useGeneratorForm> }) {
  const { startAnalysis, progress, finishAnalysis, fail, showLocal, phase } = useGenerator();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const { register, control, handleSubmit, setValue, watch, formState, setError, clearErrors } = form;
  const mode = watch("mode");
  const fileName = watch("fileName");
  const errors = formState.errors;

  const analysis = useMutation({
    mutationFn: ({ source, options, signal }: { source: RemoteSource; options: ConversionOptions; formats: OutputFormat[]; signal: AbortSignal }) =>
      analyzeSpecification(source, options, progress, signal),
    onMutate: ({ source, options, formats }) => startAnalysis(source, options, formats),
    onSuccess: (result) => finishAnalysis(result),
    onError: (error) => {
      if (error instanceof ApiError && error.code === "ABORTED") return;
      fail(error instanceof ApiError ? error : new ApiError("UNKNOWN", (error as Error).message, 0));
    },
  });

  const onSubmit = handleSubmit((values) => {
    const formats = formatsFrom(values);
    if (values.mode === "url") {
      const url = new URL(values.url);
      if (looksLikePrivateHost(url.hostname)) {
        showLocal(values.url, formats);
        return;
      }
    }
    abortRef.current?.abort();
    abortRef.current = new AbortController();
    const source: RemoteSource = values.mode === "url" ? { type: "url", url: values.url } : { type: "document", content: values.document };
    analysis.mutate({ source, options: optionsFrom(values), formats, signal: abortRef.current.signal });
    requestAnimationFrame(() => document.getElementById("workspace")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  });

  async function readFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_DOCUMENT_BYTES) {
      setError("document", { message: "Specifications larger than 5 MB need the CLI." });
      return;
    }
    clearErrors("document");
    setValue("document", await file.text());
    setValue("fileName", file.name);
  }

  const busy = phase === "analyzing";

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <Controller
        control={control}
        name="mode"
        render={({ field }) => (
          <Tabs value={field.value} onValueChange={(v) => field.onChange(v)}>
            <TabsList aria-label="Specification source">
              <TabsTrigger value="url">
                <Link2 /> URL
              </TabsTrigger>
              <TabsTrigger value="paste">
                <Braces /> Paste
              </TabsTrigger>
              <TabsTrigger value="upload">
                <Upload /> Upload
              </TabsTrigger>
            </TabsList>

            <TabsContent value="url" className="mt-3">
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  {...register("url")}
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://api.example.com/docs  or  http://localhost:4004/api/docs/"
                  aria-label="Swagger UI or OpenAPI URL"
                  aria-invalid={Boolean(errors.url)}
                  className="h-12 flex-1 font-mono text-[14px] sm:text-[15px]"
                />
                <Button type="submit" size="lg" className="sm:w-40" disabled={busy}>
                  {busy ? <LoaderCircle className="animate-spin" /> : null}
                  {busy ? "Reading spec" : "Generate"}
                </Button>
              </div>
              <p className={cn("mt-2 text-xs", errors.url ? "text-danger" : "text-graphite")}>
                {errors.url?.message ?? "Swagger UI pages, Redoc pages and raw JSON or YAML specs all work."}
              </p>
            </TabsContent>

            <TabsContent value="paste" className="mt-3 space-y-2">
              <Textarea
                {...register("document")}
                rows={9}
                spellCheck={false}
                placeholder={'openapi: 3.0.3\ninfo:\n  title: My API\n  version: 1.0.0\npaths:\n  /users:\n    get: …'}
                aria-label="OpenAPI or Swagger document"
                aria-invalid={Boolean(errors.document)}
                className="scrollbar-thin"
              />
              <div className="flex items-center justify-between gap-3">
                <p className={cn("text-xs", errors.document ? "text-danger" : "text-graphite")}>{errors.document?.message ?? "JSON or YAML, Swagger 2.0 or OpenAPI 3.x."}</p>
                <Button type="submit" disabled={busy}>
                  {busy && <LoaderCircle className="animate-spin" />}
                  Generate
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="upload" className="mt-3 space-y-2">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void readFile(e.dataTransfer.files[0]);
                }}
                className={cn(
                  "flex flex-col items-center justify-center gap-2 rounded-md border border-dashed px-6 py-9 text-center transition-colors",
                  dragging ? "border-cobalt bg-cobalt-wash/50" : errors.document ? "border-danger" : "border-rule-strong bg-surface",
                )}
              >
                <FileJson className="size-6 text-graphite" />
                <p className="text-sm">{fileName ? <span className="font-mono">{fileName}</span> : "Drop an openapi.json or .yaml file here"}</p>
                <Button type="button" variant="secondary" size="sm" onClick={() => fileInput.current?.click()}>
                  {fileName ? "Choose another file" : "Choose file"}
                </Button>
                <input ref={fileInput} type="file" accept=".json,.yaml,.yml,application/json,application/yaml,text/yaml" className="sr-only" onChange={(e) => void readFile(e.target.files?.[0])} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className={cn("text-xs", errors.document ? "text-danger" : "text-graphite")}>{errors.document?.message ?? "Files stay in memory; nothing is stored."}</p>
                <Button type="submit" disabled={busy}>
                  {busy && <LoaderCircle className="animate-spin" />}
                  Generate
                </Button>
              </div>
            </TabsContent>
          </Tabs>
        )}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Controller
          control={control}
          name="postman"
          render={({ field }) => <FormatToggle checked={field.value} onChange={field.onChange} icon={<FileJson />} title="Postman" detail="Collection v2.1 JSON" />}
        />
        <Controller
          control={control}
          name="bruno"
          render={({ field }) => <FormatToggle checked={field.value} onChange={field.onChange} icon={<FolderTree />} title="Bruno" detail="Collection folder, zipped" />}
        />
        {errors.postman && <p className="text-xs text-danger">{errors.postman.message}</p>}
      </div>

      <AdvancedOptions form={form} open={advancedOpen} onOpenChange={setAdvancedOpen} />
    </form>
  );
}
