#!/usr/bin/env node
// DRAFT only. End-to-end Stripe TEST-mode checkout for AI Fusion One.
// Does not run against Stripe, create sessions, or read key files unless the
// owner has approved billing+credentials AND this process is started with
// --run and APPROVED_STRIPE_TEST=1.
//
// Planned coverage (not executed in this commit):
//  1. Create a Checkout session via POST /v1/billing/checkout { pack: "10", mode: "test" }
//     using Worker bindings STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET (names only).
//  2. Complete the session with Stripe test card 4242 4242 4242 4242 (no real money).
//  3. POST the checkout.session.completed webhook to /v1/billing/webhook and verify
//     the Stripe-Signature HMAC against STRIPE_WEBHOOK_SECRET.
//  4. Confirm card_test credits were recorded (GET /v1/billing/balance) and a
//     stripe_events row / credit_ledger entry exists for the session.
//  5. Declined card (4000 0000 0000 0002): no session completion, no credit.
//  6. Duplicate webhook delivery: second POST with the same event id is idempotent
//     (credited=false, duplicate=true) and does not double the balance.
//
// Hard guards: refuse sk_live_/rk_live_ keys; refuse --run without owner approval
// env; never print key material.
import { readFileSync, existsSync } from "node:fs";
import { assertTestModeKey, SECRET_NAME, SECRET_PATH } from "./guard.js";

const APPROVED = process.env.APPROVED_STRIPE_TEST === "1";
const wantRun = process.argv.includes("--run");

export function loadTestKeyFromNamedSecret() {
  // Read only the test-key path. Never read STRIPE_LIVE_SECRET_KEY.
  if (!existsSync(SECRET_PATH)) {
    const err = new Error("Test key file is not present at the named path (" + SECRET_NAME + ").");
    err.code = "missing_test_key";
    throw err;
  }
  const value = readFileSync(SECRET_PATH, "utf8").trim();
  assertTestModeKey(value);
  return value;
}

if (import.meta.filename === process.argv[1] || process.argv[1] && process.argv[1].endsWith("checkout.mjs")) {
  if (!wantRun) {
    console.log("WO-0004 Stripe test-mode e2e is a DRAFT.");
    console.log("Status: awaiting owner approval (billing, credentials).");
    console.log("Secret names only: " + SECRET_NAME + " at " + SECRET_PATH + "; webhook secret name STRIPE_WEBHOOK_SECRET.");
    console.log("This process did not read a key file, did not call Stripe, and did not create a checkout session.");
    process.exit(0);
  }
  if (!APPROVED) {
    console.error("Refusing --run: APPROVED_STRIPE_TEST=1 is not set. Owner approval is required.");
    process.exit(2);
  }
  // Even with approval, the live-key guard runs before any Stripe call.
  try {
    loadTestKeyFromNamedSecret();
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  console.error("Owner approval is present and the key looks like test mode, but the live Stripe run is not implemented in this draft.");
  process.exit(2);
}
