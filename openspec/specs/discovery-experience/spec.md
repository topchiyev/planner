# discovery-experience Specification

## Purpose

Help contributors answer questions and investigators reach traceable decisions in one Planner workspace, without making administration part of each response.

## Requirements

### Requirement: Three task destinations
A Discovery SHALL present Answer, Review and Findings as its primary destinations within Planner. Changing task SHALL NOT change permissions. Individual project tabs SHALL provide primary navigation. A compact switcher under More options SHALL search only accessible investigations by project or Discovery title. The former My Discoveries URL SHALL redirect to the project list. Individual Discovery links, cards, invitations and notifications SHALL remain valid entry points.

#### Scenario: Follow an existing link
- **WHEN** a signed-out participant follows an existing interview notification for a particular question while a different question has a saved draft
- **THEN** login returns to that question in Answer, not the draft, with the original base path and authorized context
- **AND** legacy questions, knowledge and overview links open Review, Findings and the brief respectively

#### Scenario: Return to the same question
- **WHEN** a member moves between Answer and Review on a published question and uses browser Back and Forward
- **THEN** each view restores its addressed question even after reordering
- **AND** a missing or retired target is explained with a safe onward route rather than silently accepting input for a different question

#### Scenario: Switch investigations without a board
- **WHEN** a member of two Discoveries without project-wide access searches for another investigation
- **THEN** they can switch between those investigations without choosing a board or seeing other projects, boards, rosters or inaccessible results

#### Scenario: Focus on one investigation
- **WHEN** a contributor opens a Discovery from a project tab
- **THEN** the project strip stays above Answer, Review and Findings, without a second header selector, global compass or aggregate tab
- **AND** More options provides investigation search without a link to a separate list page

### Requirement: Personal starting point
On untargeted entry to an Active Discovery, Answer SHALL prioritize the member's saved work, otherwise the first unresolved live question they have not answered for the current wording, in outline order. An explicit authorized target SHALL take precedence. Resume information SHALL be private to the member's browser sessions and unavailable to MCP, other readers and shared history.

#### Scenario: Resume across devices
- **WHEN** a member opens the workspace on a second device with more than one live private draft
- **THEN** the first such draft in outline order opens, with any prompt or answer conflict visible before submission
- **AND** another member's starting point and the shared progress are unaffected

#### Scenario: Bypass irrelevant work
- **WHEN** the first question is resolved, the second has the member's answer to an older wording and the third has their current answer, with no draft
- **THEN** Answer selects the second even if a colleague has answered it
- **AND** when no eligible questions remain, the workspace offers browsing and revision without claiming the investigation is complete

#### Scenario: No published questions
- **WHEN** a member enters a Draft or an empty Active Discovery
- **THEN** they see preparation or publication guidance and a permitted next action such as adding a topic in Review
- **AND** only an eligible manager sees activation controls; a reader sees no invitation to write

### Requirement: Navigable question outline
The workspace SHALL offer a searchable, collapsible topic outline with selected question, nesting, ordered navigation, current position and resolved versus total progress. It SHALL distinguish members' unanswered work from shared progress. Filters and collapsing SHALL NOT change progress or prevent reaching a live descendant of a retired parent.

#### Scenario: Find a deep follow-up
- **WHEN** a participant searches by wording and opens a deeply nested follow-up beneath a retired parent
- **THEN** the prompt, topic introduction and relevant ancestor context are available, the selection is revealed and the question is reachable by keyboard
- **AND** unpublished and retired questions do not enter the Answer sequence or count toward progress

#### Scenario: Move without submitting
- **WHEN** a member uses Previous, Next, the outline or Skip after saving a partial response
- **THEN** ordinary navigation follows published order, Skip seeks the next unanswered unresolved question and neither action submits anything
- **AND** the interface distinguishes a known zero total from unavailable progress

### Requirement: One response in focus
Answer SHALL prioritize one prompt, its response controls, private save feedback, navigation and one clear sharing action. It SHALL support text, single choice, multiple choice and Yes/No, a written alternative, optional explanation and attachments. It SHALL show who can read a submission before sharing and keep authoring or administration off the response surface.

#### Scenario: Reconsider an alternative
- **WHEN** a participant types an alternative, switches to a prescribed answer and switches back during the same editing session
- **THEN** the alternative remains available and switching again restores the earlier prescribed input
- **AND** explanation and files remain intact, only the active response is saved as the current draft or submitted, and the inactive input is not represented as saved

#### Scenario: Share once
- **WHEN** the participant selects Share answer after a successful private save
- **THEN** the response and selected files become visible to authorized readers only after confirmation, with a success indication and access to revision and the next unanswered question
- **AND** no final questionnaire submission is needed

#### Scenario: Read before answering
- **WHEN** someone expands discussion without submitting
- **THEN** they can read attributed answers, replies, files and prior revisions, with previous wording distinguished from current answers
- **AND** permitted replies, mentions, own revisions and comment moderation remain attached to the relevant contribution, distinct from a new follow-up

### Requirement: Safe changes of context
Changing question, task, appearance or investigation SHALL NOT silently lose pending edits, publish content or bypass conflict checks. The workspace SHALL distinguish private saving, saved, failed, stale and shared states and preserve authorized in-session recovery through short disconnects.

