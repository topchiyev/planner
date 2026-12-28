# Planner MCP setup and tools

Enable `MCP_ENABLED=true` on a test instance and restart Planner. See [server setup](../README.md#mcp) for HTTPS, OAuth callbacks, proxy configuration, and disconnecting clients.

## Local clients

A local HTTP client that supports MCP OAuth can connect directly to `http://127.0.0.1:1337/mcp` (use your configured `BASE_URL`). Use HTTPS when Planner is not on loopback. Let the client start OAuth and sign into Planner in a browser. All authenticated connections can use read and card-write tools, subject to the user's Planner permissions. Both `workspace:read` alone and `workspace:read cards:write` are accepted for compatibility. Neither creates a read-only connection: the account’s current Planner permissions govern every operation. Only permanent card deletion requires separate approval. Disconnect a client at `/mcp/oauth/connections` under `BASE_URL` to revoke its grant.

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

The project operator reports that Planner MCP works in **Pi, ChatGPT, and Claude**. This confirms working use in those environments; the exact client modes, plan requirements, and per-tool results were not reported. The operator accepted this result without requiring a separate cross-client test report.

The local verification suite uses the MCP SDK 1.32.2 on Node.js 24 and a disposable MongoDB replica set. It covers discovery, OAuth, workspace reads, card actions, file chunks, bulk commands, concurrent stdio launchers and token refresh. It does not establish hosted compatibility.

Use a provider-reachable HTTPS test instance with fixture data. Planner accepts HTTPS OAuth callback URIs through dynamic client registration; preserve the published Host and scheme through the reverse proxy. Use the provider's [ChatGPT connection guide](https://developers.openai.com/apps-sdk/deploy/connect-chatgpt/) or [Claude custom connector guide](https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp) to register the `BASE_URL/mcp` URL and complete Planner consent. The plan, product mode, and organization policy must allow custom connectors and, for write testing, write tools. A root-mounted Planner deployment also serves protected-resource metadata at `/.well-known/oauth-protected-resource` and accepts its exact site origin as an OAuth resource alias for compatibility with hosted clients. Grants and tokens remain scoped to `BASE_URL/mcp`.

For each client, record the surface, plan/policy prerequisites, and results: connect and approve access; verify read and write tool discovery; run `search` and `fetch`; create/edit/move one fixture card, then remove the board membership and confirm reads and writes fail. Check that permanent deletion requires Planner approval and cannot be replayed. Do not record credentials, approval URLs, or private card data in verification reports.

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
