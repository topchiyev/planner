# mcp-access Specification

## Purpose

Let hosted and local MCP clients browse Planner workspace data and manage cards while honoring the connected account's permissions and consent.

## Requirements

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
MCP requests SHALL be tied to a Planner account through one authorization for supported reads and card actions. Remote clients SHALL use MCP-compatible OAuth discovery and consent over HTTPS. The server SHALL reject missing, expired, wrong-audience, invalid-scope, or revoked credentials.

#### Scenario: User connects a hosted client
- **WHEN** a supported hosted client initiates authorization
- **THEN** the user signs into Planner, sees that access covers reads and permitted writes including attachment transfers, and can grant or decline it without sharing a password or REST API key with the client

#### Scenario: User grants read access only
- **WHEN** a user grants another account only viewing rights on a board and that account connects to MCP
- **THEN** the account can read the board but cannot edit its cards, regardless of OAuth scope labels
- **AND** Planner does not offer a separate read-only MCP consent option

#### Scenario: Compatible grants use the same permission model
- **WHEN** a connected client presents a valid grant with workspace:read, with or without cards:write
- **THEN** the same tools are available without additional consent, and each action is limited by the connected account's current Planner permissions
- **AND** an editor can edit a card, but an account without edit rights cannot

#### Scenario: Connection or account is disabled
- **WHEN** the user's connection is revoked or the account is deactivated
- **THEN** subsequent tool calls are denied, including calls over an already initialized connection

### Requirement: Permission-scoped workspace reads
MCP SHALL provide list and get tools for visible projects, boards, lists, cards, members, labels, checklists, tasks, comments, custom fields, attachment metadata, activity, and the user's own notifications, plus permission-filtered search and fetch. Tools SHALL use stable IDs and provide Planner links where applicable. Reads SHALL NOT expose credentials, trusted devices or raw admin configuration. Only explicit file transfer tools SHALL return attachment bytes.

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
MCP SHALL provide tools to create, edit, duplicate, move, reorder, archive, trash, restore, and request permanent deletion of individual cards, and to manage card labels, assignees, comments, checklists/tasks, and custom-field values. Each action SHALL enforce equivalent Planner permissions and validation. Only permanent card deletion SHALL require additional human approval. MCP SHALL NOT mutate projects, boards, or lists themselves.

#### Scenario: Editor creates and moves a card
- **WHEN** a client with a valid connection creates a card and moves it to a permitted list or board
- **THEN** the card and its position appear in Planner through the same rules as a browser-created card

#### Scenario: Move destination is not permitted
- **WHEN** a connected editor tries to move a card into a board they cannot edit
- **THEN** the tool refuses the move, discloses no private board data, and leaves the card unchanged

#### Scenario: An operation is outside card scope
- **WHEN** a client attempts to create, update, or delete a project, board, or list through MCP
- **THEN** no such tool is available and the workspace remains unchanged

#### Scenario: Only permanent card deletion needs approval
- **WHEN** an authorized client removes an attachment, comment, checklist or task, or sends a card to Trash
- **THEN** no further Planner approval is needed
- **AND** requesting permanent deletion of the trashed card returns an approval link and does not delete the card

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

### Requirement: Complete paged search
MCP search SHALL support continuation across visible matches and optional literal, case-insensitive search in full card descriptions and comment text. Default search SHALL retain name and exact ticket-code matching, typed IDs and board filtering.

#### Scenario: Results beyond the first page
- **WHEN** a client follows continuation cursors for an unchanged query with more than 15 visible matches of one type on an unchanged workspace
- **THEN** it receives every matching record once in stable order with a clear end marker

#### Scenario: Find a comment or description outside the preview
- **WHEN** an agent includes content in a board search for text present only deep in one description and two comments on the same card
- **THEN** it can identify the matching card and both comments, their parent card and board, and fetch each typed result
- **AND** no results from other boards appear and default search does not include these content-only matches

#### Scenario: Scope and visibility change
- **WHEN** the query, board or content mode differs from the cursor's original request
- **THEN** the cursor is rejected
- **WHEN** the user loses access before a later page or fetch
- **THEN** no hidden record, snippet or match count is disclosed

### Requirement: Complete visible text
Clients SHALL be able to retrieve any truncated, permitted text field in bounded segments without losing or duplicating characters. Each continuation SHALL be tied to the record, field and version and subject to current read access.

