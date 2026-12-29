# discovery-interviews Specification

## Purpose

Let members conduct evolving interviews, combine independent contributions into explicit conclusions and revisit earlier decisions without losing evidence.

## Requirements

### Requirement: Ordered topics and questions
Members SHALL be able to create, edit and reorder topics with titles and optional introductions, draft questions, and publish one or more questions under published ancestors in an Active Discovery. Questions SHALL have stable IDs and support nested follow-ups without a fixed level count.

#### Scenario: An interview evolves
- **WHEN** a member drafts two topics, publishes selected questions and later adds a follow-up to a follow-up
- **THEN** the interview shows only published questions with their context in the chosen order, and all members can continue collaborative authoring
- **AND** attempting to publish beneath an unpublished ancestor alone fails without partial publication

### Requirement: Revisable investigation structure
Members SHALL be able to reorder and move entire subtrees between topics or parents in the same Discovery and mark either one question or a whole branch Obsolete with a reason. Superseding a decision SHALL retain the previous conclusion and support a link to its replacement. A parent change alone SHALL NOT invalidate descendants.

#### Scenario: Pricing is no longer relevant
- **WHEN** the team changes from per-event pricing to subscriptions, moves an applicable exemptions question elsewhere, retires the pricing subtree and publishes subscription questions
- **THEN** the moved question keeps its ID, answers and state, retired items leave active progress and their collapsed history remains inspectable with the reason and replacement
- **AND** unaffected branches remain unchanged

#### Scenario: Retire only a parent
- **WHEN** a member marks a single parent obsolete without retiring its children
- **THEN** live descendants remain reachable with their context and count toward progress

#### Scenario: Invalid move
- **WHEN** a move would make a question its own ancestor, cross discoveries or hide a published question under a draft
- **THEN** it fails without changing any position, state or evidence

### Requirement: Flexible response types
Questions SHALL support free text, single choice, multiple choice and Yes/No. Every type SHALL support optional explanation, files and a written alternative instead of a prescribed value, including uncertainty. No participant SHALL be required to respond to every question.

#### Scenario: None of the options fit
- **WHEN** a respondent supplies an alternative, explanation and attachment instead of choosing Yes or No
- **THEN** the submission is accepted as an answer and other members can read the contribution and open the file

#### Scenario: Validate the question as published
- **WHEN** someone selects two values for single choice, unknown options or submits against an outdated question revision
- **THEN** Planner explains the conflict without recording a misleading answer or discarding their draft
- **AND** multiple valid selections for a multiple-choice question and a free-text response are accepted

### Requirement: Resumable individual contributions
Members SHALL be able to enter a focused interview directly, skip questions, move in either direction and submit individual answers in any order. Unsubmitted drafts SHALL autosave privately and resume across devices. Submitted responses SHALL be visible immediately upon retrieval to all authorized readers, without first submitting one's own.

#### Scenario: Return on a different device
- **WHEN** a respondent types a partial answer, waits for saved status, skips ahead and signs in on another device
- **THEN** the draft is available to that respondent alone and does not change progress, generate notifications or appear in shared history, snapshots or exports
- **AND** the member can submit a different answer first without completing a questionnaire

#### Scenario: Multiple contributors
- **WHEN** two members answer the same question independently
- **THEN** both answers are shown with author and time, and either respondent can revise only their own answer
- **AND** revisions preserve prior content, files and the question wording and options originally answered

#### Scenario: Keyboard and narrow screen
- **WHEN** a participant opens a deep question on a narrow device or uses only a keyboard
- **THEN** the context, contributions, save state, navigation and submit controls remain reachable with readable layout and visible focus

### Requirement: Discussion under individual answers
Members SHALL be able to comment on a specific answer and mention other members. Only the contributing member SHALL be able to edit their comment. Authors and project managers SHALL be able to remove comments from the current discussion without rewriting history.

#### Scenario: Discussion versus follow-up
- **WHEN** a colleague comments on an answer and another member creates a child question for a substantive follow-up
- **THEN** the comment stays under the answer, only the child adds to question progress and the original author cannot edit the colleague's comment
- **AND** moderation records who removed a comment without attributing new words to the commenter

### Requirement: Evidence-based question lifecycle
Each question SHALL have one state: Draft, Open, Answered, Needs clarification, Resolved or Obsolete. Publication opens a draft; an initial response answers an open question. Members SHALL explicitly request clarification, resolve with a written conclusion and supporting evidence, reopen or retire. New or revised answers to resolved questions SHALL flag review without erasing or silently changing the conclusion.

#### Scenario: Several answers, no consensus
- **WHEN** respondents disagree about late applications
- **THEN** the question is Answered, not Resolved, and a member can mark Needs clarification with a reason and ask a targeted child question
- **AND** no reply automatically settles the disagreement

#### Scenario: Revisit a decision
- **WHEN** a member resolves a question citing response revisions and a respondent later changes their answer
- **THEN** the conclusion and cited versions remain available, the question appears in the review queue and a member can reaffirm, supersede or reopen with a recorded reason
- **AND** reopening an unchanged question returns it to Answered if it has current answers, otherwise to Open

#### Scenario: The question itself changes
- **WHEN** a member replaces a published prompt, response type or option set
- **THEN** the change requires explicit reopening as a new revision in Open, and historical answers and conclusions remain attached to the wording they addressed
- **AND** only answers to the new revision count toward its status; a move or reorder alone does not reset answers

