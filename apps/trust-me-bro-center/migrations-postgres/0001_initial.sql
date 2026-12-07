-- Consolidated PostgreSQL schema for Trust Me Bro Center (equivalent to SQLite migrations 0001..0011).
-- Designed for multi-replica HA deployments (Kubernetes, AWS ECS/RDS, GCP Cloud Run/Cloud SQL).

CREATE TABLE site_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  company_name TEXT NOT NULL,
  headline TEXT NOT NULL,
  summary TEXT NOT NULL,
  security_email TEXT NOT NULL,
  location TEXT NOT NULL,
  accent TEXT NOT NULL DEFAULT '#1f6b52',
  updated_at TEXT NOT NULL,
  logo_url TEXT NOT NULL DEFAULT '',
  logo_object_key TEXT,
  title TEXT NOT NULL DEFAULT '',
  privacy_policy_url TEXT NOT NULL DEFAULT '',
  is_public INTEGER NOT NULL DEFAULT 1 CHECK (is_public IN (0, 1)),
  banner_setting TEXT NOT NULL DEFAULT 'MINIMAL' CHECK (banner_setting IN ('GRADIENT', 'MINIMAL', 'CUSTOM_IMAGE')),
  banner_start_color TEXT NOT NULL DEFAULT '',
  banner_end_color TEXT NOT NULL DEFAULT '',
  banner_object_key TEXT,
  secondary_color TEXT NOT NULL DEFAULT '',
  favicon_object_key TEXT,
  control_visibility_mode TEXT NOT NULL DEFAULT 'SHOW_ALL_WITH_STATUS' CHECK (control_visibility_mode IN ('SHOW_OK_ONLY', 'SHOW_OK_AND_UNMAPPED', 'SHOW_ALL_WITHOUT_STATUS', 'SHOW_ALL_WITH_STATUS')),
  data_collected_heading TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT '',
  subprocessor_notice_days INTEGER NOT NULL DEFAULT 30 CHECK (subprocessor_notice_days BETWEEN 0 AND 365),
  subprocessor_objection_days INTEGER NOT NULL DEFAULT 15 CHECK (subprocessor_objection_days BETWEEN 0 AND 365),
  watermark_documents INTEGER NOT NULL DEFAULT 1 CHECK (watermark_documents IN (0, 1)),
  nda_text TEXT NOT NULL DEFAULT ''
);

CREATE TABLE resource_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE faq_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE certifications (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  lifecycle TEXT NOT NULL DEFAULT 'draft' CHECK (lifecycle IN ('draft', 'review', 'published', 'archived')),
  standard TEXT,
  badge_object_key TEXT
);

CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'request')),
  source_type TEXT NOT NULL CHECK (source_type IN ('external', 'r2')),
  url TEXT,
  object_key TEXT,
  version TEXT NOT NULL DEFAULT '1.0',
  published_at TEXT,
  review_at TEXT,
  lifecycle TEXT NOT NULL DEFAULT 'draft' CHECK (lifecycle IN ('draft', 'review', 'published', 'archived')),
  category_id TEXT,
  file_name TEXT,
  mime_type TEXT,
  CHECK ((source_type = 'external' AND object_key IS NULL) OR (source_type = 'r2' AND object_key IS NOT NULL))
);

CREATE TABLE faqs (
  id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  lifecycle TEXT NOT NULL DEFAULT 'draft' CHECK (lifecycle IN ('draft', 'review', 'published', 'archived')),
  category_id TEXT
);

CREATE TABLE subprocessors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  purpose TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  lifecycle TEXT NOT NULL DEFAULT 'draft' CHECK (lifecycle IN ('draft', 'review', 'published', 'archived')),
  description TEXT NOT NULL DEFAULT '',
  effective_date TEXT,
  notified_at TEXT
);

CREATE TABLE updates (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  published_at TEXT NOT NULL,
  lifecycle TEXT NOT NULL DEFAULT 'draft' CHECK (lifecycle IN ('draft', 'review', 'published', 'archived')),
  notified_at TEXT,
  category TEXT NOT NULL DEFAULT 'GENERAL' CHECK (category IN ('GENERAL', 'COMPLIANCE', 'SECURITY', 'PRIVACY', 'INCIDENT', 'ROADMAP')),
  visibility_type TEXT NOT NULL DEFAULT 'PUBLIC' CHECK (visibility_type IN ('PUBLIC', 'PRIVATE'))
);

