# Discovery over MCP

## ADDED Requirements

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
MCP Discovery writes SHALL enforce scoped retry keys, current permissions, applicable version preconditions and existing account budgets. Question batches SHALL accept 1–20 explicit additions, edits or publications in one investigation, validate before commitment and succeed atomically without changing existing card batch semantics.

#### Scenario: Lost response
- **WHEN** the same connection retries an identical successful batch or snapshot request with its key within 24 hours
- **THEN** it receives the committed result without duplicate questions, notifications or snapshots
- **AND** conflicting key reuse or stale new edits are rejected, and an uncertain result is not silently repeated

#### Scenario: Reject invalid or excessive work
- **WHEN** a batch is empty, oversized, crosses investigations, contains an invalid question or exceeds available account allowance
- **THEN** no item is applied and the client receives an actionable error including retry timing when throttled
