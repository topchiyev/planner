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

### Requirement: Recognizable participant avatars
Discovery SHALL show the participant’s Planner photo in existing identity circles when available, with Planner-sized round crops and a same-size initials fallback. Images SHALL supplement rather than replace names, labels and controls.

#### Scenario: Recognize participants at a glance
- **WHEN** a desktop reader opens a Discovery with six participants, some with uploaded photos and some without
- **THEN** the participant button shows the first four in order at 28px and a +2 count
- **AND** opening Members shows 32px circles beside names without obscuring role descriptions or actions

#### Scenario: Identify answer authors by account
- **WHEN** two people with the same name answer a question and one contributes again
- **THEN** the Answer discussion summary shows each account once among the first three distinct named participant authors in answer order at 24px
- **AND** Review pairs each response with the correct 32px circle and author label without changing evidence selection

#### Scenario: Fall back without a broken or misleading image
- **WHEN** an image fails to load or no permitted image is available
- **THEN** the circle shows initials from the visible name or a neutral mark for an unknown author without shifting surrounding content
- **AND** a later valid replacement image can appear without displaying the previous author’s photo

#### Scenario: Keep compact layouts accessible
- **WHEN** a reader uses a phone in either theme
- **THEN** compact layouts continue to hide the two stacks at their existing breakpoints while Members and Review retain their row avatars
- **AND** the photos add no duplicate accessible names or keyboard stops and do not shrink touch controls
