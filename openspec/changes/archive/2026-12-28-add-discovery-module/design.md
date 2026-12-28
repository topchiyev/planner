# Design

## Context

See proposal.md for the product boundary. At 37b1313, project visibility in `server/utils/workspace-access.js` combines full-project read and board memberships. `projects/make-scoper.js` determines who receives events; the client router treats an empty board list as edit mode. Card reads include attachments and comment writes broadcast to the board. None is a safe invitation mechanism for an interview.

Board administration, invitation and author controls already exist in `server/api/controllers/{boards,board-memberships,comments}`. MongoDB replica-set transactions, file reference counts, the Markdown editor and the common MCP registry are reusable. Card notifications require board/card context. The app has no production PDF generator.

## Goals / Non-Goals

**Goals:** Keep one access and mutation policy across browser, REST and MCP. Make a change of direction reversible by human reasoning, not database rollback: a later investigator can reconstruct what people said, what was concluded and why it changed. Make responding easy without navigating a board.

**Non-goals:** A board kind, DS numbering, mandatory respondent assignments, blind submissions, automatic dependency invalidation, automated decision-making, snapshot restore, automatic specification writing or an agent host. No provider-specific behavior, webhook delivery for Discovery, scheduled jobs for interviews or extra OAuth prompts.

## Decisions

### 1. Separate project child, not a card extension

Use a Discovery record (project, title, description, objective, scope, status, revision), unique membership pairs and unique Discovery/card pairs indexed in both directions. IDs are stable; titles are labels. A card cannot be the parent: a brief can predate all cards, span tickets and survive their deletion. Do not copy ticket codes or expand either side's access.

Extend project list/detail, bootstrap, scopers, client selectors and MCP project discovery with a distinct partial-membership path. Return the project shell and permitted discoveries without accidentally granting the existing board-based project data, rosters or board subscriptions. Apply the same checks to direct IDs, links, history, files, counts and notifications. Filter structured card references against current access at read time, even at historical revisions. Do not snapshot card payloads. Treat manually shared text/files as shared Discovery content; make this audience clear to authors.

| Action | Policy |
| --- | --- |
| Read shared investigation and history | Full project readers (managers, plus admins of shared projects) or current Discovery members. No global admin shortcut on private projects. |
| Create, rename, configure, archive, reopen or delete the workspace | Project manager; creator joins atomically. Use ordinary board-style browser deletion confirmation, no MCP destruction tool. |
| Invite or remove | As for boards: managers may join themselves; inviting others also requires the admin or projectOwner account role. Managers may remove; members may leave. |
| Work on the investigation | Explicit members equally, even on a board they cannot see. Manager read alone is insufficient. Includes questions, conclusions, notes, Findings, snapshots and shared sources. |
| Personal contributions | Current members revise their own answers and edit/remove their own comments. Managers can moderate comments, not rewrite another person's statement. Personal answer drafts and their staged files are author-only in the signed-in interview UI, never accessible through MCP, even for the same account. MCP contributions are independent submissions with separate file staging and never consume, overwrite or publish a browser draft. |

Proposed lifecycle defaults: Draft allows preparation; activate before publication. Active allows interviews. Completed freezes interviews but allows members to finish Findings and capture snapshots; reopen to Active to resume questions. Archive from any non-archived state for read-only reference, retaining administrative access. Record outstanding items at completion, not a forced resolution. Serialize project deletion against Discovery creation and reject deletion while even archived discoveries exist. Explicit workspace deletion removes access and cleans up its dependent records, history and files, never linked cards. Immutability is within a retained workspace, not a guarantee of storage after deletion.

### 2. Shared commands, ordered trees and evidence

Use Discovery-specific Sails commands behind REST controllers and MCP adapters. Validate actor, active status, project, membership, target ownership, state and expected revision in the command, not in client controls. Use the existing transaction/session pattern in `server/db/mongo.js` with a conditional write on the Discovery head, including membership changes. Serialize against relevant project authority changes and card placement/deletion for links. On stale edits return a conflict and a refresh path, not last-write-wins. Deliver events only after commit.

