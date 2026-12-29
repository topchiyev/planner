# discovery-workspace Specification

## Purpose

Let project teams investigate a subject with invited colleagues without requiring a ticket or sharing the engineering board.

## Requirements

### Requirement: Consistent Planner appearance
Discovery SHALL follow Planner's active light or dark appearance and use visual and interaction patterns consistent with existing Planner screens, including typography, spacing, icons, forms, dialogs and focus indicators.

#### Scenario: Move between a card and Discovery
- **WHEN** a user opens a linked Discovery from a card on desktop or mobile and changes Planner's appearance
- **THEN** the workspace, interview, discussion and Findings follow the same theme as the card without a separate setting
- **AND** corresponding controls retain familiar styling and readable hover, selection and keyboard focus states where applicable

### Requirement: Independent project investigations
Planner SHALL show each accessible Discovery as its own project tab alongside boards, provide direct links and retain progress in the workspace and unread indicators in project tabs without a My Discoveries page. Each Discovery SHALL have a stable ID, title, description, objective and scope, with no ticket number, prefix or required card.

#### Scenario: Discovery before a first board
- **WHEN** a project manager creates an investigation with a title and brief in a project without boards
- **THEN** the creator is a member, the project opens directly on the investigation without forcing board setup, and the same investigation remains available through its project tab and scoped search
- **AND** renaming it preserves its link without creating a board, list, card or ticket

### Requirement: Administration and membership
Project managers SHALL administer Discovery creation, identity, configuration, lifecycle and membership following board invitation rules. All Discovery members SHALL have equal working rights without assigned roles. Members SHALL be able to leave.

#### Scenario: Controlled invitations
- **WHEN** a project manager with the admin or projectOwner account role invites an active existing user
- **THEN** that user joins without a board invitation and can contribute on the same terms as the creator
- **AND** a project manager without either account role can join personally but cannot invite another account

#### Scenario: Administration is not membership
- **WHEN** a nonmember project manager reads a Discovery
- **THEN** they can administer it but cannot publish questions, answer or update Findings until they join
- **AND** a member without management rights can do that work but cannot change membership other than leaving, rename or delete the Discovery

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

### Requirement: Investigation lifecycle
A Discovery SHALL start in Draft for preparation, support interviews in Active, allow completion with documented open issues, and support reopening Completed to Active. Archiving SHALL preserve the investigation as a read-only reference.

#### Scenario: Finish without pretending to have answers
- **WHEN** a manager completes an Active investigation with two outstanding questions
- **THEN** both remain identifiable as outstanding, interview changes stop and members can still finalize Findings and create a snapshot
- **WHEN** the manager reopens the investigation
- **THEN** members can continue the same questions with all history intact

#### Scenario: Preparation and archive
- **WHEN** a member attempts to publish before activation or contribute to an archived investigation
- **THEN** the operation fails without changing content or notifying anyone
- **AND** authorized readers can still consult and export archived Findings

#### Scenario: Protect the project and its evidence
- **WHEN** a manager tries to delete a project containing only an archived Discovery
- **THEN** project deletion is refused while the Discovery exists
- **WHEN** the manager explicitly confirms deletion of that Discovery in Planner
- **THEN** its records, snapshots and file access are removed without deleting any linked card or unrelated file

### Requirement: Permission-scoped card references
Members with access to both endpoints SHALL be able to link and unlink multiple cards in the same project. Both views SHALL show only currently authorized relationships. References SHALL NOT change card permissions, identity, placement, content or ticket counters.

#### Scenario: Link a numbered feature request
- **WHEN** a member links an accessible ticket and a Generic card to a Discovery
- **THEN** a reader of both sides can navigate in either direction from either card layout
- **AND** someone with only one side sees no inaccessible title, link, ID, count or attachment through the relationship

#### Scenario: A card disappears from scope
- **WHEN** a linked card is deleted, moves outside the project or becomes inaccessible to a reader
- **THEN** current and historical presentations suppress the invalid or inaccessible reference for that reader without removing Discovery evidence

### Requirement: Grouped human notifications
Planner SHALL use its notification inbox and unread indicators for membership invitations, grouped publication and reopening, mentions and comments on one's answer. Notifications SHALL target eligible recipients, link to the relevant view and avoid routine answer or self-notifications.

#### Scenario: Publishing and catching up
- **WHEN** an agent publishes twelve questions across three topics together
- **THEN** each other member receives one publication group with counts and a direct link rather than twelve alerts
- **AND** marking the displayed group read does not mark a later change read

#### Scenario: Targeted attention
- **WHEN** a member joins, is mentioned, receives a comment on their answer or has a question they answered reopened
- **THEN** that member receives the corresponding notification with no duplicate for a retried event
- **AND** another member answering without mentioning anyone does not notify the whole group

#### Scenario: Ordinary collaborative updates
- **WHEN** another member submits an answer while the interview is open
- **THEN** the connected view reflects the committed answer using normal Planner updates and a disconnected client catches up after reconnection
