import { ChevronDown, FileText, Folder } from "lucide-react";
import type { HttpMethod } from "@specferry/shared";
import { MethodBadge } from "@/components/generator/method-badge";

const SPEC = `paths:
  /books:
    get:
      tags: [Books]
      summary: List books
      parameters:
        - $ref: "#/components/parameters/Page"
    post:
      tags: [Books]
      summary: Create a book
      requestBody:
        content:
          application/json:
            schema:
              $ref: "#/components/schemas/BookInput"
  /books/{bookId}:
    get:
      tags: [Books]
      summary: Get a book`;

const TREE: Array<{ folder: string; requests: Array<[HttpMethod, string]> }> = [
  {
    folder: "Books",
    requests: [
      ["GET", "List books"],
      ["POST", "Create a book"],
      ["GET", "Get a book"],
      ["PATCH", "Update a book"],
      ["DELETE", "Delete a book"],
      ["PUT", "Upload a cover image"],
    ],
  },
  { folder: "Authors", requests: [["GET", "List authors"]] },
  {
    folder: "Orders",
    requests: [
      ["POST", "Place an order"],
      ["GET", "List my orders"],
    ],
  },
];

/** What a converted spec looks like: the source on the left, the collection it becomes on the right. */
export function ExamplePreview() {
  return (
    <section aria-labelledby="preview-title" className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start">
      <div className="max-w-md space-y-3 lg:pt-4">
        <h2 id="preview-title" className="font-display text-[32px] leading-[1.05] font-semibold tracking-[-0.01em]">
          Every operation becomes a request you can send.
        </h2>
        <p className="text-graphite">
          Tags become folders. Path, query and header parameters land where your client expects them. Bodies are pre-filled from the spec's examples, and auth is wired
          to variables so no secret is ever written into a request.
        </p>
        <p className="text-sm text-graphite">Shown: the Bookstore example from the repository.</p>
      </div>

      <div className="grid grid-cols-1 overflow-hidden rounded-lg border border-rule bg-surface shadow-panel md:grid-cols-2">
        <div className="border-b border-rule md:border-r md:border-b-0">
          <p className="border-b border-rule px-4 py-2 font-mono text-xs text-graphite">openapi.yaml</p>
          <pre className="scrollbar-thin max-h-[380px] overflow-auto p-4 text-[12px] leading-[1.7] text-graphite">{SPEC}</pre>
        </div>
        <div>
          <p className="border-b border-rule px-4 py-2 text-xs text-graphite">Bookstore API collection</p>
          <ul className="p-2 text-[13px]">
            {TREE.map((node) => (
              <li key={node.folder}>
                <p className="flex items-center gap-1.5 rounded px-2 py-1.5 font-medium">
                  <ChevronDown className="size-3.5 text-faint" />
                  <Folder className="size-3.5 text-graphite" />
                  {node.folder}
                </p>
                <ul className="ml-[22px] border-l border-rule pl-2">
                  {node.requests.map(([method, name]) => (
                    <li key={name} className="flex items-center gap-1 rounded px-2 py-1">
                      <MethodBadge method={method} />
                      <span className="truncate">{name}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
            <li className="mt-1 flex items-center gap-1.5 px-2 py-1.5 text-graphite">
              <FileText className="size-3.5" />
              environments/Default.bru
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
