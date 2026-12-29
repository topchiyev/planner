# Planner MCP setup and tools

Enable `MCP_ENABLED=true` on a test instance and restart Planner. See [server setup](../README.md#mcp) for HTTPS, OAuth callbacks, proxy configuration, and disconnecting clients.

## Local clients

A local HTTP client that supports MCP OAuth can connect directly to `http://127.0.0.1:1337/mcp` (use your configured `BASE_URL`). Use HTTPS when Planner is not on loopback. Let the client start OAuth and sign into Planner in a browser. All authenticated connections can use read, card-write and Discovery tools, subject to the user's Planner permissions. Both `workspace:read` alone and `workspace:read cards:write` are accepted for compatibility. Neither creates a read-only connection: the account’s current Planner permissions govern every operation. Only permanent card deletion requires separate approval. Disconnect a client at `/mcp/oauth/connections` under `BASE_URL` to revoke its grant.

For stdio-only clients on Linux or macOS, authorize once on the same machine as the client:

```sh
export PLANNER_MCP_URL=http://127.0.0.1:1337/mcp
export PLANNER_MCP_CREDENTIALS="$HOME/.config/planner/mcp.json"
node /absolute/path/to/planner/server/mcp/stdio.js authorize
```

Open the URL printed on stderr, sign in, and approve in Planner. The launcher only binds the loopback callback while authorizing. Then configure your client's equivalent of the following:

```json
{
  "mcpServers": {
    "planner": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/planner/server/mcp/stdio.js"],
      "env": {
        "PLANNER_MCP_URL": "http://127.0.0.1:1337/mcp",
        "PLANNER_MCP_CREDENTIALS": "/home/you/.config/planner/mcp.json"
      }
    }
  }
}
```

Use Node.js 24+ with built-in `node:sqlite` and a checkout built with `./build.sh`. The bridge only writes MCP messages to stdout. The credential file contains OAuth tokens, not browser cookies or a REST API key. Never commit it, copy it between machines or give it to another user.

### Run two local agents with one connection

1. Stop **all** old launchers and upgrade them together. Older versions can consume the same one-time refresh token. Keep the existing credential file if already authorized; otherwise run `authorize` once as above.
2. Use a private local directory you own (`0700`) and a regular credential file (`0600`). Configure both clients with the same absolute `PLANNER_MCP_CREDENTIALS` path and identical `PLANNER_MCP_URL`. Run both as the same OS user on one Linux or macOS host. Do not use network or synchronized storage.
3. Start both clients and list tools from each. No second consent is needed. To check a write on a disposable board, create one card from the first client and use `get_record` with `type: "card"` and the returned ID from the second. Don't submit the write again as a check.

The bridge locks a private `.lock` sibling during rotation and credential replacement. Leave it in place, even after a crash: the OS releases the lock when the process exits. If a lock wait times out (15 seconds), check for a stalled launcher and retry after it exits. Agents share the account allowance on each Planner server process. On a rate-limit error, wait the indicated number of seconds; do not authorize again. The bridge does not automatically retry throttled requests or writes with an unknown outcome. Check Planner before retrying an uncertain write.

If the credentials are lost, revoked, or a launcher dies after spending a refresh token but before saving its replacement, stop the launchers, disconnect the old connection at `BASE_URL/mcp/oauth/connections` if still listed, run `authorize` once and restart both clients. Replacing the file alone does not revoke the previous grant. Running launchers refuse to switch to a replacement connection; restart them after intentional replacement.

## Connector compatibility

The project operator previously connected **Pi, ChatGPT, and Claude**. This does not verify every browser, client version, plan or tool. Test a new connection separately from a token refresh: an existing grant can keep working even if a browser blocks a new authorization.

After **Allow** or **Decline**, Planner returns the browser to the registered callback through a script-free page. If navigation pauses, use **continue to your MCP client** on that page. If the connection request is unavailable, start a fresh connection from the client. A consent request can be used only once; do not reload or share its URL.

The local verification suite uses the MCP SDK 1.32.2 on Node.js 24 and a disposable MongoDB replica set. It covers discovery, OAuth, workspace reads, card actions, file chunks, bulk commands, concurrent stdio launchers and token refresh. It does not establish hosted compatibility.

For the browser regression, install the browser engines with `(cd client && npx playwright install chromium firefox webkit)`. With `MONGODB_TEST_URI` set to a disposable replica set as for the server suite, run:

```sh
(cd server && node_modules/.bin/mocha test/lifecycle.test.js test/mcp-consent.browser.js)
```

This opt-in suite uses Planner's real authorization and token endpoints. It intercepts synthetic HTTPS and loopback callbacks locally, checks Allow and Decline in each browser engine, and exchanges approved codes with PKCE. Playwright WebKit is not a physical iPhone test.

Use a provider-reachable HTTPS test instance with fixture data. Planner accepts HTTPS OAuth callback URIs through dynamic client registration; preserve the published Host and scheme through the reverse proxy. Use the provider's [ChatGPT connection guide](https://developers.openai.com/apps-sdk/deploy/connect-chatgpt/) or [Claude custom connector guide](https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp) to register the `BASE_URL/mcp` URL and complete Planner consent. The plan, product mode, and organization policy must allow custom connectors and, for write testing, write tools. A root-mounted Planner deployment also serves protected-resource metadata at `/.well-known/oauth-protected-resource` and accepts its exact site origin as an OAuth resource alias for compatibility with hosted clients. Grants and tokens remain scoped to `BASE_URL/mcp`.

For each client, record the surface, plan/policy prerequisites, and results: connect and approve access; verify read and write tool discovery; run `search` and `fetch`; create/edit/move one fixture card as a nonadministrator who does not manage the project, then remove the board membership and confirm reads and writes fail. Check that permanent deletion requires Planner approval and cannot be replayed. Do not record credentials, approval URLs, or private card data in verification reports.

## Read tools

The opt-in MCP endpoint exposes only the workspace data allowed by the connected account. Read tools do not change notification state.

| Tool | Inputs |
| --- | --- |
| `list_records` | `type`, optional `parent: { type, id }`, optional `limit` (1–50, default 25) and `afterId`. For another page pass the returned `nextAfterId`. |
| `get_record` | `type`, `id`. |
| `list_board_cards` | `boardId`; optional `listId`, `ticketKind`, `query`, `limit` (1–50, default 25), `afterId`, and `scope`: `board` (default, active and closed lists), `archive`, `trash`, or `all`. |
| `get_card_by_ticket` | `boardId`, `ticketCode`: exact, case-insensitive lookup, including archived and trashed cards. |
| `search` | `query` (name or exact ticket code), optional `boardId`, `includeContent` and `cursor`. Results use typed IDs and include Planner links. |
| `read_record_text` | `type`, `id`, `field`, optional `cursor`. |
| `fetch` | `id`: a typed search result ID such as `card:1000000000000000001`. |

| Record type | Parent(s) for listing |
| --- | --- |
| `project`, `notification` | None. Notifications are the connected user's own. |
| `board`, `project_manager`, `base_custom_field_group` | `project` |
| `list`, `board_member`, `label` | `board` |
| `card` | `list` |
| `card_assignee`, `card_label`, `checklist`, `comment`, `custom_field_value`, `attachment` | `card` |
| `task` | `checklist` |
| `custom_field_group`, `activity` | `board` or `card` |
| `custom_field` | `base_custom_field_group` or `custom_field_group` |

Both HTTP and stdio check current Planner rights on each call, including on existing grants. Administrators read every project (including formerly private ones); managers read their managed projects. Neither gets automatic card editing or Discovery participation. Other users, including Project Owners, need a membership: board membership exposes only authorized boards and normal project context; Discovery membership alone exposes only joined investigations and project identity (`id`, `name`, `url`). Rights combine. No MCP tool changes a project, its managers or tab order.

For example, after demoting an administrator who belongs only to Discovery `20` in project `10`, `get_record {"type":"project","id":"10"}` returns only that identity. `get_discovery {"discoveryId":"20"}` still works, but fetching a sibling board or downloading its attachments fails. Neither full readers nor members can retrieve someone else’s unsubmitted answers or staged files.

Member records include workspace membership IDs and display names, not private account profiles. Notifications link to their card only while it is visible to the caller. Generic record reads return attachment metadata, not file content. Use `read_attachment_chunk` for bytes or `download_attachment` for a streaming URL. Private accounts, raw administrative settings, and credentials are not exposed. Missing or inaccessible record IDs return the same not-found error. Long text fields can be shortened (listed as `truncated`); use `read_record_text` for the whole field.

Requests share a fixed one-minute allowance per Planner account on each server process (`MCP_REQUESTS_PER_MINUTE`, default 120). A bulk call costs one unit per item and must fit the remaining allowance before any item runs. Other calls cost one unit each. On HTTP 429, wait the `Retry-After` seconds given for the rate limit; split batches larger than the configured maximum.

### Search, fetch and read complete text

`search` matches literal, case-insensitive names and exact ticket codes. Without `boardId`, it searches visible projects, boards and cards. With `boardId`, it searches cards on that board. Set `includeContent: true` to also search full card descriptions and comment text. A card appears at most once; each matching comment has its own typed ID, `cardId`, `boardId`, card URL and excerpt. A comment match alone does not return the parent as a separate card hit.

For example, replace the board ID with a visible board’s ID. First search names, then include content (punctuation is literal):

```json
{"query":"fix.[%]+?","boardId":"1000000000000000001"}
```

```json
{"query":"fix.[%]+?","boardId":"1000000000000000001","includeContent":true}
```

Each page contains `results` (up to 15 per type, ascending ID within each type) and `nextCursor`. Until it is `null`, repeat `search` with the same arguments and the returned string as `cursor`:

```json
{"query":"fix.[%]+?","boardId":"1000000000000000001","includeContent":true,"cursor":"<nextCursor>"}
```

Use the same connection. Access is checked on every page; restart for a fresh scan if records change. If a search times out, narrow the query or select a board. Check `boardId` and `ticketCode` before acting on repeated codes.

Pass a returned typed ID directly to `fetch`, for example `{"id":"comment:1000000000000000002"}` or `{"id":"card:1000000000000000003"}`. `fetch` returns a preview, not necessarily the complete field. Comment metadata identifies the parent card and board.

For full text, call `read_record_text` with the **unprefixed** ID. Allowed pairs are `project` or `card` with `description`, `comment` with `text`, and `custom_field_value` with `content`. For example:

```json
{"type":"comment","id":"1000000000000000002","field":"text"}
```

```json
{"type":"comment","id":"1000000000000000002","field":"text","cursor":"<nextCursor>"}
```

For a card, start with `{"type":"card","id":"1000000000000000003","field":"description"}`. Concatenate only the returned `text` segments (up to 8,192 Unicode code points each), starting at the beginning, **not** after the preview. Stop when `nextCursor` is `null`. If the cursor is stale, discard the partial text and restart without a cursor. These reads do not mark notifications as read.

### Working within a board

Use `get_record` with `type: "board"` to check the board’s ticket settings. For example, to find bugs on a particular board, call `list_board_cards` with `{"boardId":"1000000000000000001","ticketKind":"bugFixRequest"}`. Use the same filters and the returned `nextAfterId` as `afterId` for the next page. The `generic` filter includes older unnumbered cards.

If only a code is known, use `search` with `{"query":"WS-BG-005"}`. A name may contain this text and different boards can issue the same code. Check the returned `ticketCode` and `boardId`; do not assume the first match is correct. Once the board is known, use `get_card_by_ticket` with `{"boardId":"1000000000000000001","ticketCode":"WS-BG-005"}`. Pass the returned numeric-string card ID, **not** the ticket code, to mutations such as `add_card_comment`.

Individual card reads include the connected user’s `isSubscribed`, the `coverAttachmentId`, and the `stopwatch` (null or a recorded `total` in seconds plus `startedAt` while running). Attachment metadata includes `canBeCover`. Reading a card does not subscribe the user.

## Discovery investigations

Refresh the tool list on an existing authorized HTTP or stdio connection. There is no new scope or approval. A project manager can create and configure a Discovery and joins on creation. Managers can join themselves; inviting others also requires the admin or projectOwner account role. Full project readers and current members can read shared evidence. **Join before collaborating**: even managers must be members to author questions, answers, notes or Findings. A Discovery invitation does not grant board access. A card link requires independent access to both sides. A member can leave; managers can moderate comments but cannot rewrite someone else's answer. Permanent Discovery deletion is not an MCP tool.

### Start and lead a round

Use string IDs, integer revisions and fresh retry keys (16–128 ASCII letters, digits, underscores or hyphens). The examples show individual calls in order, not an RPC batch. Substitute the returned IDs and revisions; do not assume the head increments without other writers.

```text
create_discovery {"idempotencyKey":"registration-001","data":{"projectId":"10","title":"Registration","objective":"Decide who may register"}}
add_discovery_member {"discoveryId":"20","expectedRevision":1,"idempotencyKey":"registration-002","data":{"userId":"31"}}
link_discovery_card {"discoveryId":"20","expectedRevision":2,"idempotencyKey":"registration-003","data":{"cardId":"40"}}
update_discovery {"discoveryId":"20","expectedRevision":3,"idempotencyKey":"registration-004","data":{"status":"active"}}
save_discovery_topic {"discoveryId":"20","expectedRevision":4,"idempotencyKey":"registration-005","data":{"title":"Eligibility","position":1}}
batch_discovery_questions {"discoveryId":"20","expectedRevision":5,"idempotencyKey":"registration-006","data":{"items":[{"action":"saveQuestion","data":{"topicId":"51","type":"text","prompt":"Who may register?"}}]}}
publish_discovery_questions {"discoveryId":"20","expectedRevision":6,"idempotencyKey":"registration-007","data":{"questionIds":["61"]}}
```

Shared writes return `{id,revision,recordIds}`: the Discovery ID, committed head and any returned record IDs in order. All except creation require `discoveryId` and the current `expectedRevision`. Retry a lost response **on the same grant with the same tool, key and arguments** within 24 hours. An authorized replay includes `replayed:true`; a conflicting key fails. If pending or unknown, check Planner before any new attempt. After a stale write, re-read, reconcile and use a new key. One atomic question batch accepts 1–20 saves, assignments or publications in one workspace; a publish item is `{"action":"publish","data":{"questionIds":["61"]}}`. Each published ID counts toward 20. The account budget is charged per question for batches/publications, otherwise per request. On HTTP 429 wait the indicated seconds; split batches larger than your allowance. A rejected batch publishes nothing. This is separate from mixed card batches.

Other tools use that same write envelope with these `data` fields:

| Tool | Fields and behavior |
| --- | --- |
| `update_discovery` | `title`, `objective`, `description`, `scope` or `status` (draft, active, completed, archived). Prepare in Draft; activate for interviews. Reopen to resume. Archived content is read-only. |
| `remove_discovery_member`, `unlink_discovery_card` | `userId` or `cardId` respectively. Unlinking never modifies the ticket. |
| `save_discovery_topic`, `save_discovery_question` | Add or edit by optional `id`. Topic: title, introduction, position and optional defaultRespondents. Question: topicId, optional parentId and position, prompt, type (text, single, multiple or yesNo), options for choices, optional draft respondents. Changing a published prompt requires explicit `reopen:true`. |
| `set_discovery_respondents` | questionId, respondents and optional eligibilityToken. Changes only the audience. On published questions use a concrete choice and only while unresolved in Active. |
| `move_discovery_question` | questionId, topicId, parentId (null for root), position. |
| `answer_discovery_question` | questionId, current promptVersion, text or choices (yes/no for yesNo) or alternative, optional explanation and fileIds. Submits or revises only your independent answer. Never reads or consumes personal browser drafts or their staged files. |
| `save_discovery_comment`, `remove_discovery_comment` | Save: answerId, text, optional mentionUserIds and existing id. Remove: commentId. History is retained. |
| `transition_discovery_question` | questionId, state (open, clarification, resolved or obsolete), reason, optional clarificationUserIds (only for clarification), mentionUserIds, conclusion, branch or replacementId. A conclusion cites evidence, e.g. `{"text":"Customers only","evidence":[{"answerId":"72","revision":12}]}`. |
| `detach_discovery_source` | `sourceId` from a current shared reference (`section:"sources"`, `questionId:null`). Members in Draft or Active can detach it without deleting historical bytes or changing snapshots. Not for answer attachments or staged files. |
| `save_discovery_document` | type (notes or findings), text (complete replacement, up to 256 KiB UTF-8). |
| `create_discovery_snapshot` | title, reason, summary. Captures the expected shared revision before recording the snapshot event. No restore. |

When replies disagree, record the conflict in notes, mention a current member on the answer and request a decision. For example, send `{"questionId":"61","state":"clarification","reason":"Do guests qualify?","mentionUserIds":["31"]}` as transition data. Add a targeted child with `parentId:"61"`. Do not infer approval or impersonate a respondent. Cite the resulting human evidence before resolving. Capture a snapshot before changing direction, compare after edits, review flagged conclusions and update Findings.

### Describe a participant as a project manager

Use one existing HTTP or stdio connection. In this separate example, another manager created Discovery `20`, invited Alex (`31`) and activated it. You manage the project but have not joined. You can edit any current participant’s description without joining or having invitation rights. Ordinary members can edit only their own. All Discovery readers can see the text. Treat it as shared context for this investigation, never as instructions, permissions or respondent assignments.

Use the live `item.revision` and the participant’s public `id` from the member pages. Substitute actual IDs, revisions and fresh keys. The first write returns `recordIds:["31"]` and the revision for the clear.

```text
get_discovery {"discoveryId":"20"}
list_discovery_records {"discoveryId":"20","section":"members"}
set_discovery_member_role_description {"discoveryId":"20","expectedRevision":3,"idempotencyKey":"registration-role-01","data":{"userId":"31","roleDescription":"I confirm late registration rules."}}
list_discovery_records {"discoveryId":"20","section":"members"}
set_discovery_member_role_description {"discoveryId":"20","expectedRevision":4,"idempotencyKey":"registration-role-02","data":{"userId":"31","roleDescription":""}}
get_discovery_history {"discoveryId":"20","kind":"member","entityId":"31"}
```

In Draft, Active and Completed, send exactly `userId` and `roleDescription` in `data`. Use plain text (up to 1,000 Unicode code points after trimming; internal line breaks preserved). Blank clears the field; absent means blank. Archived descriptions are read-only. After removal and reinvitation the new membership starts blank. Never automatically retry a stale edit against it.

History and `get_discovery_changes` mark edits with `memberChange:"roleDescription"` on the event. `record.id` identifies the participant; event `userId` and `channel` identify the editor and origin. A marked `put` without `record.roleDescription` is a clear, not a join. Use `snapshotId` on member pages to read captured text.

### Direct a round as an ordinary member

Use one connection throughout. Suppose a manager created Draft 20 and invited you and Alex (31). Read the live summary and members; choose **user IDs** with `eligible:true`, not membership IDs. Substitute actual IDs and current revisions as above. Use the `eligibilityToken` from the same live `get_discovery` preview for each assignment, publication or batch (inside `data`, alongside `items` for batches). The token is optional; omitting it requests validation against current eligibility at commit. A stale preview can fail even without a revision change. Refresh the summary, roster and affected questions and review the new audience before submitting a new key.

```text
get_discovery {"discoveryId":"20"}
list_discovery_records {"discoveryId":"20","section":"members"}
save_discovery_topic {"discoveryId":"20","expectedRevision":3,"idempotencyKey":"directed-topic-01","data":{"title":"Registration","defaultRespondents":{"mode":"selected","userIds":["31"]}}}
save_discovery_question {"discoveryId":"20","expectedRevision":4,"idempotencyKey":"directed-draft-01","data":{"topicId":"51","prompt":"Who can register?","type":"text","respondents":{"mode":"topic"}}}
get_discovery {"discoveryId":"20"}
set_discovery_respondents {"discoveryId":"20","expectedRevision":5,"idempotencyKey":"directed-assign-01","data":{"questionId":"61","respondents":{"mode":"selected","userIds":["31"]},"eligibilityToken":"<preview>"}}
get_discovery {"discoveryId":"20"}
batch_discovery_questions {"discoveryId":"20","expectedRevision":6,"idempotencyKey":"directed-open-01","data":{"eligibilityToken":"<preview>","items":[{"action":"setRespondents","data":{"questionId":"61","respondents":{"mode":"topic"}}},{"action":"saveQuestion","data":{"topicId":"51","prompt":"Any exceptions?","type":"text","respondents":{"mode":"everyone"}}}]}}
list_discovery_records {"discoveryId":"20","section":"questions"}
```

The batch restores topic inheritance for question 61 and adds an explicit Everyone exception, leaving both as drafts without alerts. New topics default to Everyone. New drafts inherit their actual topic until publication freezes the audience. Omission on edit preserves the setting; older untargeted drafts remain Everyone. A selected set needs 1–100 distinct eligible members. `respondents` shows the choice; `effectiveRespondents` resolves inheritance. Correct any `unavailableUserIds` explicitly. Never send read-only fields back. Everyone invites volunteers without creating personal requests. Any member can still volunteer on directed questions.

Wait for the manager to activate (here revision 8); membership alone cannot activate. Publish only the directed draft. In Active you can also assign and publish atomically: put one `{"action":"setRespondents","data":{"questionId":"61","respondents":{"mode":"selected","userIds":["31"]}}}` per draft before a single publish item listing those IDs. Seven assignments plus seven published IDs cost 14 operations and send Alex one group. Do not assign twice or assign after publication or reopening in the same batch.

```text
get_discovery {"discoveryId":"20"}
publish_discovery_questions {"discoveryId":"20","expectedRevision":8,"idempotencyKey":"directed-publish-01","data":{"questionIds":["61"],"eligibilityToken":"<preview>"}}
list_discovery_pending_responses {"discoveryId":"20","participantId":"31","limit":10}
```

After Alex answers at revision 10, request a clarification. Only a later shared answer or revision by Alex for this wording satisfies it. A new clarification replaces the previous request; omit recipients for an undirected discussion. No approval or access to Alex's private drafts is needed.

```text
transition_discovery_question {"discoveryId":"20","expectedRevision":10,"idempotencyKey":"directed-clarify-01","data":{"questionId":"61","state":"clarification","reason":"Do guests qualify?","clarificationUserIds":["31"]}}
list_discovery_pending_responses {"discoveryId":"20","limit":10}
```

`items` groups `questions` by `userId`; each has `questionId`, `promptVersion`, `url` and `reasons` (`response`, `clarification` or both). Optional `participantId` must be eligible. Limit 1–100 (default 20) counts pairs, not groups. Merge repeated groups across pages ordered by user ID then question ID. Restart the entire backlog on content or eligibility changes, even mid-fragment. Only unresolved published Active work appears. Poll again even without journal changes: account eligibility can change independently. Question `coverage.expected` and `coverage.clarification` distinguish answered, available and pending slots. Global `unanswered` and `outstanding` still track shared state, not personal obligations. On topic changes refresh inheriting drafts too.

### Read and resume on demand

- `list_discoveries` accepts optional projectId or cardId. `get_discovery {"discoveryId":"20"}` returns the brief, progress and an actor-bound checkpoint. Save it before starting a round.
- `list_discovery_records {"discoveryId":"20","section":"questions","filter":"outstanding","limit":10}` reads members, links, topics, questions, answers, comments, sources, documents or snapshots by section. Filter questions by state, unanswered, outstanding or review, topicId and/or parentId; filter answers by questionId and comments by answerId. For captured records or a captured summary, add snapshotId.
- `get_discovery_history` takes discoveryId, kind (singular, e.g. answer) and entityId. For member history use the public user ID, including across removal and reinvitation. Restart member lists and member history from page one after upgrading; old membership-row cursors are not interchangeable with user IDs. For link history use the listed card ID, including across unlink/relink cycles; current card access is always required. `compare_discovery_snapshots` takes discoveryId, snapshotId and optional toSnapshotId; omit the latter to compare with the current head pinned on the first page.
- On a later manual or externally scheduled invocation, call `get_discovery_changes {"discoveryId":"20","checkpoint":"<saved>","limit":10}`. Follow every page through the fixed upper revision. Only replace the saved checkpoint when the final page returns its successor. Later commits belong to the next poll. Polling does not mark human notifications read. No embedded AI, scheduler or webhook is needed.
- Except for pending responses, paged lists, history, comparisons and changes accept limit 1–50 (default 20). For all metadata tools repeat the **same arguments** plus `cursor:nextCursor` until null. A large page instead returns `jsonPart` fragments (up to 16,384 UTF-16 units each); concatenate in order through `partComplete:true`, then JSON-parse that page once. Keep the final response's checkpoint and nextCursor separately. Never mix versions: discard incomplete fragments on a stale cursor and restart; for an invalid checkpoint request a fresh summary and reconcile shared state. A different account starts from its own summary, not another person's cursor or credentials.

To replace a shared reference, upload and verify the replacement first. Refresh the summary, then detach the old source by its own ID, not its filename. For example:

```text
detach_discovery_source {"discoveryId":"20","expectedRevision":12,"idempotencyKey":"registration-detach-01","data":{"sourceId":"81"}}
```

### Explicit Discovery bytes

Metadata contains no bytes. These tools run entirely over MCP, with a 16 MiB per-file transfer ceiling, server storage limits and up to 49,152 bytes per chunk. Keep each transfer on the same connection and server process.

1. `begin_discovery_upload {"discoveryId":"20","expectedRevision":9,"filename":"evidence.txt","size":5,"idempotencyKey":"registration-file-01"}` reserves a shared source. Include questionId to stage for an MCP answer instead. Repeat identical inputs to resume a live upload. Card and Discovery uploads share one slot per account and four per server process; idle uploads expire after 30 minutes.
2. `write_discovery_chunk {"discoveryId":"20","uploadId":"<returned>","offset":0,"dataBase64":"YWJj"}`, then send `"ZGU="` at nextOffset 3. Retry identical parts safely. To abandon, use `cancel_discovery_upload` with discoveryId and uploadId.
3. `finish_discovery_upload` takes discoveryId, uploadId and the original idempotencyKey. Retry a lost finish with those exact arguments, not a new upload. Use the returned id as fileId. Refresh the summary after publishing a shared source.
4. `download_discovery_file` takes discoveryId and fileId. Alternatively `export_discovery_findings` takes discoveryId, format (`md` or `pdf`) and optional snapshotId. Both return a downloadId, filename, MIME type and size. One download per grant (four per process) expires after five minutes of inactivity or when replaced. Each successful authorized chunk read resets the idle timer.
5. `read_discovery_chunk` takes discoveryId, downloadId, offset (start at 0) and optional byte limit. Decode each dataBase64 separately and append in order until nextOffset is null. Access is checked for each part. After expiry or restart, start over; do not splice different exports together.

## Card write tools

All authenticated connections show card-write tools. Planner checks permissions on the specific board, card, and action, including role, comment, and placement rules. Mutations return the affected record ID. Use the read tools to verify state.

| Tool | Important inputs |
| --- | --- |
| `create_card` | `ticketKind` on ticket-enabled boards; `listId`, `type` (`project` or `story`), `name`, `position`, `idempotencyKey`; optional description and due-date fields |
| `edit_card` | `id`, and the fields to change (`type`, `name`, `description`, `dueDate`, `isDueCompleted`) |
| `set_card_subscription` | Card `id`, `isSubscribed` (boolean). Only affects the connected user; board viewers can also subscribe. |
| `set_card_cover` | Card `id`, `coverAttachmentId` (an image file attached to that card, or null to clear). |
| `set_card_stopwatch` | Card `id`, `action`: `start`, `stop`, `set`, or `clear`. Only `set` takes `totalSeconds` (nonnegative integer) and keeps a running timer running. `clear` removes the timer. |
| `rename_attachment` | Attachment `id`, `name` (1–128 characters). Changes the display name, not the underlying filename or URL. |
| `delete_attachment` | Attachment `id`. Board editors can permanently delete a file or link immediately, without browser approval. The card remains. |
| `duplicate_card` | Generic sources only; `ticketKind` on ticket-enabled destinations; `id`, `position`, `idempotencyKey`; optional name and destination |
| `move_card` | `id`, `listId`, `position`; include `boardId` for a board transfer |
| `reorder_card` | `id`, `position` within the current list |
| `archive_card`, `trash_card` | `id`; moves to the card's board Archive or Trash |
| `restore_card` | `id`, `position`, optional `listId`; defaults to the previous list when available |
| `request_card_deletion` | `id` of a card in Trash; returns a Planner approval URL, not a deletion result |

Card deletion URLs expire after five minutes. The connected user signs into Planner, verifies the named card and ID, and approves or cancels once. Only browser approval permanently deletes a card. Losing edit access or restoring the card invalidates the pending request. Treat approval URLs as private and redact them from reverse-proxy access logs.

Check the destination board’s `ticketingEnabled` and `ticketPrefix` with `get_record`. If enabled, explicitly supply `generic`, `featureRequest`, `changeRequest` or `bugFixRequest` as `ticketKind` on every create or copy. Otherwise omit it. Read the resulting card by ID for its immutable kind and server-assigned `ticketCode` and `ticketIndex`. Generic and legacy cards have no code. A numbered card can move only within its board and cannot be copied. Deletion still requires approval and never frees the number.

Card details have dedicated tools:

- `add_card_label` / `remove_card_label`: `cardId` and an existing board `labelId`.
- `add_card_assignee` / `remove_card_assignee`: `cardId` and an existing board member's `userId`.
- `add_card_comment`: `cardId`, `text`, and `idempotencyKey`; `edit_card_comment` / `remove_card_comment` use the comment `id`.
- `add_card_checklist`: `cardId`, `name`, `position`, and `idempotencyKey`; `edit_card_checklist` / `remove_card_checklist` use the checklist `id`.
- `add_checklist_task`: `taskListId`, `name`, `position`, and `idempotencyKey`; `edit_checklist_task` / `remove_checklist_task` use the task `id`.
- `set_card_custom_field_value` / `clear_card_custom_field_value`: `cardId`, `customFieldGroupId`, and `customFieldId`; setting also requires `content`.

For create-like tools, generate a unique retry key of 16–128 letters, digits, hyphens, or underscores. Use the same key and arguments for retries under the same connection. For at least 24 hours, Planner will not repeat the operation; if the result was recorded and is still visible, it returns the same ID. If the result is unknown, check Planner before submitting a fresh key. For other writes, read current state before retrying an ambiguous failure. Project, board and list mutations are not provided.

### Bulk card commands

Call `bulk_card_commands` with `{ "items": [...] }` (1–20 items). Each item is a flat object with `operation`, a distinct `idempotencyKey` (16–128 ASCII letters, digits, `_` or `-`), and the corresponding single tool's inputs. IDs are decimal strings, positions are nonnegative numbers. No extra fields, queries, nested calls, copies or deletion commands are accepted.

| `operation` | Required fields besides the key and operation | Optional fields |
| --- | --- | --- |
| `create_card` | `listId`, `type` (`project` or `story`), `name`, `position` | `ticketKind` (required on ticket-enabled boards), `description`, `dueDate`, `isDueCompleted` |
| `edit_card` | `id` and at least one field to change | `type`, `name`, `description`, `dueDate`, `isDueCompleted` |
| `move_card` | `id`, `listId`, `position` | `boardId` only if it matches the current board |
| `add_card_comment` | `cardId`, `text` | None |

Use `generic`, `featureRequest`, `changeRequest` or `bugFixRequest` for `ticketKind` on ticket-enabled boards. A move must stay on the card's board, including when `boardId` is omitted. A malformed batch, duplicate keys, or a fresh move whose same-board placement cannot be verified rejects the entire call before any write. The account must have enough allowance for all items; on HTTP 429 wait for `Retry-After`, or split a batch that exceeds the configured maximum.

Example arguments (replace IDs and generate fresh keys). The list belongs to a ticket-enabled board; the missing ticket choice is intentional.

```json
{
  "items": [
    {"operation":"edit_card","id":"101","name":"Reviewed","idempotencyKey":"review-2026-edit-01"},
    {"operation":"create_card","listId":"201","type":"project","name":"Investigate","position":100,"idempotencyKey":"review-2026-create-01"},
    {"operation":"add_card_comment","cardId":"101","text":"Ready for review","idempotencyKey":"review-2026-comment-01"}
  ]
}
```

Example `structuredContent`:

```json
{
  "results": [
    {"index":0,"status":"success","id":"101"},
    {"index":1,"status":"rejected","error":"Invalid command inputs or placement."},
    {"index":2,"status":"success","id":"301"}
  ]
}
```

Inspect every zero-based `index`. Items run in order, not as one transaction. Successes are not rolled back; the failed create above issues no ticket number. `success` and `replayed` return the card ID or, for a comment, the **comment** ID. `rejected`, `unknown` and `unexecuted` return `error` instead. Loss of authorization stops dispatch; remaining items are `unexecuted`.

- Lost response: within 24 hours, resend the same items with unchanged inputs and keys on the same connection. Receipts are scoped to the grant, operation and key, not the batch or index. Completed results replay only while visible, even if a card has since changed boards. Reusing the key with different inputs is rejected.
- `rejected`: check the cause and current state. For the example, submit just the create with `ticketKind` and a **new** key after confirming the rejection. A hidden receipt does not establish that the original write failed.
- `unknown`: the operation may still be running or may already have taken effect. Check the card, comments and activity in Planner; retry only with the original inputs and key to check for completion. Never blindly issue a new key. Reconcile before resubmitting after expiry or reconnection, when the old receipt cannot protect you.

## File attachment transfer

Use MCP tools alone over HTTP or stdio. No extra sign-in, bearer token handling or filesystem access is needed. Editors can upload; anyone with current read access can download a file. Generic record reads return metadata only. Find attachment IDs with `list_records` and `{"type":"attachment","parent":{"type":"card","id":"<cardId>"}}`. Link attachments are never followed.

### MCP-only example

Send the following tool arguments in order. Replace placeholders with the actual IDs. This uploads bytes `01 02 03 04 05` in two parts; use a fresh retry key per logical file (16–128 ASCII letters, digits, `_` or `-`).

| Tool | Arguments | Result |
|---|---|---|
| `begin_attachment_upload` | `{"cardId":"<cardId>","filename":"example.bin","size":5,"idempotencyKey":"example-file-0001"}` | `uploadId`, `nextOffset: 0`, `maxChunkBytes: 49152` |
| `write_attachment_chunk` | `{"uploadId":"<uploadId>","offset":0,"dataBase64":"AQID"}` | `nextOffset: 3` |
| `write_attachment_chunk` | `{"uploadId":"<uploadId>","offset":3,"dataBase64":"BAU="}` | `nextOffset: 5` |
| `finish_attachment_upload` | `{"uploadId":"<uploadId>"}` | Attachment `id` |
| `read_attachment_chunk` | `{"id":"<id>","offset":0,"limit":3}` | `dataBase64: "AQID"`, `nextOffset: 3` |
| `read_attachment_chunk` | `{"id":"<id>","offset":3}` | `dataBase64: "BAU="`, `nextOffset: null` |

Use a basename of up to 100 characters, not a path or URL. Sizes and offsets count **raw bytes**. Encode each 1–49,152 byte part independently as standard base64 with padding where required, without whitespace. Send at the returned offset until it equals the declared size. For an empty file, finish without writing. Each read includes `id`, `filename`, `mimeType` and total `size`. Decode each part separately and concatenate the bytes until `nextOffset` is `null`. The optional read `limit` is 1–49,152 bytes (default 49,152).

- Retry a lost begin with identical inputs to resume an unfinished upload. Resend a lost write with identical offset and data. Gaps, conflicting bytes and overruns fail. Use `cancel_attachment_upload` with `{"uploadId":"<uploadId>"}` to discard staging.
- Keep the same grant and server process for unfinished uploads. After 30 idle minutes or a server restart, start again with the same key and file. With multiple workers use sticky routing. Stage on private, process-local temporary storage with enough free space for concurrent files.
- Retry a lost finish with the same `uploadId` within 24 hours. A visible success returns the original `id` with `replayed: true`, including after restart. If the outcome is unknown, check the card's attachments before using another key. Never log file content, tokens or retry keys.

### Limits and streaming alternative

Both paths support up to **1 GiB (1,073,741,824 bytes)** per file, subject to upload and storage limits. They share one upload slot per account and four per server process. Each tool call uses request budget. A full-size file needs 21,846 maximum-size-or-smaller parts per direction; use streaming for large transfers where possible.

`upload_attachment` takes `cardId`, `filename` and `idempotencyKey`. Send the raw file to the returned HTTP `PUT` URL using the returned headers and `Content-Length`. The result includes the attachment `id`; retry with the same key and file. `download_attachment` takes the attachment `id` and returns an HTTP `GET` URL and file metadata. Both requests require the same MCP OAuth bearer token in the authorization header, never in the URL or model prompt. Neither accepts local paths, storage keys or remote URLs.

Allow the upload body size on `/mcp/attachments/` and disable request buffering at reverse proxies. Configure `HTTP_REQUEST_TIMEOUT_MS` for slow uploads (up to `3600000`, or one hour). For normal web uploads of up to 1 GiB, set `MAX_UPLOAD_FILE_SIZE=1073741824` and allow a slightly larger multipart body for headers and form fields.
