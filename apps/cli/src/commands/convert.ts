import chalk from "chalk";
import { checkbox, input } from "@inquirer/prompts";
import type { Command } from "commander";
import { bundleArtifacts, type OutputFormat } from "@specferry/core";
import { createEngine } from "../lib/engine";
import { collect, parseFormats, toConversionOptions, type SharedFlags } from "../lib/options";
import { displayPath, writeArtifacts } from "../lib/output";
import { accent, banner, createUi, dim, methodBreakdown, size } from "../lib/ui";
import { printWarnings } from "./shared";

export interface ConvertFlags extends SharedFlags {
  format?: string;
  output: string;
  brunoZip?: boolean;
  zip?: boolean;
  force?: boolean;
  json?: boolean;
  quiet?: boolean;
  interactive?: boolean;
}

export function addSharedOptions(command: Command): Command {
  return command
    .option("-n, --name <name>", "collection name (defaults to the API title)")
    .option("--description <text>", "collection description")
    .option("-g, --group-by <mode>", "organise requests into folders by: tag, path or none", "tag")
    .option("--split", "emit one collection per service instead of a single collection")
    .option("--no-deprecated", "exclude deprecated endpoints")
    .option("--no-examples", "do not pre-fill requests with generated examples")
    .option("--no-response-examples", "do not include response examples")
    .option("--no-descriptions", "omit descriptions and docs")
    .option("--base-url <url>", "override the baseUrl variable")
    .option("--var <name=value>", "add a collection/environment variable (repeatable)", collect, [])
    .option("--auth <type>", "auth to apply: inherit (from spec), none, bearer, basic, apikey")
    .option("--token <token>", "bearer token value (implies --auth bearer)")
    .option("--username <username>", "basic auth username")
    .option("--password <password>", "basic auth password")
    .option("--api-key-name <name>", "API key header/query name (with --auth apikey)")
    .option("--api-key-in <location>", "API key location: header or query", "header")
    .option("--api-key-value <value>", "API key value")
    .option("-m, --methods <list>", "only include these HTTP methods, e.g. GET,POST")
    .option("-s, --services <list>", "only include these services/tags (comma separated)")
    .option("-e, --endpoints <list>", 'only include these endpoint ids, e.g. "get /users,post /users"')
    .option("--env <name>", "name of the generated Bruno environment", "Default")
    .option("-H, --header <header>", 'HTTP header for fetching protected docs, e.g. "Authorization: Bearer x" (repeatable)', collect, [])
    .option("--timeout <ms>", "request timeout in milliseconds", "15000")
    .option("--strict-network", "refuse private/local network addresses (SSRF-safe mode)");
}

