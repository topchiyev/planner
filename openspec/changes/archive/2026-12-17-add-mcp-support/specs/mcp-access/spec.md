# MCP Access Spec Delta

## Purpose

Let hosted and local MCP clients browse Planner workspace data and manage cards while honoring the connected account's permissions and consent.

## ADDED Requirements

### Requirement: Opt-in MCP transports
Planner SHALL provide an opt-in MCP endpoint using Streamable HTTP and a stdio entry point for local clients. Both SHALL negotiate MCP capabilities and expose the same tools for equivalent grants.

#### Scenario: Remote connector discovers tools
- **WHEN** an authenticated ChatGPT or Claude custom connector connects to the configured HTTPS endpoint
- **THEN** it can initialize, list tools, and call a supported read tool

#### Scenario: Local client uses stdio
- **WHEN** a local client starts the documented stdio launcher with an authorized Planner connection
- **THEN** it can initialize, list tools, and call the same read tools without a hosted connector

#### Scenario: MCP is not enabled
- **WHEN** an operator has not enabled MCP
- **THEN** no MCP tool data is available, and existing browser and REST behavior is unchanged

### Requirement: Authenticated and revocable connections
MCP requests SHALL be tied to a Planner account and authorized with separate workspace-read and card-write scopes. Remote clients SHALL use MCP-compatible OAuth discovery and consent over HTTPS. The server SHALL reject missing, expired, wrong-audience, wrong-scope, or revoked credentials.

#### Scenario: User connects a hosted client
- **WHEN** a supported hosted client initiates authorization
- **THEN** the user signs into Planner, sees the requested access, and can grant or decline it without sharing a password or REST API key with the client

#### Scenario: User grants read access only
- **WHEN** a user grants workspace-read access without card-write access
- **THEN** the client can use read tools but cannot discover or invoke card mutations under that grant

#### Scenario: Connection or account is disabled
- **WHEN** the user's connection is revoked or the account is deactivated
- **THEN** subsequent tool calls are denied, including calls over an already initialized connection

### Requirement: Permission-scoped workspace reads
MCP SHALL provide list and get tools for visible projects, boards, lists, cards, members, labels, checklists, tasks, comments, custom fields, attachment metadata, activity, and the user's own notifications, plus permission-filtered search and fetch. Tools SHALL use stable IDs and provide Planner links where applicable. Reads SHALL NOT expose credentials, trusted devices, raw admin configuration, or attachment bodies.

#### Scenario: Connected user browses workspace data
- **WHEN** the user lists or retrieves accessible workspace records, including nested checklist items or comments
- **THEN** results identify those records without exposing unrelated private data or changing read or notification state

#### Scenario: Membership changes after connecting
- **WHEN** a user loses access to a board after initializing MCP
- **THEN** its cards disappear from subsequent search and listing results, and fetching a known ID returns no record data or evidence of its existence

#### Scenario: Client supplies excessive or invalid input
- **WHEN** a client sends invalid tool arguments or requests more results than the supported page size
- **THEN** the server returns a structured validation error or a bounded page with a continuation indicator

### Requirement: Permission-scoped card management
MCP SHALL provide tools to create, edit, duplicate, move, reorder, archive, trash, restore, and permanently delete individual cards, and to manage card labels, assignees, comments, checklists/tasks, and custom-field values. Each mutation SHALL require card-write consent and the Planner permissions and validation for the equivalent action. MCP SHALL NOT mutate projects, boards, or lists themselves.

#### Scenario: Editor creates and moves a card
- **WHEN** a client with card-write consent creates a card and moves it to a permitted list or board
- **THEN** the card and its position appear in Planner through the same rules as a browser-created card

#### Scenario: Move destination is not permitted
- **WHEN** a connected editor tries to move a card into a board they cannot edit
- **THEN** the tool refuses the move, discloses no private board data, and leaves the card unchanged

#### Scenario: An operation is outside card scope
- **WHEN** a client attempts to create, update, or delete a project, board, or list through MCP
- **THEN** no such tool is available and the workspace remains unchanged

### Requirement: Explicit confirmation for permanent card deletion
MCP SHALL distinguish recoverable trash from permanent card deletion. Permanent deletion SHALL require explicit user approval for the specific card in Planner and SHALL recheck permission and card state before deleting.

#### Scenario: Card is sent to trash
- **WHEN** a permitted user trashes a card
- **THEN** it remains recoverable through the normal Planner restore flow

#### Scenario: Permanent deletion is not approved
- **WHEN** the client requests permanent deletion but approval is absent, expired, reused, or refers to another card
- **THEN** the card is not permanently deleted

#### Scenario: User approves permanent deletion of a card in Trash
- **WHEN** the user explicitly approves deletion of the identified card in Trash and still has the required access
- **THEN** Planner deletes that card through its normal permanent deletion operation and the approval cannot be reused

### Requirement: Documented client compatibility
Planner SHALL document setup and a verification flow for ChatGPT custom connectors, Claude custom connectors, and local MCP clients, including transport, authentication, and network prerequisites. Compatibility claims SHALL identify the client surfaces verified and any plan or policy restrictions encountered.

#### Scenario: Operator connects ChatGPT or Claude
- **WHEN** an operator follows the setup for a supported hosted client with connector access and a reachable HTTPS endpoint
- **THEN** the documented authorization, discovery, read, and authorized card-write workflows succeed on the declared connector surface without a provider-specific adapter

#### Scenario: Operator uses a local client
- **WHEN** an operator follows the stdio or Streamable HTTP instructions with a compatible local client
- **THEN** the documented discovery, read, and authorized card-write workflows succeed using the operator's Planner permissions
