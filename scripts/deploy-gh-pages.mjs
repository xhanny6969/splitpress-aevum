#!/usr/bin/env node
/**
 * Deploys app/dist to an orphan `gh-pages` branch on GitHub via `gh.exe` + GitHub Git Data API
 * (no git.exe required) and enables GitHub Pages automatically.
 *
 * Usage:
 *   node scripts/deploy-gh-pages.mjs splitpress-aevum
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "app", "dist");
const REPO_NAME = process.argv[2] || "splitpress-aevum";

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
  throw new Error("GitHub CLI (gh) not found.");
}

const GH = resolveGh();

function ghJson(args, inputObj) {
  const out = execFileSync(GH, args, {
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
    input: inputObj ? JSON.stringify(inputObj) : undefined,
  });
  return out.trim() ? JSON.parse(out) : {};
}

function collectFiles(dir, relBase = "") {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const out = [];
  for (const e of entries) {
    const rel = relBase ? `${relBase}/${e.name}` : e.name;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...collectFiles(full, rel));
    else if (e.isFile()) out.push({ rel, full });
  }
  return out;
}

async function main() {
  if (!fs.existsSync(DIST)) {
    throw new Error(`Missing ${DIST}. Run npm.cmd run build inside app/ first.`);
  }

  const user = ghJson(["api", "user"]);
  const owner = user.login;
  const fullRepo = `${owner}/${REPO_NAME}`;
  const files = collectFiles(DIST);
  console.log(`Deploying ${files.length} built assets from app/dist to ${fullRepo}@gh-pages...`);

  const tree = [];
  for (const { rel, full } of files) {
    const contentB64 = fs.readFileSync(full).toString("base64");
    const blob = ghJson(["api", `repos/${fullRepo}/git/blobs`, "--method", "POST", "--input", "-"], {
      content: contentB64,
      encoding: "base64",
    });
    tree.push({ path: rel, mode: "100644", type: "blob", sha: blob.sha });
  }

  const nojekyll = ghJson(["api", `repos/${fullRepo}/git/blobs`, "--method", "POST", "--input", "-"], {
    content: "",
    encoding: "utf-8",
  });
  tree.push({ path: ".nojekyll", mode: "100644", type: "blob", sha: nojekyll.sha });

  const newTree = ghJson(["api", `repos/${fullRepo}/git/trees`, "--method", "POST", "--input", "-"], { tree });
  const commit = ghJson(["api", `repos/${fullRepo}/git/commits`, "--method", "POST", "--input", "-"], {
    message: "Deploy SplitPress web app to GitHub Pages (QDay Aevum Chain 44005)",
    tree: newTree.sha,
    parents: [],
  });

  let refExists = false;
  try {
    ghJson(["api", `repos/${fullRepo}/git/ref/heads/gh-pages`]);
    refExists = true;
  } catch {
    refExists = false;
  }

  if (refExists) {
    ghJson(["api", `repos/${fullRepo}/git/refs/heads/gh-pages`, "--method", "PATCH", "--input", "-"], {
      sha: commit.sha,
      force: true,
    });
  } else {
    ghJson(["api", `repos/${fullRepo}/git/refs`, "--method", "POST", "--input", "-"], {
      ref: "refs/heads/gh-pages",
      sha: commit.sha,
    });
  }

  try {
    ghJson(["api", `repos/${fullRepo}/pages`, "--method", "POST", "--input", "-"], {
      source: { branch: "gh-pages", path: "/" },
    });
    console.log("Enabled GitHub Pages on gh-pages branch.");
  } catch {
    console.log("GitHub Pages already enabled (or updating from gh-pages).");
  }

  console.log(`\nLive URL: https://${owner}.github.io/${REPO_NAME}/`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exitCode = 1;
});
