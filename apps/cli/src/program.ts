import chalk from "chalk";
import { Command, CommanderError } from "commander";
import { SPECFERRY_VERSION, isSpecferryError, loadSpecificationForDiscovery } from "./lib/core-bridge";
import { CliError, EXIT, exitCodeFor } from "./lib/exit-codes";
import { createEngine } from "./lib/engine";
import { banner, createUi, dim } from "./lib/ui";
import { registerAnalyze } from "./commands/analyze";
import { registerConvert } from "./commands/convert";

export function createProgram(): Command {
  const program = new Command();
  program
    .name("specferry")
    .description("From API specs to ready-to-use collections.\nConvert Swagger/OpenAPI documentation into Postman and Bruno collections - locally.")
    .version(SPECFERRY_VERSION, "-v, --version")
    .showHelpAfterError("(run with --help for usage)")
    .configureOutput({ outputError: (str, write) => write(chalk.red(str)) });

  registerConvert(program, SPECFERRY_VERSION);
  registerAnalyze(program, SPECFERRY_VERSION);

  program
    .command("discover")
    .description("Find the OpenAPI document behind a Swagger UI / docs URL and print its location")
    .argument("<url>", "docs or spec URL")
    .option("--json", "print JSON to stdout")
    .option("-H, --header <header>", "HTTP header for protected docs (repeatable)", (v: string, p: string[] = []) => [...p, v], [])
    .option("--strict-network", "refuse private/local network addresses")
    .action(async (url: string, flags: { json?: boolean; header?: string[]; strictNetwork?: boolean }) => {
      const ui = createUi(flags);
      banner(ui, SPECFERRY_VERSION);
      const engine = createEngine(flags);
      const loaded = await loadSpecificationForDiscovery(engine, url, (e) => ui.progress(e));
      if (flags.json) {
        process.stdout.write(`${JSON.stringify({ ...loaded.discovery, title: loaded.api.metadata.title, version: loaded.api.metadata.version }, null, 2)}\n`);
        return;
      }
      ui.log();
      ui.log(`  ${chalk.bold(loaded.api.metadata.title)} ${dim(`v${loaded.api.metadata.version}`)}`);
      ui.log(`  ${dim("Spec URL:")} ${loaded.discovery.specUrl ?? dim("(inline document)")}`);
      ui.log(`  ${dim("Strategy:")} ${loaded.discovery.strategy}`);
      if (loaded.discovery.candidates.length > 1) {
        ui.log(`  ${dim("Other specs:")}`);
        for (const candidate of loaded.discovery.candidates) ui.log(`    ${dim("·")} ${candidate.name ?? ""} ${candidate.url}`);
      }
      ui.log();
      // Machine-friendly line on stdout so `$(specferry discover …)` works in scripts.
      if (!process.stdout.isTTY && loaded.discovery.specUrl) process.stdout.write(`${loaded.discovery.specUrl}\n`);
    });

  return program;
}

/** Runs the CLI and returns the exit code (never throws). */
export async function run(argv: string[]): Promise<number> {
  const program = createProgram();
  program.exitOverride();
  try {
    await program.parseAsync(argv);
    return EXIT.OK;
  } catch (error) {
    if (error instanceof CommanderError) {
      // --help / --version exit with code 0.
      return error.exitCode === 0 ? EXIT.OK : EXIT.USAGE;
    }
    const write = (line = "") => process.stderr.write(`${line}\n`);
    write();
    if (error instanceof CliError) {
      write(`  ${chalk.red("✖")} ${error.message}`);
      if (error.hint) write(`  ${dim(error.hint)}`);
      write();
      return error.exitCode;
    }
    if (isSpecferryError(error)) {
      write(`  ${chalk.red("✖")} ${error.message}`);
      if (error.hint) write(`  ${dim(error.hint.replace("Run the Specferry CLI on your machine instead: npx specferry convert <url>", "Remove --strict-network to allow local addresses."))}`);
      const tried = (error.details as { tried?: string[] } | undefined)?.tried;
      if (tried?.length) {
        write(`  ${dim("Tried:")}`);
        for (const url of tried.slice(0, 8)) write(`    ${dim("·")} ${dim(url)}`);
      }
      write(`  ${dim(`(${error.code})`)}`);
      write();
      return exitCodeFor(error.code);
    }
    if ((error as Error)?.name === "ExitPromptError") {
      write(`  ${dim("Cancelled.")}`);
      return EXIT.USAGE;
    }
    write(`  ${chalk.red("✖")} Unexpected error: ${(error as Error)?.stack ?? String(error)}`);
    write();
    return EXIT.UNEXPECTED;
  }
}
