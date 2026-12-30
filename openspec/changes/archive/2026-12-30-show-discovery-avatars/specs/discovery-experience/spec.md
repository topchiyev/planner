# Spec Delta

## ADDED Requirements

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
