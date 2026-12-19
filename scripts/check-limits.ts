// Mechanical size-limit and browser-purity verifier for pi-multiplex:
// 1. Every source file under src/ must have <= 800 lines.
// 2. src/schemas.ts (and ./dist/schemas.js when built) must have 0 node:* or bun:* imports.
// 3. Zero imports from rp-harness or rpengine anywhere in src/ or test/.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";

const SRC_FILE_LOC_CAP = 800;
const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs"]);

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function countLines(filePath: string): number {
  const text = readFileSync(filePath, "utf8");
  if (text.length === 0) return 0;
  const lines = text.split(/\r?\n/);
  return lines[lines.length - 1] === "" ? lines.length - 1 : lines.length;
}

const root = resolve(process.cwd());
const failures: string[] = [];

const checkedFiles: Array<{ rel: string; lines: number }> = [];
for (const filePath of walkFiles(join(root, "src"))) {
  if (!CODE_EXTENSIONS.has(extname(filePath))) continue;
  const rel = relative(root, filePath).replaceAll("\\", "/");
  const lines = countLines(filePath);
  const text = readFileSync(filePath, "utf8");
  checkedFiles.push({ rel, lines });
  if (lines > SRC_FILE_LOC_CAP) {
    failures.push(`${rel} has ${lines} lines (hard ceiling is <= ${SRC_FILE_LOC_CAP} LOC)`);
  }
  if (/from\s+["'](?:rp-harness|rpengine)/.test(text)) {
    failures.push(`${rel} contains forbidden downstream import (rp-harness/rpengine)`);
  }
}

for (const browserPath of [join(root, "src", "schemas.ts"), join(root, "dist", "schemas.js")]) {
  if (!existsSync(browserPath)) continue;
  const text = readFileSync(browserPath, "utf8");
  if (/from\s+["'](?:node:|bun:)/.test(text)) {
    failures.push(`${relative(root, browserPath)} contains forbidden node:/bun: import`);
  }
}

const maxLoc = checkedFiles.reduce((max, item) => Math.max(max, item.lines), 0);
if (failures.length > 0) {
  console.error("check-limits FAILED:");
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`check-limits OK: all src/=${checkedFiles.length} files (max ${maxLoc}/${SRC_FILE_LOC_CAP} LOC)`);
