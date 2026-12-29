# project-navigation Specification

## Purpose

Let people open, create and organize the work they can access from one project tab bar, regardless of whether it is a board or a Discovery.

## Requirements

### Requirement: One project strip
Every project workspace SHALL show one ordered strip containing exactly one named link per readable board or Discovery in that project. A Discovery SHALL be distinguishable by a compact compass and accessible type. Planner SHALL indicate the current item, retain authorized unread cues and omit the aggregate Discoveries tab, global My Discoveries button and separate header switcher.

#### Scenario: Switch between peers
- **WHEN** a user opens Event setup, Registration and Results in turn, where Registration is a Discovery between two boards
- **THEN** the same strip remains available, each link opens its own stable URL directly and exactly one item is current
- **AND** board and card routes select their board; all Discovery tasks select their investigation without showing board tools

#### Scenario: Identical names and restricted items
- **WHEN** a project contains a board and a Discovery both named Registration and a third inaccessible item
- **THEN** name and type distinguish the two accessible links visually and to assistive technology; the third leaves no gap, counter or hidden label

#### Scenario: A teammate changes the project
- **WHEN** an item is renamed, added, reordered, archived, removed or becomes inaccessible while someone is viewing the project
- **THEN** authorized changes appear without reload, readable archived investigations remain reachable and an unaffected active editor is not remounted
- **AND** loss of the current item clears inaccessible state and offers a safe return without redirecting input to a different item

### Requirement: Entry by project or direct link
Home SHALL list each accessible project once, including projects reached only by Discovery membership. Untargeted project entry SHALL open the first accessible item in project order after authorization resolves, or show an empty project when none exist. Direct authorized destinations SHALL take precedence.

#### Scenario: Enter without a board
- **WHEN** someone invited only to Registration opens Home or follows a direct project link
- **THEN** they can reach Registration with only the project's name and identity, without a board, management controls or unrelated metadata

#### Scenario: Empty or unavailable
- **WHEN** a manager opens a new project with no entries
- **THEN** the strip offers the creation menu and the empty state explains how to start, without a duplicate button or an instruction to select a board
- **WHEN** the authorized index is loading, has failed or project access is absent
- **THEN** Planner distinguishes loading, retry and unavailable states without declaring an empty project or navigating to a guessed item

#### Scenario: Delete the selected Discovery
- **WHEN** a manager successfully deletes the selected Discovery
- **THEN** Planner replaces the deleted location with the first remaining readable tab in fresh project order or stays on the project with its creation menu when empty
- **AND** if the project is no longer available Planner returns to Home; a temporary loading error offers retry
- **AND** a failed deletion does not redirect and an external removal does not automatically open a different editor

#### Scenario: Preserve context
- **WHEN** a user follows a card, notification, invitation or bookmarked question, or uses Back or Forward
- **THEN** the addressed item and context win over project defaults, even after reordering or a delayed response
- **AND** pending or failed edits and in-flight work retain the existing stay, recover or explicitly discard protections; selecting the current item does not reset work

### Requirement: One creation menu
The project manager's **+** SHALL offer exactly **Create board** and **Create discovery**. It SHALL be available even without boards, from a Discovery and outside board edit mode. Neither the menu nor direct calls SHALL let a nonmanager create either item.

#### Scenario: Create either kind first or next
- **WHEN** a manager chooses either action and submits the corresponding valid form
- **THEN** the new item is appended once to that project, selected and revealed after confirmation, without creating an item of the other kind
- **AND** creating a Discovery keeps its brief, automatic creator membership and Draft entry in Review; board creation retains its board options

#### Scenario: Cancel, fail or lose rights
- **WHEN** a user dismisses the menu or cancels an unsubmitted form
- **THEN** the prior item and state remain, focus returns to the trigger and nothing is created
- **WHEN** submission fails or rights change
- **THEN** no phantom tab appears; recoverable errors preserve authorized input for retry, pending submissions cannot double-submit, and denied controls disappear

#### Scenario: Lost creation response
- **WHEN** another manager creates a same-name item while the first manager retries an uncertain creation within 24 hours
- **THEN** an authorized identical retry resolves to the first manager's exact committed item without a duplicate tab or side effects
- **AND** changed input with the same operation key or lost access cannot create another item or disclose a restricted result

### Requirement: Stable mixed ordering
Project managers SHALL be able to reorder boards and Discoveries together for the project. Initially existing boards SHALL retain relative order followed by existing Discoveries in stable ID order. New work SHALL append by default regardless of creation channel. Reordering SHALL NOT change investigation content, publication state, tickets or memberships.

#### Scenario: Reorder across types
- **WHEN** a manager moves Registration between Event setup and Results and another reader refreshes or reconnects
- **THEN** both see that order filtered to their rights, and the active route, content revisions and unread state are unchanged

#### Scenario: Edit after moving
- **WHEN** a contributor saves new work or a manager changes a Discovery title after a tab move
- **THEN** the tab retains its place and neither current details, history, snapshots nor MCP results expose internal navigation metadata

#### Scenario: Concurrent change
- **WHEN** a reorder uses a stale order, inaccessible item or item from another project
- **THEN** Planner refuses the move, refreshes the authorized order and neither drops nor duplicates items or reveals unavailable entries

### Requirement: Accessible project controls
The strip and creation menu SHALL work with keyboard, pointer and touch in both Planner themes. Selection, type and focus SHALL be perceivable without color alone. Overflow SHALL stay within the strip, keeping the active item discoverable and the creation trigger reachable.

#### Scenario: Many long titles on a phone
- **WHEN** a user switches items at 320 or 375 CSS pixels with long translated labels, favorites visible and many tabs
- **THEN** the selected tab is brought into view, full names remain discoverable, and content, menu and task controls stay reachable without horizontal page scroll

#### Scenario: Use a keyboard
- **WHEN** a keyboard user navigates links, opens the named creation control, dismisses its menu with Escape or reorders items without a pointer
- **THEN** focus remains visible, cancellation restores focus, and the user can achieve the same order and destinations as through pointer controls
