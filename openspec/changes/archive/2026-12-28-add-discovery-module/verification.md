# Discovery verification — integrated working tree on 94eb3e2

Coordinator run, 2026-12-28. Linux x64, Node 24, MongoDB 8 single-node replica set,
Playwright Chromium. Disposable local accounts, private projects, board and ticket
EX-FR-001. No production access, real registration data, external scheduler or embedded agent.
The working tree includes the untracked Discovery modules and tests. Nothing deployed.

## Evidence

- `server/test/integration/controllers/mcp-discovery.test.js` replays the seven
  setup examples from docs/mcp.md with fixture IDs through the registered MCP handlers
  and input schemas. A manager creates and links a ticket, two members without board
  access give conflicting answers, the agent asks for clarification and publishes a child,
  and a participant narrows the decision to approved guests. Resolution cites two current
  answers. Captured Markdown matches the source; current PDF starts with the PDF signature.
  A moved question appears as moved. Completion blocks submissions until reopening and
  the linked card is unchanged. Passed. This is a handler integration test, not a hosted agent.
- OAuth SDK test `mcp-discovery.cases.js` exercises two independently authorized connections
  for one account: stdio upload, interrupted retry, wrong-grant denial, HTTP read and
  snapshot exports. Separate controller tests cover authorization, stale cursors, polling,
  grant loss during storage, idle downloads, and private drafts. S3 tests use a test double.
- Production-mode local browser at 127.0.0.1:14682: seeded registration interview with
  two contributors, conditional decision, reply and snapshot. A 375px dark respondent
  saved a private answer and resumed after reload. A separate manager window saw no
  private text, then received the submission without reload. Downloaded Findings PDF,
  opened version history. Removing the member evicted the workspace; an unrelated
  account also saw Discovery unavailable. No board permission was needed to answer.
- Twelve Playwright interview component cases passed, including keyboard resume on a
  second page, out-of-order submission, competing saves, files, moderation, changed
  prompts, offline recovery, identity changes and denied reads. Eight Chromium reports
  cases cover multilingual tables, safe links, references, archive, snapshots, download
  controls, historical invalidation and recovery of a stale edit. The focused providers
  are fixtures.
- First visual pass compared native cards, comments, board membership and Markdown editing
  against the question tree, discussion, invitation and Findings at 375 and 1280 CSS px,
  in light and dark modes. Switching appearance in place preserved controls. Keyboard
  focus had a 2px outline and captured dialogs fit. Replaced the initial generic
  invitation dropdown with the board's AddStep picker without the board-role step.
  Repeated all four pairs across both widths and both themes. The native picker showed
  disabled existing members and an actionable invitee with the same icons, spacing,
  typography, focus and selection styles. No unintended horizontal overflow was detected
  in Discovery controls or the tested dialogs. Local evidence: 16 paired PNGs under
  `/tmp/planner-discovery.TyYuqk0b/gallery.html` (temporary review artifacts, not bundled).

## Local acceptance and recovery

- The browser manager created an investigation through New Discovery on a private
  zero-board project. The native member picker invited Maria. A fresh 375px dark
  browser followed the private URL through sign-in, reached that workspace and
  had Leave but no manager-only delete action. At each of 1280 and 375px, three
  drafts were published as a group, a child moved under its new parent and its
  old parent was superseded and collapsed. The live child remained accessible.
  After Leave, the manager could not edit but received another member's new topic.
  Rejoin, completion, reopening and typed deletion succeeded. The second window
  immediately lost the deleted workspace.
- The manager uploaded a text reference, captured it and detached it. With the
  application stopped, a BSON fixture backup (143 rows in 46 collections) and
  matching local file archive were checksummed and restored into a separate empty
  database and data directory. This was a controlled logical restore, not a backup
  of any production environment. The Linux x64 build ran via ./build.sh (cached
  MongoDB 8.0.38 package), then ./run.sh rebuilt indexes on the restored database.
  A legacy card read still returned EX-FR-001. The detached original still matched
  byte-for-byte; the current source list omitted it. Two offline PDF tests passed
  inside the clean native package, including extraction of multipage Latin and
  Cyrillic, metadata, long tables, external resource prevention and bounded workers.
