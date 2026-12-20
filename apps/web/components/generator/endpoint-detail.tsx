import { Lock, LockOpen } from "lucide-react";
import type { AuthenticationDefinition } from "@specferry/shared";
import type { EndpointSummary } from "@/lib/api";
import { cn } from "@/lib/utils";

function format(value: unknown): string {
  if (value === undefined) return "";
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

const AUTH_LABEL: Record<AuthenticationDefinition["type"], string> = {
  bearer: "Bearer token",
  basic: "Basic auth",
  apiKey: "API key",
  oauth2: "OAuth 2.0",
  openIdConnect: "OpenID Connect",
  digest: "Digest auth",
  unsupported: "Unsupported scheme",
};

export function EndpointDetail({ endpoint, schemes }: { endpoint: EndpointSummary; schemes: AuthenticationDefinition[] }) {
  const byKey = new Map(schemes.map((s) => [s.key, s]));
  const body = endpoint.requestBody?.contents[0];
  const auth = endpoint.security.map((req) =>
    req.schemes
      .map((s) => {
        const scheme = byKey.get(s.key);
        const label = scheme ? AUTH_LABEL[scheme.type] : s.key;
        const where = scheme?.type === "apiKey" ? ` (${scheme.in} ${scheme.name})` : "";
        return `${label}${where}${s.scopes.length ? `, scopes ${s.scopes.join(" ")}` : ""}`;
      })
      .join(" and "),
  );

  return (
    <div className="space-y-5 border-t border-rule bg-sunken/60 px-4 py-4 sm:pl-[92px]">
      {endpoint.description && <p className="max-w-[70ch] whitespace-pre-line text-sm text-graphite">{endpoint.description}</p>}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-graphite">
        <span className="inline-flex items-center gap-1.5">
          {auth.length ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
          {auth.length ? auth.filter(Boolean).join(" or ") || "No authentication" : "No authentication"}
        </span>
        {endpoint.operationId && (
          <span>
            Operation ID <code className="text-ink">{endpoint.operationId}</code>
          </span>
        )}
      </div>

      {endpoint.parameters.length > 0 && (
        <div>
          <h4 className="mb-2 text-[13px] font-medium">Parameters</h4>
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full min-w-[520px] text-left text-[13px]">
              <thead className="text-xs text-graphite">
                <tr className="border-b border-rule">
                  <th className="py-1.5 pr-4 font-normal">Name</th>
                  <th className="py-1.5 pr-4 font-normal">In</th>
                  <th className="py-1.5 pr-4 font-normal">Type</th>
                  <th className="py-1.5 font-normal">Example</th>
                </tr>
              </thead>
              <tbody>
                {endpoint.parameters.map((p) => (
                  <tr key={`${p.in}:${p.name}`} className="border-b border-rule/60 align-top last:border-0">
                    <td className="py-1.5 pr-4">
                      <code className={cn(p.deprecated && "line-through")}>{p.name}</code>
                      {p.required && <span className="ml-1 text-danger" title="Required">*</span>}
                      {p.description && <p className="mt-0.5 max-w-[40ch] text-xs text-graphite">{p.description}</p>}
                    </td>
                    <td className="py-1.5 pr-4 text-graphite">{p.in}</td>
                    <td className="py-1.5 pr-4 font-mono text-xs text-graphite">{p.type ?? "string"}</td>
                    <td className="py-1.5 font-mono text-xs">{p.example !== undefined && p.example !== "" ? format(p.example).slice(0, 80) : <span className="text-faint">none</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {endpoint.requestBody && (
        <div>
          <h4 className="mb-2 flex flex-wrap items-baseline gap-x-2 text-[13px] font-medium">
            Request body
            <span className="font-mono text-xs font-normal text-graphite">{endpoint.requestBody.contents.map((c) => c.mediaType).join(", ")}</span>
            {endpoint.requestBody.required && <span className="text-xs font-normal text-graphite">required</span>}
          </h4>
          {body?.example !== undefined && (
            <pre className="scrollbar-thin max-h-72 overflow-auto rounded-md border border-rule bg-surface p-3 text-[12.5px] leading-relaxed">{format(body.example)}</pre>
          )}
          {body && !body.exampleFromSpec && body.example !== undefined && <p className="mt-1 text-xs text-graphite">Generated from the schema.</p>}
        </div>
      )}

      {endpoint.responses.length > 0 && (
        <div>
          <h4 className="mb-2 text-[13px] font-medium">Responses</h4>
          <ul className="space-y-1 text-[13px]">
            {endpoint.responses.map((r) => (
              <li key={r.status} className="flex gap-3">
                <code className={cn("w-14 shrink-0", r.status.startsWith("2") ? "text-verdigris" : r.status.startsWith("4") || r.status.startsWith("5") ? "text-danger" : "text-graphite")}>
                  {r.status}
                </code>
                <span className="text-graphite">{r.description ?? "No description"}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
