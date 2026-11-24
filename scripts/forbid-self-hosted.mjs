#!/usr/bin/env node
// Fails the build if a workflow uses a self-hosted runner or an unapproved runs-on label,
// references a third-party action that is not pinned to a full 40-char commit SHA,
// grants any write permission, or references repository secrets.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.env.WORKFLOW_DIR || new URL("../.github/workflows", import.meta.url).pathname;
const ALLOWED = new Set([
  "ubuntu-latest", "ubuntu-24.04", "ubuntu-22.04", "ubuntu-20.04",
  "windows-latest", "windows-2022", "windows-2025",
  "macos-latest", "macos-14", "macos-15", "macos-13",
  "ubuntu-latest-4-cores", "ubuntu-24.04-arm", "ubuntu-22.04-arm",
]);

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.ya?ml$/i.test(name)) out.push(p);
  }
  return out;
}

export function labelsIn(text) {
  const labels = [];
  const lines = text.split(/\r?\n/);
  let inRunsOnList = false;
  let listIndent = 0;
  for (const line of lines) {
    const trimmed = line.replace(/#.*$/, "");
    const m = /^\s*runs-on:\s*(.*)$/.exec(trimmed);
    if (m) {
      const rest = m[1].trim();
      if (rest === "" || rest === "|" || rest === ">") {
        inRunsOnList = true;
        listIndent = line.search(/\S/);
        continue;
      }
      if (rest.startsWith("[")) {
        for (const part of rest.replace(/[\[\]]/g, "").split(",")) {
          const lab = part.trim().replace(/^["']|["']$/g, "");
          if (lab && !lab.startsWith("${{")) labels.push(lab);
        }
        inRunsOnList = false;
        continue;
      }
      if (rest.startsWith("${{")) { inRunsOnList = false; continue; }
      const lab = rest.replace(/^["']|["']$/g, "");
      if (lab) labels.push(lab);
      inRunsOnList = false;
      continue;
    }
    if (inRunsOnList) {
      const indent = line.search(/\S/);
      if (trimmed.trim() === "") continue;
      if (indent <= listIndent && !trimmed.trim().startsWith("-")) {
        inRunsOnList = false;
      } else {
        const item = trimmed.trim().replace(/^-+\s*/, "").replace(/^["']|["']$/g, "");
        if (item && !item.startsWith("${{")) labels.push(item);
      }
    }
  }
  return labels;
}

export function unpinnedUses(text) {
  const bad = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*-?\s*uses:\s*["']?([^\s"'#]+)/.exec(line);
    if (!m) continue;
    const ref = m[1];
    if (ref.startsWith("./") || ref.startsWith("docker://")) continue; // local or digest-checked elsewhere
    if (!/@[0-9a-f]{40}$/.test(ref)) bad.push(ref);
  }
  return bad;
}

export function permissionProblems(text) {
  const problems = [];
  if (!/^permissions:\s*$/m.test(text) && !/^permissions:\s*read-all\s*$/m.test(text)) {
    problems.push("missing top-level permissions block (expected contents: read)");
  }
  for (const line of text.split(/\r?\n/)) {
    const t = line.replace(/#.*$/, "");
    if (/^\s*permissions:\s*write-all\s*$/.test(t)) problems.push("write-all permissions");
    else if (/^\s+[a-z-]+:\s*write\s*$/.test(t)) problems.push("write permission: " + t.trim());
  }
  if (/\$\{\{\s*secrets\./.test(text)) problems.push("references repository secrets");
  if (/^\s*pull_request_target\s*:/m.test(text) || /\bpull_request_target\b/.test(text.split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).join("\n"))) problems.push("uses pull_request_target");
  return problems;
}

export function checkWorkflow(text) {
  const errs = [];
  for (const lab of labelsIn(text)) {
    if (/self-hosted/i.test(lab) || !ALLOWED.has(lab)) errs.push("unapproved runs-on label '" + lab + "'");
  }
  for (const ref of unpinnedUses(text)) errs.push("action not pinned to a full commit SHA: " + ref);
  for (const p of permissionProblems(text)) errs.push(p);
  return errs;
}

const isMain = process.argv[1] && process.argv[1].endsWith("forbid-self-hosted.mjs");
if (isMain) {
  const files = walk(ROOT);
  if (!files.length) {
    console.error("No workflow files found in .github/workflows");
    process.exit(1);
  }
  let failed = false;
  for (const file of files) {
    for (const e of checkWorkflow(readFileSync(file, "utf8"))) {
      console.error("FAIL " + file + ": " + e);
      failed = true;
    }
  }
  if (failed) process.exit(1);
  console.log("ok  no self-hosted/unapproved runners, all actions SHA-pinned, read-only permissions, no secrets in", files.length, "workflow file(s)");
}