Use separate indexed collections for topics, questions (topic, parent, sibling position), answers, comments, conclusions, shared notes, Findings, sources and snapshots. No unbounded embedded tree. Order siblings with Planner positions and a stable ID tie-breaker; process descendants iteratively. Validate ancestry, same workspace, publication visibility and cycles before a move. Fetch one topic or child page at a time. A branch operation is one logical change: validate and commit atomically, or reject before partial writes. For large branches use prepared revisions made visible only by a successful head swap, not user-visible batches.

State and review are separate. A first submission changes Open to Answered. Needs clarification remains explicit until reviewed. Resolution captures a conclusion with supporting answer revision IDs and rationale. Late or edited submissions flag review without replacing the conclusion; no inferred business decision. Retain the original wording/options with each submission. A replacement prompt, type or option set after publication requires explicit reopening as a new question revision. Start it Open: only responses submitted against that revision count. Reopening unchanged wording retains current responses. Moving or reordering alone does not create a new prompt revision. Reorganizing a tree never changes a conclusion by itself. Retire a single question while preserving access to its live children, or explicitly retire its subtree. Keep historic branches inspectable. Shared notes record facts, assumptions, gaps, contradictions, next steps and completion criteria, not private reasoning.

### 3. One revision stream for resumption and snapshots

Store current projections plus versioned records and a per-Discovery change index ordered by committed revision and item ordinal. Index by (Discovery, entity, revision) and (Discovery, revision, ordinal); represent removals with tombstones. Advance the head, versions and change entries together. Record Planner actor, time, channel (browser/API/MCP), relevant client identifier when available and reason for decisions. Never equate a client ID with proof of human identity. Keep credentials and answer bodies out of operational logs.

A snapshot is a named immutable pointer to a committed shared revision, with reason, author, time and summary. Resolve the latest record version at or before that revision, including hierarchy, state, evidence, file versions, notes and Findings. Do not copy a live graph across separately timed requests. Snapshot creation records its own event after the captured point. Compare by stable IDs and versions; distinguish moves, replacements, retirement and review flags. Compare two snapshots or a snapshot and a pinned current revision. Never restore over live contributions.

Return a checkpoint with the initial summary. For changes after it, pin an inclusive high-water revision on page one. Bind opaque continuation to actor, investigation, bounds, filters and last position. Check permission on every page, skip restricted references and return the new checkpoint only after the interval is drained. New commits belong to the next interval. Never use timestamps, allocated IDs or unread state as a change cursor. Re-fetch on invalid cursor or lost access. Exclude private drafts from the shared revision stream.

### 4. Two views, one workspace

Use Planner's existing components where they fit. For new controls, follow the closest working example: card checklists for nested questions, card comments for discussion, board membership controls for participant selection and the Markdown editor for Findings. Adapt the controls to Discovery's behavior, not the reverse: for example, omit board role selection because all members collaborate equally.

Match Planner's typography, spacing, icons, dialogs and interaction states. Use existing theme variables such as `--surface`, `--text`, `--text-muted`, `--divider` and `--selection` rather than a Discovery palette. Keep the interview focused by showing fewer controls, not by switching to a different visual style.

Add project navigation and a personal My Discoveries list with direct routes, including login return, project-without-boards and narrow layouts. Extend the existing Paths/router, Redux selectors and sagas rather than mounting a second app. Offer a compact card panel in Project and Story layouts. Authoring view: overview, members, sources, ordered tree, review queue, notes, Findings and history. Interview view: topic introduction, question context, contributions, comment replies, optional explanation, files, previous/next, skip and explicit submission; no final form submission. Use localized strings, keyboard navigation, visible focus, readable nesting and an accessible alternative to dragging.

Persist personal drafts server-side per account/question with version checks and visible saving/conflict state. Resume across devices. A draft is not an answer; other members can read submitted answers without answering. Shared question drafts are collaborative but absent from the interview queue. Recompute access on membership loss. Always stop contributions and remove personal drafts from the client; evict shared state and room subscriptions only on loss of the last read path. Retain read-only shared updates for independent full-project readers. Revalidate on reconnect; use scoped socket invalidations and refetch, not real-time text coediting.

