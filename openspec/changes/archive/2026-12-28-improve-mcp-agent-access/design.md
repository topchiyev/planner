# Design

## Context

`server/api/hooks/mcp/index.js` registers the same tools for every valid connection. The consent screen already covers reads and writes. The main spec still requires a read-only grant and separate write consent; the owner confirmed that this is not the intended policy. The 37 live tools include metadata and HTTP transfer preparation, not in-protocol file bytes. A read-only live check exercised browsing, card search, fetch and comments, not mutations.

`workspace-tools.js` discards search continuation after 15 records per type, and presentation cuts text to 512 or 16,384 UTF-16 units. The stdio bridge caches credentials per process while the OAuth provider consumes refresh tokens once. HTTP request batches are intentionally disabled.

## Goals / Non-Goals

**Goals:** Keep existing calls usable, bound work and response sizes, and make progress and recovery explicit for agents using HTTP or stdio.

**Non-goals:** No second login, new authority, unattended permanent card deletion, arbitrary local file access, server-side URL fetching, cross-host credential sharing, distributed rate limiter, or new administration tools. No promise that a third-party host permits every tool or accommodates every response size.

## Decisions

### One connection, current permissions

Keep OAuth discovery, PKCE, resource and scope validation, token rotation, account checks and revocation. Accept both legacy scope forms; do not make `cards:write` a dispatch gate. Explain actual access on consent and connection listings instead of implying a read-only connection. Reuse Planner's record visibility and single-action permissions, including viewer comment/subscription rules. Never return credentials. Preserve the existing single-card, five-minute, single-use Trash approval flow unchanged. Do not add a generic confirmation layer.

### Continue search and text reads explicitly

Extend `search` with optional `includeContent` (default false) and `cursor`. Keep the initial 15-per-type window, result envelope, exact ticket handling and links; add `nextCursor` (null at completion). Use stable type order and ascending ID within each type, retaining a separate last ID or exhausted marker per type. Avoid offset pagination. Bind opaque, integrity-checked cursors to grant, normalized query, board and mode; re-evaluate scope on every page. Never return a total based on inaccessible rows.

With content enabled, match the full card description as well as the name and code, producing one hit per card. Return each matching comment as a separate `comment:<id>` with card and board IDs, card URL and bounded excerpt near the match. Extend `fetch` for that ID using the same parent checks. Filter by visible cards before paging comments; use a scoped database join rather than loading all comments or matching only excerpts. Escape literal query input, bound database execution time and report timeouts rather than silent partial success. An external search index would introduce new synchronization and visibility risks.

Add `read_record_text(type,id,field,cursor?)` returning `text,nextCursor`. Start at zero, not after a possibly truncated preview. Allow only text fields already exposed by the record definition (description, text, content) and authorize before slicing. Bind progress to the grant, type, ID, field and full value digest. Emit up to 8,192 Unicode code points without splitting surrogate pairs. Reject mismatched or stale continuations; check visibility before returning stale errors. Keep existing previews and truncation markers.

### Transfer files through the tool channel

Keep existing URL-based streaming for high-throughput clients. Add tool calls usable without a separate HTTP client or a bridge-specific filesystem path:

- `begin_attachment_upload(cardId,filename,size,idempotencyKey)` returns a grant-bound upload ID, next offset and maximum chunk size. Require a current grant and editor access before reserving space, on resume and before accepting every part. A retry resumes an identical session. Enforce existing file, storage and concurrency limits across both paths.
- `write_attachment_chunk(uploadId,offset,dataBase64)` accepts at most 48 KiB decoded per call, returns the next byte offset and permits exact replay of a stored chunk. Require valid, nonempty base64; reject gaps, conflicting overlap and overruns. Serialize operations per upload.
- `finish_attachment_upload(uploadId)` verifies size, current grant, editor access and storage, then reuses the streaming path's digest, command key, file processing and creation logic. Retain the completed ID for the existing 24-hour retry window, rechecking visibility. Never publish on ambiguous retries. `cancel_attachment_upload` and 30 minutes of inactivity release staging space and slots.
- `read_attachment_chunk(id,offset,limit?)` returns bounded base64, file metadata, total size and next offset or null. Use explicit byte ranges in both local and S3 file managers without changing ordinary full reads. Recheck access and file type on every call. Reject invalid ranges; never dereference links.

