# Discovery workspace

## Find your work

Open a named Discovery tab from a project (no board required), a direct link, a linked card or a notification. In **More options**, use the switcher to search accessible Discoveries by project or title.

- **Answer** opens for participants in an Active Discovery. It resumes private work first, then prioritizes personal requests over unanswered invitations to everyone. Use Questions to browse. Moving between questions does not share an answer.
- **Review** opens for Draft preparation and for Active readers who are not participants. Members can prepare topics and shared question drafts, then publish in Active. Review responses and decisions here.
- **Findings** opens for Completed and Archived investigations. Read or download the report. Members can still edit Findings and capture snapshots in Completed.

A direct link takes priority over these defaults. Existing `tab=interview`, `tab=questions` and `tab=knowledge` links still open Answer, Review and Findings. An explicit `questionId` addresses the question, not its position.

## Find a question in Answer

**All questions** is the default. **For me** shows questions directed to your current membership, including clarification requests and questions you've answered. **Everyone** shows questions inviting all members. A question open to everyone with a personal clarification can appear in both filters. A clock in **For me** marks questions waiting for your response. The pending count includes only outstanding requests for you, once per question. Unanswered open invitations are shown separately. Neither changes the shared resolved/total progress.

Search and position use the chosen filter. A live follow-up stays reachable even when its parent is retired or outside the filter. Changing filters or respondents leaves the current editor open. Choose **Show all questions** to include it again. A link or history entry targeting a question outside the filter restores All questions. A retired or missing target doesn't silently open another answer.

When all requested clarifications arrive, Answer shows **Clarifications received · Awaiting review**. The question stays in Needs clarification until a member decides what to do next.

If Review loses its connection while checking respondents, keep the same tab open. Your unsaved conclusion, reason and evidence selections can resume after access is confirmed. Recheck the evidence and recipients before sending anything. Recovered clarification text is available to copy, not automatically resubmitted. Leaving and discarding, reloading, signing out or losing access clears this temporary work.

## More

Open **More options** (⋯) for secondary views. Use **Back to workspace** to return to your work. Save before switching views or confirm that you want to discard your edits.

| View | What you can do |
| --- | --- |
| Investigation brief | Read progress, description, objective and scope. Old `tab=overview` links open here. |
| Members | See participants and their role descriptions. Edit your own description or leave. Managers can join, remove participants or, with invitation privileges, search for active users to invite. |
| Sources | Consult evidence files. Members can manage them in Draft and Active. |
| Linked cards | Open visible cards. In Draft and Active, members can paste a same-project card URL or ID, or unlink a card without deleting it. Card access is checked separately. |
| History | Inspect authorized changes. Losing card access also hides historical card details. |
| Settings | Managers can choose Edit brief to change the title and brief, activate, complete, reopen or archive where applicable, or separately confirm permanent deletion. Archived settings are frozen except for deletion. |

Managers do not have to join to administer a Discovery or moderate comments in Active. They do have to join to contribute. Leaving may remove access entirely; it does not erase shared work. Shared text and files remain visible to readers even if they cannot open a referenced card.

For direct links use `tab=overview&panel=brief`, `people`, `links` or `settings` as the panel value. Sources and History use `tab=knowledge` with `panel=sources` or `panel=history`. A URL never grants permissions.

To permanently delete a Discovery, open **Settings → Delete Discovery** and type the displayed title (or the displayed ID for a long title). This removes its files, snapshots and history, not linked cards. Archiving is not deletion: even an archived Discovery prevents project deletion.

## Participant photos

Discovery uses the photo from your Planner profile in the participant stack, Members list, Answer discussion summary and Review responses. Change it in your Planner account, not in each Discovery. Refresh the workspace to see a replacement or removal. Members keeps the configured Gravatar fallback for people already available to you. Otherwise, a missing or failed image shows initials, or a neutral mark if the name is unknown.

The live `GET /api/discoveries/:id` roster can include `members[].avatarUrl` for an active participant with an uploaded photo. It points to Planner’s existing session-protected thumbnail. Discovery-only readers do not need board or directory access. Photos are not copied into history, snapshots or MCP records.

## Describe your role

In **More options → Members**, use the pencil next to your name. Write what people can ask you about, for example “I confirm late registration requests and decide when to reopen entries.” Choose **Save**, or clear the text and save to remove it. **Cancel** leaves the saved description unchanged.

Anyone who can read this Discovery can see the text, including connected agents. A manager of this project can edit any participant’s description without joining or having invitation rights. Invitations still work as before. Descriptions apply only to this Discovery, not your profile or other investigations. They never grant permissions, assign questions or send notifications.

