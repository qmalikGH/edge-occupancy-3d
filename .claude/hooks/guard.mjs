// PreToolUse hook: blocks the few actions that CLAUDE.md rules 5 and 6 forbid.
// Exit 0 = allowed. Exit 2 = blocked (stderr goes to Claude as the reason).
// A guard rail against slips, not a security boundary: it only sees commands Claude Code runs.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
let input = {};
try {
  if (!process.stdin.isTTY) input = JSON.parse(readFileSync(0, "utf8").replace(/^\uFEFF/, "") || "{}");
} catch {
  process.exit(0);
}
const tool = input.tool_name ?? "";
const args = input.tool_input ?? {};
const cwd = input.cwd || root;

const deny = (why) => {
  process.stderr.write(`Blocked by .claude/hooks/guard.mjs: ${why}\n`);
  process.exit(2);
};

if (tool === "Edit" || tool === "Write" || tool === "MultiEdit") {
  const file = args.file_path ?? args.path ?? "";
  if (file) {
    const rel = relative(root, resolve(cwd, file)).split(sep).join("/").toLowerCase();
    if (rel === "public/edge.glb" || rel === "public/manifest.json") {
      deny("public/edge.glb and public/manifest.json are written by the Blender scripts in model/. Add a line to docs/MODEL_REQUESTS.md and tell Q.");
    }
  }
  process.exit(0);
}

const command = String(args.command ?? "");
if (!command) process.exit(0);

const PROTECTED = /(^|[\s:+])(main|master)(?=$|[\s"'])/;
const segments = command.split(/&&|\|\||[;|\n]/).map((part) => part.trim()).filter(Boolean);
const gitVerb = (segment) => (/\bgit\b(?:\s+-[cC]\s+\S+)*\s+([a-z-]+)/.exec(segment) ?? [])[1] ?? "";
const currentBranch = () => (spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd, encoding: "utf8" }).stdout ?? "").trim();
const CHANGES_HISTORY = new Set(["commit", "merge", "cherry-pick", "revert", "rebase", "am"]);

let onProtected = null; // looked up only when a git command needs it
const isOnProtected = () => {
  if (onProtected === null) onProtected = /^(main|master)$/.test(currentBranch());
  return onProtected;
};

let switchesToProtected = false;
for (const segment of segments) {
  if (/\bgh\s+pr\s+merge\b/.test(segment)) deny("Q merges pull requests himself on GitHub.");
  if (/\bgh\s+repo\s+(edit|delete|rename|archive)\b/.test(segment)) deny("repository name, visibility and settings are Q's decisions.");

  const verb = gitVerb(segment);
  if (!verb) continue;

  if ((verb === "switch" || verb === "checkout") && PROTECTED.test(segment)) switchesToProtected = true;

  if (CHANGES_HISTORY.has(verb) && (isOnProtected() || switchesToProtected)) {
    deny("`main` changes only through pull requests. Create a branch first: git switch -c <type>/<slug>.");
  }

  if (verb === "push") {
    if (/(\s--force(?!-with-lease)\b|\s-f\b|\s\+\S)/.test(segment)) deny("no force push. Use --force-with-lease on your own branch if you really have to.");
    if (PROTECTED.test(segment) || ((isOnProtected() || switchesToProtected) && !/\s(--tags)\b/.test(segment))) {
      deny("never push to `main`. Push your branch and open a pull request with /open-pr when Q says so.");
    }
  }
}
process.exit(0);