export function registerConvert(program: Command, version: string) {
  const command = program
    .command("convert")
    .description("Generate Postman and/or Bruno collections from a spec URL, Swagger UI page or local file")
    .argument("[source]", "OpenAPI/Swagger URL, Swagger UI URL (localhost works) or path to a JSON/YAML file")
    .option("-f, --format <format>", "postman, bruno or both", "both")
    .option("-o, --output <dir>", "output directory", "./collections")
    .option("--bruno-zip", "write the Bruno collection as a .zip instead of a folder")
    .option("--zip", "bundle every generated file into a single .zip")
    .option("--force", "overwrite existing files")
    .option("--json", "print a machine-readable summary to stdout")
    .option("-q, --quiet", "only print errors")
    .option("-i, --interactive", "prompt for format, name and output directory");
  addSharedOptions(command);

  command.addHelpText(
    "after",
    `
Examples:
  $ specferry convert https://petstore3.swagger.io/api/v3/openapi.json
  $ specferry convert http://localhost:4004/api/docs/ --format both
  $ specferry convert ./openapi.yaml --format bruno --output ./collections
  $ specferry convert ./openapi.json -f postman --methods GET,POST --services users
  $ specferry convert http://localhost:3000/api -H "Authorization: Bearer $TOKEN" --force --json`,
  );

  command.action(async (sourceArg: string | undefined, flags: ConvertFlags) => {
    const ui = createUi(flags);
    let source = sourceArg;
    let formats: OutputFormat[] = parseFormats(flags.format);
    const promptable = ui.interactive && process.stdin.isTTY;

    if (!source && promptable) {
      source = await input({ message: "Swagger/OpenAPI URL or file path", validate: (v) => (v.trim() ? true : "Enter a URL or path") });
    }
    if (!source) {
      command.error("error: missing required argument 'source'", { exitCode: 2 });
      return;
    }

    if (flags.interactive && promptable) {
      formats = (await checkbox({
        message: "Formats",
        choices: [
          { name: "Postman (v2.1 collection)", value: "postman", checked: formats.includes("postman") },
          { name: "Bruno (collection folder)", value: "bruno", checked: formats.includes("bruno") },
        ],
        validate: (choices) => (choices.length ? true : "Pick at least one format"),
      })) as OutputFormat[];
      flags.name = (await input({ message: "Collection name (blank = API title)", default: flags.name ?? "" })) || undefined;
      flags.output = await input({ message: "Output directory", default: flags.output });
    }

    banner(ui, version);
    const engine = createEngine(flags);
    const result = await engine.generate({ source: source.trim(), formats, options: toConversionOptions(flags), onProgress: (e) => ui.progress(e) });

    const artifacts = flags.zip && result.artifacts.length ? [bundleArtifacts(result.artifacts, flags.name ?? result.metadata.title)] : result.artifacts;
    const written = await writeArtifacts(artifacts, { outputDir: flags.output, brunoZip: Boolean(flags.brunoZip || flags.zip), force: Boolean(flags.force) });

    if (flags.json) {
      process.stdout.write(
        `${JSON.stringify(
          {
            success: true,
            metadata: result.metadata,
            discovery: result.discovery,
            statistics: result.statistics,
            outputs: written,
            warnings: result.warnings,
            durationMs: result.durationMs,
          },
          null,
          2,
        )}\n`,
      );
      return;
    }

    const { metadata, statistics } = result;
    ui.log();
    ui.log(`  ${chalk.bold(metadata.title)}  ${dim(`v${metadata.version}`)}  ${dim("·")}  ${dim(metadata.rawSpecVersion.startsWith("2") ? `Swagger ${metadata.rawSpecVersion}` : `OpenAPI ${metadata.rawSpecVersion}`)}`);
    ui.log(`  ${chalk.bold(statistics.totalEndpoints)} endpoints ${dim("·")} ${chalk.bold(statistics.totalServices)} services${statistics.excludedEndpoints ? dim(` · ${statistics.excludedEndpoints} filtered out`) : ""}`);
    ui.log(`  ${methodBreakdown(statistics)}`);
    ui.log();
    ui.log(`  ${chalk.bold("Files")}`);
    for (const output of written) {
      const label = output.kind === "folder" ? dim(`Bruno collection · ${output.files} files`) : size(output.bytes);
      ui.log(`  ${accent("→")} ${displayPath(output.path)}${output.kind === "folder" ? "/" : ""}  ${label}`);
    }
    printWarnings(ui, result.warnings);
    ui.log();
    const hints: string[] = [];
    if (written.some((w) => w.format === "postman")) hints.push(`Postman ${dim("→ Import → select the .json file")}`);
    if (written.some((w) => w.format === "bruno" && w.kind === "folder")) hints.push(`Bruno ${dim("→ Open Collection → select the folder")}`);
    if (written.some((w) => w.format === "bruno" && w.kind === "file")) hints.push(`Bruno ${dim("→ unzip, then Open Collection")}`);
    if (hints.length) ui.log(`  ${dim("Next:")} ${hints.join(dim("   ·   "))}`);
    ui.log(`  ${dim(`Done in ${(result.durationMs / 1000).toFixed(2)}s`)}`);
    ui.log();
  });
}
