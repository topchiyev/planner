# Tasks

## 1. Data, policy and shared history

- [x] 1.1 Add Discovery, membership, link and revision collections/indexes to server initialization; initialize a populated fixture twice and verify no board, ticket counter or existing record changes.
- [x] 1.2 Implement full and partial Discovery read scopes and membership-based commands in the shared access layer. Extend WorkspaceAccess tests for private/shared admins, manager-only, board-only, Discovery-only and unrelated accounts.
- [x] 1.3 Add transaction-scoped revision, version and removal records with actor, channel and reason. Verify rollback, stale writes and competing writers produce no duplicate or partial history.
- [x] 1.4 Extend project bootstrap, queries, scopers and socket authorization without expanding board visibility. Test direct IDs, scoped account lists, permission changes during commands and removal from a live session.
- [x] 1.5 Document the access matrix, version conflicts and retained evidence in Discovery developer documentation. Cross-check examples with the policy tests.

## 2. Workspace and navigation

- [x] 2.1 Add REST creation, settings, membership and lifecycle commands with documented responses. Test automatic creator membership, restricted invitations, self-join, leave, removal and manager-only settings.
- [x] 2.2 Enforce draft preparation, activation, completion with outstanding work, reopening and read-only archives. Exercise invalid transitions and late writes without changed state or side effects.
- [x] 2.3 Guard project deletion and implement confirmed manager-only Discovery deletion with dependent cleanup. Test a concurrent creation, an archived-only project and survival of unrelated records.
- [x] 2.4 Add scoped two-way card links and projections. Test multiple cards, independent permissions, unlink, transfer and deletion with no title, ID or count leakage or ticket changes.
- [x] 2.5 Add client routes, selectors, sagas and localized project and My Discoveries navigation. Exercise login return, project with zero boards, unread/progress placeholders and an inaccessible direct link.
- [x] 2.6 Add workspace overview, membership controls, lifecycle actions and card panels in both layouts. Verify manager/member controls, mobile access, revocation and UI confirmation on a disposable fixture.
- [x] 2.7 Document starting and joining an investigation in the user guide; follow it as a manager and a participant who cannot see the linked board.

## 3. Interview structure and review

- [x] 3.1 Persist ordered topics, introductions and stable versioned questions with four response types. Test draft editing, valid group publication, hidden drafts in interview mode and invalid parent rejection.
- [x] 3.2 Implement guarded reorder, reparent, follow-up, single retirement, branch retirement and replacement links. Verify a deep tree, cycles, cross-workspace rejection, concurrent moves and retained child evidence.
- [x] 3.3 Implement the six question states, explicit clarification reasons, conclusions with evidence and review flags. Cover late answers, revision, reaffirmation, reopening and unchanged dependent decisions in transition tests. Verify changed prompts or options require explicit reopening and historical answers do not count for new wording.
- [x] 3.4 Add bounded topic, child and outstanding-work reads and progress counts. Verify ten questions with five respondents still count as ten, excluding drafts and obsolete items.
- [x] 3.5 Build localized tree authoring, group publication, keyboard reordering and collapsed obsolete branches. Exercise moving a live subtree before replacing its former parent on desktop and a narrow viewport.
- [x] 3.6 Build the review queue, conclusion history and evidence navigation. Document the change-of-direction workflow and verify that retiring one branch leaves unaffected conclusions visible.

## 4. Contributions, files and collaboration

- [x] 4.1 Add per-user autosaved answer drafts and optimistic revision checks. Test cross-device resume, stale edits, lost access and exclusion from other users, shared events and history.
- [x] 4.2 Implement individual submissions, options, explanations, alternatives and own-answer revisions. Test simultaneous contributors, outdated prompts, invalid choices and retained wording and authorship.
- [x] 4.3 Add scoped answer comments, mentions, author editing and manager moderation. Test non-author rejection, removal history and separation from child-question counts.
- [x] 4.4 Implement bounded reference and answer uploads, protected originals/previews, file version references and cleanup. Test invalid staging, revoked transfers, abandoned stages, local and S3-compatible paths and deletion without damaging shared files.
- [x] 4.5 Deliver the localized focused interview view with skip, previous/next, visible save and conflict state, supplementary files and discussion. Verify a keyboard-only respondent can save on one device and submit out of order on another.
- [x] 4.6 Implement post-commit scoped updates, reconnect refresh and client cache eviction. Verify a second authorized client sees submissions while removal with no remaining read path stops events; verify a departing manager retains shared updates but loses collaboration rights and member alerts.
- [x] 4.7 Add idempotent recipient groups, unread counts, direct links and read-through controls to the existing inbox. Test a twelve-question publication, targeted alerts, suppressed routine answers, overlapping read and publish, and no card webhook emission.
- [x] 4.8 Document authorship, file visibility and notification behavior and verify examples with a two-member walkthrough and an uninvited account.

