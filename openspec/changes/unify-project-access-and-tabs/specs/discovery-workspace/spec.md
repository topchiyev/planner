# Discovery workspace

## MODIFIED Requirements

### Requirement: Independent project investigations
Planner SHALL show each accessible Discovery as its own project tab alongside boards, provide direct links and retain progress in the workspace and unread indicators in project tabs without a My Discoveries page. Each Discovery SHALL have a stable ID, title, description, objective and scope, with no ticket number, prefix or required card.

#### Scenario: Discovery before a first board
- **WHEN** a project manager creates an investigation with a title and brief in a project without boards
- **THEN** the creator is a member, the project opens directly on the investigation without forcing board setup, and the same investigation remains available through its project tab and scoped search
- **AND** renaming it preserves its link without creating a board, list, card or ticket

### Requirement: Independent visibility
Only current Discovery members or full project readers SHALL see shared investigation data. Full project read SHALL include project managers and all active administrators, without granting participation. Partial membership SHALL reveal only necessary project context, not unrelated project resources.

#### Scenario: Two audiences in a private project
- **GIVEN** a previously private project has been upgraded to the single project model
- **WHEN** one user belongs only to a Discovery, another only to a board, and an administrator belongs to neither and does not manage the project
- **THEN** the first can enter the Discovery without seeing the board, the second sees no Discovery information and the administrator can read shared investigation data but cannot contribute merely by being an administrator

#### Scenario: Access changes while connected
- **WHEN** a manager removes a member who has no independent read access, or that member leaves
- **THEN** subsequent reads and writes fail, open clients drop private views, and later updates, notifications, files and history are inaccessible
- **AND** previously submitted contributions retain their attribution for remaining readers

#### Scenario: A manager leaves the interview
- **WHEN** a member leaves but keeps independent full project read access
- **THEN** shared updates remain available read-only, member-only alerts and content writes stop, and existing project administration permissions are unchanged
