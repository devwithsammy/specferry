import type { HttpMethod } from "@specferry/shared";

/** Method colours reuse the palette so badges never overpower the interface. */
export const METHOD_STYLE: Record<HttpMethod, { text: string; bar: string }> = {
  GET: { text: "text-verdigris", bar: "bg-verdigris" },
  POST: { text: "text-cobalt", bar: "bg-cobalt" },
  PUT: { text: "text-violet", bar: "bg-violet" },
  PATCH: { text: "text-amber", bar: "bg-amber" },
  DELETE: { text: "text-danger", bar: "bg-danger" },
  OPTIONS: { text: "text-graphite", bar: "bg-graphite" },
  HEAD: { text: "text-graphite", bar: "bg-faint" },
  TRACE: { text: "text-graphite", bar: "bg-rule-strong" },
};

export const METHOD_ORDER: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD", "TRACE"];
