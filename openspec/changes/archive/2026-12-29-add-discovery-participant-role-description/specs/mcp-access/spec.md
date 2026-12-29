## ADDED Requirements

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
