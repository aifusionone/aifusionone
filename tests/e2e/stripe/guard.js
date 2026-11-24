// Live-key guard used by the draft Stripe test-mode e2e. Keys are referenced by
// name or path only. This module never prints a key.
export const SECRET_NAME = "STRIPE_SECRET_KEY";
export const SECRET_PATH = "/home/box/secrets/stripe_sk_test_aifusionone";
export const WEBHOOK_SECRET_NAME = "STRIPE_WEBHOOK_SECRET";
export const LIVE_SECRET_NAME = "STRIPE_LIVE_SECRET_KEY"; // must never be loaded by this test

export function keyLooksLive(value) {
  const v = String(value || "");
  return /^(sk|rk)_live_/.test(v);
}

export function keyLooksTest(value) {
  const v = String(value || "");
  return /^(sk|rk)_test_[A-Za-z0-9]+/.test(v);
}

export function assertTestModeKey(value) {
  if (keyLooksLive(value)) {
    const err = new Error("Refusing to run: the configured Stripe key is a live key (sk_live/rk_live).");
    err.code = "live_key_forbidden";
    throw err;
  }
  if (!keyLooksTest(value)) {
    const err = new Error("Refusing to run: the configured Stripe key is not a test key (sk_test/rk_test).");
    err.code = "not_a_test_key";
    throw err;
  }
}
