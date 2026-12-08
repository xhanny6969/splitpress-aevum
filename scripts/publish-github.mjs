#!/usr/bin/env node
/**
 * Publishes hackathon-ops/work/aevum as a clean public GitHub repository using
 * GitHub CLI (gh.exe) + GitHub Git Data API, WITHOUT requiring git.exe on Windows.
 *
 * Usage (CMD or PowerShell, from repo root):
 *   node scripts/publish-github.mjs splitpress-aevum
 *
 * Safety:
 * - Refuses to upload any .env* file (except .env.example).
 * - Scans every file for private key assignments or mnemonic/secret patterns and aborts if found.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO_NAME = process.argv[2] || "splitpress-aevum";
const DESCRIPTION =
  "SplitPress: Refundable ERC-1155 digital licenses, multi-party collaborator splits, and 1-signature EIP-3009 tUSD8 checkout on QDay Aevum";

const GH_CANDIDATES = ["gh", "C:\\Program Files\\GitHub CLI\\gh.exe"];
function resolveGh() {
  for (const bin of GH_CANDIDATES) {
    try {
      execFileSync(bin, ["--version"], { stdio: "ignore" });
      return bin;
    } catch {
      /* try next */
    }
  }
  throw new Error("GitHub CLI (gh) not found. Install GitHub CLI or Git.");
}

const GH = resolveGh();

function ghJson(args, inputObj) {
  const opts = {
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
    input: inputObj ? JSON.stringify(inputObj) : undefined,
  };
  const out = execFileSync(GH, args, opts);
  return out.trim() ? JSON.parse(out) : {};
}

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".vercel",
  "demo",
  "cache",
  "artifacts",
  "dist",
  "coverage",
  "typechain-types",
  ".claude",
]);

const SKIP_FILES = new Set(["localhost.json", "coverage.json", ".env.localdemo", "HANDOFF.md", ".npmrc"]);
const SKIP_EXT_RE = /\.(?:pem|key|p12|pfx)$/i;
const SKIP_KEYSTORE_RE = /^keystore.*\.json$/i;

const PRIVATE_KEY_ASSIGN_RE =
  /(?:PRIVATE_KEY|DEPLOYER_KEY|AGENT_PRIVATE_KEY|RELAYER_PRIVATE_KEY|SECRET_KEY|SIGNER_KEY|KEY)\s*[:=]\s*["']?(?:0x)?[0-9a-fA-F]{64}\b/;
const SECRET_CONTEXT_HEX_RE =
  /(?:private|secret|mnemonic|seed[_ ]?phrase|signer[_ ]?key|"pk"|'pk')[^\n\r]{0,60}(?:0x)?[0-9a-fA-F]{64}/i;
const TOKEN_PREFIX_RE = /\b(?:sk-ant-[A-Za-z0-9_-]{16,}|sk-proj-[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9]{24,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/;
const PEM_BLOCK_RE = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;
const NPMRC_TOKEN_RE = /_authToken\s*=\s*\S+/i;
const MNEMONIC_LINE_RE = /(?:mnemonic|seed[_ ]?phrase)\s*[:=]\s*["']?[a-z]+(?:\s+[a-z]+){11,}/i;

function collectFiles(dir, relBase = "") {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    const rel = relBase ? `${relBase}/${e.name}` : e.name;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      files.push(...collectFiles(full, rel));
    } else if (e.isFile()) {
      if (SKIP_FILES.has(e.name)) continue;
      if (SKIP_EXT_RE.test(e.name) || SKIP_KEYSTORE_RE.test(e.name)) continue;
      if (e.name.startsWith(".env") && e.name !== ".env.example") continue;
      files.push({ rel, full });
    }
  }
  return files;
}

function assertNoSecrets(files) {
  for (const { rel, full } of files) {
    if (rel.endsWith("package-lock.json")) continue;
    const raw = fs.readFileSync(full, "utf8");
    if (PRIVATE_KEY_ASSIGN_RE.test(raw)) {
      throw new Error(`ABORTED: Private key assignment detected in ${rel}`);
    }
    if (
      SECRET_CONTEXT_HEX_RE.test(raw) ||
      TOKEN_PREFIX_RE.test(raw) ||
      PEM_BLOCK_RE.test(raw) ||
      NPMRC_TOKEN_RE.test(raw) ||
      MNEMONIC_LINE_RE.test(raw)
    ) {
      throw new Error(`ABORTED: Potential secret, token, or private key detected in ${rel}`);
    }
  }
}

async function main() {
  const user = ghJson(["api", "user"]);
  const owner = user.login;
  if (!owner) throw new Error("Not logged into gh CLI. Run: \"C:\\Program Files\\GitHub CLI\\gh.exe\" auth login");

  const fullRepo = `${owner}/${REPO_NAME}`;
  console.log(`Authenticated as @${owner}. Target repo: https://github.com/${fullRepo}`);

  const files = collectFiles(ROOT);
  assertNoSecrets(files);
  console.log(`Verified ${files.length} clean files (0 secrets detected).`);

  let repoExists = false;
  try {
    ghJson(["api", `repos/${fullRepo}`]);
    repoExists = true;
  } catch {
    repoExists = false;
  }

  if (!repoExists) {
    console.log(`Creating public repository ${fullRepo}...`);
    execFileSync(
      GH,
      ["repo", "create", REPO_NAME, "--public", "--description", DESCRIPTION, "--add-readme"],
      { stdio: "inherit" }
    );
  }

  const repoMeta = ghJson(["api", `repos/${fullRepo}`]);
  const branch = repoMeta.default_branch || "main";
  const ref = ghJson(["api", `repos/${fullRepo}/git/ref/heads/${branch}`]);
  const parentSha = ref.object.sha;

  console.log(`Uploading ${files.length} blobs to ${fullRepo}@${branch}...`);
  const tree = [];
  for (const { rel, full } of files) {
    const contentB64 = fs.readFileSync(full).toString("base64");
    const blob = ghJson(["api", `repos/${fullRepo}/git/blobs`, "--method", "POST", "--input", "-"], {
      content: contentB64,
      encoding: "base64",
    });
    tree.push({
      path: rel,
      mode: "100644",
      type: "blob",
      sha: blob.sha,
    });
  }

  const newTree = ghJson(["api", `repos/${fullRepo}/git/trees`, "--method", "POST", "--input", "-"], {
    tree,
  });

  const commit = ghJson(["api", `repos/${fullRepo}/git/commits`, "--method", "POST", "--input", "-"], {
    message: "SplitPress: Refundable ERC-1155 licenses, collaborator splits, and EIP-3009 tUSD8 checkout on QDay Aevum",
    tree: newTree.sha,
    parents: [parentSha],
  });

  ghJson(["api", `repos/${fullRepo}/git/refs/heads/${branch}`, "--method", "PATCH", "--input", "-"], {
    sha: commit.sha,
    force: true,
  });

  console.log(`\nPublished cleanly to: https://github.com/${fullRepo}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exitCode = 1;
});
