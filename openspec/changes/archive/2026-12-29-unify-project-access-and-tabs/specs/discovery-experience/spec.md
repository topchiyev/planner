# Discovery experience

## MODIFIED Requirements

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
