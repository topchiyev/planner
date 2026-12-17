# Proposal

## Why

Planner exposes a REST API, but users cannot connect ChatGPT, Claude, or a local MCP client without building their own adapter. A standard MCP interface would let those clients browse workspace data and manage cards within the connected user's existing permissions.

## What Changes

- Add an opt-in MCP server with Streamable HTTP for remote clients and a stdio entry point for local clients.
- Support ChatGPT and Claude custom connectors where available, and document both local transports. Verify real client connections rather than assuming protocol conformance is enough.
- Expose list and get tools for visible projects, boards, lists, cards, members, labels, checklists, tasks, comments, custom fields, attachment metadata, activity, and the user's own notifications, plus search and fetch.
- Support card creation, editing, duplication, move/reorder, archive, trash, restore, and permanent deletion, plus management of card labels, assignees, comments, checklists/tasks, and custom-field values.
- Use revocable connections with separate read and card-write permissions. Recheck Planner permissions on every call and require explicit user confirmation for permanent card deletion.
- Leave project, board, and list mutations, admin settings and credentials, file transfer, and autonomous background work out of scope. Existing REST authentication stays unchanged.

## Capabilities

### New Capabilities

- `mcp-access`: Authenticated workspace reads and permission-scoped card management through standard MCP clients.

### Modified Capabilities

None.

## Impact

Adds an MCP protocol dependency, server route and authorization surface, a local launcher, compatibility documentation, and tests. Existing browser, REST, socket, and MongoDB deployment behavior stays unchanged when MCP is disabled. Hosted connectors need an operator-configured HTTPS endpoint reachable by the provider.
