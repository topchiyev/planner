# Directed questions

## ADDED Requirements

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
