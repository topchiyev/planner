# Tasks

## 1. Remote transport and authentication

- [x] 1.1 Add the pinned MCP SDK and opt-in `/mcp` Streamable HTTP endpoint. Document the enable flag and supported protocol versions; test SDK initialization, invalid protocol requests, and that disabled MCP does not expose a route or change existing login and REST behavior.
- [x] 1.2 Implement OAuth discovery and Planner-backed authorization code with PKCE and consent. Document connector registration and HTTPS/reverse-proxy prerequisites; test discovery, signup-free sign-in, 2FA, decline, valid callbacks, and rejection of invalid callbacks.
- [x] 1.3 Add separate workspace-read and card-write grants with explicit write consent and revocation. Test read-only discovery and denial of direct write calls, and reject missing, expired, wrong-audience, wrong-scope, and revoked credentials and deactivated accounts. Document scope selection, disconnect, and rollback.

## 2. Workspace list and get tools

- [x] 2.1 Inventory and document list/get coverage for projects, boards, lists, cards, members, labels, checklists, tasks, comments, custom fields, attachment metadata, activity, and the user's own notifications. Extract shared read authorization and test REST/MCP visibility parity for private projects and restricted users.
- [x] 2.2 Implement the bounded list/get inventory and `search` and `fetch` with stable IDs, Planner links where available, and allowlisted fields. Document schemas and test representative top-level and nested reads, invalid IDs, pagination, exclusion of admin/credential data and attachment bodies, and unchanged notification read state.
- [x] 2.3 Enforce current access at invocation and add rate limits and redacted diagnostics. Test revoked memberships on existing connections and continuation pages, non-disclosure by known ID, and no credentials in results or logs.

## 3. Card actions and confirmation

- [x] 3.1 Expose create, edit, duplicate, move, reorder, archive, trash, and restore through shared Planner card commands. Document action and retry semantics; test editor versus viewer, destination permissions, card ordering and restore, and unchanged activity, realtime, and webhook side effects.
- [x] 3.2 Add tools to manage card labels, assignees, comments, checklists/tasks, and custom-field values. Document their limits and test successful editor operations, validation, and denial on cards or resources the caller cannot edit.
- [x] 3.3 Add permanent deletion of a card in Trash behind explicit first-party Planner approval. Document the approval flow; test cancellation, expiry, replay, wrong target, permission or state changes, and successful approved deletion. Verify project, board, and list mutations are not exposed.

## 4. Local setup

- [x] 4.1 Add the local stdio launcher with scoped authorization and clean stdout. Document local stdio and Streamable HTTP configs; verify both initialize, discover tools, read workspace data, and create and move a card with write consent, without using either hosted provider.

## 5. Hosted-client acceptance

Closed by project operator approval: the operator confirmed working use in Pi, ChatGPT, and Claude and waived further verification for 5.1–5.3. The checkboxes record acceptance, not independent verification of every workflow listed below.

- [x] 5.1 Verify ChatGPT custom connector authorization, discovery, search/fetch, and create/edit/move on a declared write-capable surface against a reachable HTTPS test instance. Land a setup guide with the tested surface, plan or organization prerequisites, and evidence.
- [x] 5.2 Verify the same read and card-write workflows with Claude custom connectors. Land a reproducible setup guide with the tested surface, prerequisites, and evidence.
- [x] 5.3 Run the combined acceptance matrix across ChatGPT, Claude, and local clients against the same fixture accounts and records. Verify denied reads and writes after access removal, permanent deletion with and without approval, native build and startup, REST/browser regression checks, and normal Planner behavior with MCP disabled.