### Requirement: Question-based progress
Topic and investigation progress SHALL count each published non-obsolete question once, show resolved versus total, and distinguish unanswered, answered, clarification and review work independently of member count.

#### Scenario: Five people and ten questions
- **WHEN** five members contribute to ten published questions with six resolved, two answered, one needing clarification and one open, plus additional drafts and obsolete branches
- **THEN** progress is six of ten and the outstanding categories show two, one and one respectively, not fifty expected responses
- **AND** review flags are visible separately without double-counting questions

### Requirement: Expected respondents
Any member entitled to author questions SHALL be able to direct a draft or an unresolved published question to one or more active Discovery members or invite Everyone. Targeting SHALL neither change visibility nor restrict voluntary participation. It SHALL NOT confer membership, authority or access to private work.

#### Scenario: Prepare seven questions
- **WHEN** a member directs seven existing unpublished questions to one participant in a Draft Discovery
- **THEN** the questions keep their IDs, wording, order and unpublished state, and shared readers can inspect the targets
- **AND** nobody is notified or given extra rights; only a manager can activate the Discovery

#### Scenario: Validate the audience
- **WHEN** a selection is empty in selected mode, duplicated, stale, inactive, unknown or includes someone outside this Discovery
- **THEN** the write or publication fails without committing any part or expanding the audience
- **AND** a project reader who has not joined cannot direct or answer a question

#### Scenario: Change responsibility only
- **WHEN** a member changes respondents on an unresolved question in an Active Discovery
- **THEN** only the expected set changes; current answers, prompt version, private drafts, evidence, placement and question state are preserved
- **AND** resolved and obsolete questions, Completed and Archived investigations reject retargeting

#### Scenario: A respondent leaves
- **WHEN** a selected person leaves, loses their account or becomes inactive
- **THEN** the unavailable selection is flagged for correction, not counted as pending work for an eligible person and never treated as Everyone or as a completed response
- **AND** existing evidence is retained, no other member inherits the request and a new membership does not revive an old request

### Requirement: Topic defaults and explicit exceptions
A topic SHALL default to Everyone unless directed. An inheriting draft SHALL use its current topic's default until publication. Publication SHALL fix the effective audience for that wording and subsequent reopening unless deliberately changed. A question-level choice SHALL override inheritance, including an explicit Everyone choice.

#### Scenario: Independent overrides
- **WHEN** a topic changes from one expected respondent to another
- **THEN** its inheriting drafts, including nested follow-ups, reflect the new default, while explicitly open or selected drafts and published questions do not change
- **AND** an author can restore inheritance on a draft and see the resulting names before publishing

#### Scenario: Move a branch
- **WHEN** a branch moves to a different topic
- **THEN** inheriting drafts follow the destination topic, not the parent question's audience, and published questions retain their respondents and responses

#### Scenario: Existing work and older callers
- **WHEN** a pre-upgrade question has no targeting data, or an older caller edits wording without specifying respondents
- **THEN** an existing untargeted question remains open to Everyone and an existing selection is not erased
- **AND** new questions without an override use the topic default, which is Everyone for unchanged topics

### Requirement: Response coverage independent of decisions
A directed question SHALL show expected names, who has answered, who is outstanding and whether none, some or all expected respondents have answered the current wording. Only a submitted answer by the expected person counts, once per person. Coverage SHALL NOT replace question state, multiply shared progress or gate an evidence-based decision.

#### Scenario: Volunteer and revision
- **WHEN** a volunteer answers a question directed to Alex and Sam, Alex submits and revises an answer, and Sam saves a private draft
- **THEN** the question is Answered, coverage is one of two, only Sam is outstanding and neither the draft nor its existence is disclosed
- **AND** Sam's submission brings coverage to two of two without automatically resolving the question

#### Scenario: Retarget, resolve and reopen
- **WHEN** an existing voluntary respondent becomes expected
- **THEN** their current submitted answer counts immediately and removed respondents' contributions remain available
- **AND** resolving with partial coverage ends active requests without fabricating replies; unchanged reopening reuses current answers, while a new prompt version requires fresh answers

#### Scenario: Everyone is invited
- **WHEN** a question is open to Everyone
- **THEN** it invites voluntary answers without enumerating missing members or creating a per-member denominator
- **AND** each published non-obsolete question still contributes exactly once to shared progress

### Requirement: Directed clarification
A member SHALL be able to ask specific eligible respondents for clarification with a reason, independently of the original audience. A request SHALL require a subsequent shared answer or revision by each requested person to satisfy that person's follow-up. Previous answers, comments, mentions and private drafts SHALL NOT satisfy a new request.

#### Scenario: Conflicting answers
- **WHEN** Alex and Sam disagree and a member asks only Sam for clarification
- **THEN** both earlier answers remain visible, only Sam has a new request and the reason is visible to the shared audience
- **AND** Sam's next answer revision satisfies the request without resolving the disagreement or changing the primary expected set

#### Scenario: Replace or close a request
- **WHEN** a member explicitly replaces the clarification request, resolves, retires or reopens the question
- **THEN** the previous round no longer contributes pending work but its request and evidence remain in history
- **AND** a new directed round starts from the responses current at that request; undirected clarification remains available without creating individual obligations