#### Scenario: Reconstruct long multilingual text
- **WHEN** a client follows text continuations for an unchanged field longer than 16,384 characters with emoji at a segment boundary
- **THEN** concatenating the segments yields the exact stored text and the last segment indicates completion

#### Scenario: Do not combine incompatible segments
- **WHEN** the text changes between calls
- **THEN** the caller is told to restart rather than receiving mixed versions
- **WHEN** the field is private or the record becomes inaccessible
- **THEN** no text is returned

### Requirement: File transfer within MCP
MCP SHALL support bounded upload and download of file attachments using only tool calls on the existing connection, up to 1 GiB subject to applicable Planner limits. Existing HTTP streaming tools SHALL remain compatible. Generic record reads SHALL return metadata only.

#### Scenario: Round trip without a separate client
- **WHEN** a board editor uploads a multi-part binary file and an authorized reader retrieves it using MCP tools alone
- **THEN** Planner creates one attachment and returns the original file bytes in order, without asking the agent for credentials or an HTTP request

#### Scenario: Retry and abandon an upload
- **WHEN** a caller retries an identical part or finalization after losing a response
- **THEN** no bytes or attachments are duplicated
- **WHEN** a part conflicts, skips data, or exceeds limits
- **THEN** it is rejected without publishing an incomplete file
- **AND** cancelled or expired uploads release temporary storage

#### Scenario: Staging requires current editor access
- **WHEN** a non-editor begins an upload or an editor loses rights before sending another chunk
- **THEN** Planner refuses the request before reserving space or accepting more bytes

#### Scenario: Access checks throughout the transfer
- **WHEN** another grant attempts to resume an upload, access is lost before finalization or a later download, or a link attachment is requested
- **THEN** the operation fails without disclosing file bytes or publishing an attachment
- **AND** no external link is fetched

### Requirement: Concurrent local agents
Same-user stdio launchers on one host SHALL support concurrent use of one private credential file for the same endpoint without redundant consent or racing token rotation. Shared usage SHALL respect existing per-account request limits on each server process.

#### Scenario: Concurrent refresh
- **WHEN** two launchers encounter the same expired access token while the grant is valid
- **THEN** both resume using the renewed credentials after one successful refresh, without losing the saved grant or duplicating a write

#### Scenario: Revocation and rate limiting
- **WHEN** the connection is revoked
- **THEN** neither launcher can continue using it
- **WHEN** agents together exhaust the account allowance on one server process
- **THEN** further calls are refused with retry timing rather than prompting for authorization

### Requirement: Bounded bulk card commands
MCP SHALL accept 1–20 explicit create, edit, within-board move or add-comment commands in one tool call. It SHALL apply the single-command rules per item, return ordered per-item outcomes and support safe retries. It SHALL NOT accept arbitrary tool calls, cross-board transfers or permanent deletion in a batch.

#### Scenario: Invalid batch
- **WHEN** a batch is empty, oversized, malformed or contains an unsupported operation or cross-board transfer
- **THEN** it is rejected before any item runs, including a mixed transfer of generic and ticketed cards

#### Scenario: Placement changes during execution
- **WHEN** a previously valid move becomes cross-board after admission because another client moved the card
- **THEN** the item fails without moving the card back across boards or undoing prior independent successes

#### Scenario: Independent outcomes
- **WHEN** an editor submits a valid edit, a create missing a required ticket choice and a permitted comment in that order
- **THEN** the edit and comment succeed and the create fails without issuing a number
- **AND** results identify each original item and do not disclose inaccessible data

#### Scenario: Retry after a lost response
- **WHEN** the same connection retries a command with its original key and inputs within 24 hours
- **THEN** a completed command is not repeated and an uncertain outcome is reported rather than silently executed again
- **AND** reusing the key with different inputs is rejected
- **AND** if another client has since moved the card to another board, a still-visible successful result is replayed without applying the original move again

#### Scenario: Permission and budget checks
- **WHEN** an item lacks the required board permission
- **THEN** it fails under the same rules as the individual operation
- **WHEN** the account has insufficient allowance for the batch
- **THEN** no items execute and the caller receives retry timing

### Requirement: Existing authorization for Discovery
Both enabled MCP transports SHALL expose equivalent Discovery tools under the existing single authorization, subject to the connected account's current Planner permissions and Discovery lifecycle. Calls SHALL preserve actor and MCP origin without granting special investigator rights. Existing board and card rules SHALL remain unchanged.

