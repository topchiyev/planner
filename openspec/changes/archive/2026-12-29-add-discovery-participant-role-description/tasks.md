# Tasks

## 1. Membership and history

- [x] 1.1 Add the strict description command with self-or-project-manager authorization and document it in docs/discovery-workspace.md. Test self, another member, nonmember manager without invitation rights, read-only administrator, wrong project, missing target, all lifecycle states, clearing and Unicode boundaries.
- [x] 1.2 Preserve membership creation identity while journaling edits and invalidating readers. Verify conflicting saves, demotion, removal and reinvitation, no new alerts, and unchanged directed targets, pending responses, coverage and existing unread groups.
- [x] 1.3 Extend authorized live and historical member projections and comparisons. Test legacy blanks, separate Discoveries, snapshot stability, update versus replacement, counts and paged details, attribution and private-key exclusion. Verify that browser History and a single-event MCP poll identify a nonmember manager’s clear, its subject and channel without reporting a join. Document the results in docs/discovery-knowledge.md.

## 2. MCP parity

- [x] 2.1 Register the shared write and enforce the same rule on replay. Test manager edits without joining, member self-edit, denied peer edits, management loss with continuing membership, revoked grants, stale revisions and duplicate or conflicting keys over HTTP and stdio.
- [x] 2.2 Document and replay a manager-agent read, edit and clear in docs/mcp.md. Verify paged members, fragmented text, member history and checkpoint changes on both transports under one authorization, without marking alerts read.

## 3. Members panel

- [x] 3.1 Add the compact inline editor and saved text to Members, with all five translations and user guidance in docs/discovery-workspace.md. Run locale checks and browser tests for unchanged invitations, permission-aware controls, plain text, clearing, keyboard focus and Cancel.
- [x] 3.2 Guard dirty edits and preserve the original revision. Exercise live updates, simultaneous self and manager edits, stale saves, navigation, server errors, and a nonmember manager’s disconnect/reconnect. Test Back during recovery, demotion and removal followed by reinvitation without overwriting replacement data.

## 4. Integrated verification

- [x] 4.1 Rehearse a synthetic manager-agent edit and participant correction across two Discoveries; confirm a reader sees only permitted descriptions and earlier directed work remains intact. Obtain rendered UX review in both themes at phone and desktop widths and independent engineering review; resolve and recheck material findings.
- [x] 4.2 Run serialized server, client, focused browser and acceptance suites, lint, production build, whitespace and strict OpenSpec validation. Record actual results, upgrade compatibility and limitations.