- The browser read a snapshot and downloaded its exact UTF-8 Findings. After unlink,
  a board viewer could expand the link removal in a comparison and see EX-FR-001.
  Removing board membership while leaving Discovery membership intact removed the
  ID and card details from the open comparison without changing the Discovery revision.
- Configured Chromium/Cucumber suite: 16 scenarios, 108 steps passed against the
  restored native build (appearance, IME, login and ticket creation/filter/copy).
  The initial 5ms run hit a login timeout and raced the account preference save.
  The successful run used 180ms action spacing and a 20s step timeout; the disposable
  instance used elevated sign-in budgets for repeated test logins.

- With Chromium offline immediately after typing in the focused interview, the
  workspace hid; on reconnect it reauthorized, recovered the exact value and saved
  the draft. The same interruption retained unsubmitted Markdown in Findings.
  On a boardless project containing only an archived investigation, the native
  project settings dialog disabled deletion and displayed the prerequisite.

Rollback guard: stop writers and keep database and file backups paired. Never
start an older project-deletion or file-cleanup implementation against retained
Discovery records; use the guard-preserving code or restore a matched pre-change
backup after reconciling later writes. See docs/discovery-files.md for retention
and retry behavior. The rehearsal did not run an unaware writer over retained data.

## Review and release boundary

Initial independent reviews flagged stale historical views, orphan/reused drafts,
partial S3 deletion, missing unlink history, stale grant publication, unbounded MCP
queries, cross-channel answer revisions, transfer expiry and project shell visibility.
Re-review confirmed the historical link, draft, S3 retry, transfer expiry, scoped
paging and shell corrections. A second pass called for invalidation on placement
changes, retaining interrupted edits, fair cleanup retries, delayed project removal,
transaction-scoped grant checks, fragment pinning and public link history IDs.
The independent integration review cleared all except a race promoting already
staged answer files. All Discovery MCP commands now lock the grant on each
transaction attempt. Three controlled races revoke between the read and write:
shared upload, private stage and answer promotion. All passed, including retained
private staging and unchanged shared state after rejected promotion. Independent
focused recheck confirmed the last finding resolved. Reviewers inspected code and
evidence; the Coordinator ran the integrated checks.

## Final integrated checks

- `npm test`: 266 server tests, 38 client tests across eight Jest suites passed.
  Includes adjacent OAuth, private project, notifications, card and ticketing regressions.
  The first full run exposed a retained five-byte SDK test file and two-second
  integration timeouts under load. The fixture now performs confirmed teardown,
  and multi-command tests use explicit timeouts. Locale parity tests caught and
  corrected missing report labels; all four translations match all 252 English keys
  and interpolation placeholders.
- `npm run lint`, `npm run client:locales:check`, `git diff --check` and
  `openspec validate --all --strict` passed. `INDEX_FORMAT=ejs npm run client:build`
  passed with nonblocking dependency CSS, bundler and chunk-size warnings.
- `node --test src/components/discovery/Interview.browser.mjs` in client: 12 passed.
  `npm run test:acceptance --prefix client` on the native fixture: 16 scenarios passed
  before the last review fixes. Rechecked the affected states separately as described
  above. After refreshing the native preview with the final code and production assets,
  rechecked authenticated question-tree rendering and retrieval of the historical file.

## Follow-up — MCP shared source detachment

On the working tree based on 70d0ab7, `detach_discovery_source` uses the browser's
`detachSource` command and existing MCP write checks. The OAuth SDK case rejected a
stale stdio write, detached through HTTP, replayed the receipt without a second
revision and verified via stdio that the live list was empty while the snapshot
still listed the source and its original bytes were downloadable. Transfer guard
tests covered Active member success, grant loss, membership loss, Completed status
and rejection of staged and submitted answer files. `npm run server:test` passed
269 tests on an isolated replica set; targeted server ESLint and whitespace checks
passed. This follow-up was self-checked locally, not deployed to production.

Owner acceptance and any release, archive, version bump or deployment are separate.
Live S3, macOS, multi-node failover and external desktop connectors have not been tested.
