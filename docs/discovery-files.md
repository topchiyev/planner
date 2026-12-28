# Discovery files

## Working with files

Open **More → Sources** to download reference files by name. Members in Draft or Active can choose **Share a reference file**. Choosing the file starts the upload immediately; wait for it to finish before leaving. To replace a reference, upload and verify the new file first, then choose **Detach** beside the old file and confirm. Use distinct filenames to tell the two apart. Completed, Archived and nonmember views allow reading, not uploading or detaching.

For an earlier file, open **More → History**, expand the original **Source** revision and select its filename. A removal entry does not contain the bytes. Alternatively, open **More → Snapshots → Read snapshot** and use **Sources** there. Answer attachments appear with the relevant answer in the discussion, not in the reference list. Neither route restores an old file to live Sources.

## Visibility and retention

A reference upload is shared immediately with everyone who can read the investigation. Linking a card never imports its attachments. Uploading for a question instead creates a private stage: only the current member who uploaded it, in the same channel and (for MCP) with the same grant, can retrieve it. Browser stages work across signed-in devices. Staging does not advance the shared revision. A stage expires 24 hours after reservation, even when a draft mentions it. Re-upload expired files before submitting.

Submission publishes the selected files with the answer in one transaction. Each answer accepts up to 20 distinct IDs. Revisions may keep already published files from the same person's answer to that question. A replacement upload always gets a new immutable ID. Removing a reference or revising an answer does **not** erase earlier evidence: prior versions and snapshots still resolve the original bytes. Readers need current access on every download, including previews and each MCP part. Losing membership blocks access to private stages even if independent project permissions still allow reading shared evidence.

Confirmed workspace deletion releases stages and all retained versions, not just files in the current view. Storage shared with another reference is not removed. There is no permanent download URL.

## Adapter contract

`server/discovery/files.js` exposes:

- `upload(user, discoveryId, file, questionId?, options)` consumes one trusted Sails `receiveFile` result (`fd`, `filename`) and removes the temporary file, including on failure. `uploadPath(user, discoveryId, {path, name}, questionId?, options)` reads a **trusted, complete, immutable local spool** and leaves cleanup to the MCP adapter. Never accept a path from tool or HTTP parameters. Both return `{id, name, size, mimeType, previewSize, questionId, userId, ...}`. Sizes are bytes. The cap is the smaller of Planner's configured file limit and 1 GiB; empty files are rejected. The original size is charged to Planner's attachment storage quota during reservation.
- `options` carries `channel` (`browser` by default, or `mcp`), authenticated `grantId` for MCP and `expectedRevision` for shared uploads. Without a question, upload calls `execute(..., 'addSource', {sourceId}, {...options, internal:true})`. Only trusted internal calls may use this command; never copy `internal`, channel or grant identity from request data. Apply normal membership and lifecycle checks. `detachSource` accepts `{sourceId}` for shared references only.
- `attach(ctx, fileIds, questionId)` must run inside the answer transaction with the final complete list, **including an empty list** when clearing attachments. `ctx.put('source', ...)` must support first insertion with a reserved decimal-string ID. `questionId: null` denotes a shared reference; otherwise it is an answer file. Source IDs must never be reassigned or their bytes overwritten.
- `download(user, discoveryId, fileId, options)` returns `{stream, filename, mimeType, size}`. `preview: true` requests a generated PNG, never an inline original. Zero `previewSize` means unavailable. Optional `range: {start, end}` uses inclusive byte offsets; `size` remains the total object size. Validate the session or current grant at the transport on **every** part, bind the transfer to its grant and immutable ID, and close unused streams. Use `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` and safely encoded attachment disposition for originals. Only generated previews should be inline. Do not expose file-manager paths or provider URLs.

## Cleanup recovery

A failed directory deletion (including S3 HTTP 200 with per-key errors) leaves the `uploaded_file` row and quota charge intact. **Only BSON null** in `references_total` marks a released file; zero, missing fields and positive counts are not retry candidates. Never clear a count, remove a row manually, or delete objects by a partial ID prefix.

1. Check logs for `Uploaded file cleanup failed` or `Discovery file cleanup failed`. Check bucket connectivity, list/delete permissions and retention policies. Correct the cause before retrying. A failed object is deferred to the next eligible batch. Other terminal rows and expired stages continue processing before the sweep reports the error.
2. Allow the scheduled Discovery sweep to retry after the ten-minute grace period, or run `await files.sweep()` in a trusted, initialized Planner process. This also processes other eligible rows and expired stages. Each retry lists the exact directory again; already removed objects need no intervention.
3. Confirm the terminal row disappears and storage usage falls only once. For non-Discovery uploads outside the sweep, reload the individual record with `await UploadedFile.findOne(id)` and pass it to `sails.helpers.utils.removeUnreferencedUploadedFiles(record)` only if terminal. This dispatches asynchronously; check the row again before shutting down.

## Lifecycle and backups

Call `startCleanup()` once after Sails storage and Mongo initialization. It runs `sweep()` immediately and every minute until Sails lowers. Index `discovery_stage` by `discoveryId` and separately by `expiresAt` (**not TTL**: deleting rows directly leaks storage). Pending reservations use `targetId` rather than `discoveryId` until the manager finishes writing; a failed publication discards the reservation. Interrupted writes expire through the same sweep. Removal retries include terminal, unreferenced Discovery uploads older than ten minutes.

Inside the deletion transaction call `const released = await files.cleanup(discoveryId)` **before** removing versions or stages. Only after commit call `sails.helpers.utils.removeUnreferencedUploadedFiles(released)`. Each immutable file has one `uploaded_file` reference from reservation through the lifetime of the retained version stream. Snapshots point into that stream and do not increment counts. Discovery storage uses `private/attachments/discovery-<zero-padded ID>/original` and optional `preview.png` through Planner's local or S3 manager. Keep the bucket private.

For backup or restoration, stop writes and cleanup, drain transfers, and preserve Mongo (including the sequence, stages, source versions, snapshots, uploaded-file records and storage totals) and the corresponding private uploads together. In a trusted maintenance process with Planner loaded, `await files.audit(discoveryId)` checks retained and staged IDs against references and original byte sizes, returning `{checked, issues}`. This is not a checksum or preview verification. Investigate missing references or objects against the matching backup before re-enabling writes. Do not run current-view-only garbage collectors or revert to a writer that ignores Discovery history.
