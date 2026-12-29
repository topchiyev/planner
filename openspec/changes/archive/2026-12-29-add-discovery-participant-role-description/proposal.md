# Proposal

## Why

A name alone does not tell a person or an MCP agent whom to ask about registration rules or system integration. The same person may advise on different subjects in different Discoveries.

## What Changes

- Give each existing participant one optional, plain-text **Role description** for that Discovery. Show it to everyone who can read the investigation.
- Keep invitations unchanged. In Members, let participants edit their own description and any manager of the parent project edit any participant’s, without joining first.
- Allow the same reads and edits over MCP. An agent connected as a project manager acts with that manager’s existing authority.
- Treat descriptions as context only. No global profile field, permission roles, automatic assignments, new approvals or changes to who can conduct a Discovery.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `discovery-workspace`: Scope the description and editing rights to the existing participant and parent project.
- `discovery-experience`: Display and edit the field in Members after invitation.
- `discovery-knowledge`: Retain changes in shared history and snapshots without treating edits as new memberships.
- `mcp-access`: Read and update the field through the connected account on both transports.

## Impact

Extends Discovery member projections, the existing command and history paths, the Members panel, translations, MCP tools and documentation. Old memberships start blank. No new service, dependency or data backfill.
