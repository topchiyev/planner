## ADDED Requirements

### Requirement: Edit a description in Members
The existing Members panel SHALL show saved role descriptions as plain text with their participants. It SHALL offer authorized editors a separate, accessible single-field editor after joining or invitation, without modifying the invitation flow. Read-only viewers SHALL see no editing controls for that participant.

#### Scenario: Invite first, describe later
- **WHEN** a manager invites someone using the existing invitation control
- **THEN** no role input is requested and the new membership starts blank
- **AND** the manager can open Role description on that row, save multiline text or cancel without changing it

#### Scenario: Read and edit on a phone or keyboard
- **WHEN** a member opens Members with long descriptions and edits their own
- **THEN** text wraps, a labeled field and Save and Cancel are reachable, and focus returns to the trigger on close
- **AND** authorized open views refresh after a save, with no markup executed and no extra controls for editing others

#### Scenario: Recover a manager’s interrupted edit
- **WHEN** a manager who has not joined loses the connection while editing a participant’s description
- **THEN** the same tab can resume the input after reauthorization at the original revision without joining or resubmitting
- **AND** demotion removes unauthorized input and a stale edit cannot be applied to a replacement membership

#### Scenario: Avoid losing or overwriting work
- **WHEN** someone else saves while a description is open or a save fails
- **THEN** the editor prevents silent overwrite, explains the failure and preserves unsaved input while still authorized for the same membership
- **AND** leaving a dirty editor requires a discard decision, while loss of edit authority removes the editor and loss of read access removes the data
