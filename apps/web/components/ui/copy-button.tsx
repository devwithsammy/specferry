"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";

export function CopyButton({ value, label = "Copy", className }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          // Clipboard may be unavailable (insecure context); nothing to do.
        }
      }}
      className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-graphite transition-colors hover:bg-sunken hover:text-ink", className)}
      aria-label={copied ? "Copied" : label}
    >
      {copied ? <Check className="size-3.5 text-verdigris" /> : <Copy className="size-3.5" />}
      <span>{copied ? "Copied" : label}</span>
    </button>
  );
}
