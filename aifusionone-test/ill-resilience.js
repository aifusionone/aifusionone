// Consolidated re-export of canonical shared resilience module (aifusionone-prod/src/ill-resilience.js).
// Avoids drift between test and prod; deploy-aifusionone-test-labs.mjs bundles src/ill-resilience.js directly.
export * from "../aifusionone-prod/src/ill-resilience.js";