#### Scenario: Save fails during navigation
- **WHEN** an attachment is uploading, a private save fails or an unsaved report would be abandoned by navigation
- **THEN** the user can stay with the edit and recover or retry as applicable before leaving, without a false saved indication or accidental submission
- **AND** a reconnect restores pending work only after rechecking the same account, investigation and access

#### Scenario: Another contributor or device changes the baseline
- **WHEN** the prompt changes, another device edits the draft or a browser or MCP submission changes the member's answer while a draft is open
- **THEN** the old input is not silently discarded, rebased or sent against the new version
- **AND** the member must explicitly reconcile with current content before sharing

### Requirement: Evidence-first review
Review SHALL put the selected question's evidence and decision together, distinguish Needs review, Outstanding and All, and retain access to individual state filters. Its badge SHALL count flagged live questions, not all disagreements, responses or unread events. Authorized readers SHALL be able to identify and inspect the exact cited revisions using human-readable labels.

#### Scenario: Decide from conflicting responses
- **WHEN** two members disagree and an investigator selects current evidence
- **THEN** disagreement alone does not set a review flag or resolve the question
- **AND** the investigator can request clarification or record a written conclusion citing specific current answer revisions, with existing rationale requirements enforced

#### Scenario: Revisit changed evidence
- **WHEN** a cited answer changes after resolution
- **THEN** the original conclusion remains, the question appears once in Needs review, and its citation shows the authorized contributor label, excerpt and revision rather than a database ID
- **AND** readers can inspect the original and current answer separately; a member can reaffirm, supersede or reopen with a reason

#### Scenario: Evidence changes while selected
- **WHEN** a selected revision changes before a decision commits
- **THEN** no newer revision is silently substituted, the decision is not committed against stale evidence and the investigator can review the change before retrying

### Requirement: Contextual authoring
Review SHALL expose topic, question and follow-up creation, editing and publication to eligible members. Secondary structural and lifecycle operations SHALL remain discoverable in named contextual menus rather than repeated on every row. Shared unpublished questions SHALL be visually distinct from private answer drafts.

#### Scenario: Publish together
- **WHEN** a member drafts a parent and follow-up and opens publication
- **THEN** both are marked shared but unpublished, a missing unpublished ancestor is explained and selecting the valid group permits one publication in Active

#### Scenario: Maintain the tree
- **WHEN** a member opens a question's actions without a mouse
- **THEN** they can reach applicable edit, reorder, subtree move, revision, reopen, retirement, replacement and history actions
- **AND** changing published wording requires explicit reopening, whereas moving the question preserves its identity and answers

### Requirement: Report-first Findings
Findings SHALL open on the rendered report with authorized edit and download controls. Shared notes, evidence references, attributed revisions, immutable snapshots and comparisons SHALL remain available through contextual navigation without requiring a fixed report outline.

#### Scenario: Work from a milestone
- **WHEN** a reader opens an older snapshot, compares it with another snapshot or live state and downloads Findings
- **THEN** the selected version is clear, Markdown and PDF reflect that version, and returning to live leaves both the snapshot and current content intact

#### Scenario: Prepare findings after completion
- **WHEN** a member opens Completed with outstanding questions and no report
- **THEN** they can start Findings, consult sources and notes and capture a snapshot without editing the interview or marking questions resolved
- **AND** Archived permits reading and authorized downloads but not content editing

### Requirement: Permission-aware workspace actions
Workspace menus SHALL expose the brief, participants, sources, card links, history and settings according to existing visibility and management rules. Destructive controls SHALL be separated from routine work and retain their confirmations. Changes of access SHALL invalidate stale screens, menus, search results and cached evidence.

#### Scenario: Administer without contributing
- **WHEN** a manager who is not a member opens the workspace
- **THEN** they can read shared evidence, join and reach permitted management and lifecycle actions without contribution controls
- **AND** inviting others still requires invitation privileges, and permanent Discovery deletion remains behind Settings and typed confirmation

#### Scenario: Lose access with a panel open
- **WHEN** a user loses access to a linked card or leaves an investigation while a secondary view is open
- **THEN** inaccessible current and historical details disappear, private work is removed on membership loss and only independently authorized shared content and actions remain

### Requirement: Native and responsive hierarchy
The workspace SHALL follow Planner's account light and dark appearance, keeping the prompt visually dominant, familiar controls and concise localized labels. Icon-only controls SHALL have accessible names and discoverable explanations. Status, selection and focus SHALL be distinguishable without color alone.

#### Scenario: Desktop and narrow layouts
- **WHEN** a participant compares the same question at 1280 and 375 CSS pixels
- **THEN** the desktop topic rail becomes a Questions sheet, the three destinations and question position remain accessible, and long choices and translated labels wrap without page-level horizontal scrolling
- **AND** the keyboard does not obscure the active input or make actions unreachable

#### Scenario: Navigate by keyboard or change appearance
- **WHEN** a user opens and dismisses a sheet by keyboard, selects another question, then changes Planner's appearance
- **THEN** dismissal restores focus to the trigger, selection focuses the new prompt, and the whole workspace including open dialogs follows the account theme without resetting input or a separate theme preference
