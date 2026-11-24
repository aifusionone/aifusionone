// Pure unit tests for the live-key guard. No Stripe calls, no key files read.
import { assertTestModeKey, keyLooksLive, SECRET_NAME, SECRET_PATH } from "./guard.js";

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); pass++; console.log("PASS", n); } catch (e) { fail++; console.log("FAIL", n, "-", e.message); } };

t("secret is referenced by name and path only", () => {
  if (SECRET_NAME !== "STRIPE_SECRET_KEY") throw new Error(SECRET_NAME);
  if (SECRET_PATH !== "/home/box/secrets/stripe_sk_test_aifusionone") throw new Error("unexpected path");
});
t("sk_live and rk_live are rejected", () => {
  if (!keyLooksLive("sk_live_examplevalue")) throw new Error("sk_live");
  if (!keyLooksLive("rk_live_examplevalue")) throw new Error("rk_live");
  try { assertTestModeKey("sk_live_examplevalue"); throw new Error("should throw"); } catch (e) { if (!/live key/i.test(e.message)) throw e; }
  try { assertTestModeKey("rk_live_examplevalue"); throw new Error("should throw"); } catch (e) { if (!/live key/i.test(e.message)) throw e; }
});
t("sk_test and rk_test are accepted by the shape check (values not used)", () => {
  if (keyLooksLive("sk_test_examplevalue")) throw new Error("false positive sk_test");
  if (keyLooksLive("rk_test_examplevalue")) throw new Error("false positive rk_test");
  assertTestModeKey("sk_test_examplevalue");
  assertTestModeKey("rk_test_examplevalue");
});
t("empty or unknown prefixes are rejected", () => {
  for (const v of ["", "pk_test_x", "whsec_x", "not-a-key"]) {
    let threw = false;
    try { assertTestModeKey(v); } catch { threw = true; }
    if (!threw) throw new Error("accepted " + v);
  }
});

import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
const here = new URL(".", import.meta.url).pathname;
const run = (args, env = {}) => spawnSync(process.execPath, [here + "checkout.mjs", ...args], { env: { PATH: process.env.PATH, ...env }, encoding: "utf8" });
t("draft without --run makes no Stripe call and exits 0", () => {
  const r = run([]);
  if (r.status !== 0 || !/DRAFT/.test(r.stdout) || !/did not call Stripe/.test(r.stdout)) throw new Error("status " + r.status);
});
t("--run without owner approval env is refused (exit 2)", () => {
  const r = run(["--run"]);
  if (r.status !== 2 || !/APPROVED_STRIPE_TEST/.test(r.stderr)) throw new Error("status " + r.status);
});
t("no key material is committed in tests/e2e/stripe", () => {
  for (const f of readdirSync(here)) {
    const text = readFileSync(here + f, "utf8");
    if (/\b(sk|rk)_(live|test)_[A-Za-z0-9]{16,}/.test(text) || /\bwhsec_[A-Za-z0-9]{16,}/.test(text)) throw new Error("key-like string in " + f);
  }
});

console.log("\nSTRIPE GUARD RESULTS: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
