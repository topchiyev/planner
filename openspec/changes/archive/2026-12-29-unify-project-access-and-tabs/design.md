# Design

## Context

At `87c151f` the project create form requires a type, but the effective distinction is a nullable owner-manager reference. It drives authorization, Home groups, manager controls, socket audiences and even project deletion when an account is removed. A UI-only change would leave those rules in force. See proposal.md for the intended policy change.

The current strip renders a separate DiscoveryTab outside board drag-and-drop. Project cards pick a board first, while Static can show a project DiscoveryList with an injected Create board button. A Discovery route provides only discoveryId, so Fixed does not mount Project there. Board-only positions, Discovery ID pagination and membership-derived Home lists cannot describe the requested navigation by themselves.

## Goals / Non-Goals

**Goals:** Use one authorization policy and one ordered project navigation surface, including when a project has no boards. Keep stable entry points and preserve user work when project context changes.

**Non-Goals:** No public directory, automatic invitations, new roles, minimum team size, standalone personal objects, change to publication or draft privacy, board-like ticket numbering for investigations, new MCP tools, or replacement of Planner's theme. This change does not ship a release.

## Decisions

### 1. Retire the distinction, not the membership model

Remove the type step in AddProjectModal and the conversion, owner and type-specific controls in settings, project managers, cards and Home. Use one creation action. Keep grouped Home useful with relationship-based sections (Managed, Member, Other for administrators), deduplicated in that priority, and preserve flat view, sorting and favorites. A Discovery-only identity participates in project search and Home without synthesizing missing fields, reading rosters, or enabling settings or favorites solely on that basis. Hiding remains a display filter, not an access rule.

| Actor | Reads | Actions |
| --- | --- | --- |
| Active administrator | All projects and shared work | Existing administrator manager-roster and hide controls everywhere; no automatic manager, board editor or Discovery membership |
| Project manager | Full managed project | Settings, item creation, ordering, eligible manager changes and guarded deletion. Existing invitation and membership checks still apply |
| Board or Discovery member | Existing board scope and/or joined investigations | Existing role, authorship, lifecycle and evidence rules |
| Other account | No project through account role alone | Admin and Project Owner account roles retain creation eligibility |

Combine independent rights. Keep project creation and creator-manager assignment atomic. Drop project type and owner from the contract, including SDK examples, generated Swagger, events and client defaults. For every project update, authorize the project and requested fields independently of the favorite branch, even for empty or stripped input. Refuse outsiders and identity-only members as not found before returning any project detail or field-specific error. Reject an authorized empty patch. Explicitly check original request keys before unknown inputs are stripped, including socket requests. Reject obsolete writes with a validation error and reload guidance, including mixed patches. Silently accepting a private request would misrepresent its audience.

Use server/utils/workspace-access.js as the common policy, updating Project query methods, project index/show, direct child controllers, file/history checks, Discovery access, placement and transactional locks, socket scoping, role changes and MCP reads. Remove owner conditions, not actor, project, card or grant revalidation. Avoid duplicate full reads and never union Discovery-only members into board broadcasts. Demotion or removal must evict stale detail, subscriptions and caches even on connected clients. Remove both server user delete-related and client User.deleteRelated owned-project cascades. Reuse the deleting administrator as replacement for a sole manager as in users/delete-one, but commit replacement and manager removal together or refuse; guard concurrent last-manager changes. Keep the explicit deletion rules, but move the final board emptiness check inside Project.guardDelete alongside the Discovery check. Serialize both creation paths and deletion on the same project document, rechecking existence and manager authorization on retry. Only a committed deletion can start cleanup.

### 2. One project strip, not another directory

Regional Athletics, for a manager:

    [ Event setup ] [ (compass) Registration ] [ Results ] [ + ]
                                                              Create board
                                                              Create discovery

Use native board links, active treatment and unread indicators. Distinguish item type in accessible names and with a compact compass on Discovery tabs, not a second header button. The strip stays above the existing three task destinations. Remove DiscoveryTab, the global Header link and the duplicate header picker. Reuse the searchable switcher from More options inside a Discovery; remove the My Discoveries page and replace its legacy /discoveries URL with Home. Keep workspace progress and tab unread cues. Preserve notification and card entry points.

Derive the parent from an authorized Discovery summary, not a guessed board, route parameter or stale previous project. Pass that context through router selectors, Header, Fixed/Project and Static. Never let a resolved parent replace an explicit Discovery or card route. Account for favorites and strip height; mount board tools only for boards. Guard absent or identity-only records. Home must merge current Discovery identities into the existing user/project selectors, including after a socket invitation or revocation; a missing isHidden field must not filter out a shell.

For untargeted entry via Home, favorites or /projects/:id, wait for the authorized strip then replace with its first visible entry rather than always preferring a board. Resolve explicit links without waiting for unrelated lists, and never reselect on late index updates. After confirmed local Discovery deletion, replace its history entry with the parent project and use fresh authorized tab order. Stay on the empty project if no tabs remain, return to Home only on confirmed loss of the project and offer retry on transient errors. Track the operation outside the editor so a socket event cannot swallow the success response. On external loss of the active item show an unavailable state with an authorized project/Home exit, not an automatic switch into another editor. Keep the basename, query parameters, login return, selection, Back/Forward, unsaved-work guard and no-op current tab semantics.

### 3. Persist mixed order without changing content history