## 5. Knowledge, snapshots and exports

- [x] 5.1 Implement versioned shared notes and Findings endpoints with evidence references. Test conflict handling, attribution, assumptions versus conclusions and links after access changes.
- [x] 5.2 Add the notes and Findings editor, rendered reader and revision view using existing Markdown controls. Verify multilingual tables, safe links, reference navigation and read-only archived state.
- [x] 5.3 Add explicit named snapshot creation and paged historical reads pinned to one revision. Exercise concurrent moves and file replacement, private draft exclusion, retained documents and absence of restore or overwrite operations.
- [x] 5.4 Add permission-filtered comparison with counts and detail pages. Test snapshot-to-live and snapshot-to-snapshot comparisons, moves versus replacements, changed evidence and inaccessible card references.
- [x] 5.5 Add snapshot capture, timeline and comparison screens with reason and summary. Verify historical navigation never mutates current state and hides revoked links.
- [x] 5.6 Select and package an offline PDF renderer and licensed fonts with notices; demonstrate searchable Latin/Cyrillic text, safe Markdown handling and pagination on a multi-page fixture in a native build.
- [x] 5.7 Deliver current and snapshot Markdown/PDF downloads with visible format selection, permission rechecks and bounded resource use. Test byte-exact Markdown, readable PDF metadata, long tables, external resource blocking and cleanup on failure.
- [x] 5.8 Extend workspace deletion and file maintenance checks to historical versions and snapshots; test reference counts before and after detaching, snapshot access and confirmed workspace deletion. Document retention, download and backup behavior.

## 6. MCP agent workflow

- [x] 6.1 Register Discovery tools on both enabled transports with current grant checks, origin attribution and updated consent copy. Test existing grants, disabled MCP, role changes, revocation and no new project, board, list or permanent deletion powers.
- [x] 6.2 Add retry receipts, expected versions and weighted budgets to Discovery commands. Test identical, conflicting, uncertain and unauthorized retries and throttling without hidden side effects.
- [x] 6.3 Expose project-scoped list, summary, setup, membership, lifecycle and link tools. Verify manager creation and member-only edits with an account that has no board membership.
- [x] 6.4 Add topic, question and atomic batch tools. Test 1 and 20 items, reject 0 and 21, invalid ancestors and mixed workspaces, and verify one notification group on retry without changing card batch behavior.
- [x] 6.5 Add answer, comment, review, clarification, conclusion, move and supersession tools. Exercise a disputed answer and escalation to a member without agent impersonation or automatic resolution. Test that same-account MCP calls cannot access or disturb personal drafts or their staged files, even when submitting independently.
- [x] 6.6 Implement permission-scoped checkpoints and bounded changes with a pinned upper revision. Test interleaved writes, restart, wrong-scope cursors, access loss, hidden references and unchanged human unread state.
- [x] 6.7 Expose shared notes, Findings, snapshot and comparison tools with version-bound text continuation. Verify a second client can resume from a long multilingual report without using the first client's credentials.
- [x] 6.8 Add explicit MCP-only attachment transfers and export downloads. Test multipart round trips, interruption, retry, grant isolation and denied historical downloads after revocation on both transports.
- [x] 6.9 Update docs/mcp.md with typed examples, limits, retries, on-demand polling and escalation guidance. Replay the documented investigation with existing authorization and no external scheduler, embedded AI or webhook.

## 7. Integrated acceptance and release readiness

- [x] 7.1 Exercise a synthetic registration investigation end to end: brief and linked feature, two members without board access, divergent answers, agent follow-up, human decision, direction change, historical comparison, both exports and reopening. Record observed outcomes by scenario and environment.
- [x] 7.2 Run npm test, npm run lint, npm run client:locales:check, npm run client:build and the configured client acceptance suite. Record results including adjacent card, ticket, private project, notification and OAuth workflows.
- [x] 7.3 Rehearse schema initialization, native packaging and coordinated backup/recovery on isolated data. Verify legacy client behavior, retained file references and rollback guards without modifying live data.
- [x] 7.4 Compare Discovery's question tree, discussion, member picker and Findings with Planner's checklists, comments, board membership controls and Markdown editor. Capture side-by-side screenshots at 375px and 1280px in light and dark modes. Verify theme switching, typography, spacing, icons, dialogs, focus and selection states; check for clipping and unintended changes to existing screens.
- [x] 7.5 Obtain independent review of the integrated revision and evidence; recheck material fixes and run strict OpenSpec validation. Record actual coverage, deferred environment checks and remaining acceptance owner separately from deployment.
