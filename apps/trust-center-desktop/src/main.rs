//! Native GPU-rendered desktop admin client for Trust Me Bro Center built with Anomaly Rune.
//!
//! Run interactively:
//!   cargo run
//!
//! Render headless snapshots for CI or agent inspection:
//!   cargo run -- --snap overview.png --scene overview
//!   cargo run -- --snap requests.png --scene requests
//!   cargo run -- --snap content.png --scene content

#![forbid(unsafe_code)]

mod client;

use client::{AdminState, ConnectionSnapshot, TrustCenterClient, next_lifecycle};
use rune::tok::{self, Theme, motion, radius, type_};
use rune::{App, AppSpec, Cx, El, Latest, ScrollSpec, TextEdit, Tx, col, el, row, text, text_input};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Tab {
    Overview,
    Requests,
    Content,
    Outbox,
    Audit,
}

#[derive(Clone, Debug)]
enum Action {
    Refresh,
    DecideRequest { id: String, approve: bool },
    SetLifecycle { id: String, lifecycle: String },
    RetryEmail { id: String },
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum ConnStatus {
    Demo,
    Loading(String),
    Connected(String),
    Error(String),
}

struct State {
    url: TextEdit,
    token: TextEdit,
    dark: bool,
    tab: Tab,
    status: ConnStatus,
    admin: AdminState,
    mcp_tools: Option<usize>,
    latest: Latest<Result<ConnectionSnapshot, String>>,
}

impl Default for State {
    fn default() -> Self {
        let initial_url = std::env::var("TRUST_CENTER_URL")
            .unwrap_or_else(|_| "http://127.0.0.1:8787".to_owned());
        let initial_token = std::env::var("ADMIN_TOKEN").unwrap_or_default();
        Self {
            url: TextEdit::new(&initial_url),
            token: TextEdit::new(&initial_token),
            dark: true,
            tab: Tab::Overview,
            status: ConnStatus::Demo,
            admin: AdminState::demo(),
            mcp_tools: Some(34),
            latest: Latest::default(),
        }
    }
}

fn dispatch(state: &mut State, action: Action) {
    let base_url = state.url.text.clone();
    let token = state.token.text.clone();
    let label = match &action {
        Action::Refresh => "Connecting…".to_owned(),
        Action::DecideRequest { id, approve } => {
            format!("{} {id}…", if *approve { "Approving" } else { "Denying" })
        }
        Action::SetLifecycle { id, lifecycle } => format!("Moving {id} → {lifecycle}…"),
        Action::RetryEmail { id } => format!("Requeuing {id}…"),
    };
    state.status = ConnStatus::Loading(label);
    state.latest.request((base_url, token, action), |(url, tok, act)| {
        let client = TrustCenterClient::new(&url, &tok)?;
        match act {
            Action::Refresh => client.fetch_snapshot(),
            Action::DecideRequest { id, approve } => client.decide_access_request(&id, approve),
            Action::SetLifecycle { id, lifecycle } => client.set_document_lifecycle(&id, &lifecycle),
            Action::RetryEmail { id } => client.retry_email(&id),
        }
    });
}

fn badge(label: &str, dark: bool, active: bool, t: Theme) -> El {
    el().px(8.0)
        .py(3.0)
        .radius(radius::SM)
        .fill(if active { tok::accent(0, dark) } else { t.control_off })
        .child(
            text(label.to_owned())
                .font(type_::SECTION)
                .color(if active { t.knob } else { t.text_secondary }),
        )
}

fn stat_card(key: &str, title: &str, value: String, subtitle: &str, t: Theme) -> El {
    col()
        .key(key)
        .grow(1.0)
        .padding(14.0)
        .gap(6.0)
        .radius(radius::MD)
        .fill(t.card)
        .child(text(title.to_owned()).font(type_::LABEL).color(t.text_secondary))
        .child(text(value).font(type_::TITLE).color(t.text))
        .child(text(subtitle.to_owned()).font(type_::SECTION).color(t.text_secondary))
}

fn nav_item(key: &str, label: &str, count: Option<usize>, active: bool, tab: Tab, dark: bool, t: Theme) -> El {
    let mut item = row()
        .key(key)
        .w_full()
        .h(36.0)
        .px(12.0)
        .justify_between()
        .center_y()
        .radius(radius::SM)
        .fill(if active { tok::accent(0, dark) } else { t.control_track })
        .motion(motion::SNAPPY)
        .on_press(move |s: &mut State| s.tab = tab)
        .child(
            text(label.to_owned())
                .font(type_::LABEL)
                .color(if active { t.knob } else { t.text }),
        );
    if let Some(n) = count {
        item = item.child(
            text(n.to_string())
                .font(type_::SECTION)
                .color(if active { t.knob } else { t.text_secondary }),
        );
    }
    item
}

fn render_overview(s: &State, t: Theme) -> El {
    let failed_emails = s.admin.email_outbox.iter().filter(|m| m.status == "failed").count();
    let mcp_text = s
        .mcp_tools
        .map(|n| format!("{n} tools"))
        .unwrap_or_else(|| "Unavailable".into());

    col()
        .key("view-overview")
        .w_full()
        .gap(14.0)
        .child(
            col()
                .w_full()
                .padding(16.0)
                .gap(6.0)
                .radius(radius::MD)
                .fill(t.card)
                .child(
                    row()
                        .w_full()
                        .justify_between()
                        .center_y()
                        .child(text(s.admin.site.company_name.clone()).font(type_::TITLE).color(t.text))
                        .child(badge(
                            if s.admin.site.is_public { "PUBLIC" } else { "PRIVATE" },
                            s.dark,
                            s.admin.site.is_public,
                            t,
                        )),
                )
                .child(text(s.admin.site.headline.clone()).font(type_::BODY).color(t.text_secondary))
                .child(
                    text(format!(
                        "Security contact: {}  •  Location: {}  •  Watermarking: {}  •  Subprocessor notice: {}d",
                        s.admin.site.security_email,
                        s.admin.site.location,
                        if s.admin.site.watermark_documents { "ON" } else { "OFF" },
                        s.admin.site.subprocessor_notice_days
                    ))
                    .font(type_::SECTION)
                    .color(t.text_secondary),
                ),
        )
        .child(
            row()
                .w_full()
                .gap(10.0)
                .child(stat_card(
                    "stat-requests",
                    "Pending Requests",
                    s.admin.totals.pending_access_requests.to_string(),
                    &format!("{} total requests", s.admin.totals.access_requests),
                    t,
                ))
                .child(stat_card(
                    "stat-subscribers",
                    "Active Subscribers",
                    s.admin.totals.active_subscribers.to_string(),
                    &format!("{} total subscribers", s.admin.totals.subscribers),
                    t,
                ))
                .child(stat_card(
                    "stat-outbox",
                    "Failed Emails",
                    failed_emails.to_string(),
                    "Retryable in Outbox",
                    t,
                ))
                .child(stat_card(
                    "stat-mcp",
                    "MCP Server",
                    mcp_text,
                    "/mcp Streamable HTTP",
                    t,
                )),
        )
}

fn render_requests(s: &State, t: Theme) -> El {
    let mut list = col().key("view-requests").w_full().gap(8.0);
    if s.admin.access_requests.is_empty() {
        return list.child(text("No access requests yet.").font(type_::BODY).color(t.text_secondary));
    }
    for req in &s.admin.access_requests {
        let req_id_approve = req.id.clone();
        let req_id_deny = req.id.clone();
        let is_pending = req.status == "pending";
        let mut actions = row().gap(8.0).center_y();
        if is_pending {
            actions = actions
                .child(
                    el().key(format!("approve-{}", req.id))
                        .px(10.0)
                        .py(6.0)
                        .radius(radius::SM)
                        .fill(tok::accent(0, s.dark))
                        .on_press(move |st: &mut State| {
                            dispatch(
                                st,
                                Action::DecideRequest {
                                    id: req_id_approve.clone(),
                                    approve: true,
                                },
                            );
                        })
                        .child(text("Approve").font(type_::LABEL).color(t.knob)),
                )
                .child(
                    el().key(format!("deny-{}", req.id))
                        .px(10.0)
                        .py(6.0)
                        .radius(radius::SM)
                        .fill(t.control_off)
                        .on_press(move |st: &mut State| {
                            dispatch(
                                st,
                                Action::DecideRequest {
                                    id: req_id_deny.clone(),
                                    approve: false,
                                },
                            );
                        })
                        .child(text("Deny").font(type_::LABEL).color(t.text)),
                );
        } else {
            actions = actions.child(badge(&req.status.to_uppercase(), s.dark, req.status == "approved", t));
        }

        let card = row()
            .key(format!("req-{}", req.id))
            .w_full()
            .padding(12.0)
            .justify_between()
            .center_y()
            .radius(radius::MD)
            .fill(t.card)
            .child(
                col()
                    .gap(3.0)
                    .grow(1.0)
                    .child(
                        text(format!("{} — {} ({})", req.name, req.company, req.email))
                            .font(type_::LABEL)
                            .color(t.text),
                    )
                    .child(
                        text(format!("{}  •  {}  •  {}", req.access_level, req.reason, req.created_at))
                            .font(type_::SECTION)
                            .color(t.text_secondary),
                    ),
            )
            .child(actions);
        list = list.child(card);
    }
    list
}

fn render_content(s: &State, t: Theme) -> El {
    let mut list = col().key("view-content").w_full().gap(8.0);
    if s.admin.documents.is_empty() {
        return list.child(text("No documents configured.").font(type_::BODY).color(t.text_secondary));
    }
    for doc in &s.admin.documents {
        let mut right = row()
            .gap(8.0)
            .center_y()
            .child(badge(&doc.lifecycle.to_uppercase(), s.dark, doc.lifecycle == "published", t));

        if let Some(next_stage) = next_lifecycle(&doc.lifecycle) {
            let doc_id = doc.id.clone();
            let target = next_stage.to_owned();
            right = right.child(
                el().key(format!("advance-{}", doc.id))
                    .px(10.0)
                    .py(6.0)
                    .radius(radius::SM)
                    .fill(t.control_off)
                    .on_press(move |st: &mut State| {
                        dispatch(
                            st,
                            Action::SetLifecycle {
                                id: doc_id.clone(),
                                lifecycle: target.clone(),
                            },
                        );
                    })
                    .child(text(format!("Move → {next_stage}")).font(type_::LABEL).color(t.text)),
            );
        }

        list = list.child(
            row()
                .key(format!("doc-{}", doc.id))
                .w_full()
                .padding(12.0)
                .justify_between()
                .center_y()
                .radius(radius::MD)
                .fill(t.card)
                .child(
                    col()
                        .gap(3.0)
                        .grow(1.0)
                        .child(text(doc.title.clone()).font(type_::LABEL).color(t.text))
                        .child(
                            text(format!("{}  •  visibility: {}", doc.category, doc.visibility))
                                .font(type_::SECTION)
                                .color(t.text_secondary),
                        ),
                )
                .child(right),
        );
    }
    list
}

fn render_outbox(s: &State, t: Theme) -> El {
    let mut list = col().key("view-outbox").w_full().gap(8.0);
    if s.admin.email_outbox.is_empty() {
        return list.child(text("Email outbox is empty.").font(type_::BODY).color(t.text_secondary));
    }
    for mail in &s.admin.email_outbox {
        let mut right = row()
            .gap(8.0)
            .center_y()
            .child(badge(&mail.status.to_uppercase(), s.dark, mail.status == "sent", t));
        if mail.status == "failed" {
            let mail_id = mail.id.clone();
            right = right.child(
                el().key(format!("retry-{}", mail.id))
                    .px(10.0)
                    .py(6.0)
                    .radius(radius::SM)
                    .fill(tok::accent(0, s.dark))
                    .on_press(move |st: &mut State| {
                        dispatch(st, Action::RetryEmail { id: mail_id.clone() });
                    })
                    .child(text("Retry").font(type_::LABEL).color(t.knob)),
            );
        }
        let subtitle = match &mail.last_error {
            Some(err) => format!("{}  •  attempts: {}  •  {}", mail.to, mail.attempts, err),
            None => format!("{}  •  template: {}  •  attempts: {}", mail.to, mail.template, mail.attempts),
        };
        list = list.child(
            row()
                .key(format!("mail-{}", mail.id))
                .w_full()
                .padding(12.0)
                .justify_between()
                .center_y()
                .radius(radius::MD)
                .fill(t.card)
                .child(
                    col()
                        .gap(3.0)
                        .grow(1.0)
                        .child(text(mail.subject.clone()).font(type_::LABEL).color(t.text))
                        .child(text(subtitle).font(type_::SECTION).color(t.text_secondary)),
                )
                .child(right),
        );
    }
    list
}

fn render_audit(s: &State, t: Theme) -> El {
    let mut list = col().key("view-audit").w_full().gap(6.0);
    if s.admin.audit_log.is_empty() {
        return list.child(text("No audit entries recorded.").font(type_::BODY).color(t.text_secondary));
    }
    for entry in s.admin.audit_log.iter().take(40) {
        list = list.child(
            row()
                .key(format!("audit-{}", entry.id))
                .w_full()
                .padding(10.0)
                .justify_between()
                .center_y()
                .radius(radius::SM)
                .fill(t.card)
                .child(
                    text(format!("{}  —  {}", entry.action, entry.actor))
                        .font(type_::BODY.mono())
                        .color(t.text),
                )
                .child(text(entry.created_at.clone()).font(type_::SECTION).color(t.text_secondary)),
        );
    }
    list
}

fn view(s: &State, _cx: &mut Cx<State>) -> El {
    let t = tok::theme(s.dark);

    let url_input = text_input(&s.url, type_::BODY)
        .key("url-input")
        .label("Trust Center URL")
        .placeholder("https://trust.example.com", t.text_secondary)
        .color(t.text)
        .grow(1.0)
        .h(36.0)
        .padding(8.0)
        .radius(radius::SM)
        .fill(t.card)
        .on_edit(|st: &mut State| &mut st.url)
        .on_submit(|st: &mut State, _| dispatch(st, Action::Refresh));

    let token_input = text_input(&s.token, type_::BODY)
        .key("token-input")
        .label("Admin Bearer Token")
        .placeholder("ADMIN_TOKEN", t.text_secondary)
        .color(t.text)
        .w(220.0)
        .h(36.0)
        .padding(8.0)
        .radius(radius::SM)
        .fill(t.card)
        .on_edit(|st: &mut State| &mut st.token)
        .on_submit(|st: &mut State, _| dispatch(st, Action::Refresh));

    let connect_btn = el()
        .key("connect-btn")
        .h(36.0)
        .px(14.0)
        .center()
        .radius(radius::SM)
        .fill(tok::accent(0, s.dark))
        .on_press(|st: &mut State| dispatch(st, Action::Refresh))
        .child(text("Connect / Sync").font(type_::LABEL).color(t.knob));

    let theme_btn = el()
        .key("theme-toggle")
        .h(36.0)
        .px(12.0)
        .center()
        .radius(radius::SM)
        .fill(t.control_off)
        .on_press(|st: &mut State| st.dark = !st.dark)
        .child(
            text(if s.dark { "Light" } else { "Dark" })
                .font(type_::LABEL)
                .color(t.text),
        );

    let status_text = match &s.status {
        ConnStatus::Demo => "Offline demo data (enter URL + ADMIN_TOKEN and click Connect / Sync)".to_owned(),
        ConnStatus::Loading(msg) => msg.clone(),
        ConnStatus::Connected(msg) => msg.clone(),
        ConnStatus::Error(err) => format!("Error: {err}"),
    };

    let sidebar = col()
        .key("sidebar")
        .w(200.0)
        .gap(6.0)
        .child(text("Trust Me Bro").font(type_::TITLE).color(t.text))
        .child(text("Desktop Admin").font(type_::SECTION).color(t.text_secondary))
        .child(nav_item("nav-overview", "Overview", None, s.tab == Tab::Overview, Tab::Overview, s.dark, t))
        .child(nav_item(
            "nav-requests",
            "Access Requests",
            Some(s.admin.totals.pending_access_requests),
            s.tab == Tab::Requests,
            Tab::Requests,
            s.dark,
            t,
        ))
        .child(nav_item(
            "nav-content",
            "Documents",
            Some(s.admin.documents.len()),
            s.tab == Tab::Content,
            Tab::Content,
            s.dark,
            t,
        ))
        .child(nav_item(
            "nav-outbox",
            "Email Outbox",
            Some(s.admin.email_outbox.len()),
            s.tab == Tab::Outbox,
            Tab::Outbox,
            s.dark,
            t,
        ))
        .child(nav_item(
            "nav-audit",
            "Audit Log",
            Some(s.admin.audit_log.len()),
            s.tab == Tab::Audit,
            Tab::Audit,
            s.dark,
            t,
        ));

    let body = match s.tab {
        Tab::Overview => render_overview(s, t),
        Tab::Requests => render_requests(s, t),
        Tab::Content => render_content(s, t),
        Tab::Outbox => render_outbox(s, t),
        Tab::Audit => render_audit(s, t),
    };

    let content_pane = col()
        .key("main-pane")
        .grow(1.0)
        .h_full()
        .shrink()
        .min_h(0.0)
        .gap(12.0)
        .child(
            row()
                .w_full()
                .gap(8.0)
                .center_y()
                .child(url_input)
                .child(token_input)
                .child(connect_btn)
                .child(theme_btn),
        )
        .child(text(status_text).font(type_::SECTION).color(t.text_secondary))
        .child(
            col()
                .grow(1.0)
                .w_full()
                .shrink()
                .min_h(0.0)
                .scroll(ScrollSpec { stick_bottom: false })
                .child(body),
        );

    row()
        .w_full()
        .h_full()
        .padding(16.0)
        .gap(16.0)
        .fill(t.bg)
        .child(sidebar)
        .child(content_pane)
}

fn main() {
    let mut spec = AppSpec::new("Trust Center Admin", (980.0, 640.0), State::default, view);
    spec.scenes = &[
        ("overview", |s| s.tab = Tab::Overview),
        ("requests", |s| s.tab = Tab::Requests),
        ("content", |s| s.tab = Tab::Content),
        ("outbox", |s| s.tab = Tab::Outbox),
        ("light", |s| s.dark = false),
    ];
    spec.setup = Some(|s: &mut State, waker| s.latest.set_waker(waker));
    spec.poll = Some(|s: &mut State, _, _tx: &mut Tx| {
        let Some(result) = s.latest.take() else {
            return false;
        };
        match result {
            Ok(snapshot) => {
                s.admin = snapshot.admin_state;
                s.mcp_tools = snapshot.mcp_tool_count;
                s.status = ConnStatus::Connected(snapshot.summary);
            }
            Err(err) => {
                s.status = ConnStatus::Error(err);
            }
        }
        true
    });

    App::new(spec).run();
}

#[cfg(test)]
mod tests {
    use super::*;
    use rune::{Env, Runtime};

    #[test]
    fn switches_tabs_and_toggles_theme_headlessly() {
        let env = Env {
            system_dark: true,
            scale: 2.0,
        };
        let mut rt = Runtime::new(State::default(), view, (980.0, 640.0), env);
        rt.frame(0.0);
        assert_eq!(rt.state.tab, Tab::Overview);
        assert!(rt.state.dark);

        let (x, y) = rt.find("nav-requests").expect("nav-requests exists");
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        rt.frame(1.0 / 60.0);
        assert_eq!(rt.state.tab, Tab::Requests);
        assert!(rt.find("approve-req-101").is_some());

        let (tx, ty) = rt.find("theme-toggle").expect("theme-toggle exists");
        rt.pointer_down(tx, ty);
        rt.pointer_up(tx, ty);
        rt.frame(1.0 / 60.0);
        assert!(!rt.state.dark);
    }

    #[test]
    fn lifecycle_transitions_match_trust_center_rules() {
        assert_eq!(next_lifecycle("draft"), Some("review"));
        assert_eq!(next_lifecycle("review"), Some("published"));
        assert_eq!(next_lifecycle("published"), None);
        assert_eq!(next_lifecycle("archived"), Some("draft"));
    }
}
