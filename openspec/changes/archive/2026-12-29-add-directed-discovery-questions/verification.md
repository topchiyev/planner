# Directed Discovery questions — implementation verification

Base: `db1d0f9` (proposal). Working copy tested locally with synthetic accounts, a loopback MongoDB replica set and disposable databases. No production investigation, directory or OAuth grant was used.

## Upgrade and recovery

- Created Regional Athletics with the previous server, an open question, an unpublished question, a private answer draft, a snapshot and unread invitation/publication events. Captured 34 records in 51 collections with their indexes. Restored separate upgrade and rollback copies. The ordered Discovery BSON digest was `59b3caee63072f4ed411d4339c42fbec02def374f1f32c37fbd164f71a0bd6f2` on all three.
- Verified legacy access with the previous build on the rollback copy and the revised server on the upgrade copy. Both retained the two questions, snapshot, caller-only draft and original unread groups. Upgraded live and historical questions defaulted to Everyone. No backfill or new alerts on upgrade.
- Never point an unaware writer at targeted records. Before directed use, update readers, writers and clients and refresh MCP tool discovery. Afterwards, stop writes and prefer a forward correction; restoring a coordinated pre-change backup requires explicit reconciliation of intervening work.

## Regional Athletics — athlete registration

- Under one local OAuth authorization, an ordinary invited member prepared seven questions in Draft, selected Alex, and set a topic default without delivery. A manager activated the investigation. Publishing all seven twice with the same operation key produced one alert for Alex, count seven, linked to the first question. No publication alerts for the sender, manager, other members or read-only observer.
- Alex's browser and the MCP backlog agreed on seven requests. Sam volunteered on a phone; the first question acquired an answer but Alex still owed seven. Alex's first answer reduced the queue to six. A directed clarification restored the first question with only the clarification reason. Alex's subsequent revision cleared that request without resolving the question. An earlier snapshot retained the prior coverage and comparison reported the change. Adding Taylor to the first question gave Taylor a single assignment and showed one of two answered. A reader saw the evidence but could not retarget.
- Automated cases cover mixed audiences, final-event precedence, clarification/mention overlap, rollback, private drafts, membership replacement across captures, reactivation without a revision change, grant revocation and retries on both MCP transports. A 1,000-revision fixture checks historical answer lookup with fewer than ten examined keys and documents in the tested lookup, not a timing guarantee.

## Independent review

- Write and authorization: awaited socket eviction before peer refresh on account loss and limited account locks to relevant recipients, retaining full-roster protection for Everyone publication and eligibility preconditions. Recheck passed; 33 focused server cases passed.
- Reading and history: pinned live eligibility across records and fragments, returned public user IDs on membership writes and replays, rejected old member-list and member-history positions, and replaced revision-depth scans with indexed lookups. Rechecks passed. The history regression resumes through removal with a public user ID and rejects the pre-upgrade cursor.
- Client: handled missing account names, preserved inactive mentions on unrelated edits, and retained Review conclusions, reasons, evidence pins and clarification text through failed reconciliation. Real browser history and leave protection cover Back during an access check and disconnection, recovery without resubmission, and eviction on loss of access. Rechecks passed. An initial test of inactive mention removal exposed a collapsing disclosure; it now stays open for the edit.
- The engineering reviews were static and independent of the Coordinator's test runs and the rendered UI/UX evaluation.
- The UI/UX Expert reviewed 19 initial captures, then passed all 11 requested follow-up views on `index-TPLuSlZm.js`. Answer distinguishes completed clarifications awaiting review from pending replies; clocks mark outstanding personal requests; Save and Publish remain visible on phones. Verified the notification summary clears the sticky action at both 320 and 375 pixels after scrolling.
- Keyboard and touch checks included focus return, private resume, filtered navigation, stale preview blocking and a nonmember reader. German and Ukrainian were checked at 1280, 375 and 320 px in both themes and at a 640 px reflow width equivalent to 200% zoom. Live deactivation, reactivation at unchanged revision and offline/reconnect changed availability without broadening the audience. All seven unpublished questions remained drafts when a preview became stale.

## Candidate checks

- SHA-256 of sorted file checksum lines for the 68 modified/new files under `client`, `server` and `docs` against the proposal: `a47c7bdecdb584fb1713038c04b3ce9a3ce500b7709a8ef6533b5c236321b2bb`. The EJS production build served `index-TPLuSlZm.js`, SHA-256 `fdc4fdb1e798f16c638505aecc45ee1a7d9028b8e205d531aa6f133ecbacc7d3`. Replayed the OAuth/browser round on a fresh restoration using this build.
- Server: 361 passing with `npm run server:test` against the disposable replica set. Updated the older link-history test to expect the additive public fields. Both HTTP and stdio drive the directed round in `mcp-discovery.cases.js`.
- Client: 89 Jest tests in 15 suites in-band; all five Discovery locales and plural checks, core and login locale validation, full server and client lint. All 67 Discovery Chromium tests passed with `node --test --test-concurrency=1 src/components/discovery/*.browser.mjs` from `client`, including a selection case that timed out on the first run.
- Production-mode Chromium/Cucumber acceptance on a separate fresh database: 16 scenarios and 108 steps passed. The isolated test server used raised sign-in limits; the client used 180 ms action spacing and a 20 s timeout. No application defaults changed. Strict OpenSpec validation passed for the change and all ten main specs, as did whitespace checks for tracked and new files.
- Build retained existing dependency eval, CSS syntax, mixed dynamic/static imports and chunk-size warnings. No physical iPhone, assistive-technology audit, hosted external agent, or multi-node failover was tested during local verification.

## Production verification — 2026-12-29

Directed Questions and Participant Role Descriptions shipped together on `utils-vm` (Planner 1.3.0). Commit `dc36e9873695c25b080d407253276a2a2c2f1955` matches the deployed tree `6003b1c2c49cdc8487e4ba13805026f4c5abe3fd`. The owner accepted the result and requested finalization.

- Traffic paused from 10:31:53 to 10:32:07 UTC. Verified the coordinated offline database, files and configuration backup and retained the previous release. No migration or backfill ran. The pre-start and post-start record digests and counts matched, including one Discovery, five memberships and seven questions. No questions were published by the deployment.
- The public client entry `index-2Q8cXofz.js` matched the tested SHA-256 `43fa4ace5604274eff4e4248df5d28554a47b33c105d320605ea2c05028a4582`. Both services were active with zero automatic restarts. Public bootstrap, WebSocket, OAuth metadata, protected endpoints and an authenticated MCP read passed. Fresh MCP discovery exposed all 34 Discovery tools, including the three additions.
- Refresh cached MCP tool lists. After new writes, do not start an older server against directed data. Prefer a forward fix or restore the coordinated backup with explicit reconciliation of later writes.
