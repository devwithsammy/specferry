import { CopyButton } from "@/components/ui/copy-button";

const STEPS = [
  {
    title: "Point Specferry at your docs",
    body: "Paste a Swagger UI page, a Redoc page or a raw JSON/YAML link. Specferry reads the page's configuration (without running its scripts) to find the real spec.",
  },
  {
    title: "Review what it found",
    body: "Every operation is extracted, including the ones without IDs, and grouped by tag. Untick the services or endpoints you don't need.",
  },
  {
    title: "Import and send",
    body: "Download a Postman v2.1 collection, a Bruno collection, or both. Open it, set the token variable, and the first request works.",
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-title" className="scroll-mt-20">
      <h2 id="how-title" className="font-display text-[32px] leading-tight font-semibold tracking-[-0.01em]">
        How it works
      </h2>
      <ol className="mt-8 grid gap-8 md:grid-cols-3">
        {STEPS.map((step, index) => (
          <li key={step.title} className="border-t border-ink pt-4">
            <p className="font-display text-sm font-semibold text-cobalt tabular-nums">Step {index + 1}</p>
            <h3 className="mt-2 text-lg font-semibold">{step.title}</h3>
            <p className="mt-2 max-w-[42ch] text-[15px] text-graphite">{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Command({ command, note }: { command: string; note: string }) {
  return (
    <li className="group">
      <p className="mb-1.5 text-[13px] text-graphite">{note}</p>
      <div className="flex items-center gap-2 rounded-md border border-rule bg-surface pl-3">
        <code className="scrollbar-thin min-w-0 flex-1 overflow-x-auto py-2.5 text-[13px] whitespace-nowrap">
          <span className="select-none text-faint">$ </span>
          {command}
        </code>
        <CopyButton value={command} className="mr-1.5 shrink-0" />
      </div>
    </li>
  );
}

export function CliSection() {
  return (
    <section id="cli" aria-labelledby="cli-title" className="grid scroll-mt-20 grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="max-w-md space-y-3">
        <h2 id="cli-title" className="font-display text-[32px] leading-[1.05] font-semibold tracking-[-0.01em]">
          Your API runs on localhost. So does the CLI.
        </h2>
        <p className="text-graphite">
          A hosted service can't see <code className="text-[13px] text-ink">localhost:4004</code>, and it shouldn't. The Specferry CLI runs the same conversion engine on your
          machine, so docs from a dev server, a VPN or a private network convert just like public ones.
        </p>
        <p className="text-sm text-graphite">Works in CI too: non-interactive, JSON output, meaningful exit codes.</p>
      </div>
      <ul className="space-y-4">
        <Command note="Convert a dev server's Swagger UI into both formats" command="npx specferry convert http://localhost:4004/api/docs/ --format both" />
        <Command note="Convert a local file into a Bruno collection" command="npx specferry convert ./openapi.yaml --format bruno --output ./collections" />
        <Command note="Inspect an API without writing files" command="npx specferry analyze ./openapi.json --list" />
        <Command note="Install it globally" command="npm install -g specferry" />
      </ul>
    </section>
  );
}

const ENGINE_SNIPPET = `import { Specferry } from "@specferry/core";

const specferry = new Specferry();
const result = await specferry.generate({
  source: "https://api.example.com/openapi.json",
  formats: ["postman", "bruno"],
  options: { groupBy: "tag", includeDeprecated: false },
});

for (const file of result.artifacts) {
  await writeFile(file.filename, file.content);
}`;

export function EngineSection() {
  return (
    <section id="engine" aria-labelledby="engine-title" className="grid scroll-mt-20 grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="max-w-md space-y-3">
        <h2 id="engine-title" className="font-display text-[32px] leading-[1.05] font-semibold tracking-[-0.01em]">
          One engine, wherever you need it.
        </h2>
        <p className="text-graphite">
          This site, the API and the CLI all call the same package. Import <code className="text-[13px] text-ink">@specferry/core</code> into a script, a build step or an
          editor extension and get the same collections.
        </p>
      </div>
      <div className="relative rounded-lg border border-rule bg-surface">
        <div className="flex items-center justify-between border-b border-rule px-4 py-1.5">
          <span className="font-mono text-xs text-graphite">convert.ts</span>
          <CopyButton value={ENGINE_SNIPPET} />
        </div>
        <pre className="scrollbar-thin overflow-x-auto p-4 text-[12.5px] leading-[1.7]">{ENGINE_SNIPPET}</pre>
      </div>
    </section>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-rule">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-8 text-sm text-graphite sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <p>Specferry. From API specs to ready-to-use collections.</p>
        <p>Specifications are processed in memory and never stored.</p>
      </div>
    </footer>
  );
}
