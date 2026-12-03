# Design

## Context

Planner is a Sails/Node application backed by MongoDB and started with `run.sh`. `server/api/hooks/current-user/index.js` resolves session tokens and account API keys; the workspace controllers apply resource-specific permissions before reading or mutating records. Card movement, archive, trash, restore, and permanent deletion are distinct flows in the existing UI. There is no MCP endpoint or OAuth authorization server yet.

## Goals / Non-Goals

**Goals:** Share one permission model across REST and MCP. Interoperate with hosted connectors and local tooling without requiring Atlas, Docker, or a separate public bridge. Keep MCP disabled by default.

**Non-Goals:** A generic REST proxy, project/board/list mutations, bulk operations, public unauthenticated access, credentials or admin configuration exposure, attachment transfer, autonomous background work, or dependence on a particular model provider.

## Decisions

1. **One protected endpoint and one tool registry.** Use a pinned official MCP SDK compatible with Node 24, exposing Streamable HTTP on a dedicated `/mcp` route when enabled. Use a stateless transport where supported; authenticate every request in either case. The local stdio launcher is a thin client of that endpoint, not a second Planner server: it forwards MCP requests under the user's connection and writes diagnostics only to stderr. This avoids separate ACL implementations and direct database access from clients. Do not start a legacy SSE server unless a declared target demonstrably needs one; the release matrix targets Streamable HTTP and stdio.
2. **Use a dedicated OAuth audience and separate scopes.** Deploy Planner-integrated OAuth authorization with resource and issuer discovery, authorization code plus PKCE, consent, and registration compatible with the supported hosted connectors. Reuse Planner's login and two-factor checks. Validate issuer, audience, scope, expiry, revocation, and account status before tool execution. Default to workspace-read consent; requesting card-write access requires explicit consent, not an upgrade of existing read grants. Use the same scoped authorization for stdio. Keep grants separate from REST sessions/API keys and never forward browser credentials or broad API keys to a client.
3. **Map workspace reads to existing authorization.** Maintain a typed tool inventory for every workspace entity in the spec. Where REST embeds children in a parent response, expose bounded list/get tools via the same parent visibility and field rules. Use stable typed IDs, Planner links where applicable, pagination, and allowlisted response fields. Keep `search` and `fetch` on the same permission-filtered data. Do not expose trusted devices, admin configuration, credentials, or attachment bodies; reads do not mark notifications as read.
4. **Share the card command paths.** Extract or reuse the authorized services behind REST and the UI instead of creating parallel MongoDB writes. Apply existing source and destination permissions, placement rules, workflow state transitions, and side effects such as activity and realtime updates. Keep the write registry limited to single-card actions and related labels, assignees, comments, checklists/tasks, and custom-field values. Make retries safe for commands that create records and audit who acted, on what record, and with what outcome without storing credentials or card content in logs.
5. **Confirm permanent deletion in Planner.** Keep trash recoverable and expose permanent deletion separately. When a client requests permanent deletion of a card in Trash, direct the user to a first-party Planner approval identifying the card and the irreversible action. Grant a short-lived, single-use approval bound to the card, action, account, and OAuth grant; recheck write permissions and card state before performing the delete. A tool argument or model assertion that the user approved is not approval. This avoids depending on provider-specific confirmation UI.
6. **Prove interoperability in actual clients.** Use the [MCP transport](https://modelcontextprotocol.io/specification/latest/basic/transports) and [authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization) specs and the official [ChatGPT connection guide](https://developers.openai.com/apps-sdk/deploy/connect-chatgpt/) and [Claude custom connector guide](https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp) to pin the supported surfaces. Test hosted discovery, OAuth, reads, and card writes; verify local stdio and HTTP without either cloud provider. Record tested versions/surfaces and prerequisites, including provider, plan, product-mode, or administrator-policy limits on write tools.

## Risks / Trade-offs

- Hosted connector requirements can vary by surface and change over time → verify real client flows and record the applicable registration method and tool schemas before making compatibility claims.
- Hosted clients receive the data returned by tools and may request card changes → disclose both at consent, keep results minimal, recheck access on each call, and require separate Planner approval for irreversible card deletion.
- A reachable endpoint creates a new auth and resource-use surface → require HTTPS for remote use, validate origin and host as applicable, return bounded responses, rate-limit by account, and record only redacted diagnostics.
- Proxy or subpath deployments can publish mismatched OAuth metadata → derive resource and callback URLs from the configured public URL and test a reverse-proxied setup.

## Migration Plan

No workspace migration or connector enrollment is automatic. Deploy with MCP off, enable it explicitly in a test instance, and verify the three client paths before rollout. To roll back, disable the endpoint and revoke its grants; existing browser and REST credentials and workspace data are unaffected.
