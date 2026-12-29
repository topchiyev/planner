# Discoveries in Planner

A Discovery is a project investigation, not a ticket. It needs no board or card.
Each board and Discovery you can read has a named tab in its project. A small
compass distinguishes a Discovery from a board, even with identical names.

## Find your work

Open a project from Home, Favorites or `/projects/<id>`. Planner checks access
and opens the first tab you can read in project order. If the check fails,
retry it. A direct board, card, Discovery or question link takes priority;
Back and Forward return to the addressed item, not the current first tab.
If you lose access, return to Home rather than entering another investigation
by mistake.

Use the project tabs to switch items. Managers can enable edit mode in the
header to reorder the tabs for everyone. Moving a tab does not edit a
Discovery or change its address. If an order change conflicts, check the
refreshed order before moving again.

Inside a Discovery, open **More options → Switch Discovery** to search by
project or investigation title across projects. Select a result to open it
directly. Old `/discoveries` bookmarks now open the project list. Individual
Discovery links still open the investigation. Check progress in the workspace
and unread counts on project tabs.

On a narrow screen, **Questions** opens the same searchable outline as the
desktop rail. The three tabs below the project strip are tasks, not roles:

| Previous view | Where to go |
| --- | --- |
| Interview | **Answer** — share one response at a time and expand the discussion |
| Questions & review | **Review** — inspect evidence, decide, write and publish questions |
| Findings & sources | **Findings** — read, edit and export the report; use **More options → Sources** for files |
| Overview | **More options** (⋯) — investigation brief, members, linked cards, history and settings |

Existing links still work. With no question specified, an Active member lands
in Answer at a private draft (the first in outline order if several are saved),
then the first unresolved question they haven't answered for its current wording.
If caught up, choose a question to revisit. Shared progress counts resolved
questions, not participants. Draft workspaces and Active nonmember readers
start in Review. Completed and Archived investigations open on Findings.

## Start an investigation

1. As a project manager, open the project and choose **+ → Create discovery**.
   The same **+** offers **Create board**. Neither action requires an existing
   board or edit mode.
2. Give the Discovery a title, describe the problem, and set an
   objective and scope. Save. The investigation starts in Draft and you join
   automatically. Copy the address to share a stable link; renaming does not
   change it. Sending the link alone does not grant access.
3. From **More options → Members**, choose **Invite**, search for a user, and select their name. Only a manager who
   also has the admin or project owner account role can invite other active
   accounts. Other managers can **Join** themselves. A manager can remove
   members. All members collaborate equally.
4. Optionally paste a same-project card URL or ID under **More options → Linked cards**.
   Alternatively, open a Project or Story card, expand **Link a Discovery**
   and select the investigation. **Unlink** removes the reference, not the
   card. Both endpoints require separate access.
5. Prepare questions under **Review**. Choose **Activate** in
   **More options → Settings** before publishing questions. **Complete** freezes interviews
   without resolving outstanding questions; members can still finish Findings
   and capture snapshots. **Reopen** resumes a completed interview. **Archive**
   makes shared work read-only. Treat archiving as final.

## Participate without board access

Open the invitation or select the project from Home. No board setup
or board invitation is needed. Open **Answer** to participate. A link
such as `/discoveries/<id>?tab=interview&questionId=<questionId>` returns to
the question after login. Drafts are personal; submitted answers, shared files
and pasted text are visible to other readers. **Findings** contains the report and links to shared notes and snapshots.

If you cannot read a linked board, the card is absent, not a request for you
to join the board. Linking never shares card attachments. Do not copy private
board details into a shared answer or file.

**Leave** stops participation. Submitted contributions stay attributed.
Project managers and all administrators retain shared read access without
membership, including in formerly private projects. They must be members to
contribute and cannot read someone else's private drafts. If you have no
remaining read access, the investigation
disappears; ask a manager about access rather than resubmitting edits.

## Conflicts and removal

Changes use a shared revision. If another reader changes the investigation,
check the current version before retrying. Copy unsaved brief text before
canceling a stale edit. Reconnecting requests fresh data. Pending answers and
Findings edits survive a short connection loss in the same tab, not a reload or
tab closure. Wait for **Private draft saved** before switching devices. Only a manager can
confirm **Delete Discovery** in **Settings** by typing the requested value. Deletion removes the investigation, history,
snapshots and associated file access, not linked cards. Even an archived
Discovery must be deleted before its project can be deleted.

See [question editing and review](discovery-tree.md), [answering and discussion](discovery-respond.md),
[Findings and snapshots](discovery-knowledge.md), [file retention](discovery-files.md)
and [agent-led interviews over MCP](mcp.md#discovery-investigations).
