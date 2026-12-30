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
Planner SHALL use its notification inbox and unread indicators for membership invitations, grouped publication, assignment, directed clarification and reopening, mentions and comments on one's answer. Notifications SHALL target eligible recipients, link to the relevant view and avoid routine answer or self-notifications.

#### Scenario: Publishing and catching up
- **WHEN** an agent publishes twelve Everyone questions across three topics together
- **THEN** each other member receives one publication group with counts and a direct link rather than twelve alerts
- **AND** marking the displayed group read does not mark a later change read

#### Scenario: Targeted attention
- **WHEN** a member joins, is mentioned, receives a comment on their answer or has an Everyone question they answered reopened
- **THEN** that member receives the corresponding notification with no duplicate for a retried event
- **AND** another member answering without mentioning anyone does not notify the whole group

#### Scenario: Ordinary collaborative updates
- **WHEN** another member submits an answer while the interview is open
- **THEN** the connected view reflects the committed answer using normal Planner updates and a disconnected client catches up after reconnection

#### Scenario: Seven questions for one person
- **WHEN** an investigator publishes the first seven synthetic registration questions together, all directed to Alex
- **THEN** Alex receives one group counting seven questions linked to an included question, with the corresponding unread indicator
- **AND** neither the investigator nor other members, including managers, receive an alert for those questions

#### Scenario: Mixed publication
- **WHEN** an investigator publishes one question for Alex, one for Alex and Sam and one for Everyone in a single submission
- **THEN** Alex's publication group counts three, Sam's counts two and each other eligible non-sender's counts one
- **AND** each group counts only its own distinct topics and links only to a question included for its recipient

#### Scenario: Change a published audience
- **WHEN** a member replaces a directed set or changes Everyone to selected people
- **THEN** only newly selected eligible people who still need to answer receive a grouped assignment alert
- **AND** removals, unchanged selections, switching to Everyone, draft edits and topic default edits do not send alerts

#### Scenario: Clarify or reopen
- **WHEN** a member requests clarification from Sam, also mentioning Sam in that action
- **THEN** Sam receives one clarification alert linking to that question, not a second mention alert, and nobody else receives an implicit request
- **AND** reopening a directed question with unchanged or revised wording notifies its eligible expected respondents, not unrelated volunteers; reopening an Everyone question continues to notify its eligible prior answerers

#### Scenario: Membership and retries
- **WHEN** a grouped request is retried or a participant loses membership and later rejoins
- **THEN** no duplicate or previously dismissed event is created, and the new membership cannot read events from the previous membership
- **AND** publication and request alerts exclude inactive accounts, nonmembers and the acting account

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

### Requirement: Participant thumbnails in the live workspace
The authorized live Discovery roster SHALL provide the current Planner upload thumbnail for active participants who have one, without requiring board membership or directory access. This addition SHALL NOT expose other account fields, broaden permissions or store avatars in Discovery history.

#### Scenario: Discovery-only access
- **WHEN** a Discovery-only participant and a full project reader separately open the same workspace
- **THEN** both receive the same participant thumbnail references without a directory lookup, original image URL, raw upload record, email or email hash
- **AND** a board member without Discovery read access cannot retrieve the roster

#### Scenario: Refresh after profile and membership changes
- **WHEN** a participant replaces or clears their photo and the workspace is fetched again
- **THEN** the roster reflects the change without a Discovery edit, notification or change to question responsibility
- **AND** removed, missing or deactivated accounts supply no thumbnail even if known elsewhere in Planner

#### Scenario: Keep workspace presentation separate from evidence
- **WHEN** a participant has a photo and a reader inspects Discovery member records, history, snapshots, comparisons, exports or MCP results
- **THEN** no new avatar data is included in those results or in Discovery update notifications
