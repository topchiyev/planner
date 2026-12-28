# Verification — improve-mcp-agent-access

Integrated working tree on main at `60a8db0` (not committed or deployed). Linux, Node 24.22.3, MCP SDK 1.32.2, disposable loopback MongoDB 8.0.40 replica set. The test harness created and dropped a separate database per run. No live Planner writes.

## Checks

- From `server/` with `MONGODB_TEST_URI` pointing to the disposable replica set: `npm test` — **189 passing, 0 failing** (43 s), including the existing REST, board ticketing and persistence suites. `npm run lint` — passed.
- From the root: `git diff --check` and `openspec validate improve-mcp-agent-access --strict` — passed.

## Observable outcomes

- `server/test/integration/controllers/mcp-oauth.test.js`: both legacy grants discovered the same tools, allowed editor changes and denied viewer edits. Local authorization without a write flag worked. Record removals and Trash were immediate when permitted. Permanent deletion remained pending until matching approval; cancellation, expiry, restoration, lost permissions and replay prevented deletion.
- The combined SDK test used two real stdio processes on one file and an independent HTTP viewer. The second process replayed a bulk create without duplication, continued text and file transfer, and requested no extra consent. The viewer found the description, read identical file bytes and could not edit. A separate two-grant budget test verified 429 before any writes, remaining single-call capacity and recovery after window reset.
- `mcp-search.cases.js`: paging, literal full-content hits, typed comment fetch, Unicode reconstruction, stale or mismatched continuations, access loss and notification state passed. In one focused SDK run with 17 visible fixtures and one hidden fixture, first/second page times were 355/86 ms for names, 163/48 ms for repeated codes, 260/83 ms for content. These are fixture observations, not production benchmarks.
- `mcp-stdio.cases.js`: simultaneous expiration produced one refresh, one card and two usable clients. Lock-holder termination, private file checks, replacement, lost credentials, disconnect and rate-limit guidance passed. A separate lock timeout check took approximately 15 seconds.
- `mcp-files.cases.js` and `mcp-attachment-storage.test.js`: local binary round trip, streamed compatibility, chunk/finish retries, slot and storage limits, revocation during transfer, private staging and cleanup, log checks, range reads and boundary cases passed. S3 used a controlled SDK client. The 1 GiB boundary used reservations and a sparse fixture, not a full 1 GiB network upload.
- `mcp-bulk.cases.js`: invalid admission produced no writes, 20-item and mixed batches gave ordered outcomes, placement races did not transfer or reposition unrelated cards, and retry/visibility/revocation cases passed. The mixed example preserved counters on rejected creation.

## Review and remaining acceptance

Four Developers used GPT-6.3 Astra at medium effort; an independent GPT-6.3 Astra Reviewer at high effort inspected the integration and rechecked fixes. An initial full run returned an uncertain outcome on a placement conflict. Propagating the driver's labeled transient error restored the transaction retry. Other fixes recomputed neighbor positions inside the transaction, bound upload IDs to the command ledger before publication, and surfaced split-batch guidance over stdio. The Reviewer cleared all four findings before the final test result.

Not exercised: macOS, live S3, or hosted Pi/ChatGPT/Claude clients against this revision. Operator acceptance and deployment are separate; upgrade local launchers together before sharing a credential file. No specification sync or archive performed.
