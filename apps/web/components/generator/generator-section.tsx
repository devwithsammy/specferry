"use client";

import { GeneratorPanel, useGeneratorForm } from "./generator-panel";
import { Workspace } from "./workspace";

export function GeneratorSection() {
  const form = useGeneratorForm();
  const values = form.watch();
  return (
    <>
      <div className="blueprint -mx-5 border-y border-rule px-5 py-8 sm:mx-0 sm:rounded-xl sm:border sm:px-8 sm:py-10">
        <div className="ticks rounded-lg border border-rule-strong bg-surface p-4 shadow-panel sm:p-6">
          <GeneratorPanel form={form} />
        </div>
      </div>
      <div className="mt-10">
        <Workspace values={values} />
      </div>
    </>
  );
}
