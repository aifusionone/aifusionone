#!/usr/bin/env node
// Unit tests for scripts/forbid-self-hosted.mjs (WO-0002). Offline.
import { checkWorkflow } from "../scripts/forbid-self-hosted.mjs";
import { readFileSync } from "node:fs";
let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); pass++; console.log("PASS", n); } catch (e) { fail++; console.log("FAIL", n, "-", e.message); } };
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1";
const good = `name: x\non: [pull_request]\npermissions:\n  contents: read\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@${SHA} # v7\n      - run: echo hi\n`;
t("repo ci.yml passes", () => { const e = checkWorkflow(readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8")); assert(e.length === 0, e.join("; ")); });
t("minimal good workflow passes", () => assert(checkWorkflow(good).length === 0, checkWorkflow(good).join("; ")));
t("self-hosted runner fails", () => assert(checkWorkflow(good.replace("ubuntu-latest", "[self-hosted, linux]")).some((e) => /self-hosted/.test(e))));
t("unknown runner label fails", () => assert(checkWorkflow(good.replace("ubuntu-latest", "alfred-box")).length > 0));
t("tag-pinned action fails", () => assert(checkWorkflow(good.replace("@" + SHA, "@v4")).some((e) => /pinned/.test(e))));
t("branch-pinned action fails", () => assert(checkWorkflow(good.replace("@" + SHA, "@main")).some((e) => /pinned/.test(e))));
t("contents: write fails", () => assert(checkWorkflow(good.replace("contents: read", "contents: write")).some((e) => /write/.test(e))));
t("write-all fails", () => assert(checkWorkflow(good.replace("permissions:\n  contents: read", "permissions: write-all")).length > 0));
t("missing permissions fails", () => assert(checkWorkflow(good.replace("permissions:\n  contents: read\n", "")).some((e) => /permissions/.test(e))));
t("secrets reference fails", () => assert(checkWorkflow(good.replace("echo hi", "echo ${{ secrets.TOKEN }}")).some((e) => /secrets/.test(e))));
t("pull_request_target fails", () => assert(checkWorkflow(good.replace("[pull_request]", "[pull_request_target]")).some((e) => /pull_request_target/.test(e))));
console.log(`\nCI GUARD RESULTS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
