# Directed work in Answer and Review

## MODIFIED Requirements

### Requirement: Personal starting point
On untargeted entry to an Active Discovery, Answer SHALL prioritize the member's saved work, then outstanding directed responses or clarifications, then unresolved Everyone questions unanswered by them for the current wording, in outline order within each priority. An explicit authorized target SHALL take precedence. Resume information SHALL be private to the member's browser sessions and unavailable to MCP, other readers and shared history.

#### Scenario: Resume across devices
- **WHEN** a member opens the workspace on a second device with more than one live private draft
- **THEN** the first such draft in outline order opens, with any prompt or answer conflict visible before submission
- **AND** another member's starting point and the shared progress are unaffected

#### Scenario: Bypass irrelevant work
- **WHEN** all questions invite Everyone, the first question is resolved, the second has the member's answer to an older wording and the third has their current answer, with no draft
- **THEN** Answer selects the second even if a colleague has answered it
- **AND** when no eligible questions remain, the workspace offers browsing and revision without claiming the investigation is complete

#### Scenario: No published questions
- **WHEN** a member enters a Draft or an empty Active Discovery
- **THEN** they see preparation or publication guidance and a permitted next action such as adding a topic in Review
- **AND** only an eligible manager sees activation controls; a reader sees no invitation to write

#### Scenario: Focus on an individual request
- **WHEN** an earlier Everyone question, a question only for Alex and a later clarification for Sam are live, and Sam has no private drafts or explicit target
- **THEN** Sam starts at the clarification even if Sam has already answered that wording
- **AND** after Sam revises that answer, Alex's question is not counted as Sam's unfinished work and no automatic advance occurs

#### Scenario: Volunteer resumes
- **WHEN** a member has a private draft on someone else's question and a new directed request
- **THEN** bare entry resumes the private draft, with the directed request reachable under For me
- **AND** an explicit link, including after login or Back and Forward navigation, still wins over both

### Requirement: Navigable question outline
The workspace SHALL offer a searchable, collapsible topic outline with selected question, nesting, ordered navigation, current position and resolved versus total progress. It SHALL distinguish members' unanswered work from shared progress. Filters and collapsing SHALL NOT change progress or prevent reaching a live descendant of a retired parent.

#### Scenario: Find a deep follow-up
- **WHEN** a participant searches by wording and opens a deeply nested follow-up beneath a retired parent
- **THEN** the prompt, topic introduction and relevant ancestor context are available, the selection is revealed and the question is reachable by keyboard
- **AND** unpublished and retired questions do not enter the Answer sequence or count toward progress

#### Scenario: Move without submitting
- **WHEN** a member uses Previous, Next, the outline or Skip after saving a partial response
- **THEN** ordinary navigation follows published order within the chosen scope, Skip seeks the next eligible pending response or unanswered open invitation in that scope and neither action submits anything
- **AND** the interface distinguishes a known zero total from unavailable progress

## ADDED Requirements

### Requirement: Personal question filters
Answer SHALL provide For me for questions explicitly directed to the member or requesting their clarification, Everyone for open invitations and All questions for the complete live sequence. Personal pending counts SHALL include only outstanding explicit requests, once per question. Everyone SHALL remain available without implying that each member owes a response.

#### Scenario: Browse within a scope
- **WHEN** a member chooses a scope
- **THEN** search, outline, position, Previous and Next use that scope and preserve ancestor context; Skip and Next unanswered exclude work directed solely to others
- **AND** already answered requests remain browsable, an empty scope offers All questions, and shared progress remains unchanged

#### Scenario: Current selection no longer matches
- **WHEN** a filter or live reassignment excludes the question in the editor
- **THEN** the member sees that it is outside the selection and can return to All questions without losing their text
- **AND** no filter change, delayed draft response or incoming update silently switches editors, submits work or bypasses leave protection

### Requirement: Clear targeting and response status
Review SHALL let working members choose topic defaults, question overrides and clarification recipients from eligible members, preview actual recipients and change respondents separately from editing the prompt. Answer and Review SHALL distinguish who is asked from who can read or respond, and expose named coverage and outstanding clarification without displacing the main task.

#### Scenario: Publish with confidence
- **WHEN** a member prepares a topic, overrides a follow-up and opens the grouped publication checklist
- **THEN** the effective selections and notification impact are visible before publication, including one notification for seven questions to one other person
- **AND** unavailable selections have a correction path, and stale changes require refresh rather than silently sending to a different audience

#### Scenario: Eligibility changes without a question edit
- **WHEN** a member previews a mixed Everyone and directed publication and an inactive member is reactivated before submission without a Discovery revision change
- **THEN** the stale preview is rejected atomically without publishing or notifying anyone
- **AND** refreshing shows the updated Everyone audience before the member can retry

#### Scenario: Respond or volunteer
- **WHEN** two people are expected, one has answered and another member views the prompt
- **THEN** the member can see one of two answered, identify who is waiting and who has replied, and share a voluntary response with the normal audience
- **AND** readers without membership can inspect shared information but cannot participate or change respondents

#### Scenario: Accessible controls
- **WHEN** a member uses a keyboard or a phone in either theme with long names and translated labels
- **THEN** searchable member choices, statuses, scope controls and notification links have meaningful labels, visible focus and reachable actions without relying on color
- **AND** closing the picker restores focus and the existing Questions sheet remains usable