CREATE TABLE videos (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE control_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'PUBLIC' CHECK (visibility IN ('PUBLIC', 'SHAREABLE')),
  status_visibility_override TEXT CHECK (status_visibility_override IS NULL OR status_visibility_override IN ('SHOW_OK_ONLY', 'SHOW_OK_AND_UNMAPPED', 'SHOW_ALL_WITHOUT_STATUS', 'SHOW_ALL_WITH_STATUS')),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE controls (
  id TEXT PRIMARY KEY,
  external_id TEXT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'UNMAPPED' CHECK (status IN ('OK', 'NEEDS_ATTENTION', 'UNMAPPED')),
  tags_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE control_category_members (
  category_id TEXT NOT NULL REFERENCES control_categories (id) ON DELETE CASCADE,
  control_id TEXT NOT NULL REFERENCES controls (id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (category_id, control_id)
);

CREATE TABLE data_collected (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('COLLECTED', 'HIDDEN', 'NOT_COLLECTED')),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE subscribers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'unsubscribed')),
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  confirm_token_hash TEXT,
  confirm_expires_at TEXT,
  unsubscribe_token TEXT
);

CREATE TABLE access_requests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  company TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  requested_resources_json TEXT,
  access_level TEXT NOT NULL DEFAULT 'PARTIAL_ACCESS' CHECK (access_level IN ('FULL_ACCESS', 'PARTIAL_ACCESS')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied')),
  denial_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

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

CREATE TABLE viewers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  company_name TEXT NOT NULL DEFAULT '',
  access_level TEXT NOT NULL DEFAULT 'PARTIAL_ACCESS' CHECK (access_level IN ('FULL_ACCESS', 'PARTIAL_ACCESS')),
  resource_ids_json TEXT,
  nda_required INTEGER NOT NULL DEFAULT 0 CHECK (nda_required IN (0, 1)),
  nda_accepted_at TEXT,
  expires_at TEXT,
  token_hash TEXT UNIQUE,
  added_by TEXT NOT NULL DEFAULT 'admin',
  access_request_id TEXT,
  invite_sent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  removed_at TEXT
);

