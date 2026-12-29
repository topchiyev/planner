# Tasks

## 1. Upgrade and import safeguards

- [x] 1.1 Add synthetic legacy fixtures covering both project types, former owners, memberships, hidden and favorite projects, boards, archived and active investigations, drafts and files. Verify a read-only impact report detects the affected set, invalid references and changed inputs without exposing content or modifying records.
- [x] 1.2 Implement lifecycle-locked, resumable conversion with acknowledgement, preserved manager rows, owner-field and obsolete index removal, and deterministic board-first navigation ranks. Test interruption, retries, reruns after reorder and fresh databases; verify project remains in workspaceCollections and orphan cleanup no longer depends on ownership.
- [x] 1.3 Gate normal and direct application startup on conversion state without weakening import protection. Verify unapproved former private projects, malformed relationships and incomplete runs fail closed before access; document operator steps, coordinated backup and recovery in the native runbook.
- [x] 1.4 Update Planka snapshot mapping, protected evidence, publication verification, acknowledgement and resume together. Keep source catalog validation intact; run migration tests including a former owner, refused and resumed imports and unchanged source data. Update docs/planka-migration.md.

## 2. One project policy

- [x] 2.1 Update Project model, query methods, create/update contracts and Swagger. Test authorized typeless creation with one manager, rejected member creation, and explicit rejection of stale type/owner fields including null and mixed patches via HTTP and sockets. Verify empty, stripped, mixed and favorite-independent patches cannot return project details to outsiders or Discovery-only readers. Update fixtures and API examples.
- [x] 2.2 Remove ownership checks in manager administration and project helpers, preserving eligible recipients, administrator roster/hide rights, manager-only actions and project deletion guards. Guard board and Discovery emptiness transactionally. Test manager changes, independent memberships, concurrent last-manager attempts and deletion racing each type of first creation.
- [x] 2.3 Remove server and client account-deletion ownership cascades. Verify sole-manager replacement or full refusal on failure, and retention of historical work, boards, files and archived investigations when the former creator is removed.
- [x] 2.4 Consolidate project scope, reads, controller-specific child and file checks, Discovery access, placement and transactional locks. Exercise admin, manager, mixed, board-only, Discovery-only and unrelated accounts through REST and MCP HTTP/stdio; verify no draft exposure, automatic editing or project mutations through MCP.
- [x] 2.5 Update scoping and role/membership socket cleanup. Verify two connected clients see current authorized grants, demotions and revocations immediately without unrelated metadata or stale file access. Correct the permission matrix and examples in Discovery and MCP guides.

## 3. Ordered navigation data

- [x] 3.1 Implement the scoped strip read and manager-only order precondition. Keep ranks separate from public head updates and verify that edits preserve order without leaking it to history, snapshots, events or MCP. Document the typed contract and test empty, boardless, duplicate-name, restricted, mixed and many-item projects against actual authorized records, with no gaps, internal ranks or hidden IDs disclosed.
- [x] 3.2 Use the same placement rules in board and Discovery creation, deletion and placement changes. Verify concurrent appends, existing board position callers, default end insertion, MCP creation/replay and board-only projections without affecting tickets, content history or Discovery pagination.
- [x] 3.3 Add transactional, manager-only typed moves with conflict handling and rank rebalance. Test cross-type moves, stale orders, wrong projects, access loss, retries and simultaneous deletion; verify the final order and unchanged content revisions after reload.
- [x] 3.4 Deliver post-commit scoped updates for creation, rename, lifecycle, reorder, removal and access changes. Verify partial-reader isolation and convergence after disconnect, including an unaffected open editor and no event on an aborted move.

- [x] 3.5 Add and document transactional, actor/project/kind-scoped browser creation receipts for both item types. Test exact retries for 24 hours amid concurrent same-name creations, changed input, expired or deleted results, access loss and single delivery of creation effects.

## 4. Project entry and settings

- [x] 4.1 Simplify project creation, reducers, sagas, project cards, settings and manager actions; remove type defaults, switches and obsolete translations. Test type-free requests, permissions and error recovery in the UI and update existing acceptance fixtures.
- [x] 4.2 Replace owner-based grouping and filtering with deduplicated management, membership and administrator views. Test Home search, flat and grouped views, hidden projects, favorites and Discovery-only entries across invitation, revocation and changes of role.
- [x] 4.3 Resolve authorized parent context and first-visible project entry for Home, favorites and project URLs. Test delayed results, no-board projects, retry, unavailable items, explicit routes, deployment basename, login return and Back/Forward without redirect loops. Document how project entry works.

## 5. One strip and creation menu

- [x] 5.1 Render one native strip in project, board, card and Discovery contexts. Replace DiscoveryTab with named peer links; test active identity, accessible type, unread cues, duplicate names, archived items and absence of board-only controls inside Discovery.
- [x] 5.2 Remove the header compass, duplicate header picker, aggregate project list and injected board button. Move scoped investigation search to More options; verify task, invitation, card and notification links still resolve. Update docs/discovery.md and navigation guides.
- [x] 5.3 Reuse AddBoardStep and Brief behind a manager-only plus menu independent of edit mode. Reuse the submission key and placement on uncertain retries. Test both actions first and next, cancellation, focus return, invalid input, lost response, duplicate submission, access loss and success selection without phantom tabs.
- [x] 5.4 Connect typed drag and keyboard moves to the order contract. Verify edit mode is reachable on both workspace types, focus follows moves, failed moves restore authoritative order and switching tabs does not discard or submit pending answers, Findings or other edits.
- [x] 5.5 Apply native tokens, responsive height, overflow and accessible menu behavior across supported locales. Verify long names, active tab reveal, reachable plus, Favorites, keyboard, touch and reduced height in both themes at 320, 375 and 1280 CSS pixels; retain rendered evidence for UI/UX review.

## 6. Integrated verification

- [x] 6.1 Rehearse upgrade and recovery with a paired synthetic database and files. Compare before/after memberships and record IDs, administrator scope, explicit project deletion guards, historical downloads, ticket codes, private drafts and restored old-release behavior.
- [x] 6.2 Record integrated server, client, focused browser, Chromium acceptance, import, lint, locale, production build, whitespace and strict OpenSpec results against the candidate revision; distinguish unverified environments from passes.
- [x] 6.3 Obtain separate UI/UX review of rendered flows and independent engineering review of access, migrations, ordering and routing. Resolve material findings, repeat affected checks and present the verified workflow and access change for owner acceptance.

## 7. Owner follow-up: return to the project

- [x] 7.1 Remove My Discoveries and its switcher link, redirect old list bookmarks to Home and preserve scoped search and individual deep links.
- [x] 7.2 After confirmed local deletion, return to the first authorized project tab, an empty project or Home on access loss. Test stale order, failure, socket timing, retry and history. Update guides and verify the integrated browser behavior.
