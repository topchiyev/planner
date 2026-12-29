# Tasks

## 1. Targeting and publication

- [x] 1.1 Extend the shared interview input schemas and default readers. Add legacy and invalid-input tests for omitted fields, empty, duplicate, oversized and unknown selections; verify unchanged questions stay Everyone.
- [x] 1.2 Implement topic defaults, draft overrides and the target-only command with member/lifecycle authorization. Test ordinary working members, nonmember managers, Draft batches, Active edits and rejection after resolution, retirement, completion or archival.
- [x] 1.3 Bind targets to current membership and active accounts with transactional validation. Test leave/rejoin, removal, deactivation and deletion races, uniform rejection of outsiders and absence of partial changes.
- [x] 1.4 Resolve inheritance at publication and freeze the audience. Test nested follow-ups, moves, explicit exceptions, edits after publication, revision and eligibility token checks including same-revision reactivation during mixed publication, invalid ancestors and atomic assignment plus publication within the operation limit.
- [x] 1.5 Update docs/discovery-tree.md with defaults, overrides and correction of unavailable recipients; verify the documented seven-draft example against synthetic command fixtures.

## 2. Response coverage, clarification and evidence

- [x] 2.1 Derive per-person coverage and combined pending reasons from current shared answers. Test partial, full, voluntary, revised and missing responses, reassignment, membership replacement and private draft exclusion without changing shared progress.
- [x] 2.2 Extend clarification transitions with independent recipients and a revision baseline. Test a new author, existing replies, repeated rounds, comments, explicit replacement, both reopening paths, retirement of descendants and resolution with partial coverage.
- [x] 2.3 Expose consistent targets and coverage in workspace, question-page and paged record projections. Verify permitted identities only, no private staging, no pending work in closed investigations and correct resumption after reopening.
- [x] 2.4 Preserve targeting and clarification history through snapshots, comparison and changes. Test captured defaults, target-only edits, later responses, member loss, legacy records, leave/rejoin without a question edit, matching counts and pinned comparison pages against isolated fixtures.
- [x] 2.5 Document coverage and historical interpretation in docs/discovery-interviews.md and docs/discovery-knowledge.md; check the examples against the conflicting-answer and snapshot regressions.

## 3. Inbox and live consistency

- [x] 3.1 Group actual publication recipients across the full command. Extend inbox tests for seven directed questions, twelve Everyone questions, mixed topics, recipient-specific links and counts, self-exclusion, final-event precedence for assignment or publication followed by reopening, and failed atomic batches.
- [x] 3.2 Implement grouped assignment, clarification, mention deduplication and reopening rules. Verify no routine answer, removal or draft alerts, no duplicate replay, correct read watermarks and membership-bound receipts.
- [x] 3.3 Invalidate authorized readers on content and eligibility changes without sending extra alerts. Test separate accounts, live loss, reactivation, deletion, reconnect and permission-only refresh at the same content revision.
- [x] 3.4 Add client inbox labels, plural forms and links in all five locales. Verify locale checks, mixed unread groups, login return, deployment base path and stale notification destinations; update docs/discovery.md with the recipient rules.

## 4. MCP and participant queries

- [x] 4.1 Add the bounded pending-response read shared by the API and MCP. Verify filters before pagination, split participant groups, dual reasons, continuation invalidation on content or eligibility changes and scoped query plans on a multi-page fixture.
- [x] 4.2 Expose eligibility, topics, per-question selections, coverage, history and participant pages through Discovery reads. Exercise both transports, fragmented responses, cursor misuse, checkpoint polling and unchanged global filters without marking notifications read.
- [x] 4.3 Expose the summary eligibility token and optional agent precondition, test a stale batch preview, and extend tool schemas and retry-safe commands for topic defaults, question targeting, assignment batches and clarification. Test 14-operation assignment/publication, 20/21 boundaries, invalid recipients, stale writes, revoked grants, conflicting keys and lost-response replay on HTTP and stdio.
- [x] 4.4 Update docs/mcp.md with working preparation, publication, clarification and backlog examples. Replay them with an ordinary synthetic member under one authorization; verify no premature activation, approval request, private draft access or duplicate delivery.

## 5. Answer and Review

- [x] 5.1 Add the searchable Discovery member selector to topic and question editors, with effective inheritance, override and unavailable states. Verify keyboard interaction, focus return, long names and read-only access in Review browser tests.
- [x] 5.2 Add recipient previews and counts to grouped publication, separate Change respondents and directed clarification controls. Test seven drafts, mixed and self audiences, retention of the original preview token during live refresh, stale revisions, correction and retained evidence selections; update docs/discovery-tree.md.
- [x] 5.3 Show compact named coverage, outstanding reasons and voluntary participation guidance in Answer and Review. Verify zero, partial, complete, unavailable, waiting for clarification and read-only states without changing the Resolve workflow.
- [x] 5.4 Implement the three scopes and directed priority in shared selection and outline navigation. Test private resume, deep links, live descendants, filtered positions, Skip, empty scopes, no automatic advance, search and Back/Forward.
- [x] 5.5 Protect in-progress edits across scope changes, late draft results, reconnect and live reassignment. Verify dirty and busy guards and second-device draft conflicts in browser tests; update docs/discovery-respond.md and docs/discovery-workspace.md.
- [x] 5.6 Complete all five translations and responsive layouts. Run locale/plural checks and keyboard, zoom and touch tests in light and dark at 320, 375 and 1280px; capture settled views for UI/UX review.

## 6. Integrated verification

- [x] 6.1 Rehearse the fictional Regional Athletics investigation with separate agent, manager, respondent, volunteer and reader sessions on an isolated database. Record the single seven-question alert, silent observers, voluntary reply, targeted follow-up, comparable snapshot and browser/MCP backlog agreement.
- [x] 6.2 Verify the upgrade and rollback guidance on a disposable pre-change fixture with existing drafts, published questions and snapshots. Record that no data or alerts change on upgrade alone and test recovery without an unaware writer touching directed data.
- [x] 6.3 Obtain separate rendered UI/UX evaluation and independent engineering review of authorization, concurrency, notification, historical and client behavior. Resolve material findings and record recheck results.
- [x] 6.4 Run serialized server and client suites, focused browser and acceptance journeys, lint, production build, whitespace and strict OpenSpec validation. Record pass counts, limitations and evidence before marking implementation complete.
