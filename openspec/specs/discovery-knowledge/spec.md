# discovery-knowledge Specification

## Purpose

Preserve what investigators learned, how decisions changed and what another person or agent needs to continue the investigation.

## Requirements

### Requirement: Shared investigation state
Members SHALL be able to maintain durable shared notes describing facts, assumptions, gaps, contradictions, next steps and completion criteria alongside the objective, scope, source materials and decisions. Significant business decisions and unresolved conflicts SHALL be representable as outstanding human input with supporting evidence.

#### Scenario: Another investigator takes over
- **WHEN** an agent leaves a pricing disagreement unresolved, references both answers, requests human input and records a next step
- **THEN** another authorized investigator can retrieve the context and outstanding issue without the original chat, and distinguish an assumption from an agreed conclusion

### Requirement: Attributed history
Shared changes, including topic defaults, respondent selections, publication audiences and clarification requests, SHALL preserve stable references, prior versions, actor, time, origin and applicable rationale, independently of explicit snapshots. Concurrent changes SHALL NOT silently overwrite a newer contribution.

#### Scenario: Two investigators edit the same conclusion
- **WHEN** two people edit from the same revision and the first change commits
- **THEN** the stale write receives a conflict with a way to refresh, the first update remains intact and its prior version is still attributable

#### Scenario: Statements are revised
- **WHEN** someone edits an answer or a question's meaning changes after responses
- **THEN** history distinguishes the original question and evidence from later revisions and any superseding resolution

#### Scenario: Reassign without rewriting evidence
- **WHEN** an investigator changes an audience or replaces a clarification request
- **THEN** authorized readers can distinguish who asked whom, when, the prior effective audience, the reason for clarification and the answer revisions already present when it was requested
- **AND** a later account or membership change does not substitute a different person for the original reference or disclose private account details

### Requirement: Source and answer files
Members SHALL be able to share reference documents and attach files to their own answers under Planner's configured limits. File reads and previews SHALL require current access, including historical reads. Removing a current reference SHALL NOT destroy a version retained as evidence.

#### Scenario: Replace a supporting document
- **WHEN** a member replaces a source after an explicit snapshot
- **THEN** the current view shows the new document and authorized readers can still retrieve the original version from the snapshot
- **AND** a linked card's files do not become Discovery files merely because the card is linked

#### Scenario: Private or interrupted transfer
- **WHEN** a member abandons a staged attachment or loses access before publishing it
- **THEN** no shared file appears, staged data is eligible for cleanup and an unauthorized reader cannot use file or preview identifiers to recover bytes

### Requirement: Immutable investigation snapshots
Members SHALL be able to explicitly capture, list and read named, immutable snapshots with author, time, reason and summary. Each snapshot SHALL represent one consistent shared revision including workspace context, tree and ordering, question states, respondent selections, clarification rounds, submissions, discussion, decisions, references, notes and Findings. Snapshots SHALL NOT restore, replace or grant access to live state.

#### Scenario: Capture a turning point
- **WHEN** a member takes a snapshot before replacing a pricing branch and editing Findings
- **THEN** the snapshot still shows the prior tree, answers, decisions, file references and Findings while the live interview continues
- **AND** no member can edit or restore the snapshot over newer responses

#### Scenario: Concurrent reorganization
- **WHEN** a snapshot overlaps a move across topics
- **THEN** the entire moved subtree appears exactly once at either its old or new location, never partly in both
- **AND** personal drafts, notification state and credentials are excluded

#### Scenario: Compare a request with its outcome
- **WHEN** a member captures a snapshot with one of two expected answers and an outstanding clarification before another answer, retargeting and a membership change
- **THEN** the snapshot still shows the captured coverage and request against the original wording, not today's roster, defaults or answers
- **AND** comparison identifies the changed records, a legacy snapshot without targeting remains open to Everyone and no snapshot creates requests, changes the live queue or sends notifications

#### Scenario: Same person, new membership
- **WHEN** a selected member leaves and rejoins between snapshots without a question edit
- **THEN** comparison identifies the membership replacement once even if both display names match, and the original selection is unavailable in the later snapshot
- **AND** summary counts and paged details agree without exposing internal membership keys

### Requirement: Historical comparison
Readers SHALL be able to compare a snapshot with the current state or another snapshot, seeing counts and drill-down changes by stable identity, subject to current permissions.

#### Scenario: Compare two directions
- **WHEN** a comparison spans a moved question, a revised answer, a superseded decision, an obsolete branch, a new document and revised Findings
- **THEN** readers can identify each change and its versions, distinguish a move from a deletion and creation, and identify outstanding review flags
- **AND** a comparison does not expose inaccessible card data or alter live progress

### Requirement: Living Findings
Members SHALL be able to edit a free-form Markdown Findings document, reference individual questions, answers and decisions, and inspect attributed revisions. Readers SHALL be able to view the rendered current or historical document independently of the interview tree.

#### Scenario: Revise the report
- **WHEN** a member saves a table and a conclusion referencing an answer and later revises the report
- **THEN** readers can follow the relevant evidence and distinguish the earlier document from the current revision without a mandatory outline

### Requirement: Portable Findings downloads
Authorized readers SHALL be able to download current and snapshot Findings directly as exact UTF-8 Markdown or as a locally generated, paginated PDF. PDF SHALL include project, Discovery title, version date and page numbers, with readable multilingual text, headings, lists, tables and links. Exports SHALL NOT require a print dialog, remote converter or external resource fetch.

#### Scenario: Export historical multilingual Findings
- **WHEN** a reader downloads both formats from a snapshot with Latin and Cyrillic text, a long table and multiple pages after the live report changes
- **THEN** the Markdown matches the captured source and the PDF renders that revision with selectable text, readable columns, correct metadata and no clipped content or missing Cyrillic glyphs
- **AND** current downloads reflect the newer report without changing either revision

#### Scenario: Untrusted content and expired access
- **WHEN** Findings include embedded active content or remote image references
- **THEN** rendering does not execute content or fetch external resources
- **WHEN** a reader subsequently loses access and reuses an export link
- **THEN** no document or private metadata is returned

### Requirement: Historical participant descriptions
Shared history SHALL attribute description changes to the editor and channel. Snapshots SHALL retain the description at capture, treating absent descriptions as blank. Comparison SHALL distinguish edited text from replacement membership without exposing internal membership identifiers.

#### Scenario: Compare a description edit
- **WHEN** a manager adds a description to a legacy membership between two snapshots and the participant clears it later
- **THEN** the first capture remains blank, the second retains the saved text, and the live description is blank
- **AND** comparing the captures reports one updated participant in counts and paged details, not a replacement
- **AND** member history and incremental changes identify the two edits and their respective authors

#### Scenario: Clear without suggesting a new invitation
- **WHEN** a manager who has not joined clears Alex’s description via MCP
- **THEN** browser History, member history and an incremental poll starting just before the clear distinguish it from joining or leaving
- **AND** they identify Alex as the subject and the manager as the editor via MCP, even without a roster name for the editor

#### Scenario: Return to the same investigation
- **WHEN** a participant leaves and is invited again
- **THEN** the new membership has no inherited description, and the old description remains only in authorized historical records
- **AND** comparison across the two memberships reports one replacement even if the participant later enters identical text
