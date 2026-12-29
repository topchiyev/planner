# Design

## Context

The existing Members panel lists participants after invitation. A project manager can administer a Discovery without joining. The integrated Directed Questions work also uses the membership row ID and creation revision to distinguish a continuing member from a returning one. Preserve that contract even though the broader Discovery revision advances on every edit.

## Goals / Non-Goals

**Goals:** One field, one shared write path and one authority check for people and agents. Keep the text attached to the current membership and historical evidence.

**Non-goals:** Account or project biographies, permission tiers, role catalogs, changes to invitations, automatic targeting, added inbox events or new editing destinations.

## Decisions

1. **Store optional `roleDescription` on the existing member row**, not on the user or a new collection. Use trimmed plain text, at most 1,000 Unicode code points, retaining internal line breaks. Blank clears; omit empty values from storage and public records, treating absence as blank for legacy readers and comparisons. A fresh membership never copies previous text. Nothing interprets the text as permissions, markup or agent instructions.

2. **Preserve membership identity.** Normal `journal.js` writes stamp the latest revision on the row. For an existing member preserve its ID, creation time, original `revision`, project and user; change only the description and update timestamp. Journal the full resulting member record at the new event revision with the actual actor and channel. Mark these member events with `memberChange: "roleDescription"`, including clears. Preserve the existing MCP put/remove envelope; a marked put with no text means cleared, not joined. In browser History (`Knowledge.jsx`) render the saved plain text or a localized clear label, the subject from public record `id`, and the separate event editor and channel. Fall back to the already public event user ID when the editor has no roster name; do not broaden account lookup. Use the existing transaction, Discovery head check and scoped reader invalidation. Do not remove and add a member or emit an invitation. The new head invalidates stale previews/pages as usual, not the underlying respondent identities, answers or unread receipts.

3. **Use a narrow command instead of general membership editing.** Add `setMemberRoleDescription` to the existing Discovery command endpoint with strict `data: {userId, roleDescription}` and the normal `expectedRevision`. In `commands.js` handle this exception before the ordinary membership gate: allow a manager of this Discovery’s project, or a current member targeting their own public user ID. Do not require invitation rights or infer management from account role. Treat it as participant metadata, editable in Draft, Active and Completed, not Archived. In `workspace.js` use the existing authority locks, require an existing row in this Discovery and never upsert. A concurrent change of membership or authority must serialize or reject the write. Return the public user ID only as the result identity.

4. **Reuse MCP authorization.** Register `set_discovery_member_role_description` in `server/mcp/discovery-tools.js` with the same data, Discovery ID, expected revision and idempotency key. Use the existing grant lock, retry protection and minimal receipts. Apply the same current self-or-manager rule to receipt authorization; neither a membership-only fallback after demotion nor an old grant suffices. Read via `list_discovery_records` with `section: "members"`; no extra tool for reading or extra approval.

5. **Project text only with permitted member data.** Extend the workspace roster, live and captured member pages, public member history and change events, snapshot reconstruction and comparisons. In particular check `eligibility.js`, `index.js`, `coverage.js`, both member field lists in `paged.js` and the reduced and detailed projections in `knowledge.js`. Compare creation revisions first (replacement), then normalized text (update), using event revisions for chronology. Never substitute live text for captured text or expose internal keys. Keep eligibility digests based on existing identity inputs, not descriptions. Preserve existing pagination, fragment limits and read authorization. No expansion of directories, exports or socket payloads.

6. **Keep editing in Members.** In `Overview.jsx` show nonempty text below the name, preserving availability and existing controls. A compact, labeled edit action opens one inline textarea with Save and Cancel. A nonmember manager does not need to join. Use native styles, five locales, focus return and shared leave protection. Keep the opening revision; a live refresh must not silently rebase a save. On conflict keep authorized input available to copy, require reopening against refreshed data and never automatically retry against a replacement membership. Remove unauthorized controls and data promptly.

   Keep only the unsaved text and its original actor, Discovery, target user and revision in the existing account/Discovery session above the socket boundary. Keep this separate from member-only draft storage: `useDiscovery.jsx` correctly clears that storage for nonmembers. Maintain leave protection during recovery; show nothing until fresh authorization. Resume only if the editor is still permitted and the revision matches (leaving or rejoining advances it). If a newer revision exists and the actor can still edit the target, offer stale text separately for copying, never as the new row’s value. Clear on discard, confirmed save, absent target, authority loss, sign-out or session exit. No persistence or background replay.

## Risks / Trade-offs

- A description can sound authoritative → show it as shared context only; document the same boundary for MCP consumers.
- Whole-Discovery conflicts can interrupt editing → prefer explicit refresh over silently overwriting someone else’s work. Verify concurrent self and manager edits.
- Historic edits increase record sizes → keep the field bounded and test paged reads and fragments rather than adding an unbounded directory endpoint.

## Migration Plan

No backfill. Build on the integrated Directed Questions behavior without modifying its proposal. Verify old records and snapshots as blank; update the server and clients and refresh MCP tool discovery. A compatible previous build can ignore the optional field but cannot show its edits. Stop description writes before rollback and retain the member rows and journal; do not downgrade to a build unaware of directed questions against targeted data.
