# Incident timelines

`diagram-kit import-incident` draws a postmortem timeline: responder swimlanes, a time axis, milestone marks, and durations such as time to detect and time to mitigate. The file never calls Slack or PagerDuty. Save the export, then pass the file in.

## Timeline file

YAML or JSON. `timezone` is an IANA name and is required. A timestamp with `Z` or a numeric offset is an absolute instant and is labeled in that zone. A timestamp with no offset is wall time in `timezone`. A wall time the zone skips or repeats is rejected; write an offset.

`startedAt` is when impact began. Time to detect is `startedAt` to `detected`. Time to mitigate is `detected` to `mitigated`. The other derived spans are time to declare, time to resolve, and time to recover. A span is omitted when either end is missing, and a negative span is an error.

`breakAfter` (default `45m`) is the quiet gap that collapses to an axis break, drawn as a pair of bars and a label such as `2h 22m omitted`. Write a duration (`45m`, `2h`). A bare number is minutes, so `45` is the same as `45m`. Durations use the real instants, not the compressed axis.

Lanes default to detection, triage, comms, mitigation, and recovery. Name your own with `lanes`.

## Slack

Export the incident channel, or save a `conversations.history` response. The importer reads a messages array, or `{ "messages": [...] }`. It uses each message `ts` as an absolute instant. Pass `--timezone` to label the axis; otherwise it prints UTC and says so. Join, leave, and topic messages are skipped. Lane and milestone come from the message text, and a message with no lane keyword goes to triage.

How an agent fetches it: with Slack connected, read the incident channel and write the messages JSON into the working directory. Do not put a token in the diagram file or on the command line.

```bash
diagram-kit import-incident examples/incidents/checkout-outage.slack.json \
  --kind slack --timezone America/Los_Angeles \
  -o /tmp/checkout.json --render --strict
```

## PagerDuty

Save `GET /incidents/{id}` and `GET /incidents/{id}/log_entries` as one JSON object with `incident` and `log_entries`, or pass the log-entry array alone. `created_at` is an absolute instant. Trigger entries are detection, resolve entries are recovery, and the summary text can mark declared and mitigated. `created_at` is the trigger, not the start of impact, so time to detect is omitted until a timeline file adds `startedAt`.

How an agent fetches it: call the PagerDuty API with the operator's own credentials, write the JSON to disk, and pass that path. diagram-kit does not log in.

```bash
diagram-kit import-incident examples/incidents/checkout-outage.pagerduty.json \
  --kind pagerduty --timezone America/Los_Angeles \
  -o /tmp/checkout.json --render --strict
```

The worked timeline is fictional (a made-up Northwind checkout outage). It is not a record of a real incident.
