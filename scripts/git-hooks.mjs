import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const ALLOWED_TYPES = [
  "feat",
  "fix",
  "docs",
  "style",
  "refactor",
  "perf",
  "test",
  "build",
  "ci",
  "chore",
  "revert",
];
const ALLOWED_ROLES = ["sv1", "sv2", "sv3"];
const COMMIT_RE = new RegExp(
  `^(${ALLOWED_TYPES.join("|")})(\\([a-z0-9._/-]+\\))?!?:\\s\\S.{1,99}$`,
);
const CONFLICT_RE = /^(<{7}|={7}|>{7})(\s|$)/m;

function git(cmd) {
  return execSync(`git ${cmd}`, { cwd: ROOT, encoding: "utf8" }).trim();
}

function fail(msg) {
  console.error(`\n[GIT-GUARD] ${msg}\n`);
  process.exit(1);
}

function checkCommitMsg(msgFile) {
  if (!msgFile || !fs.existsSync(msgFile)) {
    fail("Khong tim thay file commit message.");
  }
  const raw = fs.readFileSync(msgFile, "utf8");
  const firstLine = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0 && !l.startsWith("#"));

  if (!firstLine) {
    fail("Commit message rong.");
  }
  if (/^(Merge |Revert "|fixup! |squash! )/.test(firstLine)) {
    return;
  }
  if (!COMMIT_RE.test(firstLine)) {
    fail(
      [
        `Commit message chua dung chuan Conventional Commits:`,
        `  "${firstLine}"`,
        `Dinh dang dung: <type>(<scope>): <mo ta ngan gon>`,
        `Type hop le: ${ALLOWED_TYPES.join(", ")}`,
        `Vi du: feat(auth): add login and refresh token rotation`,
        `       fix(web): preserve utm params across checkout`,
      ].join("\n"),
    );
  }
}

function checkPreCommit() {
  const branch = git("rev-parse --abbrev-ref HEAD");
  if (branch === "main" && process.env.ALLOW_MAIN_COMMIT !== "1") {
    fail(
      [
        "Cam commit truc tiep len nhanh `main`!",
        "Hay chuyen sang nhanh cua ban (`git checkout sv1|sv2|sv3` hoac `npm run git:branch -- sv2 feat ten-task`).",
        "(Neu ban la SV1 can hotfix/release khan cap: ALLOW_MAIN_COMMIT=1 git commit ...)",
      ].join("\n"),
    );
  }

  const stagedRaw = execSync("git diff --cached --name-only --diff-filter=ACMR -z", {
    cwd: ROOT,
  });
  const staged = stagedRaw.toString("utf8").split("\0").filter(Boolean);

  for (const rel of staged) {
    if (/(^|\/)\.env(\..+)?$/.test(rel) && !rel.endsWith(".env.example")) {
      fail(`Cam commit file bi mat: ${rel} (chi duoc commit *.env.example).`);
    }
    if (/\.(pem|key|p12|pfx)$/i.test(rel)) {
      fail(`Cam commit file khoa bao mat: ${rel}.`);
    }
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const stat = fs.statSync(full);
    if (stat.size > 2 * 1024 * 1024) {
      fail(
        `File vuot gioi han 2 MB: ${rel} (${(stat.size / 1048576).toFixed(2)} MB). Model AI phai de trong local_artifacts/models/.`,
      );
    }
    if (stat.size < 512 * 1024 && !/\.(png|jpg|jpeg|webp|wasm|ttf|ico|pdf|zip)$/i.test(rel)) {
      const content = fs.readFileSync(full, "utf8");
      if (CONFLICT_RE.test(content)) {
        fail(`Phat hien dau conflict Git chua xu ly (<<<<<<< / ======= / >>>>>>>) trong: ${rel}`);
      }
    }
  }
}

function checkPrePush() {
  const branch = git("rev-parse --abbrev-ref HEAD");
  if (branch === "main" && process.env.ALLOW_MAIN_COMMIT !== "1") {
    fail(
      [
        "Cam push truc tiep len `main`! Hay push nhanh ca nhan (sv1/sv2/sv3) roi tao Pull Request.",
        "(Neu ban la SV1 can push release: ALLOW_MAIN_COMMIT=1 git push origin main)",
      ].join("\n"),
    );
  }
  execSync("node scripts/dev-ops.mjs repo-guard", { cwd: ROOT, stdio: "inherit" });
}

function installHooks() {
  execSync("git config core.hooksPath .githooks", { cwd: ROOT, stdio: "inherit" });
  execSync("git config commit.template .gitmessage", { cwd: ROOT, stdio: "inherit" });
  execSync("git config fetch.prune true", { cwd: ROOT, stdio: "inherit" });
  console.log("GIT_HOOKS_INSTALLED: core.hooksPath=.githooks, commit.template=.gitmessage");
}

function createBranch(args) {
  const [role, type, ...slugParts] = args;
  const slug = slugParts
    .join("-")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (!ALLOWED_ROLES.includes(role) || !ALLOWED_TYPES.includes(type) || !slug) {
    fail(
      [
        "Cu phap tao nhanh chuan:",
        "  npm run git:branch -- <sv1|sv2|sv3> <type> <ten-task>",
        "Vi du:",
        "  npm run git:branch -- sv2 feat auth-login",
        "  npm run git:branch -- sv3 fix cart-utm",
        "  npm run git:branch -- sv1 chore absa-batch",
      ].join("\n"),
    );
  }

  const branchName = `${role}/${type}-${slug}`;
  execSync("git fetch origin main", { cwd: ROOT, stdio: "inherit" });
  execSync(`git checkout -b ${branchName} origin/main`, { cwd: ROOT, stdio: "inherit" });
  console.log(`BRANCH_CREATED: ${branchName} (from origin/main)`);
}

const [action, ...rest] = process.argv.slice(2);
if (action === "commit-msg") checkCommitMsg(rest[0]);
else if (action === "pre-commit") checkPreCommit();
else if (action === "pre-push") checkPrePush();
else if (action === "install-hooks") installHooks();
else if (action === "create-branch") createBranch(rest);
else {
  fail("Usage: node scripts/git-hooks.mjs [commit-msg|pre-commit|pre-push|install-hooks|create-branch]");
}
