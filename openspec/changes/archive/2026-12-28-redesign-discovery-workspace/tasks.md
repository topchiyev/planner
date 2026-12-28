# Tasks

## 1. Entry and authorized selection

- [x] 1.1 Add the session-only draft question ID read beside the existing draft routes. Integration-test owner scoping, ordering, page boundaries above 100, consumed counters, inactive states and membership loss between pages; assert no answer, staged file or private version fields in responses.
- [x] 1.2 Document the browser-only lookup in `docs/discovery-interviews.md` and verify session enforcement plus same-account MCP isolation, including no draft hints in the shared read, notifications, snapshots or published history.
- [x] 1.3 Unify the outline and focused traversal around `tree.js`. Extend tree tests for stable preorder, retired ancestry, deep nesting, prompt revisions, personal vs shared counts, wrap-once Skip and filtered totals above 100 questions.
- [x] 1.4 Implement and test explicit-target precedence, pending work, paged private resume, next unanswered and caught-up states. Simulate stale results, missing targets, failed lookup with retry, and a second device whose first eligible draft is on page two.
- [x] 1.5 Make selection route-aware in `DiscoveryPage.jsx`. Extend shell tests for each legacy tab, login return under a base path, invitations, notification links, card and boardless entry, lifecycle defaults, and Back/Forward after a move.

## 2. Planner workspace and navigation

- [x] 2.1 Build the three-destination shell and authorized searchable switcher with localized labels. Verify the native header appears once, unrelated investigations stay absent, and project navigation and My Discoveries remain reachable.
- [x] 2.2 Provide the shared rail and Questions sheet with search, progress, collapsed paths and position. Verify narrow-screen keyboard selection, Escape, focus return, deep paths, empty results and unavailable versus zero progress.
- [x] 2.3 Apply the account palette and scoped question typography with local licensed assets and fallback. Compare a first render to the reference captures in both themes, verify no external font requests and confirm unrelated Planner headings are unchanged.
- [x] 2.4 Add shared navigation guards for dirty editors, uploads and in-flight saves, including browser history. Test staying, retrying and deliberate discard; confirm sign-out, permission loss and account changes always clear sensitive state.
- [x] 2.5 Update `docs/discovery.md` with entry behavior, task labels and a map from previous tabs. Walk the guide using a project without boards and a Discovery-only member.

## 3. Answer

- [x] 3.1 Adapt the focused editor to the shared selection, prompt context and concise controls. Extend `Interview.browser.mjs` to exercise all four types, valid and invalid responses, explanation, real staging boundaries, audience text and disabled states.
- [x] 3.2 Preserve inactive response input while switching modes in the session. Test repeated round trips, shared explanation and files, active-only autosave and submission payloads, and buffer clearing after share, discard, wording or access changes.
- [x] 3.3 Integrate private save, recovery and sharing feedback with Next unanswered and revision. Verify failed saves, stale prompt, competing device, same-account MCP submission, offline recovery, navigation during upload and confirmed share without automatic advance.
- [x] 3.4 Move attributed contributions into expandable discussion. Test pre-answer reading, previous wording and versions, authorized files, own revisions, replies, mentions and moderator removal for permitted and denied accounts.
- [x] 3.5 Update `docs/discovery-respond.md` with the active-mode persistence boundary, private versus shared state and recovery. Replay its two-device example and confirm only acknowledged drafts resume across devices.

## 4. Review

- [x] 4.1 Add localized review queues, counts and selected evidence. Test disagreement without flags, flagged resolutions, state filters, outstanding deduplication, empty queues and shared selection with Answer.
- [x] 4.2 Render readable citation labels with authorized history drill-down. Test distinct contributors, an unavailable name, revised evidence beyond page one, escaped excerpts and no fallback to current text or raw identifiers.
- [x] 4.3 Bind selected evidence to its exact answer revision. Test conflict on a concurrent edit, explicit reselection, conclusion and reason checks, clarification, reaffirmation, supersession and reopening with the original history intact.
- [x] 4.4 Move authoring and publication into contextual controls. Exercise shared unpublished parents and follow-ups, required ancestors, group publication with one notification group and the Draft-to-Active boundary.
- [x] 4.5 Preserve keyboard-accessible topic and question edits, reorder, subtree move and retirement. Test invalid moves, replacement links, retirement of only a parent and explicit reopening for revised prompts.
- [x] 4.6 Update `docs/discovery-tree.md` for the queues and authoring paths. Replay the documented revision and replacement flow from Review without needing Answer controls.

## 5. Findings and secondary actions

- [x] 5.1 Present the rendered report first and group edit, download, shared notes, references and revisions. Extend Knowledge tests for safe rendering, empty Findings, stale edits, and Completed versus Archived controls including read-only notes.
- [x] 5.2 Keep snapshot creation, comparison, historical file access and downloads reachable. Test continuation after a concurrent change, current versus historical Markdown/PDF, return to live and permission-only invalidation.
- [x] 5.3 Reorganize Overview under named secondary menus. Exercise brief editing, membership picker, invite restrictions, join/leave, independent manager moderation, lifecycle, typed deletion and project deletion protection against the server permissions.
- [x] 5.4 Integrate sources, history and card links without exposing unrelated resources. Test both card layouts, source replacement, inaccessible historic references, Completed write restrictions and removal of cached details while a menu is open.
- [x] 5.5 Update workspace, knowledge and file guides in `docs/`. Verify each row of the design's action map against the actual menus for a member, nonmember reader and manager.

## 6. Integrated acceptance

- [x] 6.1 Run the Regional Athletics entry and Harbor Bikes evidence journeys end to end using only isolated synthetic fixtures. Record permission, resolution, live update, comparison and export results across two accounts and a same-account MCP session.
- [x] 6.2 Check all three destinations and menus at 375px and 1280px in both account themes. Record paired captures against the approved references, keyboard and touch behavior, zoom/reflow, long localized labels, contrast and focus results with the UI/UX Expert.
- [x] 6.3 Run server and client tests, focused browser tests, Chromium acceptance, lint, locale parity and locale checks, production client build, strict OpenSpec validation and whitespace checks. Record commands, totals and limitations in the change's verification evidence.
- [x] 6.4 Obtain independent engineering review of the integrated diff and rerun affected checks after fixes. Record the verdict, remaining limitations and outstanding owner acceptance separately from any release decision.
