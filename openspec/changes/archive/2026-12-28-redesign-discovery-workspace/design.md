# Design

## Context

See [proposal.md](proposal.md) and [the interaction contract](specs/discovery-experience/spec.md). At `b1fb5a9`, `DiscoveryPage.jsx` defaults to Overview and mounts one of four views. `Interview.jsx` chooses a question at mount and maintains its own traversal, while `Questions.jsx` uses `tree.js`. Sharing the layout without sharing selection would leave history, counts and drafts inconsistent.

The completed `add-discovery-module` requirements are the functional baseline, even before archival. Keep its artifacts and verification intact. The new capability owns cross-view behavior, not a second definition of authorization, interviews or knowledge. Sync the baseline before the redesign at eventual closure; neither sync nor archival is part of this proposal.

## Goals / Non-Goals

**Goals:** Make the next useful action obvious, keep evidence near the decision, and make secondary work discoverable without filling the reading area. Preserve real collaboration, including private drafts, immutable history and live permission changes.

**Non-goals:** A new product called Fieldwork, a Planner-wide restyle, new membership roles, an embedded agent, generated Findings, new MCP operations, a data migration or a replacement for the shared read model. The two sample projects are isolated fixtures, not a limit or seed for real projects.

## Decisions

### 1. Embed the approved composition, not the standalone shell

Reference captures from the approved **Fieldwork — Planner edition** prototype (synthetic data, not implementation evidence):

| State | Light | Dark |
| --- | --- | --- |
| Desktop Answer, 1280 × 830 | [Empty response](references/light.png) | [Selected response](references/dark.png) |
| Mobile Answer, 375 × 810 | [Selected response](references/phone-light.png) | [Selected response](references/phone-dark.png) |
| Mobile Review, 375 × 810 | — | [Evidence selected](references/mobile-review.png) |

Use Planner's existing header, logo, Discovery compass, inbox and account controls once. Place the project / Discovery breadcrumb and searchable switcher in the Discovery workspace; use the existing authorized index, not project or user directory requests. Keep My Discoveries and boardless project entry intact. No standalone brand, local theme toggle, prototype names, simulated attachments or session-only saving.

Use `AccountTheme`, `client/src/_appearance.scss` and `theme.css` for canvas, toolbar, column, divider, field, focus, selection, primary action and warning pairs. Retain WS-Din-Pro for UI and body text. The focused question alone uses the approved editorial treatment (Source Serif 4, approximately 42/46px desktop, 26px mobile). Scope the override to that heading despite global heading selectors. Bundle locally with license, suitable glyph coverage and system serif fallback; no remote font or global change. Keep the optional low-contrast landscape decorative, hidden from assistive technology and below navigation.

At 1280px target a roughly 280px topic rail, flat task bar, centered reading column up to about 686px wide and one visually primary action. At 375px replace the rail with a labeled **Questions** sheet; keep the task bar, position and previous/next controls usable. Choose the breakpoint by available content width, not device type. Avoid repeated control bars, horizontal page scrolling and sticky controls obscuring focus. Wrap options and labels; use icon buttons with localized accessible names, focus/hover help and touch-accessible equivalents. Keep consequential actions named. Aim for 44px touch targets and WCAG 2.2 AA contrast and reflow. Use meaningful status labels in addition to color.

### 2. Keep existing URLs; change the hierarchy

| Visible destination | Existing query | Primary surface | Secondary paths |
| --- | --- | --- | --- |
| Answer | `tab=interview` | Topic and parent context, prompt, response, save feedback, Skip, Share answer and audience | Expand answers and replies, revise own response, earlier wording, mention and moderate |
| Review | `tab=questions` | Needs review / Outstanding / All, evidence and decision | Add topic/question/follow-up, shared drafts, grouped publication, per-state filters, topic and question menus for edit, move, revision, clarification, retirement, replacement and history |
| Findings | `tab=knowledge` | Rendered Markdown, Edit, Download → Markdown or PDF | More → shared notes, revisions, snapshots and comparison; evidence links open the cited source |
| Workspace More | `tab=overview` opens brief | Brief, Participants, Sources, Linked cards, History, Settings | Member picker and join/leave in Participants; manage source files in Sources; identity, lifecycle and separately confirmed deletion in Settings |

Retain the Router basename, login redirect, notification and card paths. No route migration. Parse `questionId` on location changes, not just mount. Explicit destinations win over automatic entry. Resolve by stable ID within the authorized Discovery, including on Back/Forward. Push deliberate selections; replace an automatic landing once, without private markers in the URL. Keep a live selection across tasks and through refreshes; never retarget an edit by array index. Explain retired targets with a route to permitted Review history. Unknown or inaccessible targets get a generic unavailable state and safe navigation, not a different answer form.

Bare links: Draft → preparation in Review; Active member → Answer; Active nonmember reader → read-only Review; Completed/Archived → Findings. Keep explicit tabs available, including read-only discussion. With no live questions offer permitted preparation and activation/publication guidance. With no personal work remaining show a caught-up state with access to the full outline. For Review without a selected target prefer flagged questions, then outstanding, then all. Show useful empty states instead of disabled forms.

### 3. One ordered projection and a private resume hint

