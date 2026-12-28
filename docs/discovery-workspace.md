# Discovery workspace: server rules

## Read and event boundaries

Use the authenticated, active Planner account. Full readers are project managers and administrators of shared projects. A private project's unrelated administrator has no special access. An explicit member reads only joined investigations unless they also have full read. Being on a board is not a Discovery permission.

`GET /api/projects` and `GET /api/projects/:id` supply `{id, name}` for a Discovery-only project, including one without boards. The shell contributes nothing to `included`: no manager identities, board memberships, user directory, backgrounds or custom fields. When board or full access independently exists, its normal project response wins. Removal of the last read path makes the detail route return 404.

`discoveryProjectIds` and `discoveryMember` are separate from board IDs and `allowed`. Never union Discovery members into project or board broadcast audiences. The project scoper has a separate active Discovery audience for identity/visibility changes. On permission changes the affected account receives `discoveryUpdate` with `{}` in `user:<id>`, not a board payload. Refetch the list, access flags and links. Losing membership stops contribution even when full read survives. WebSocket delivery does not authorize requests.

## Commands

`POST /api/discoveries` takes `{projectId, title, description?, objective?, scope?}`. Only a manager creates; the creator joins the new draft. Use `GET /api/discoveries/:id` for the current `item.revision`, member list and visible links. Send `POST /api/discoveries/:id/commands` with `{action, data, expectedRevision}`. Success returns `{id, revision, result}`. On revision conflict (409), refetch and reconcile before retrying. Do not retry an obsolete edit against a newer revision automatically.

| Action | Data and result | Permission |
| --- | --- | --- |
| `settings` | Partial `title`, `description`, `objective`, `scope`, `status`; returns changed fields. Title is trimmed, nonempty and at most 256 characters; other text at most 65,536. | Manager, even if not a member. |
| `addMember` | `{userId}` → membership record. Existing active account only. | Manager self-join; inviting someone else additionally requires `admin` or `projectOwner`. |
| `removeMember` | `{userId}` → `{userId}`. | Manager removal or member leaving personally. |
| `linkCard`, `unlinkCard` | `{cardId}` → link record or `{cardId}` respectively. | Explicit member with current read access to that card in the same project. |

Draft permits preparation, not publication. Activate to interview. Only Active can become Completed. Completion records `outstandingQuestionIds` for open, answered and clarification questions, without resolving them. Findings and snapshots can continue. Reopen Completed to Active to resume interviews. Archive from Draft, Active or Completed for read-only reference. Shared content changes require membership regardless of manager status. Actor, invitation and linked-card checks participate in the command transaction; no board membership, ticket number or card event is created.

## References and retention

A link stores the card ID, not a copied card. `workspace.links(user, discoveryId, projectId)` returns only currently authorized `{id, name, ticketCode}` entries. Exclude deleted, trashed, moved-out and inaccessible cards before presenting relationships or counting them. Apply the same rule to history, snapshots and reverse lookup. Text entered manually into Discovery remains shared evidence; a change in card visibility cannot redact that text.

Leaving or removing a member does not erase their contributions. `DELETE /api/projects/:id` and private owner deletion return 422 while any Discovery remains, including archived ones. Project deletion and Discovery creation must write the same project document in their respective transactions, so only one can commit. Refusal precedes dependent cleanup. Permanent removal requires a manager's explicit browser confirmation (`DELETE /api/discoveries/:id` with `{expectedRevision, confirm: true}`); retained workspace history ends with deletion, not with archival. Linked cards are not workspace dependents.
