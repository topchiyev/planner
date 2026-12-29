# Planner theme

## MODIFIED Requirements

### Requirement: Shared default theme
Planner SHALL present the refreshed theme to all users without requiring an opt-in. The project strip, creation menu and Discovery workspace SHALL use the same native appearance as other Planner controls. A change of appearance SHALL NOT change navigation, permissions or work in progress.

#### Scenario: A user opens an existing workspace
- **WHEN** a user opens Planner after the update
- **THEN** the workspace uses the new appearance without requiring a setting change and displays authorized project navigation consistently in either theme

#### Scenario: A user interacts at a narrow viewport or with a keyboard
- **WHEN** a user opens a restyled view on a narrow screen or navigates with a keyboard
- **THEN** the existing controls remain usable, with readable contrast and visible keyboard focus
