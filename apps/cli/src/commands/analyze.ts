import chalk from "chalk";
import type { Command } from "commander";
import { createEngine } from "../lib/engine";
import { toConversionOptions } from "../lib/options";
import { banner, createUi, dim, methodBadge, methodBreakdown } from "../lib/ui";
import { addSharedOptions, type ConvertFlags } from "./convert";
import { printWarnings } from "./shared";

interface AnalyzeFlags extends ConvertFlags {
  list?: boolean;
}

export function registerAnalyze(program: Command, version: string) {
  const command = program
    .command("analyze")
    .alias("inspect")
    .description("Inspect a specification: metadata, services, endpoints and auth - without writing files")
    .argument("<source>", "OpenAPI/Swagger URL, Swagger UI URL or path to a JSON/YAML file")
    .option("-l, --list", "list every endpoint")
    .option("--json", "print the full analysis as JSON to stdout")
    .option("-q, --quiet", "only print errors");
  addSharedOptions(command);

  command.action(async (source: string, flags: AnalyzeFlags) => {
    const ui = createUi(flags);
    banner(ui, version);
    const engine = createEngine(flags);
    const analysis = await engine.analyze({ source: source.trim(), options: toConversionOptions(flags), onProgress: (e) => ui.progress(e) });

    if (flags.json) {
      process.stdout.write(`${JSON.stringify(analysis, null, 2)}\n`);
      return;
    }

    const { metadata, statistics, api, discovery } = analysis;
    ui.log();
    ui.log(`  ${chalk.bold(metadata.title)}  ${dim(`v${metadata.version}`)}  ${dim("·")}  ${dim(metadata.rawSpecVersion.startsWith("2") ? `Swagger ${metadata.rawSpecVersion}` : `OpenAPI ${metadata.rawSpecVersion}`)}`);
    if (metadata.description) ui.log(`  ${dim(metadata.description.split("\n")[0]!.slice(0, 120))}`);
    if (discovery.specUrl) ui.log(`  ${dim("Spec:")} ${discovery.specUrl} ${dim(`(${discovery.strategy})`)}`);
    if (discovery.filePath) ui.log(`  ${dim("File:")} ${discovery.filePath}`);
    if (api.servers.length) ui.log(`  ${dim("Base URL:")} ${api.servers[0]!.url}`);
    ui.log();
    ui.log(`  ${chalk.bold(statistics.totalEndpoints)} endpoints ${dim("·")} ${chalk.bold(statistics.totalServices)} services ${dim("·")} ${statistics.deprecatedEndpoints} deprecated`);
    ui.log(`  ${methodBreakdown(statistics)}`);

    if (api.securitySchemes.length) {
      ui.log();
      ui.log(`  ${chalk.bold("Authentication")}`);
      for (const scheme of api.securitySchemes) {
        const detail = scheme.type === "apiKey" ? `${scheme.in} "${scheme.name}"` : scheme.type === "oauth2" ? scheme.flows?.map((f) => f.type).join(", ") : scheme.bearerFormat ?? "";
        ui.log(`  ${dim("·")} ${scheme.key} ${dim(`${scheme.type}${detail ? ` - ${detail}` : ""}`)}`);
      }
    }

    ui.log();
    ui.log(`  ${chalk.bold("Services")}`);
    const width = Math.min(32, Math.max(...api.services.map((s) => s.name.length), 8));
    const byId = new Map(api.endpoints.map((e) => [e.id, e]));
    for (const service of api.services) {
      ui.log(`  ${chalk.bold(service.name.padEnd(width))}  ${dim(`${service.endpointIds.length} endpoint${service.endpointIds.length === 1 ? "" : "s"}`)}`);
      if (flags.list) {
        for (const id of service.endpointIds) {
          const endpoint = byId.get(id)!;
          const name = endpoint.name === `${endpoint.method} ${endpoint.path}` ? "" : dim(endpoint.name);
          ui.log(`    ${methodBadge(endpoint.method)} ${endpoint.deprecated ? chalk.strikethrough(endpoint.path) : endpoint.path}  ${name}`);
        }
      }
    }
    if (!flags.list) ui.log(`  ${dim("Run with --list to see every endpoint.")}`);
    printWarnings(ui, analysis.warnings);
    ui.log();
  });
}
