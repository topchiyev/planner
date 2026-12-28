# Proposal

## Why

A project can start with a management brief before there is a ticket, or one feature request may raise questions across several teams. Card comments mix evidence with decisions, require board access and give a returning investigator no reliable way to see what changed.

## What Changes

- Give each project a Discovery area alongside boards. Investigations have titles, not ticket codes. Link existing cards in either direction without moving them, sharing permissions or requiring a card.
- Follow project administration and private-project visibility rules. All Discovery members collaborate equally; no assigned questions, specialist roles, participation quotas or hidden submitted answers.
- Replace fixed surveys with ordered topics and editable question trees. Publish in groups, collect independent answers and discussion, resolve with evidence, flag revised conclusions for review and retire branches without losing their history.
- Provide a focused, resumable interview page, a personal list and grouped notifications. Use normal Planner updates rather than requiring instantaneous collaboration.
- Maintain shared investigation notes and Markdown Findings. Take explicit immutable snapshots, compare them and download current or historical Findings as Markdown or multilingual PDF.
- Let an external agent lead by pulling changes and writing through MCP with its connected account. It can publish and follow up independently, escalating consequential business decisions and unresolved disagreements to people. Planner does not run or schedule the agent.

## Capabilities

### New Capabilities

- `discovery-workspace`: Project navigation, membership, lifecycle, card references and grouped notifications.
- `discovery-interviews`: Topics, question trees, answer drafts, contributions, conclusions and progress.
- `discovery-knowledge`: Investigation state, source material, history, snapshots, comparisons, Findings and exports.

### Modified Capabilities

- `mcp-access`: Add permission-scoped Discovery commands, incremental reads and file transfers to both transports under existing authorization.

## Impact

- Sails controllers, policies and shared commands; MongoDB collections, indexes, transactions and file retention; project scoping, sockets and notifications; React routes, state, Markdown editor and localization; MCP registry, documentation and tests.
- Add a local PDF renderer and licensed fonts. No external conversion service, embedded AI, webhooks, agent runtime, ticket migration, snapshot restore or automatic OpenSpec generation. Existing board, card, ticket and OAuth contracts remain intact.
- Use a synthetic planning-only registration case for acceptance; no changes to real projects or tickets.
