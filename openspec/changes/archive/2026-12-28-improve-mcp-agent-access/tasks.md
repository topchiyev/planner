# Tasks

## 1. Single authorization and approval boundary

- [x] 1.1 Align consent and connection labels with effective account access. Test discovery and permitted edits with both legacy scope forms, viewer denial, invalid tokens, revocation and deactivation in the MCP OAuth integration suite.
- [x] 1.2 Add regression cases for authorized immediate removal of attachments, comments, checklists and tasks, recoverable Trash, and permanent card deletion only via matching, unexpired, single-use browser approval with current access.
- [x] 1.3 Reconcile README and docs/mcp.md with the consent screen. Verify the setup example needs no separate write flag and documents how to disconnect.

## 2. Search and complete text

- [x] 2.1 Add search cursors and preserve the legacy first page. Test more than 15 matches per type, end markers, stable ordering, repeated codes on different boards, mismatched cursors and access loss.
- [x] 2.2 Implement opt-in full description and comment matching and typed comment fetch. Test literal punctuation, mixed case, multiple comments on one card, hidden boards and matches beyond preview limits; record query timings on a representative fixture.
- [x] 2.3 Implement read_record_text with field restrictions and version-bound continuation. Test exact reconstruction across emoji boundaries, changed content, inaccessible fields and membership removal.
- [x] 2.4 Add search, fetch and text examples to docs/mcp.md and replay them against a fixture through the MCP SDK, confirming complete results without changing notification state.

## 3. Shared launchers and rate limits

- [x] 3.1 Coordinate credential rotation, reread and atomic replacement across stdio processes. Force simultaneous expiry in two real launchers; verify one refresh, both clients working, private-file checks, lock release after interruption, explicit recovery on lost credentials and denial after disconnect.
- [x] 3.2 Extend rate accounting with cost and retry timing. Verify default single-call behavior for existing consumers, combined account usage, isolation between accounts, window reset and actionable retry timing over HTTP and stdio.
- [x] 3.3 Update docs/mcp.md with same-host sharing, upgrade order and recovery. Replay the two-launcher setup without a second consent or duplicate mutation.

## 4. In-protocol attachments

- [x] 4.1 Extract shared validation, upload limits, storage accounting and publication logic. Keep existing streaming tests passing, including permission rechecks, idempotency and concurrent upload caps.
- [x] 4.2 Implement begin, chunk and cancel operations with private staging and cleanup. Test exact replay, simultaneous writes, gaps, conflicting bytes, invalid encodings, oversized input, wrong grant, viewer denial before reservation, mid-upload role loss, idle expiry, cancellation and restart cleanup.
- [x] 4.3 Implement finalization and completion receipts. Test missing bytes, changed access, storage exhaustion and lost responses; repeated successful completion must return the same visible attachment ID with one stored file.
- [x] 4.4 Implement bounded download via local and S3 range reads. Verify byte-for-byte reconstruction, final offsets, invalid ranges, revoked access, link refusal and unchanged ordinary downloads.
- [x] 4.5 Document the chunk sequence, streaming alternative, limits and recovery in docs/mcp.md. Replay a multi-chunk round trip using only MCP calls; test 1 GiB and over-limit boundaries with controlled fixtures and check that logs exclude payloads and secrets.

## 5. Bulk operations

- [x] 5.1 Register bulk_card_commands with explicit schemas and weighted admission. Test empty, 20-item and oversized batches, duplicate keys, unsupported actions, exhausted budget and mixed generic/ticket transfers (including implicit foreign lists); invalid batches must have zero side effects.
- [x] 5.2 Dispatch allowed items in order through existing commands with per-item permission checks. Test mixed outcomes including a missing ticket choice, same-board ticket move, concurrent board transfer under placement locks, restricted comments and revocation during execution; verify resulting records and ticket counters.
- [x] 5.3 Extend retry handling to all batch items. Test replay after another agent moves the card, concurrent key use, changed inputs, lost responses, uncertain outcomes and loss of visibility without duplicate cards, moves, comments or notifications.
- [x] 5.4 Add a mixed-result example and recovery instructions to docs/mcp.md. Replay the example and compare returned indexes, IDs and errors with individual command behavior.

## 6. Integrated verification

- [x] 6.1 Exercise the combined SDK HTTP and stdio workflows on a disposable instance with two launchers and an independent viewer. Verify equivalent discovery, text and file retrieval, batch outcome visibility, rate recovery and the unchanged permanent deletion gate.
- [x] 6.2 Run the affected server suites and strict OpenSpec validation. Record the revision, environment, commands, results, independent review findings and remaining acceptance checks without private data. Distinguish tested clients from unverified hosted surfaces.
