## ADDED Requirements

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