#### Scenario: Equivalent permissions on both transports
- **WHEN** a member uses a valid existing connection over Streamable HTTP or stdio to publish questions
- **THEN** the action succeeds as that account without separate consent or approval, and history identifies the account and MCP channel
- **AND** a project manager who has not joined can read and administer but cannot publish, and a board-only user cannot discover the investigation

#### Scenario: Revocation and scope
- **WHEN** an account loses its last read permission or its grant is revoked after initialization
- **THEN** subsequent reads, writes, retries, downloads and continuations disclose no investigation data
- **AND** Discovery tools do not permit permanent Discovery deletion, project, board or list mutation, or bypass permanent card deletion approval

### Requirement: Agent-led interview operations
MCP SHALL support listing, creating, reading and configuring discoveries, membership and link management, lifecycle changes, shared notes, topic and question authoring, participation as oneself, discussion, clarification, decisions and review work through explicit authorized operations. Tools SHALL expose stable IDs, links and versions with bounded access to complete permitted content.

#### Scenario: Lead a round
- **WHEN** an authorized manager creates a Discovery, adds permitted members, links a visible card and activates it, and a member agent creates topics and publishes a question batch
- **THEN** the browser shows one investigation with the expected members, order and publication group without issuing a ticket
- **AND** the agent can read submitted answers, revisions and comments, add its own contributions and enumerate unanswered or flagged questions without seeing private drafts

#### Scenario: An agent shares the respondent's account
- **WHEN** a participant has an unsubmitted answer with a staged file and an MCP client acts as that same account
- **THEN** the client cannot read, change, submit or clear that draft or retrieve or reuse its staged file
- **AND** an independent MCP submission leaves the private draft intact and subject to normal conflict checks

#### Scenario: Follow up rather than guess
- **WHEN** conflicting replies require a business decision
- **THEN** the agent can record the conflict, mention a member, mark Needs clarification and add a targeted child question without closing the issue
- **AND** after receiving evidence it can record a conclusion, reopen, move or supersede a branch and revise its investigation notes

### Requirement: Incremental Discovery resumption
MCP SHALL return a summary with a checkpoint and page committed shared changes after a checkpoint in stable order through a fixed upper bound. Changes SHALL identify the affected record, action, actor and revision. Reads SHALL NOT change human read state or depend on an embedded agent, server schedule or webhook.

#### Scenario: Work arrives during a poll
- **WHEN** a client resumes from a checkpoint after submissions, revisions, moves, retirements, comments, file and decision changes and another answer arrives between pages
- **THEN** the complete interval contains each eligible change once, and the final page returns a new checkpoint from which the later answer is retrievable
- **AND** the client can stop and resume on a later manual or externally scheduled invocation without clearing unread notifications

#### Scenario: A continuation cannot be repurposed
- **WHEN** a caller changes investigation, actor or filters for a continuation, or submits an invalid checkpoint
- **THEN** the call fails with a safe restart indication and returns no unrelated content

### Requirement: Agent knowledge and file access
MCP SHALL support reading and updating Findings, creating, listing, reading and comparing immutable snapshots, uploading and retrieving authorized Discovery attachments and downloading both Findings formats for current and captured revisions. Metadata reads SHALL omit bytes; explicit transfers SHALL work within MCP with bounded parts and current permission checks.

#### Scenario: Change direction and hand off
- **WHEN** an investigator stores a long multilingual report, takes a snapshot, changes direction and revises the report
- **THEN** a second authorized client can reconstruct the complete earlier text without mixing versions, compare the snapshot with the live state and download the selected Markdown or PDF through tool calls alone

#### Scenario: Upload and retrieve evidence
- **WHEN** a member sends a multi-part Discovery source and another authorized member downloads it in parts
- **THEN** the bytes match and retrying an identical part does not duplicate content
- **AND** a different grant cannot take over an in-progress transfer, and access loss before completion prevents further transfer or publication

### Requirement: Reliable Discovery writes
MCP Discovery writes SHALL enforce scoped retry keys, current permissions, applicable version preconditions and existing account budgets. Question batches SHALL accept 1–20 explicit additions, edits, respondent changes or publications in one investigation, validate before commitment and succeed atomically without changing existing card batch semantics.

#### Scenario: Lost response
- **WHEN** the same connection retries an identical successful batch or snapshot request with its key within 24 hours
- **THEN** it receives the committed result without duplicate questions, notifications or snapshots
- **AND** conflicting key reuse or stale new edits are rejected, and an uncertain result is not silently repeated

