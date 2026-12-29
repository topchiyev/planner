# Respondent history

## MODIFIED Requirements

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
