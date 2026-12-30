/**
 * Guard: preview and development builds on Vercel must never run database
 * migrations (#184). Runs the real build step with a stand-in `npx` that only
 * records that it was called.
 *
 * Run: npm run verify:migrate-gate
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "migrate-deploy-retry.mjs");
const bin = mkdtempSync(join(tmpdir(), "migrate-gate-"));
const marker = join(bin, "called");

writeFileSync(join(bin, "npx"), `#!/bin/sh\necho "$@" > "${marker}"\n`);
writeFileSync(join(bin, "npx.cmd"), `@echo %*> "${marker}"\r\n`);
chmodSync(join(bin, "npx"), 0o755);

function migrates(vercelEnv: string | undefined): boolean {
  rmSync(marker, { force: true });
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.VERCEL_ENV;
  if (vercelEnv !== undefined) env.VERCEL_ENV = vercelEnv;
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  env[pathKey] = `${bin}${delimiter}${env[pathKey] ?? ""}`;
  const result = spawnSync(process.execPath, [script], { env, encoding: "utf8" });
  assert.equal(result.status, 0, `VERCEL_ENV=${vercelEnv}: ${result.stderr}`);
  return existsSync(marker);
}

try {
  assert.equal(migrates("preview"), false, "preview builds must not migrate");
  assert.equal(migrates("development"), false, "development builds must not migrate");
  assert.equal(migrates("production"), true, "production builds must migrate");
  assert.equal(migrates(undefined), true, "builds outside Vercel still migrate");
  console.log("verify:migrate-gate OK");
} finally {
  rmSync(bin, { recursive: true, force: true });
}
