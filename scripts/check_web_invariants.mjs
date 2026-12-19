#!/usr/bin/env node
/**
 * KOMA STUDIO — Automated Frontend Invariant Guard (SV3)
 * Zero external dependencies. Runs locally & in CI via: npm run web:guard
 *
 * Scans apps/web/src/ for hard architectural & compliance invariants:
 *   [FAIL] cache-components-export : Exporting dynamic/runtime/revalidate/fetchCache
 *   [FAIL] zxing-root-import       : Importing root 'zxing-wasm' instead of 'zxing-wasm/reader'
 *   [FAIL] forbidden-secret-env    : NEXT_PUBLIC_ADMIN_SECRET / NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY
 *   [FAIL] direct-render-fetch     : Calling *.onrender.com directly from browser/client code
 *   [FAIL] pdpl-consent-checked    : defaultChecked={true} / checked={true} on consent checkboxes
 *   [WARN] raw-product-img         : Raw <img> bypassing <KomaImage> (promote with --strict-img)
 */

import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const strictImg = args.includes("--strict-img");
const jsonOutput = args.includes("--json");
const rootFlagIdx = args.indexOf("--root");
const repoRoot =
  rootFlagIdx !== -1 && args[rootFlagIdx + 1]
    ? path.resolve(args[rootFlagIdx + 1])
    : process.cwd();