If another change interrupts your edit, copy your text before reopening the latest version. After a temporary disconnect, stay in the same tab while Planner rechecks access. Unsaved text is not stored across reloads. History retains earlier descriptions even after clearing or leaving. A new membership starts blank.

## Read and event boundaries

Use the authenticated, active Planner account. Permissions combine; hiding a project never restricts access.

| Access path | Read scope | What it grants |
| --- | --- | --- |
| Administrator | Every project, including formerly private projects, boards, shared investigations, history and files | Manager roster and hide controls, not automatic management, editing or participation |
| Project manager | Full managed project | Create, configure and administer investigations; join before contributing |
| Board member | Normal project context and joined boards | Assigned board rights, no Discovery access |
| Discovery member | Joined investigations and project identity | Participate according to lifecycle, no board access |
| No relationship, including a Project Owner | None | Project Owners can create their own projects |

Nobody gains another person's unsubmitted answers or staged files. For example, an administrator without membership can read a published answer but cannot submit one or edit a card.

`GET /api/projects` and `GET /api/projects/:id` supply `{id, name}` for a Discovery-only project, including one without boards. The shell contributes nothing to `included`: no manager identities, board memberships, user directory, backgrounds or custom fields. When board or full access independently exists, its normal project response wins. Removal of the last read path makes the detail route return 404.

`discoveryProjectIds` and `discoveryMember` are separate from board IDs and `allowed`. Never union Discovery members into project or board broadcast audiences. The project scoper has a separate active Discovery audience for identity changes. On permission changes the affected account receives `discoveryUpdate` with `{}` in `user:<id>`, not a board payload. Refetch the list, access flags and links. Losing membership stops contribution even when full read survives. WebSocket delivery does not authorize requests.

## Commands

`POST /api/discoveries` takes `{projectId, title, description?, objective?, scope?}`. Only a manager creates; the creator joins the new draft. Use `GET /api/discoveries/:id` for the current `item.revision`, member list and visible links. Send `POST /api/discoveries/:id/commands` with `{action, data, expectedRevision}`. Success returns `{id, revision, result}`. On revision conflict (409), refetch and reconcile before retrying. Do not retry an obsolete edit against a newer revision automatically.

| Action | Data and result | Permission |
| --- | --- | --- |
| `settings` | Partial `title`, `description`, `objective`, `scope`, `status`; returns changed fields. Title is trimmed, nonempty and at most 256 characters; other text at most 65,536. | Manager, even if not a member; not Archived. |
| `addMember` | `{userId}` → membership record. Existing active account only. | Manager self-join; inviting someone else additionally requires `admin` or `projectOwner`. |
| `setMemberRoleDescription` | `{userId, roleDescription}` using the public user ID. Required string, at most 1,000 Unicode code points after trimming. Blank clears; `members` omits `roleDescription` when blank. | Current participant for self, or any manager of this project for any existing participant. Draft, Active and Completed only. |
| `removeMember` | `{userId}` → `{userId}`. | Manager removal or member leaving personally. |
| `linkCard`, `unlinkCard` | `{cardId}` → link record or `{cardId}` respectively. | Draft or Active only. Explicit member with current read access to that card in the same project. |

Draft permits preparation, not publication. Activate to interview. Only Active can become Completed. Completion records `outstandingQuestionIds` for open, answered and clarification questions, without resolving them. Findings and snapshots can continue. Reopen Completed to Active to resume interviews. Archive from Draft, Active or Completed for read-only reference. Shared content changes require membership regardless of manager status. Actor, invitation and linked-card checks participate in the command transaction; no board membership, ticket number or card event is created.

## References and retention

A link stores the card ID, not a copied card. `workspace.links(user, discoveryId, projectId)` returns only currently authorized `{id, name, ticketCode}` entries. Exclude deleted, trashed, moved-out and inaccessible cards before presenting relationships or counting them. Apply the same rule to history, snapshots and reverse lookup. Text entered manually into Discovery remains shared evidence; a change in card visibility cannot redact that text.

Leaving or removing a member does not erase their contributions. `DELETE /api/projects/:id` is refused while any board or Discovery remains, including archived investigations. Removing a user does not delete projects. Project deletion and Discovery creation must write the same project document in their respective transactions, so only one can commit. Refusal precedes dependent cleanup. Permanent removal requires a manager's explicit browser confirmation (`DELETE /api/discoveries/:id` with `{expectedRevision, confirm: true}`); retained workspace history ends with deletion, not with archival. Linked cards are not workspace dependents.
