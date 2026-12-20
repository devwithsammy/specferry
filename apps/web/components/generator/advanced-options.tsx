"use client";

import * as Collapsible from "@radix-ui/react-collapsible";
import { ChevronRight } from "lucide-react";
import { Controller, type UseFormReturn } from "react-hook-form";
import type { ReactNode } from "react";
import { HTTP_METHODS } from "@specferry/shared";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { METHOD_STYLE } from "@/lib/methods";
import { cn } from "@/lib/utils";
import type { GeneratorForm } from "./form-schema";

function Field({ label, hint, htmlFor, error, children }: { label: string; hint?: string; htmlFor?: string; error?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? <p className="text-xs text-danger">{error}</p> : hint ? <p className="text-xs text-graphite">{hint}</p> : null}
    </div>
  );
}

const selectClass =
  "h-10 w-full rounded-md border border-rule bg-surface px-3 text-sm text-ink focus-visible:border-cobalt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt/25";

const TOGGLES: Array<{ name: keyof Pick<GeneratorForm, "includeDeprecated" | "includeRequestExamples" | "includeResponseExamples" | "includeDescriptions" | "splitByService">; label: string; hint: string }> = [
  { name: "includeRequestExamples", label: "Request examples", hint: "Pre-fill bodies and parameters" },
  { name: "includeResponseExamples", label: "Response examples", hint: "Saved responses and docs" },
  { name: "includeDescriptions", label: "Descriptions", hint: "Endpoint and parameter docs" },
  { name: "includeDeprecated", label: "Deprecated endpoints", hint: "Keep operations marked deprecated" },
  { name: "splitByService", label: "One collection per service", hint: "Instead of a single collection" },
];

export function AdvancedOptions({ form, open, onOpenChange }: { form: UseFormReturn<GeneratorForm>; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { register, control, watch, formState } = form;
  const authType = watch("authType");
  const errors = formState.errors;

  return (
    <Collapsible.Root open={open} onOpenChange={onOpenChange}>
      <Collapsible.Trigger className="group inline-flex items-center gap-1.5 rounded-md py-1 text-[13px] font-medium text-graphite hover:text-ink">
        <ChevronRight className="size-4 transition-transform group-data-[state=open]:rotate-90" />
        Advanced options
      </Collapsible.Trigger>
      <Collapsible.Content className="overflow-hidden">
        <div className="mt-4 grid gap-x-8 gap-y-6 border-t border-rule pt-6 md:grid-cols-2">
          <div className="space-y-5">
            <Field label="Collection name" hint="Defaults to the API title" htmlFor="collectionName">
              <Input id="collectionName" placeholder="Bookstore API" {...register("collectionName")} />
            </Field>
            <Field label="Collection description" htmlFor="collectionDescription">
              <Textarea id="collectionDescription" rows={2} className="font-sans text-sm" placeholder="Defaults to the API description" {...register("collectionDescription")} />
            </Field>
            <Field label="Folders" htmlFor="groupBy">
              <select id="groupBy" className={selectClass} {...register("groupBy")}>
                <option value="tag">One folder per tag</option>
                <option value="path">One folder per resource path</option>
                <option value="none">No folders</option>
              </select>
            </Field>
            <Field label="Base URL" hint="Overrides the server URL from the spec" htmlFor="baseUrl">
              <Input id="baseUrl" placeholder="https://staging.api.example.com" className="font-mono text-[13px]" {...register("baseUrl")} />
            </Field>
            <Field label="Variables" hint="One name=value per line, added to the collection and environment" htmlFor="variables" error={errors.variables?.message}>
              <Textarea id="variables" rows={3} placeholder={"tenantId=acme\nlocale=en-GB"} aria-invalid={Boolean(errors.variables)} {...register("variables")} />
            </Field>
          </div>

          <div className="space-y-5">
            <fieldset className="space-y-3">
              <legend className="mb-1 text-[13px] font-medium">Include</legend>
              {TOGGLES.map((toggle) => (
                <Controller
                  key={toggle.name}
                  control={control}
                  name={toggle.name}
                  render={({ field }) => (
                    <label className="flex cursor-pointer items-center justify-between gap-4">
                      <span>
                        <span className="block text-sm">{toggle.label}</span>
                        <span className="block text-xs text-graphite">{toggle.hint}</span>
                      </span>
                      <Switch checked={field.value} onCheckedChange={field.onChange} aria-label={toggle.label} />
                    </label>
                  )}
                />
              ))}
            </fieldset>

            <Controller
              control={control}
              name="methods"
              render={({ field }) => (
                <fieldset>
                  <legend className="mb-2 text-[13px] font-medium">Methods</legend>
                  <div className="flex flex-wrap gap-1.5">
                    {HTTP_METHODS.map((method) => {
                      const on = field.value.includes(method);
                      return (
                        <button
                          key={method}
                          type="button"
                          aria-pressed={on}
                          onClick={() => field.onChange(on ? field.value.filter((m) => m !== method) : [...field.value, method])}
                          className={cn(
                            "h-7 rounded-md border px-2 font-mono text-[11.5px] font-medium transition-colors",
                            on ? cn("border-current bg-surface", METHOD_STYLE[method].text) : "border-rule text-graphite hover:border-rule-strong",
                          )}
                        >
                          {method}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-xs text-graphite">{field.value.length ? `Only ${field.value.join(", ")}` : "All methods"}</p>
                </fieldset>
              )}
            />

            <div className="space-y-3">
              <Field label="Authentication" htmlFor="authType">
                <select id="authType" className={selectClass} {...register("authType")}>
                  <option value="inherit">Use the schemes in the spec</option>
                  <option value="bearer">Bearer token</option>
                  <option value="basic">Basic auth</option>
                  <option value="apiKey">API key</option>
                  <option value="none">No authentication</option>
                </select>
              </Field>
              {authType === "bearer" && (
                <Input placeholder="Token (optional, stored as a variable)" aria-label="Bearer token" className="font-mono text-[13px]" {...register("authToken")} />
              )}
              {authType === "basic" && (
                <div className="grid grid-cols-2 gap-2">
                  <Input placeholder="Username" aria-label="Username" {...register("authUsername")} />
                  <Input placeholder="Password" type="password" aria-label="Password" autoComplete="off" {...register("authPassword")} />
                </div>
              )}
              {authType === "apiKey" && (
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <Input placeholder="X-API-Key" aria-label="API key name" aria-invalid={Boolean(errors.apiKeyName)} {...register("apiKeyName")} />
                  <select aria-label="API key location" className={cn(selectClass, "w-28")} {...register("apiKeyIn")}>
                    <option value="header">Header</option>
                    <option value="query">Query</option>
                  </select>
                  <Input placeholder="Value (optional)" aria-label="API key value" className="col-span-2 font-mono text-[13px]" {...register("apiKeyValue")} />
                  {errors.apiKeyName && <p className="col-span-2 text-xs text-danger">{errors.apiKeyName.message}</p>}
                </div>
              )}
            </div>
          </div>
        </div>
      </Collapsible.Content>
    </Collapsible.Root>
  );
}
