-- Subprocessor notice window: effective dates, notice tracking, and site-wide windows.
ALTER TABLE subprocessors ADD COLUMN effective_date TEXT;
ALTER TABLE subprocessors ADD COLUMN notified_at TEXT;
-- Subprocessors published before this migration were already announced; do not
-- treat a later republish as a brand-new appointment.
UPDATE subprocessors SET notified_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE lifecycle IN ('published', 'archived');

ALTER TABLE site_config ADD COLUMN subprocessor_notice_days INTEGER NOT NULL DEFAULT 30 CHECK (subprocessor_notice_days BETWEEN 0 AND 365);
ALTER TABLE site_config ADD COLUMN subprocessor_objection_days INTEGER NOT NULL DEFAULT 15 CHECK (subprocessor_objection_days BETWEEN 0 AND 365);

-- Per-viewer watermarking of request-only files.
ALTER TABLE site_config ADD COLUMN watermark_documents INTEGER NOT NULL DEFAULT 1 CHECK (watermark_documents IN (0, 1));

-- Confidentiality agreement text shown to viewers. Empty uses the built-in default.
ALTER TABLE site_config ADD COLUMN nda_text TEXT NOT NULL DEFAULT '';

-- Every agreement version a viewer accepted, keyed by the SHA-256 of its exact text.
CREATE TABLE nda_agreements (
  sha256 TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- One row per click-through acceptance. Rows are never updated or deleted by the app.
CREATE TABLE nda_acceptances (
  id TEXT PRIMARY KEY,
  viewer_id TEXT NOT NULL,
  email TEXT NOT NULL,
  signer_name TEXT NOT NULL,
  company_name TEXT NOT NULL DEFAULT '',
  nda_sha256 TEXT NOT NULL REFERENCES nda_agreements (sha256),
  ip_address TEXT,
  user_agent TEXT,
  accepted_at TEXT NOT NULL
);
CREATE INDEX idx_nda_acceptances_viewer ON nda_acceptances (viewer_id, accepted_at DESC);

-- Email-domain rules that decide access requests without an admin.
CREATE TABLE access_rules (
  id TEXT PRIMARY KEY,
  domain TEXT NOT NULL UNIQUE,
  action TEXT NOT NULL CHECK (action IN ('APPROVE', 'DENY')),
  access_level TEXT NOT NULL DEFAULT 'PARTIAL_ACCESS' CHECK (access_level IN ('FULL_ACCESS', 'PARTIAL_ACCESS')),
  nda_required INTEGER NOT NULL DEFAULT 1 CHECK (nda_required IN (0, 1)),
  expires_in_days INTEGER CHECK (expires_in_days IS NULL OR expires_in_days BETWEEN 1 AND 3650),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