Use a private server-managed spool with random identifiers, owner-only permissions, bounded storage reservations, idle sweeping and restart cleanup. Incomplete sessions stay on one process; on restart or wrong instance report restart-required, never expose other users' data. Persist completion receipts independently of temporary bytes. Do not log bytes, approval URLs or tokens. Whole-file JSON would exceed client and memory budgets; accepting local paths would not work for remote agents.

### Coordinate refresh and respect account limits

Use a crash-released exclusive OS lock on a stable private sibling of the credential file, not the file replaced by atomic rename. Coordinate the SDK refresh path across launches and within each process: lock, re-read with existing ownership, mode and endpoint checks, reuse a newer valid token or refresh once, atomically save, then unlock. Cover replacement authorization writes too. Reject a changed client/grant rather than silently switching accounts. Bound lock waits; never retry a write with unknown delivery. If a process dies after token consumption but before saving, report that reconnection is necessary. A lock solely around file writes cannot prevent double consumption.

Extend the fixed-window limiter with optional cost (default one) and time to reset. Charge each call, reserving the full item count for a bulk request once before dispatch. Preserve the per-user, per-process boundary and default 120/minute. Send HTTP 429 with Retry-After and surface equivalent retry information through stdio. A batch larger than the configured maximum must be split, not retried unchanged.

### Batch explicit commands, not arbitrary RPCs

Expose `bulk_card_commands({items})` for 1–20 tagged items: `create_card`, `edit_card`, `move_card` within the current board, and `add_card_comment`. Each item carries normal inputs plus a unique retry key. Validate the entire envelope, operation allowlist, schemas and keys first. Consult the retry ledger before placement checks: classify exact replays with current visibility checks, conflicts and uncertain outcomes without repeating them. For fresh moves preflight the card and list with current access before any writes; reject transfer requests including implicit foreign list IDs or unverifiable placement without revealing which resource is hidden. Recheck ledger reservations against concurrent retries. For each fresh move enforce the expected source board and same-board destination inside the placement transaction under the same locks as the mutation. A post-admission placement race fails that item, never transfers it. Never support nested calls, query-selected targets, copies or deletion. Refusing cross-board batches avoids partial transfers forbidden by `board-ticketing`.

Run in order using existing handlers and `write-command.js` rather than a second mutation path. Return one indexed result per item: success with ID, replay, rejection or unknown. Business-rule failures are independent; do not roll back earlier successes. Recheck the grant and action rights for each item; stop on revocation and mark remaining items unexecuted. Apply the existing grant + tool + key ledger to edits and moves as well as creates and comments, without double-wrapping commands. Fingerprint canonical inputs. Replay only visible recorded results; never repeat an uncertain write. Document reconciliation before retrying with a fresh key. Audit item outcomes without bodies.

## Risks / Trade-offs

- Large transfers take many calls → keep streaming for capable clients, publish limits, and test chunk overhead, cleanup and slow transfers. A 1 GiB limit is not a throughput guarantee.
- Records can change between pages → promise completeness for stable data only; always prioritize current visibility.
- A batch can partially succeed → preserve item order and retry keys; show a mixed-result example in the tool guide.
- Older launchers do not coordinate refresh → upgrade all launchers before sharing one local file. Do not use shared network filesystems.

## Migration Plan

Deploy additive server tools and retry metadata first; no re-consent or card migration. Upgrade launchers together before sharing credentials. Verify with disposable boards, both storage adapters and two real bridge processes. Roll back by stopping shared launchers, cancelling or sweeping partial uploads, reverting to independent files and the previous server, and retaining command receipts until expiry. Existing files, cards and grants remain valid subject to normal expiry and revocation.
