import { run } from "./program";

// Restore the cursor if the user hits Ctrl+C while a spinner is running.
process.on("SIGINT", () => {
  process.stderr.write("\u001B[?25h\n");
  process.exit(130);
});

run(process.argv).then((code) => {
  process.exitCode = code;
});
