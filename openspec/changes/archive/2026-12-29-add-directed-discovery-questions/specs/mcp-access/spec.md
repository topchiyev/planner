# Agent-led directed interviews

## MODIFIED Requirements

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

## ADDED Requirements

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