CREATE TABLE nda_agreements (
  sha256 TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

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

CREATE TABLE chatbot_conversations (
  id TEXT PRIMARY KEY,
  first_message TEXT NOT NULL,
  num_messages INTEGER NOT NULL DEFAULT 0,
  user_email TEXT,
  is_public INTEGER NOT NULL DEFAULT 1 CHECK (is_public IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE chatbot_messages (
  seq BIGSERIAL,
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES chatbot_conversations (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('USER', 'ASSISTANT')),
  message TEXT NOT NULL,
  references_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE TABLE email_outbox (
  id TEXT PRIMARY KEY,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  template TEXT NOT NULL,
  headers_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  claimed_at TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT
);

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

-- Shared multi-replica rate limit buckets for HA deployments.
CREATE TABLE rate_limits (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at BIGINT NOT NULL
);

-- Indexes
CREATE INDEX idx_access_requests_email_status ON access_requests (email, status);
CREATE INDEX idx_access_requests_status_date ON access_requests (status, created_at DESC);
CREATE INDEX idx_audit_log_date ON audit_log (created_at DESC);
CREATE INDEX idx_certifications_lifecycle_order ON certifications (lifecycle, sort_order);
CREATE INDEX idx_chatbot_conversations_date ON chatbot_conversations (created_at DESC);
CREATE INDEX idx_chatbot_messages_conversation ON chatbot_messages (conversation_id, created_at, seq);
CREATE INDEX idx_control_members_control ON control_category_members (control_id);
CREATE INDEX idx_documents_lifecycle ON documents (lifecycle, category);
CREATE INDEX idx_email_outbox_status_date ON email_outbox (status, created_at);
CREATE INDEX idx_faqs_lifecycle_order ON faqs (lifecycle, sort_order);
CREATE INDEX idx_nda_acceptances_viewer ON nda_acceptances (viewer_id, accepted_at DESC);
CREATE INDEX idx_subprocessors_lifecycle_order ON subprocessors (lifecycle, sort_order);
CREATE UNIQUE INDEX idx_subscribers_confirm_token ON subscribers (confirm_token_hash) WHERE confirm_token_hash IS NOT NULL;
CREATE UNIQUE INDEX idx_subscribers_unsubscribe_token ON subscribers (unsubscribe_token) WHERE unsubscribe_token IS NOT NULL;
CREATE INDEX idx_updates_lifecycle_date ON updates (lifecycle, published_at DESC);
CREATE INDEX idx_rate_limits_reset_at ON rate_limits (reset_at);

-- Audit trigger matching SQLite audit_subscriber_insert without requiring pgcrypto extension.
CREATE OR REPLACE FUNCTION fn_audit_subscriber_insert() RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO audit_log (id, actor, action, detail_json, created_at)
  VALUES (md5(NEW.id || ':' || clock_timestamp()::text || ':' || random()::text), 'public', 'subscriber.created', '{}', NEW.created_at);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_subscriber_insert
AFTER INSERT ON subscribers
FOR EACH ROW
EXECUTE FUNCTION fn_audit_subscriber_insert();

-- Northstar Labs demonstration seed content.
INSERT INTO site_config (
  id, company_name, headline, summary, security_email, location, accent, updated_at, created_at
) VALUES (
  1,
  'Northstar Labs',
  'Security should be easy to inspect.',
  'Review our security program, data practices, subprocessors, and current assurance materials in one place.',
  'security@northstar.example',
  'United States',
  '#1f6b52',
  '2026-08-30T00:00:00.000Z',
  '2026-08-30T00:00:00.000Z'
);

INSERT INTO resource_categories (id, name, sort_order) VALUES
  ('cat-security', 'Security', 1),
  ('cat-audit', 'Audit', 2),
  ('cat-testing', 'Testing', 3);

INSERT INTO certifications (id, name, status, description, sort_order, lifecycle, standard) VALUES
  ('soc2-type-ii', 'SOC 2 Type II', 'Current', 'Independent examination covering security and availability controls.', 1, 'published', 'soc2'),
  ('iso-27001', 'ISO 27001', 'Aligned', 'Security program mapped to ISO 27001 control domains.', 2, 'published', 'iso27001'),
  ('gdpr', 'GDPR', 'Supported', 'Contractual and operational measures for applicable privacy obligations.', 3, 'published', 'gdpr');

INSERT INTO documents (id, title, description, category, visibility, source_type, url, version, published_at, review_at, lifecycle, category_id) VALUES
  ('security-overview', 'Security overview', 'A concise summary of program ownership, access control, encryption, resilience, and incident response.', 'Security', 'public', 'external', '/demo/security-overview.txt', '1.0', '2026-08-30', '2027-08-30', 'published', 'cat-security'),
  ('soc2-report', 'SOC 2 Type II report', 'Available to qualified customers and prospects after review.', 'Audit', 'request', 'external', NULL, '2026', '2026-08-30', '2027-08-30', 'published', 'cat-audit'),
  ('penetration-test', 'Penetration test summary', 'Executive findings summary from the latest independent assessment.', 'Testing', 'request', 'external', NULL, '2026', '2026-07-15', '2027-07-15', 'published', 'cat-testing');

INSERT INTO faqs (id, question, answer, sort_order, lifecycle) VALUES
  ('hosting', 'Where is customer data hosted?', 'Production customer data is hosted in the United States. Regional commitments are documented in the applicable agreement.', 1, 'published'),
  ('encryption', 'Is customer data encrypted?', 'Yes. Data is encrypted in transit using modern TLS and encrypted at rest using managed encryption controls.', 2, 'published'),
  ('ai-training', 'Is customer data used to train shared AI models?', 'No. Customer data is not used to train models shared across customers.', 3, 'published'),
  ('incident', 'How do I report a security issue?', 'Email the security contact listed on this page. Include a concise description and reproduction details when possible.', 4, 'published');

INSERT INTO subprocessors (id, name, purpose, location, url, sort_order, lifecycle, description, effective_date, notified_at) VALUES
  ('cloudflare', 'Cloudflare', 'Edge delivery, application security, trust-center hosting, data storage, and transactional email.', 'Global', 'https://www.cloudflare.com/', 1, 'published', '', NULL, '2026-08-30T00:00:00.000Z');

INSERT INTO updates (id, title, body, published_at, lifecycle, category, visibility_type) VALUES
  ('annual-review', 'Annual assurance materials refreshed', 'The current security overview and independent assessment dates have been updated for the annual review cycle.', '2026-08-30T00:00:00.000Z', 'published', 'GENERAL', 'PUBLIC'),
  ('subprocessor-review', 'Subprocessor register reviewed', 'The public subprocessor register was reviewed and confirmed current.', '2026-07-12T00:00:00.000Z', 'published', 'GENERAL', 'PUBLIC');
