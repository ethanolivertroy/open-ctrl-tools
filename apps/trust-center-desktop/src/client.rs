#![forbid(unsafe_code)]

use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SiteConfig {
    #[serde(default)]
    pub company_name: String,
    #[serde(default)]
    pub headline: String,
    #[serde(default)]
    pub security_email: String,
    #[serde(default)]
    pub location: String,
    #[serde(default)]
    pub is_public: bool,
    #[serde(default)]
    pub watermark_documents: bool,
    #[serde(default)]
    pub subprocessor_notice_days: u32,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminTotals {
    #[serde(default)]
    pub subscribers: usize,
    #[serde(default)]
    pub active_subscribers: usize,
    #[serde(default)]
    pub access_requests: usize,
    #[serde(default)]
    pub pending_access_requests: usize,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentRecord {
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub visibility: String,
    #[serde(default)]
    pub lifecycle: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccessRequestRecord {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub company: String,
    #[serde(default)]
    pub reason: String,
    #[serde(default)]
    pub access_level: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub created_at: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutboxEmail {
    pub id: String,
    #[serde(default)]
    pub to: String,
    #[serde(default)]
    pub subject: String,
    #[serde(default)]
    pub template: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub attempts: u32,
    #[serde(default)]
    pub last_error: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditEntry {
    pub id: String,
    #[serde(default)]
    pub actor: String,
    #[serde(default)]
    pub action: String,
    #[serde(default)]
    pub created_at: String,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminState {
    #[serde(default)]
    pub site: SiteConfig,
    #[serde(default)]
    pub totals: AdminTotals,
    #[serde(default)]
    pub documents: Vec<DocumentRecord>,
    #[serde(default)]
    pub access_requests: Vec<AccessRequestRecord>,
    #[serde(default)]
    pub email_outbox: Vec<OutboxEmail>,
    #[serde(default)]
    pub audit_log: Vec<AuditEntry>,
}

impl AdminState {
    /// Offline demonstration dataset matching Northstar Labs so the desktop app
    /// renders immediately before connecting and supports headless `--snap` scenes.
    pub fn demo() -> Self {
        Self {
            site: SiteConfig {
                company_name: "Northstar Labs".into(),
                headline: "Security should be easy to inspect.".into(),
                security_email: "security@northstar.example".into(),
                location: "United States".into(),
                is_public: true,
                watermark_documents: true,
                subprocessor_notice_days: 30,
            },
            totals: AdminTotals {
                subscribers: 14,
                active_subscribers: 12,
                access_requests: 3,
                pending_access_requests: 2,
            },
            documents: vec![
                DocumentRecord {
                    id: "security-overview".into(),
                    title: "Security overview".into(),
                    category: "Security".into(),
                    visibility: "public".into(),
                    lifecycle: "published".into(),
                },
                DocumentRecord {
                    id: "soc2-report".into(),
                    title: "SOC 2 Type II report (2026)".into(),
                    category: "Audit".into(),
                    visibility: "request".into(),
                    lifecycle: "published".into(),
                },
                DocumentRecord {
                    id: "pentest-q4".into(),
                    title: "Q4 External Penetration Test".into(),
                    category: "Testing".into(),
                    visibility: "request".into(),
                    lifecycle: "review".into(),
                },
                DocumentRecord {
                    id: "iso-soa-draft".into(),
                    title: "ISO 27001 Statement of Applicability".into(),
                    category: "Audit".into(),
                    visibility: "request".into(),
                    lifecycle: "draft".into(),
                },
            ],
            access_requests: vec![
                AccessRequestRecord {
                    id: "req-101".into(),
                    name: "Avery Chen".into(),
                    email: "avery@acme-enterprise.example".into(),
                    company: "Acme Enterprise".into(),
                    reason: "Annual vendor security assessment".into(),
                    access_level: "PARTIAL_ACCESS".into(),
                    status: "pending".into(),
                    created_at: "2026-12-05T16:12:00Z".into(),
                },
                AccessRequestRecord {
                    id: "req-102".into(),
                    name: "Jordan Patel".into(),
                    email: "jordan@globex-bank.example".into(),
                    company: "Globex Financial".into(),
                    reason: "SOC 2 & pen test review for procurement".into(),
                    access_level: "FULL_ACCESS".into(),
                    status: "pending".into(),
                    created_at: "2026-12-06T09:40:00Z".into(),
                },
                AccessRequestRecord {
                    id: "req-100".into(),
                    name: "Morgan Ruiz".into(),
                    email: "morgan@contoso.example".into(),
                    company: "Contoso".into(),
                    reason: "Renewal check-in".into(),
                    access_level: "PARTIAL_ACCESS".into(),
                    status: "approved".into(),
                    created_at: "2026-12-03T11:20:00Z".into(),
                },
            ],
            email_outbox: vec![
                OutboxEmail {
                    id: "mail-1".into(),
                    to: "morgan@contoso.example".into(),
                    subject: "Northstar Labs: your trust center access link".into(),
                    template: "viewer-access".into(),
                    status: "sent".into(),
                    attempts: 1,
                    last_error: None,
                },
                OutboxEmail {
                    id: "mail-2".into(),
                    to: "security-alerts@partner.example".into(),
                    subject: "Northstar Labs trust center update".into(),
                    template: "update-published".into(),
                    status: "failed".into(),
                    attempts: 5,
                    last_error: Some("SMTP 451 temporary relay error".into()),
                },
            ],
            audit_log: vec![
                AuditEntry {
                    id: "aud-1".into(),
                    actor: "secops@northstar.example".into(),
                    action: "documents.lifecycle_changed".into(),
                    created_at: "2026-12-06T11:05:00Z".into(),
                },
                AuditEntry {
                    id: "aud-2".into(),
                    actor: "admin".into(),
                    action: "access_request.approved".into(),
                    created_at: "2026-12-05T14:30:00Z".into(),
                },
            ],
        }
    }
}

#[derive(Clone, Debug)]
pub struct ConnectionSnapshot {
    pub admin_state: AdminState,
    pub mcp_tool_count: Option<usize>,
    pub summary: String,
}

#[derive(Clone, Debug)]
pub struct TrustCenterClient {
    base_url: String,
    token: String,
}

impl TrustCenterClient {
    pub fn new(base_url: &str, token: &str) -> Result<Self, String> {
        let trimmed = base_url.trim().trim_end_matches('/');
        if trimmed.is_empty() {
            return Err("Enter a Trust Center URL (e.g. http://127.0.0.1:8787)".into());
        }
        if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
            return Err("Trust Center URL must start with http:// or https://".into());
        }
        let token = token.trim();
        if token.is_empty() {
            return Err("Enter ADMIN_TOKEN to authenticate".into());
        }
        Ok(Self {
            base_url: trimmed.to_owned(),
            token: token.to_owned(),
        })
    }

    fn auth_header(&self) -> String {
        format!("Bearer {}", self.token)
    }

    pub fn fetch_snapshot(&self) -> Result<ConnectionSnapshot, String> {
        let url = format!("{}/api/admin/state", self.base_url);
        let mut response = ureq::get(&url)
            .header("Authorization", &self.auth_header())
            .header("Accept", "application/json")
            .call()
            .map_err(|err| format!("GET /api/admin/state failed: {err}"))?;

        let admin_state: AdminState = response
            .body_mut()
            .read_json()
            .map_err(|err| format!("Invalid admin state JSON: {err}"))?;

        let mcp_tool_count = self.list_mcp_tools().ok().map(|tools| tools.len());
        let summary = match mcp_tool_count {
            Some(count) => format!("Connected to {} ({count} MCP tools)", self.base_url),
            None => format!("Connected to {}", self.base_url),
        };
        Ok(ConnectionSnapshot {
            admin_state,
            mcp_tool_count,
            summary,
        })
    }

    pub fn list_mcp_tools(&self) -> Result<Vec<String>, String> {
        let url = format!("{}/mcp", self.base_url);
        let payload = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/list",
            "params": {}
        });
        let mut response = ureq::post(&url)
            .header("Authorization", &self.auth_header())
            .header("Accept", "application/json, text/event-stream")
            .send_json(&payload)
            .map_err(|err| format!("POST /mcp failed: {err}"))?;

        let body: Value = response
            .body_mut()
            .read_json()
            .map_err(|err| format!("Invalid MCP response: {err}"))?;

        let names = body
            .pointer("/result/tools")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(|item| item.get("name").and_then(Value::as_str).map(str::to_owned))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        Ok(names)
    }

    pub fn decide_access_request(&self, id: &str, approve: bool) -> Result<ConnectionSnapshot, String> {
        let action = if approve { "approve" } else { "deny" };
        let url = format!("{}/api/admin/access-requests/{id}/{action}", self.base_url);
        let body = if approve {
            json!({})
        } else {
            json!({ "reason": "Declined from desktop client" })
        };
        ureq::post(&url)
            .header("Authorization", &self.auth_header())
            .send_json(&body)
            .map_err(|err| format!("Failed to {action} request {id}: {err}"))?;
        let mut snapshot = self.fetch_snapshot()?;
        snapshot.summary = format!("Request {id} {action}d");
        Ok(snapshot)
    }

    pub fn set_document_lifecycle(&self, id: &str, lifecycle: &str) -> Result<ConnectionSnapshot, String> {
        let url = format!("{}/api/admin/resources/documents/{id}/lifecycle", self.base_url);
        ureq::post(&url)
            .header("Authorization", &self.auth_header())
            .send_json(json!({ "lifecycle": lifecycle }))
            .map_err(|err| format!("Failed to set lifecycle for {id}: {err}"))?;
        let mut snapshot = self.fetch_snapshot()?;
        snapshot.summary = format!("Document {id} moved to {lifecycle}");
        Ok(snapshot)
    }

    pub fn retry_email(&self, id: &str) -> Result<ConnectionSnapshot, String> {
        let url = format!("{}/api/admin/emails/{id}/retry", self.base_url);
        ureq::post(&url)
            .header("Authorization", &self.auth_header())
            .send_json(json!({}))
            .map_err(|err| format!("Failed to retry email {id}: {err}"))?;
        let mut snapshot = self.fetch_snapshot()?;
        snapshot.summary = format!("Requeued email {id}");
        Ok(snapshot)
    }
}

pub fn next_lifecycle(current: &str) -> Option<&'static str> {
    match current {
        "draft" => Some("review"),
        "review" => Some("published"),
        "archived" => Some("draft"),
        _ => None,
    }
}
