# Recipient-specific inbox

## MODIFIED Requirements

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