const scanDir = path.join(repoRoot, "apps", "web", "src");
const TARGET_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const IGNORED_DIRS = new Set(["node_modules", ".next", "dist", "coverage", ".git"]);

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (entry.isFile() && TARGET_EXTENSIONS.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

function stripCommentsPreserveLines(source) {
  let result = "";
  let i = 0;
  const n = source.length;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;

  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];

    if (inSingle) {
      result += ch;
      if (ch === "\\" && i + 1 < n) {
        result += source[i + 1];
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i++;
      continue;
    }
    if (inDouble) {
      result += ch;
      if (ch === "\\" && i + 1 < n) {
        result += source[i + 1];
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      i++;
      continue;
    }
    if (inTemplate) {
      result += ch;
      if (ch === "\\" && i + 1 < n) {
        result += source[i + 1];
        i += 2;
        continue;
      }
      if (ch === "`") inTemplate = false;
      i++;
      continue;
    }

    if (ch === "/" && next === "/") {
      result += "  ";
      i += 2;
      while (i < n && source[i] !== "\n") {
        result += " ";
        i++;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      result += "  ";
      i += 2;
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) {
        result += source[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < n) {
        result += "  ";
        i += 2;
      }
      continue;
    }

    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === "`") inTemplate = true;

    result += ch;
    i++;
  }
  return result;
}

function getLineNumber(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function getLineSnippet(rawSource, lineNumber) {
  const lines = rawSource.split(/\r?\n/);
  return (lines[lineNumber - 1] ?? "").trim().slice(0, 140);
}

function isClientFile(strippedSource) {
  return /^\s*['"]use client['"]\s*;?/m.test(strippedSource.slice(0, 400));
}

function isRouteSegmentFile(relPath) {
  const base = path.basename(relPath);
  return (
    relPath.startsWith("app/") &&
    /^(page|layout|route|loading|error|default|template)\.(ts|tsx|js|jsx|mjs)$/.test(base)
  );
}

const RULES = [
  {
    id: "cache-components-export",
    severity: "error",
    message:
      "Forbidden route segment config export under cacheComponents: true (remove dynamic, runtime, revalidate, or fetchCache).",
    check(file) {
      if (!isRouteSegmentFile(file.rel)) return [];
      const findings = [];
      const patterns = [
        /\bexport\s+(?:const|let|var|function|async\s+function)\s+(dynamic|runtime|revalidate|fetchCache)\b/g,
        /\bexport\s*\{[^}]*\b(dynamic|runtime|revalidate|fetchCache)\b[^}]*\}/g,
      ];
      for (const re of patterns) {
        let m;
        while ((m = re.exec(file.stripped)) !== null) {
          findings.push({
            line: getLineNumber(file.stripped, m.index),
            detail: `Exported '${m[1]}'`,
          });
        }
      }
      return findings;
    },
  },
  {
    id: "zxing-root-import",
    severity: "error",
    message:
      "Import from 'zxing-wasm/reader' (via preparePosBarcodeScanner), never root 'zxing-wasm'.",
    check(file) {
      const findings = [];
      const patterns = [
        /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]zxing-wasm['"]/g,
        /\b(?:import|require)\s*\(\s*['"]zxing-wasm['"]\s*\)/g,
      ];
      for (const re of patterns) {
        let m;
        while ((m = re.exec(file.stripped)) !== null) {
          findings.push({
            line: getLineNumber(file.stripped, m.index),
            detail: "Root 'zxing-wasm' import detected",
          });
        }
      }
      return findings;
    },
  },
  {
    id: "forbidden-secret-env",
    severity: "error",
    message:
      "Never reference NEXT_PUBLIC_ADMIN_SECRET or NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY (or server secrets in 'use client' files).",
    check(file) {
      const findings = [];
      const publicSecretRe =
        /\b(NEXT_PUBLIC_ADMIN_SECRET|NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY)\b/g;
      let m;
      while ((m = publicSecretRe.exec(file.stripped)) !== null) {
        findings.push({
          line: getLineNumber(file.stripped, m.index),
          detail: `Found '${m[1]}'`,
        });
      }
      if (file.isClient) {
        const serverSecretRe = /\bprocess\.env\.(ADMIN_SECRET|SUPABASE_SERVICE_ROLE_KEY)\b/g;
        while ((m = serverSecretRe.exec(file.stripped)) !== null) {
          findings.push({
            line: getLineNumber(file.stripped, m.index),
            detail: `Server secret '${m[1]}' referenced inside 'use client' file`,
          });
        }
      }
      return findings;
    },
  },
  {
    id: "direct-render-fetch",
    severity: "error",
    message:
      "Direct browser call to *.onrender.com is forbidden. Use same-origin BFF (browserApi -> /api/backend/*).",
    check(file) {
      const findings = [];
      const isBffProxy = file.rel.startsWith("app/api/") || file.rel.startsWith("lib/server");
      if (isBffProxy && !file.isClient) return [];

      const renderUrlRe = /https?:\/\/[a-zA-Z0-9.-]*\.onrender\.com\b/g;
      let m;
      while ((m = renderUrlRe.exec(file.stripped)) !== null) {
        if (
          file.isClient ||
          /\bfetch\s*\(/.test(file.stripped.slice(Math.max(0, m.index - 40), m.index + 80))
        ) {
          findings.push({
            line: getLineNumber(file.stripped, m.index),
            detail: "Direct *.onrender.com URL in client/fetch code",
          });
        }
      }
      return findings;
    },
  },
  {
    id: "pdpl-consent-checked",
    severity: "error",
    message:
      "PDPL Law 91/2025 violation: consent checkboxes must default to unchecked (false).",
    check(file) {
      const findings = [];
      const inputRe = /<input\b[^>]*type\s*=\s*["']checkbox["'][^>]*>/gi;
      let m;
      while ((m = inputRe.exec(file.stripped)) !== null) {
        const tag = m[0];
        const isConsent = /\b(?:consent|pdpl|privacy|marketing|terms|agreement)\b/i.test(tag);
        const preChecked =
          /\bdefaultChecked\s*=\s*\{\s*true\s*\}/.test(tag) ||
          /\bdefaultChecked(?:\s|\/|>)/.test(tag) ||
          /\bchecked\s*=\s*\{\s*true\s*\}/.test(tag);
        if (isConsent && preChecked) {
          findings.push({
            line: getLineNumber(file.stripped, m.index),
            detail: "Pre-checked consent checkbox detected",
          });
        }
      }
      return findings;
    },
  },
  {
    id: "raw-product-img",
    severity: strictImg ? "error" : "warn",
    message:
      "Prefer <KomaImage> over raw <img> for product images (3-tier WebP loader + crossOrigin).",
    check(file) {
      if (path.basename(file.rel) === "KomaImage.tsx") return [];
      const findings = [];
      const imgRe = /<img\b[^>]*>/gi;
      let m;
      while ((m = imgRe.exec(file.stripped)) !== null) {
        findings.push({
          line: getLineNumber(file.stripped, m.index),
          detail: "Raw <img> element detected",
        });
      }
      return findings;
    },
  },
];

const files = walk(scanDir);
const errors = [];
const warnings = [];

// Required Technical SEO entrypoints (Rubric B)
for (const seoFile of ["app/robots.ts", "app/sitemap.ts"]) {
  if (!fs.existsSync(path.join(scanDir, seoFile))) {
    errors.push({
      rule: "seo-required-entrypoint",
      severity: "error",
      file: `apps/web/src/${seoFile}`,
      line: 1,
      detail: `Missing required technical SEO file '${seoFile}'`,
      message: "Storefront must provide apps/web/src/app/robots.ts and apps/web/src/app/sitemap.ts.",
      snippet: "",
    });
  }
}

for (const absPath of files) {
  const raw = fs.readFileSync(absPath, "utf8");
  const stripped = stripCommentsPreserveLines(raw);
  const rel = path.relative(scanDir, absPath).split(path.sep).join("/");
  const fileCtx = { absPath, rel, raw, stripped, isClient: isClientFile(stripped) };

  for (const rule of RULES) {
    const matches = rule.check(fileCtx);
    for (const hit of matches) {
      const record = {
        rule: rule.id,
        severity: rule.severity,
        file: `apps/web/src/${rel}`,
        line: hit.line,
        detail: hit.detail,
        message: rule.message,
        snippet: getLineSnippet(raw, hit.line),
      };
      if (rule.severity === "error") errors.push(record);
      else warnings.push(record);
    }
  }
}

if (jsonOutput) {
  console.log(JSON.stringify({ scanned_files: files.length, errors, warnings }, null, 2));
} else {
  for (const w of warnings) {
    console.warn(`[WARN] ${w.rule} ${w.file}:${w.line} — ${w.detail}\n  ${w.message}`);
  }
  for (const e of errors) {
    console.error(`[FAIL] ${e.rule} ${e.file}:${e.line} — ${e.detail}\n  ${e.message}`);
  }
  if (errors.length === 0) {
    console.log(
      `WEB_INVARIANTS_OK: scanned ${files.length} files, 0 errors, ${warnings.length} warnings`,
    );
  } else {
    console.error(
      `WEB_INVARIANTS_FAILED: ${errors.length} error(s), ${warnings.length} warning(s)`,
    );
  }
}

process.exit(errors.length > 0 ? 1 : 0);
