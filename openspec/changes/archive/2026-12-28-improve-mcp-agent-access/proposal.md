# Proposal

## Why

An authorized agent can manage cards but can miss a request buried in a comment, lose the end of a long description, or receive a file URL it cannot use. Agents working together can race on token refresh, and routine changes to multiple cards require many separate calls.

## What Changes

- Use the existing Planner connection for all supported actions. Correct the specification's obsolete split-consent rules; keep current account permissions, revocation and explicit browser approval **only for permanent card deletion**.
- Let MCP-only clients upload and download file bytes in bounded chunks. No second login, token handling by the agent, or separate HTTP client is required. Retain the existing streaming endpoints.
- Page through all matching results and optionally include card descriptions and comments. Provide a way to read complete text when a result is truncated.
- Let local agents on the same host safely reuse one authorized stdio credential file. Keep per-account limits on each server process and tell callers when to retry.
- Add bounded bulk card operations with explicit targets, per-item results and safe retries. Preserve board ticket rules and exclude permanent deletion.

## Capabilities

### New Capabilities

None. These are extensions of the existing Planner MCP contract.

### Modified Capabilities

- `mcp-access`: Align authorization with Planner's current behavior and define attachment transfers, search and text continuation, shared local connections and bulk commands.

## Impact

- Affects the MCP server and stdio bridge, file storage adapters, temporary upload storage, account rate limiting, integration tests, and setup and tool documentation.
- Existing tool calls, grants, browser and REST flows remain usable. No project, board or list administration, permission expansion, or change to ticket issuance is proposed.
- The spec correction is not a runtime change: Planner already accepts authorized connections without a separate card-write grant. Operators must not interpret a legacy scope label as a read-only account.
