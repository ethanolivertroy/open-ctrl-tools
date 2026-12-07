# Trust Center Desktop (Rust + Rune)

Native, GPU-rendered desktop admin workbench for [`trust-me-bro-center`](../trust-me-bro-center), built in pure Rust (`#![forbid(unsafe_code)]`) with [Anomaly Rune](https://github.com/anomalyco/rune).

It connects to **any** Trust Me Bro Center deployment — Cloudflare Workers, Docker Compose, Kubernetes, AWS ECS, or GCP Cloud Run — using the Admin REST API (`/api/admin/*`) and verifies the `/mcp` Streamable HTTP endpoint.

## What it does

- **Overview:** Inspects site profile, public/private posture, watermarking and subprocessor notice settings, active subscriber count, pending access requests, failed outbox count, and live `/mcp` tool count.
- **Access Requests:** Review buyer requests and approve or deny them directly from the desktop app.
- **Documents & Lifecycle:** View document visibility and advance records along `draft → review → published` (`archived → draft`).
- **Email Outbox:** Inspect queued, sent, and failed emails and retry failed deliveries.
- **Audit Log:** Inspect recent administrative and publishing events.
- **Headless Agent/CI Verification:** Uses Rune's headless runtime so CI or coding agents can run UI tests (`cargo test`) or capture PNG snapshots without a display.

## Run locally

Requires the Rust toolchain specified in [`rust-toolchain.toml`](./rust-toolchain.toml) (managed automatically by `rustup`).

```bash
cd apps/trust-center-desktop

# Optional: pre-fill connection fields from the environment
export TRUST_CENTER_URL=http://127.0.0.1:8787
export ADMIN_TOKEN=your-admin-token

cargo run
```

Without credentials, the app opens with offline Northstar Labs demo data so you can explore the interface immediately.

## Headless snapshots & tests

```bash
# Run headless Rune UI + client tests
cargo test

# Render headless PNG screenshots of built-in scenes
cargo run -- --snap overview.png --scene overview
cargo run -- --snap requests.png --scene requests
cargo run -- --snap content.png --scene content
```
