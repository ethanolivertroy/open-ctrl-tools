# Access graph fixture

Fictional company Northwind. Account `111122223333` is production. Account `444455556666` is audit. The sensitive resource is `arn:aws:s3:::northwind-payments-ledger`. Nothing here is a real account, person, or bucket.

`prod.iam.json` and `audit.iam.json` are the shape of `aws iam get-account-authorization-details`. `okta.json` is a bundle of Okta groups (with nested users) and AWS apps (with group assignments). diagram-kit reads the files and does not call AWS or Okta.

## Fetch the files

Okta, with a token the agent already has. Do not pass the token to diagram-kit:

1. `GET /api/v1/groups`
2. `GET /api/v1/groups/{id}/users` for each group
3. `GET /api/v1/apps`
4. `GET /api/v1/apps/{id}/groups` for each AWS app (`name` `amazon_aws`)

Write one JSON object `{ "groups": [...], "apps": [...] }`. Put each group's users on the group, and each app's group assignments on the app. The app's `settings.app.identityProviderArn` is the SAML provider. Each assignment's `profile.role` is `roleArn,samlProviderArn`.

AWS, once per account, from a shell that already has credentials. diagram-kit never runs this:

```bash
aws iam get-account-authorization-details --output json > prod.iam.json
```

Repeat with `--aws` for each account. If an MCP tool returns the same JSON, save the response to a file and pass the path.

A comma inside an IAM role name splits an Okta `roleArn,samlProviderArn` pair, because Okta uses the comma as the separator.

## Draw who can reach the ledger

```bash
./bin/diagram-kit access-graph \
  --aws examples/access-graph/prod.iam.json \
  --aws examples/access-graph/audit.iam.json \
  --okta examples/access-graph/okta.json \
  --target arn:aws:s3:::northwind-payments-ledger \
  -o /tmp/access-graph.json \
  --render --strict
```

Leave `--target` off to draw admins and cross-account trusts instead of every grant. `--expand-users` keeps every person when many share one path. `--include-service-linked` draws service-linked roles, which are omitted by default.

The picture is confidential and stays a draft: it shows account ids and role names. Do not set `audit.status` to `approved` to satisfy `check --for-audit`.

Colors in the legend are access-path colors (direct, cross-account, escalation, unverified condition, membership). They are not data-class colors. Do not recolor them to match a data-flow legend.

This diagram shows effective access paths; it does not replace a documented access-review operating procedure.