#### Scenario: Reject invalid or excessive work
- **WHEN** a batch is empty, oversized, crosses investigations, contains an invalid question or exceeds available account allowance
- **THEN** no item is applied and the client receives an actionable error including retry timing when throttled

#### Scenario: Assign and publish atomically
- **WHEN** a member agent assigns seven existing drafts to Alex and publishes those seven in a valid Active batch
- **THEN** all changes commit together, with one publication alert for Alex and no separate assignment alert
- **AND** invalid recipients, stale versions or revoked authority before commitment prevent partial writes and notifications

#### Scenario: Avoid duplicate requests in one batch
- **WHEN** an agent reassigns a published question and then reopens it with new wording in one batch, or publishes a draft then reopens it in that batch
- **THEN** the recipient receives at most one attention alert for that question, using the final wording and audience
- **AND** publication takes precedence over reopening, and reopening over assignment, without suppressing unrelated questions

### Requirement: Agent respondent operations
Authorized agents SHALL be able to inspect eligible members, set topic defaults, direct or change questions individually or in batches, publish with effective targets, request directed clarification and read per-person coverage over HTTP and stdio under the same authorization and lifecycle rules as the browser. Routine steps SHALL NOT require separate human approval.

#### Scenario: Prepare then hand off
- **WHEN** a member agent uses either transport to set a topic default, direct existing drafts and explicitly open an exception to Everyone
- **THEN** browser and agent show the same intended respondents before publication and a manager can later activate the investigation
- **AND** the member can publish without management privileges but cannot activate by virtue of membership

#### Scenario: Continue after a conflict
- **WHEN** the agent targets a clarification to one author of conflicting submissions and resumes after a later shared revision
- **THEN** it can identify the request and subsequent response, see which people still owe responses, and locate default, targeting and clarification changes from its checkpoint
- **AND** no operation exposes private work, marks inbox items read or answers as another member

### Requirement: Outstanding responses by participant
Agents SHALL be able to retrieve bounded, stable pages of current outstanding work grouped by participant or filtered to one eligible participant. Each entry SHALL identify the participant, question, wording version, link and pending response or clarification reasons. This view SHALL NOT redefine global unanswered, outstanding or review filters.

#### Scenario: Distinguish shared and individual status
- **WHEN** Alex volunteers, Sam is still expected and another question invites Everyone
- **THEN** the first question can be Answered yet listed for Sam, and the open invitation appears in no participant's directed backlog
- **AND** a person owing both an answer and clarification on the same question has one entry with both reasons

#### Scenario: Resume safely across pages
- **WHEN** one participant spans pages or a filter excludes the first available records
- **THEN** all matching entries remain retrievable exactly once for an unchanged view, including the rest of a split group
- **AND** changed actor, Discovery, filters, invalid continuation or intervening changes affecting the view cause a safe restart or denial, never mixed or unauthorized results

#### Scenario: End of active work
- **WHEN** questions are resolved or retired, respondents become ineligible, or the investigation is completed or archived
- **THEN** affected requests leave the active backlog without deleting historical selections or submissions
- **AND** reopening a Completed investigation recomputes remaining requests without automatically notifying everyone

### Requirement: Participant descriptions over MCP
Through either enabled MCP transport an authorized agent SHALL be able to read role descriptions in paged Discovery member records and edit them under the same self-or-project-manager and lifecycle rules as the browser. Writes SHALL use existing authorization, revision checks and retry protection, with no additional approval or agent-specific privileges.

#### Scenario: Manager agent without Discovery membership
- **WHEN** an agent connected as a manager of this project reads the participant list and sets, revises or clears another participant’s description by public user ID
- **THEN** the change succeeds without joining, invitation rights or new consent, and is attributed to the connected manager via MCP
- **AND** replaying the same authorized request does not duplicate the change

#### Scenario: Ordinary agent and read-only accounts
- **WHEN** a member agent without project management rights edits its own description and tries to edit another participant’s
- **THEN** only its own edit succeeds
- **AND** an account with read access alone can retrieve descriptions but cannot edit them

#### Scenario: Stale or revoked access
- **WHEN** a manager loses management but retains ordinary membership, or the MCP grant is revoked
- **THEN** fresh writes and replays targeting another member cannot rely on former authority
- **AND** a stale revision from before participant removal and reinvitation cannot overwrite the new membership
