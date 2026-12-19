import { execSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const NPM = process.platform === "win32" ? "npm.cmd" : "npm";
const PY_ENV = { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" };

function run(cmd, cwd = ROOT) {
  execSync(cmd, { cwd, stdio: "inherit", env: PY_ENV });
}

function syncWasm() {
  const req = createRequire(import.meta.url);
  const direct = path.join(ROOT, "node_modules", "zxing-wasm", "dist", "reader", "zxing_reader.wasm");
  let src = direct;
  if (!fs.existsSync(src)) {
    const readerEntry = req.resolve("zxing-wasm/reader", {
      paths: [ROOT, path.join(ROOT, "apps/web")],
    });
    src = path.join(path.dirname(readerEntry), "zxing_reader.wasm");
  }
  const destDir = path.join(ROOT, "apps/web/public/wasm");
  fs.mkdirSync(destDir, { recursive: true });
  const dest = path.join(destDir, "zxing_reader.wasm");
  fs.cpSync(src, dest);
  const kb = (fs.statSync(dest).size / 1024).toFixed(1);
  console.log(`SYNC_WASM_OK: ${dest} (${kb} KB)`);
}

function repoGuard() {
  const raw = execSync("git ls-files -z", { cwd: ROOT });
  const files = raw.toString("utf8").split("\0").filter(Boolean);
  let totalBytes = 0;
  for (const rel of files) {
    if (/(^|\/)\.env(\..+)?$/.test(rel) && !rel.endsWith(".env.example")) {
      throw new Error(`FORBIDDEN_ENV_FILE_TRACKED: ${rel}`);
    }
    if (/\.(pem|key|p12|pfx)$/i.test(rel)) {
      throw new Error(`FORBIDDEN_SECRET_KEY_TRACKED: ${rel}`);
    }
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const size = fs.statSync(full).size;
    totalBytes += size;
    if (size > 2 * 1024 * 1024) {
      throw new Error(`FILE_TOO_LARGE (>2MB): ${rel} (${(size / 1048576).toFixed(2)} MB)`);
    }
  }
  const totalMb = totalBytes / 1048576;
  if (totalMb > 25) {
    throw new Error(`TRACKED_TREE_OVER_25MB: ${totalMb.toFixed(2)} MB`);
  }
  const objOut = execSync("git count-objects -v", { cwd: ROOT }).toString("utf8");
  const sizeKb = Number((objOut.match(/^size:\s*(\d+)/m) || [0, 0])[1]);
  const packKb = Number((objOut.match(/^size-pack:\s*(\d+)/m) || [0, 0])[1]);
  const gitObjMb = (sizeKb + packKb) / 1024;
  if (gitObjMb > 28) {
    throw new Error(`GIT_OBJECTS_OVER_28MB: ${gitObjMb.toFixed(2)} MB`);
  }
  console.log(
    `REPO_GUARD_OK: ${files.length} files, ${totalMb.toFixed(2)} MB tracked (limit 25 MB), ${gitObjMb.toFixed(2)} MB git objects (limit 28 MB)`,
  );
}

function setupLocal() {
  if (process.platform === "darwin" && !fs.existsSync("/opt/homebrew/opt/libomp/lib/libomp.dylib")) {
    console.warn("WARN: macOS Apple Silicon may need `brew install libomp` for LightGBM.");
  }
  run("uv sync --all-packages --group data --group dev");
  run(`${NPM} ci`);
  syncWasm();
  run("node scripts/git-hooks.mjs install-hooks");
  console.log("SETUP_LOCAL_OK");
  console.log("Next steps:");
  console.log("  1) Fill scripts/.env, apps/api/.env, apps/web/.env.local -> run `npm run preflight`");
  console.log("  2) Pull 5 AI models (52 files, gitignored): `npm run models:fetch:hf` (or `npm run models:fetch:local`)");
  console.log("  3) Run full local guard before PR: `npm run guard:all`");
}

function guardAll() {
  repoGuard();
  run("uv run python scripts/contracts.py check");
  run("uv run ruff check apps/api packages/contracts scripts tests");
  run("uv run ty check apps/api packages/contracts/python");
  run("uv run pytest apps/api/tests tests/test_statistical_fidelity.py tests/test_ai_data_integrity.py");
  run("node scripts/check_web_invariants.mjs");
  run(`${NPM} --workspace=apps/web run typecheck`);
  run(`${NPM} --workspace=apps/web run lint`);
  run(`${NPM} --workspace=apps/web run build`);
  console.log("GUARD_ALL_OK");
}

const cmd = process.argv[2] || "";
if (cmd === "sync-wasm") syncWasm();
else if (cmd === "repo-guard") repoGuard();
else if (cmd === "setup-local") setupLocal();
else if (cmd === "guard-all") guardAll();
else if (cmd === "db-migrate-pre-data") run("uv run python scripts/db_ops.py migrate-pre");
else if (cmd === "db-verify-pre-data") run("uv run python scripts/db_ops.py verify-pre");
else {
  console.error(
    "Usage: node scripts/dev-ops.mjs [setup-local|sync-wasm|repo-guard|guard-all|db-migrate-pre-data|db-verify-pre-data]",
  );
  process.exit(1);
}