Use a private numeric navigation rank on board and Discovery records, independent of Discovery revisions, plus a project order revision for concurrent writes. Do not expose ranks, unfiltered order, or revision counters through project shells, generic DTOs, snapshots, MCP or partial-reader events. Initialize in board position/ID order then stable Discovery ID order, spaced for insertion. A separate rank avoids exposing hidden siblings through mixed positions in the board API; unlike a project array, it does not duplicate the membership of a large workspace. Keep existing board position as the board-only projection and preserve the ID cursor contract for Discovery listing.

- Keep navigation rank out of the public Discovery head from creation onward. Replace whole-head replacement in discovery/journal.js with a revision-checked, field-scoped content update, with explicit removal of cleared content fields. Preserve internal navigation metadata through concurrent saves and build history from an allowlist of public content, never the storage row. Apply the same separation to board responses and events.
- Serve a session-authenticated, project-scoped ordered list of typed keys from authorized projections (board and Discovery). Return only visible keys with display labels and necessary cues; no placeholders, raw offsets, manager data or restricted totals. Return an order precondition only to managers. Read in a consistent snapshot; limit projections to navigation data. Never choose a different target from a partially loaded index.
- Append on creation under a project write lock in the existing Mongo transactions, including MCP Discovery creation and replay handling. Update the order revision on insertion, removal and move. Preserve explicit board-position semantics for older API callers by inserting relative to the requested board neighbors; a default end insertion follows the final mixed tab. Use the same routine for board imports or placement changes. Keep board rebalancing and navigation ranks consistent without writing investigation content.
- Managers reorder via a project-scoped move of a typed key before another key or to the end, not a raw mixed index passed to moveBoard. Recheck current manager, project, both keys and expected order within the transaction. Rebalance when spacing is exhausted. Maintain the board-only projection when boards cross; publish scoped events only after commit. A stale revision yields conflict and refetch, an unauthorized reference no identifying detail. No MCP reorder tool or board creation tool.
- Feed the strip from one keyed selector. Fold existing board and Discovery refreshes into it, invalidate on reorder for affected readers only, and refresh after reconnect. Do not leak a hidden change through a project-wide payload. Keep selected editors mounted by stable identity. Discovery lifecycle changes affect badges and content, not order or existence.

### 4. Make first creation possible without edit mode

Boards currently hides the plus outside edit mode, and router services disable that mode on empty and Discovery routes. Show the same named plus for managers independently of edit mode; retain the edit-mode gate for structural drag/reorder and make it reachable on both item types. Keep the plus outside the horizontal scroll and drag targets. Use existing popup conventions, AddBoardStep and the Brief form extracted from DiscoveryList. Bind submissions to the captured project ID, recheck access on submit, and reconcile a lost response before allowing another create. Run leave protection before starting an action that would abandon dirty work, not only after creating the destination. Cancel restores focus and unmodified context; success reveals the committed item. No duplicate calls to action on empty or list screens.

For the two browser create actions use a stable, opaque operation key per submission (distinct from board event requestId). Retain it and the exact submitted placement on uncertain retry. A unique receipt scoped by actor, project, kind and key stores a payload fingerprint and result ID in the creation transaction for 24 hours. Authorize again before replay; return the existing visible result without duplicate membership, order changes or events. Reject different payloads for a used key. Never recreate a deleted result or guess from a name; outside the retry window require explicit reconciliation before a new action. Other callers without a key keep their current contracts; MCP uses its own grant-bound receipts.

Use native focus and theme tokens, current-page links, localized type names and menu text, Escape handling, touch scrolling and keyboard-capable moves. Use compact truncation with full names available on focus and touch. Test a manager, a restricted reader and a Discovery-only participant in both themes and on narrow screens.

## Risks / Trade-offs

- Broader administrator access includes existing authorized MCP sessions and historical evidence → explicitly preview and acknowledge formerly private projects before conversion. This does not grant another person's draft access.
- Old clients could imply privacy or overwrite order → coordinate client/server deployment, reject retired fields, invalidate old sessions' cached navigation and require reload for stale clients.
- Mixed order can drift from board-only placement → one transaction path for both projections, conflict tests and scoped refetch, not independently sorted UI arrays.
- A second strip reduces working height → replace header duplication, keep controls compact and test reduced viewport, focus and scroll with real content.

## Migration Plan

1. Rehearse on isolated legacy fixtures. Under the existing lifecycle lock, provide a read-only impact report: affected counts, manager/reference consistency, missing or duplicate placements, and administrator scope change. Require explicit acknowledgement bound to the reviewed affected set for private projects. Abort on changed scope or irreconcilable relationships. Never emit secrets, titles or answers.
2. Before any authorized rollout, quiesce writers, take and verify a coordinated database, uploads, configuration and migration-journal backup. Do not mix old and new processes. Gate both db/init and application startup on conversion state, separate from the existing import guard. Empty installations must not require legacy conversion.
3. Preserve manager rows and all resource IDs. Idempotently seed missing ranks and order versions, unset retired owner fields, remove the old owner index and orphan cleanup rule. Keep project registered in workspaceCollections with a valid index definition. Record progress, verify counts, relationships and visibility, then mark complete. An interrupted run must resume the same approved conversion, not infer completion from already-cleared fields or reset subsequently reordered tabs.
4. For fresh Planka imports retain the source catalog and protected snapshot, validate owner-manager relationships, and bind acknowledgement to the source before publication. Update mappedRecords and exact publication checks together; verify the mapped state, then initialize order before serving. Preserve rejected/incomplete import recovery and handle pre-change journals without bypassing the gate.
5. Check role and membership boundaries, former-owner retention, mixed order, URLs, file reads and socket reconnect before reopening access. Before new writes, rollback means restoring the matched old release, database, files and journal together. After writes, stop and reconcile or forward-fix; never run the old owner-aware binary on converted data or silently discard newer work.
