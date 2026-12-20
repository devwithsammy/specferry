"use client";

import { Laptop } from "lucide-react";
import { CopyButton } from "@/components/ui/copy-button";

/**
 * Shown when the URL points at localhost or a private network. The hosted
 * service can't reach it (and refuses to, by design), so the same engine runs
 * on the user's machine through the CLI.
 */
export function LocalMode({ url, command, reason }: { url: string; command: string; reason?: string }) {
  return (
    <section aria-live="polite" className="rounded-lg border border-cobalt/40 bg-surface p-5 shadow-panel sm:p-6">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-cobalt-wash text-cobalt">
          <Laptop className="size-4" />
        </span>
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <h2 className="font-display text-xl font-semibold">Convert this one on your machine</h2>
            <p className="mt-1 max-w-[62ch] text-sm text-graphite">
              {reason ?? (
                <>
                  <span className="font-mono text-ink">{new URL(url).host}</span> is on your local network, so our servers can't reach it. The Specferry CLI runs the same
                  engine locally and writes the collections straight to disk.
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 overflow-hidden rounded-md border border-rule bg-sunken pl-3">
            <code className="scrollbar-thin min-w-0 flex-1 overflow-x-auto whitespace-nowrap py-2.5 text-[13px]">
              <span className="select-none text-faint">$ </span>
              {command}
            </code>
            <CopyButton value={command} className="mr-1.5 shrink-0" />
          </div>
          <p className="text-xs text-graphite">Needs Node.js 20 or later. Files are written to ./collections; add --output to change it.</p>
        </div>
      </div>
    </section>
  );
}
