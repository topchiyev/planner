# Discovery participant role description — local verification

Base: `49f4e46` (includes Directed Questions). The 32 changed or new files under client, server and docs have fingerprint `635cf8686f6c8a27d36035d291f105bbccacc356a1aa3e66704336a50735ec45` (SHA-256 of sorted-path sha256sum lines, excluding OpenSpec). The final production-mode EJS entry `index-2Q8cXofz.js`, SHA-256 `43fa4ace5604274eff4e4248df5d28554a47b33c105d320605ea2c05028a4582`, matched the served bytes in both the rehearsal and acceptance runs.

## Integrated exercise

- Created two synthetic Regional Athletics Discoveries with the unmodified base. Restored a separate copy of the isolated replica-set fixture with indexes and verified the BSON of 51 records in 51 collections. The earlier memberships and snapshot read as blank without a migration. No production data was used.
- Through a fresh local OAuth authorization and MCP SDK, a nonmember project manager read, set, cleared and retried Alex’s description, with a different value in the second Discovery. A scoped participant could read only the permitted Discovery. An administrator observed changes live without edit controls. The single-event incremental poll and browser History distinguished the manager’s clear from joining, including the subject, public editor ID and MCP channel.
- Alex corrected the text in Members. The other investigation, earlier snapshot, pending response, question coverage and private draft stayed intact. The participant’s unread groups were unchanged by the agent. A competing manager edit became copy-only and could not overwrite the saved version. Nine participant saves returned focus to the pencil and updated the open reader view.
- The MCP integration suite also replayed the documentation example over HTTP and stdio, including demotion, revocation, stale revisions, retry keys, member history and fragmented pagination. No new consent step or invitation field.

## Reviews

- Independent engineering: server and MCP passed. Client review identified retained input after a definitive denial followed by a failed refresh, and untouched obsolete text presented as unsaved. Fixed and rechecked both. A subsequent live run caught intermittent focus loss; moved restoration from a frame callback to the React commit that enables the trigger. Independent recheck and final live repetitions passed.
- **Visual fidelity: PASS** on the final entry above. The UI/UX Expert compared 15 final captures with the four pre-change Members screens and the approved Fieldwork light and phone-dark references in `openspec/changes/archive/2026-12-28-redesign-discovery-workspace/references/`, allowing for later approved tabs and question targeting. Checked manager list and editor at 1280 and 375px in both themes, German 320px and 640px reflow, participant and reader views, conflict, History and adjacent Answer. No material drift. History uses a permitted roster name where available, otherwise the public ID for a description editor outside the roster.
- Local evidence directory: `/tmp/planner-desc.RXEXuWgK` (temporary, not required to run tests). See `srvR`, `cliR2`, `cliR3`, `ux3`, `journey3`, `visual3` logs and labeled PNGs there. Agents used GPT-6.3 Astra, medium for implementation and high for independent engineering and visual reviews.

## Checks and boundaries

- Server: 374 passing on isolated MongoDB. After a test-only formatting fix, reran the three affected history cases. Full server and client lint passed.
- Client: 90 Jest tests in 15 suites and locale checks passed. Serialized Chromium run: 85 passed, no skips (Discovery and ProjectEntry). Includes keyboard, dirty navigation, denied saves, transient reconnects, simultaneous edits and replacement memberships.
- Production build passed with existing dependency eval, CSS syntax, mixed import and chunk-size warnings. Chromium/Cucumber against a separate fresh database: 16 scenarios, 108 steps passed. Test-only increased sign-in budgets, 180ms action spacing and 20s timeout. Whitespace and strict OpenSpec checks passed.
- No physical-device or screen-reader audit or instrumented contrast measurement. Local services stopped.

## Production verification — 2026-12-29

Directed Questions and Participant Role Descriptions shipped together on `utils-vm` (Planner 1.3.0). Commit `dc36e9873695c25b080d407253276a2a2c2f1955` matches the deployed tree `6003b1c2c49cdc8487e4ba13805026f4c5abe3fd`. The owner accepted the result and requested finalization.

- Traffic paused from 10:31:53 to 10:32:07 UTC. Verified the coordinated offline database, files and configuration backup and retained the previous release. No migration or backfill ran. The pre-start and post-start record digests and counts matched, including one Discovery, five memberships and seven questions. No questions were published by the deployment.
- The public client entry `index-2Q8cXofz.js` matched the tested SHA-256 `43fa4ace5604274eff4e4248df5d28554a47b33c105d320605ea2c05028a4582`. Both services were active with zero automatic restarts. Public bootstrap, WebSocket, OAuth metadata, protected endpoints and an authenticated MCP read passed. Fresh MCP discovery exposed all 34 Discovery tools, including the three additions.
- Refresh cached MCP tool lists. After new writes, do not start an older server against directed data. Prefer a forward fix or restore the coordinated backup with explicit reconciliation of later writes.
