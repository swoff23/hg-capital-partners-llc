#!/usr/bin/env node
// npm run test:devices (and :dark, :known): runs the device check, then deletes
// the production build it made in .next-devices. That build and its cache are
// 0.4 to 2 GB per worktree, and nothing reads them after the run: the commit
// gate reads device-report/last-run.json, which stays.
//
// DEVICES_KEEP_BUILD=1 keeps the build, for zero-pixel-proof's css step.
// Arguments pass through to `playwright test`, and so does its exit code.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const child = spawn(path.join(root, "node_modules", ".bin", "playwright"), ["test", ...process.argv.slice(2)], {
  cwd: root,
  stdio: "inherit",
});

// Ctrl-C reaches Playwright too. Wait for it to stop, then clean up.
process.on("SIGINT", () => {});
process.on("SIGTERM", () => child.kill("SIGTERM"));

function finish(code) {
  if (process.env.DEVICES_KEEP_BUILD !== "1") fs.rmSync(path.join(root, ".next-devices"), { recursive: true, force: true });
  process.exit(code);
}

child.on("error", (error) => {
  console.error(`Couldn't start Playwright: ${error.message}. Run npm run setup:worktree first.`);
  finish(1);
});
child.on("exit", (code, signal) => finish(code ?? (signal === "SIGINT" ? 130 : 1)));