Use Discovery-specific grouped inbox records behind the existing bell, unread indicators and read controls. Do not invent a card to satisfy `Notification.js` or send Discovery events through card webhooks. Deduplicate by recipient and committed event; group unread events by investigation and kind, summarize counts and topics, link to the relevant view. Mark read through the last displayed event only. Suppress self-notifications and stale recipients. Support grouped delivery without waiting for a timer. MCP reads never consume the human inbox.

### 5. Files and document delivery

Use the file manager and `server/db/file-references.js` with Discovery-specific ownership and presentation. Separate personal staging, shared sources and submitted answer files. Retain referenced immutable file versions for historical evidence even when detached from the current view. Recheck access for originals, thumbnails and every transfer; do not make a linked card file a shared source implicitly. Clean abandoned stages and release unreferenced files after commit. Never modify a card's files via Discovery.

Use the existing Markdown editor and safe renderer for one revisioned Findings document, with stable references to questions, answers and decisions. Download the exact UTF-8 source or produce a PDF from the same authorized revision on the server. Prefer a local Node PDF library (evaluate PDFKit with a Markdown token parser and bundled licensed fonts) over deploying a headless browser or remote converter. Verify multilingual shaping, font fallback, supported Markdown, pagination, links, licensing and native packaging before locking dependencies. No remote resource loading, execution of embedded markup or privileged link expansion. Include title, project, revision date and page numbers in PDF, not Markdown. Limit generation concurrency, stream or spool bounded output and clean up on failure. Never expose a permanent public URL.

### 6. Pull-based agent workflow

Extend `server/mcp/tool-registry.js` registration through the existing common transport. Use typed, bounded tools, not arbitrary dispatch or new general board mutations. Proposed tool families:

| Purpose | Contract |
| --- | --- |
| Start/resume | List/get/create/update Discovery, manage members and card links within policy, list source metadata, read/update shared investigation notes. |
| Interview | Manage ordered topics; add/update/publish question batches; move, reopen, clarify, resolve or retire a question/branch; read open work, answers, revisions and comments; contribute as self. |
| Evidence | Read/update Findings; create/list/read/compare snapshots; page changes since checkpoint; explicitly transfer files and download exports. |

Reuse existing grant checks, idempotency receipts, weighted budgets, long-text continuation and file spool patterns. New writes carry retry keys and version preconditions where applicable. Bound question batches to 1–20 in the same investigation; validate the whole batch and commit once. Keep existing mixed card batch behavior untouched. Use explicit file tools for bytes, with transfer identity, version and current access checks. Existing authorization suffices, update consent descriptions. No project, board or list mutation, no permanent Discovery deletion via MCP and no change to permanent card deletion approval.

A returning agent reads the previous checkpoint and current objective, reviews new evidence, publishes a follow-up or marks a conflict for a human by mention and records what remains undecided. A human business decision is evidence, not something Planner infers from MCP traffic. Snapshot before changing direction; compare and update Findings. This is a documented operating convention, not a new approval gate. Another client can take over from shared state without access to the first client's credentials.

## Risks / Trade-offs

- Broader membership than board scope → enforce both sides of links, minimize project shell data and test stale sessions and private projects.
- Revision storage and serial writes → index history, avoid byte duplication, page deep trees and compare under concurrent writes. Favor consistent decisions over maximum write throughput.
- Stale content and malicious document input → retain version references, flag changes, treat submitted text as untrusted evidence and render without active content.
- Historical records persist after moderation → distinguish current removal from retained history in the UI and document retention before rollout. No hidden copies in card feeds or notifications.
- Output differences across platforms → package fonts with notices; exercise offline multilingual exports on supported native builds.

## Migration Plan

1. Back up MongoDB and uploaded files together. Add collections and indexes through repeatable schema initialization; no board conversions, new ticket kinds, synthetic members or historical backfill.
2. Ship authorization, project deletion guards, storage, renderer and APIs before enabling new UI routes and MCP tools. Verify existing clients, new Discovery-only accounts and both MCP transports on fixtures. Refresh client tool discovery; no reauthorization.
3. On rollback stop Discovery writes, preserve records/files and disable new entry points. Keep project deletion and file-retention guards while data exists; do not run an unaware writer or garbage collector over retained data. If a full restore is necessary, reconcile post-backup writes before restoring matching database and file backups. No deployment is part of this proposal.
