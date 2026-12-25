// Stop hook: a turn may not end while changed code fails typecheck or tests.
// Exit 0 = the turn may end. Exit 2 = keep working (stderr goes to Claude). Exit 1 = notice for Q only.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
// what typecheck and tests cover; docs, model scripts and config for Claude are not checked here
const WATCH = ["src", "tools", "package.json", "package-lock.json", "tsconfig.json", "vite.config.ts", "index.html", "cooling.html", "explore.html", "legal.html", "public/manifest.json", "public/og-start.jpg", "public/og-twin.jpg", "public/og-image.jpg"];
const MAX_BLOCKS = 3; // after this many failed attempts in a row the turn may end, with a notice

let input = {};
try {
  if (!process.stdin.isTTY) input = JSON.parse(readFileSync(0, "utf8").replace(/^\uFEFF/, "") || "{}");
} catch {
  // no or unreadable input: check anyway
}

const run = (cmd) => spawnSync(cmd, { cwd: root, shell: true, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
const git = (args) => run(`git ${args}`).stdout ?? "";
const paths = WATCH.join(" ");

const status = git(`status --porcelain -uall -- ${paths}`).trimEnd();
if (!status) process.exit(0); // nothing the checks cover has changed

// fingerprint of the uncommitted state, so an unchanged tree is not checked again on every turn
const untracked = status.split("\n").filter((line) => line.startsWith("??")).map((line) => line.slice(3).trim());
const stamps = untracked.map((file) => {
  try {
    const s = statSync(join(root, file));
    return `${file}:${s.size}:${s.mtimeMs}`;
  } catch {
    return file;
  }
});
const fingerprint = createHash("sha1").update(status).update(git(`diff HEAD -- ${paths}`)).update(stamps.join("|")).digest("hex");

const stateFile = join(tmpdir(), `edge-occupancy-verify-${createHash("sha1").update(root).digest("hex").slice(0, 12)}.json`);
let state = {};
try {
  state = JSON.parse(readFileSync(stateFile, "utf8"));
} catch {
  // first run
}
const save = (next) => {
  try {
    writeFileSync(stateFile, JSON.stringify(next));
  } catch {
    // the cache is optional
  }
};
if (state.passed === fingerprint) process.exit(0);

for (const cmd of ["npm run typecheck", "npm test"]) {
  const result = run(cmd);
  if (result.status === 0) continue;

  const session = input.session_id ?? "";
  const blocks = (state.session === session ? state.blocks ?? 0 : 0) + 1;
  const tail = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim().split("\n").slice(-60).join("\n");
  if (blocks > MAX_BLOCKS) {
    save({ session, blocks: 0 });
    process.stderr.write(`verify: \`${cmd}\` still fails after ${MAX_BLOCKS} attempts. The turn ends, but the code is NOT verified.\n`);
    process.exit(1);
  }
  save({ session, blocks });
  process.stderr.write(
    `\`${cmd}\` fails (attempt ${blocks} of ${MAX_BLOCKS}). Fix the cause before you finish; do not weaken, skip or delete tests.\n\n${tail}\n`,
  );
  process.exit(2);
}

save({ passed: fingerprint });
process.exit(0);
