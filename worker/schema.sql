-- workorders-dev (dev/test only). Separate D1 from aifusionone and alfred-inbox.
CREATE TABLE IF NOT EXISTS work_orders (
  id TEXT PRIMARY KEY,
  schema_version TEXT NOT NULL,
  title TEXT NOT NULL,
  goal TEXT NOT NULL,
  scope TEXT NOT NULL,
  inputs_json TEXT NOT NULL DEFAULT '{}',
  acceptance_tests_json TEXT NOT NULL,
  constraints_json TEXT NOT NULL,
  approver TEXT NOT NULL DEFAULT 'owner',
  status TEXT NOT NULL,
  links_json TEXT NOT NULL DEFAULT '[]',
  channel TEXT NOT NULL DEFAULT 'api',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wo_status_updated ON work_orders(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS work_order_results (
  id TEXT PRIMARY KEY,
  work_order_id TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  status TEXT NOT NULL,
  summary TEXT NOT NULL,
  branch TEXT,
  pull_request TEXT,
  test_evidence_json TEXT NOT NULL DEFAULT '[]',
  risks_json TEXT NOT NULL DEFAULT '[]',
  approval_needed INTEGER NOT NULL DEFAULT 0,
  approval_needed_for_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  FOREIGN KEY (work_order_id) REFERENCES work_orders(id)
);
CREATE INDEX IF NOT EXISTS idx_wor_wo_created ON work_order_results(work_order_id, created_at DESC);
