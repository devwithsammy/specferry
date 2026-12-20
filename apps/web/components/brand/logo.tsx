import { cn } from "@/lib/utils";

/**
 * Specferry mark: an opening brace (the spec) resolving into three stacked
 * request lines (the collection). Drawn as one stroke family so it reads at 16px.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={cn("size-7", className)}>
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="7" className="fill-cobalt" />
      <path
        d="M12 8.5c-2 0-3 1-3 3v2.2c0 1.1-.7 1.8-1.8 1.8 1.1 0 1.8.7 1.8 1.8v2.2c0 2 1 3 3 3"
        stroke="var(--on-cobalt)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M15.5 11h8M15.5 16h5.5M15.5 21h7" stroke="var(--on-cobalt)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="font-display text-[21px] font-semibold tracking-[-0.01em] text-ink">Specferry</span>
    </span>
  );
}
