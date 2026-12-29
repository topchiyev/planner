## ADDED Requirements

### Requirement: Participant role description
Each current Discovery membership SHALL have one optional plain-text Role description visible to all and only authorized Discovery readers. In Draft, Active and Completed, only the participant or any manager of the parent project SHALL be able to set, replace or clear it. Archived descriptions SHALL be read-only. The text SHALL NOT grant authority, change membership or direct questions.

#### Scenario: Describe work in one investigation
- **WHEN** Alex belongs to two Discoveries and writes “I confirm late registration rules” in one
- **THEN** readers of that Discovery see the description, including full project readers who have not joined
- **AND** the other Discovery, account profile and unrelated board views disclose no such change

#### Scenario: Edit with existing authority
- **WHEN** a project manager who has not joined and cannot invite edits Alex’s description
- **THEN** the edit succeeds without joining and Alex can subsequently revise or clear it
- **AND** another ordinary member, an administrator with read access alone and a manager of a different project cannot edit Alex’s text

#### Scenario: Validate the target and text
- **WHEN** a caller targets a nonparticipant, sends a missing or non-string value, exceeds 1,000 characters after trimming, or attempts an archived edit
- **THEN** no change is committed and no membership is created
- **AND** saving whitespace alone on an editable membership clears the text

#### Scenario: Keep work and membership intact
- **WHEN** a manager updates a selected respondent’s description to “Project manager”
- **THEN** their authority, eligibility, questions, response coverage, pending work and unread notifications remain unchanged
- **AND** no invitation, reassignment or notification is generated
