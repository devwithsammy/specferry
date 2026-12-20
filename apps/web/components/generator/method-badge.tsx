import type { HttpMethod } from "@specferry/shared";
import { METHOD_STYLE } from "@/lib/methods";
import { cn } from "@/lib/utils";

export function MethodBadge({ method, className }: { method: HttpMethod; className?: string }) {
  return (
    <span className={cn("inline-block w-[52px] shrink-0 font-mono text-[11.5px] font-medium tracking-tight", METHOD_STYLE[method].text, className)}>
      {method === "DELETE" ? "DEL" : method === "OPTIONS" ? "OPT" : method}
    </span>
  );
}