Retain `DiscoveryProvider`'s existing authorized workspace read and derive both tasks from the iterative preorder in `tree.js`, not a first page of flat records or a second queue. Keep parents for context but include only published non-obsolete questions in Answer; don't skip live children beneath retired ancestors. Derive compact labels from prompts with full accessible wording and search. Expand the selected path. Scope filtering to navigation, not progress. Use current prompt versions for personal answers and shared question states for counts. Outstanding includes unresolved and flagged questions without duplication; Needs review counts actual live flags, never heuristics about disagreement.

On untargeted active-member entry, recover pending work for the current authorized session first, then the first live draft in outline order, then the first unresolved live question without this member's current answer. Skip searches forward for the next eligible unanswered item, wrapping once, excluding the current item. Normal previous/next stop at boundaries. Never jump after a refresh, a late resume response or a confirmed share; offer **Next unanswered**.

The existing draft GET requires a known question ID. Rather than probing every question, caching a device-specific pointer or adding draft metadata to shared reads, add a browser-session-only `GET /api/discoveries/:id/drafts` alongside the existing per-question routes. Apply the same authenticated session policies, transaction scope, current membership and Active checks on every page. Return only the caller's question IDs with saved content plus continuation (up to 100 per page, ordered by question ID using the existing compound index). Exclude consumed counters, never accept a caller-supplied user, and never cache or expose this read to MCP, sockets broadcasting shared changes, snapshots or exports.

Intersect all pages with the live outline by ID, then load one draft through its existing GET, including stale wording for explicit reconciliation. Treat the hint as advisory: ignore late results after selection, account, permission, route or generation changes. On transient failure offer retry and manual browsing without implying no drafts exist. On denial drop private state and refresh access. No new persisted fields.

### 4. Protect writing and sharing

Keep the account/Discovery-keyed `Session` and private save machinery in `Interview.jsx`. Do not replace real saves with prototype memory. A temporary buffer keyed by account, Discovery, question and prompt version holds inactive input while switching prescribed/alternative modes. Never serialize inactive text or selections. Explain that only the active response is autosaved; preserve explanation and file IDs across switches. Discard the buffer on successful share, explicit discard, stale wording reconciliation or access loss. Explanation or files alone are insufficient. Preserve draft version, original answer baseline, prompt version and expected shared revision checks.

Guard task changes, outline selection, switcher and history transitions at the workspace boundary using the existing browser history integration, not just disabled Next buttons. Wait for in-flight saves/uploads, allow retry, and ask before discarding unsaved changes including report, notes and decision edits. Warn on document exit where supported; unacknowledged edits are not durable across reload. Don't block sign-out or access revocation. Keep pending answer and report recovery through brief disconnects; restore only after fresh authorization and conflict checks. Changing theme must not remount editors. Return focus after dismissing menus and sheets; move it to the new heading after navigation.

### 5. Use existing commands and evidence, not prototype shortcuts

- Reuse the discussion, file, checklist, popup, `AddStep`, avatar, confirmation and Markdown patterns. Give role-appropriate access through menus and empty states. Use authorized names only; former or unavailable contributors get a localized fallback, not an account lookup or raw ID.
- Use current question commands for shared drafts and explicit publication. A follow-up starts unpublished, not auto-published as in the mock. Retain keyboard alternatives to drag, subtree guards, reason fields and explicit reopening for new wording.
- Pin evidence by answer ID **and revision at selection**, not by ID rejoined to the latest response on submit. On refresh invalidate changed selections, preserve conclusion text for reconciliation and require explicit reselection. Show a short escaped excerpt, contributor and revision; fetch missing cited versions on demand through authorized paged history. Never replace a historical quote with today's text. Reuse existing validation for conclusions, reasons, current evidence and review transitions.
- Reuse `Knowledge.jsx` rendering, version-bound pages and authentic downloads. Do not concatenate live decisions into stored Markdown or historical exports. Keep comparison and attachment reads permission-sensitive; invalidate pages and overlays on `readGeneration` even without a content revision change.
- Follow `server/discovery/commands.js`, not merely the presence of a button. Draft permits preparation, Active permits interviewing, Completed allows only Findings and snapshot writes among content actions (not notes, sources or links), Archived freezes content. Keep independent manager administration, invitation restrictions, self-leave, active manager moderation and typed deletion confirmation. A retained reader cannot contribute merely by entering Review.

## Risks / Trade-offs

- **Discoverability** → Keep three named tasks, short labeled menus and contextual empty-state actions. Verify the complete action map, not just screenshot similarity.
- **Large trees and stale pages** → Reuse the current authorized read; no per-row history or draft fan-out. Exercise more than 100 items, filtered and retired ancestry, permission loss and page-two evidence. Replacing the complete workspace read is a separate scalability project.
- **Prototype differs from production** → Test Regional Athletics with independent entry vs relay rules and Harbor Bikes with a full-dock grace period. Create genuine review flags by revising cited evidence after resolution. Use real server validation and isolated fixtures, not assumed badges, fake roles or simulated persistence.
- **Compatibility and rollback** → Ship the additive private read before or alongside the client. A previous client ignores it. Roll back to the prior Discovery-aware client/server pair if necessary; no change to stored records, file formats, stable URLs or MCP. Never substitute a Discovery-unaware release against retained data.
