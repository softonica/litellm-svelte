import { build } from "esbuild";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const testDir = path.join(root, "test");
const entries = (await readdir(testDir).catch(() => []))
  .filter((name) => name.endsWith(".test.ts"))
  .sort();

if (!entries.length) {
  console.error("No test files found in test/");
  process.exit(1);
}

const outDir = await mkdtemp(path.join(tmpdir(), "litellm-tests-"));
try {
  const outputs = [];
  for (const entry of entries) {
    const outfile = path.join(outDir, entry.replace(/\.ts$/, ".mjs"));
    await build({
      entryPoints: [path.join(testDir, entry)],
      bundle: true,
      format: "esm",
      platform: "node",
      outfile,
      logLevel: "silent",
    });
    outputs.push(outfile);
  }
  const result = spawnSync(process.execPath, ["--test", ...outputs], { stdio: "inherit" });
  process.exitCode = result.status ?? 1;
} finally {
  await rm(outDir, { recursive: true, force: true });
}
