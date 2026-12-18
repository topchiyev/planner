# Planner MCP setup and tools

Enable `MCP_ENABLED=true` on a test instance and restart Planner. See [server setup](../README.md#mcp) for HTTPS, OAuth callbacks, proxy configuration, and disconnecting clients.

## Local clients

A local HTTP client that supports MCP OAuth can connect directly to `http://127.0.0.1:1337/mcp` (use your configured `BASE_URL`). Use HTTPS when Planner is not on loopback. Let the client start OAuth and sign into Planner in a browser. All authenticated connections can use read and card-write tools, subject to the user's Planner permissions. OAuth scope requests from existing clients remain compatible; `cards:write` is no longer required for tool access.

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

Use Node.js 24+ and a checkout built with `./build.sh`. The bridge only writes MCP messages to stdout. It stores scoped OAuth tokens in the private credential file, not browser cookies or a REST API key. Don't share, commit, or reuse the same file across simultaneously running launchers. If replacing a grant, disconnect the old connection in Planner as well as running `authorize` again; replacing the file alone does not revoke it.

## Connector compatibility

The project operator reports that Planner MCP works in **Pi, ChatGPT, and Claude**. This confirms working use in those environments; the exact client modes, plan requirements, and per-tool results were not reported. The operator accepted this result without requiring a separate cross-client test report.

The local verification suite uses the MCP SDK 1.32.2 on Node.js 24 and a disposable MongoDB replica set. It covers discovery, OAuth, reads, and card creation/move over HTTP and stdio, including stdio token refresh. It does not establish hosted compatibility.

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
| `search` | `query`: literal, case-insensitive name search across visible projects, boards, and cards, or an exact ticket code. Optional `boardId` restricts results to that board’s cards. Results use typed IDs and include Planner links. |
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

Member records include workspace membership IDs and display names, not private account profiles. Notifications link to their card only while it is visible to the caller. Generic record reads return attachment metadata, not file content. Use `download_attachment` explicitly for bytes. Private accounts, raw administrative settings, and credentials are not exposed. Missing or inaccessible record IDs return the same not-found error. Long text fields can be shortened (listed as `truncated`); read a record individually for a longer excerpt. Requests are limited per Planner account (`MCP_REQUESTS_PER_MINUTE`, default 120).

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

For create-like tools, generate a unique retry key of 16–128 letters, digits, hyphens, or underscores. Use the same key and arguments for retries under the same connection. For at least 24 hours, Planner will not repeat the operation; if the result was recorded and is still visible, it returns the same ID. If the result is unknown, check Planner before submitting a fresh key. For other writes, read current state before retrying an ambiguous failure. No bulk tools or project/board/list mutations are provided.

## File attachment transfer

| Tool | Inputs | Result |
|---|---|---|
| `upload_attachment` | `cardId`, `filename` (basename, up to 100 characters), `idempotencyKey` | Returns an HTTP `PUT` URL and headers. Send the raw file as the request body with `Content-Length`. A successful upload returns the attachment `id`; retrying with the same key and file returns the original ID. Requires board editor membership. |
| `download_attachment` | `id` (attachment ID, not card ID) | Returns an HTTP `GET` URL, filename, MIME type, and byte size. The HTTP response streams the raw file. Requires current read access to the board. |

Both directions support **1 GiB (1,073,741,824 bytes) per file**. Uploads also respect the instance upload and storage limits. Perform the HTTP request using the same OAuth bearer token as the MCP connection; never place it in a URL or model prompt. The transfer endpoints enforce permissions again and do not return file bytes inside MCP JSON. A hosted connector must support sending or receiving a binary HTTP stream separately; otherwise, use Planner's web UI. Link attachments are never fetched. Neither tool accepts a local path, remote URL, or storage key.

To find an attachment ID, call `list_records` with `{"type":"attachment","parent":{"type":"card","id":"<cardId>"}}`. Reverse proxies must allow the upload body size on `/mcp/attachments/` and disable request buffering. Configure `HTTP_REQUEST_TIMEOUT_MS` for slow uploads (up to `3600000`, or one hour). The MCP server accepts one concurrent upload per account and up to four per process. For normal web uploads of up to 1 GiB, set `MAX_UPLOAD_FILE_SIZE=1073741824` and allow a slightly larger multipart request for headers and form fields.
