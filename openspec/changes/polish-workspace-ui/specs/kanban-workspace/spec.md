# Kanban workspace presentation

## Purpose

Give teams familiar kanban and collaboration workflows in a self-hosted application with its own visual identity.

## ADDED Requirements

### Requirement: Board-first workspace presentation
Planner SHALL use a new, cohesive visual identity for project navigation, board content, and card details while keeping the Planner name. The active project, board context and view SHALL be distinguishable without relying on color alone. Primary actions SHALL remain visible where they apply; secondary actions SHALL be available through named controls.

#### Scenario: Find work from the project index
- **WHEN** a user opens an authorized project and switches between its boards and board views
- **THEN** the current location and view are clear, and search, filters and card content remain accessible without opening management controls.

#### Scenario: Open a card on desktop and narrow screens
- **WHEN** a user opens a card from the board or a direct link
- **THEN** the title, close control and permitted card actions are discoverable, and content can be read and edited without scrolling the whole page sideways.
- **AND** closing a card opened from the board returns focus to its card link when still available and preserves the board view, filters and available scroll position; otherwise focus returns to the board heading.

#### Scenario: Work with permission and empty states
- **WHEN** a viewer opens a board without edit access, or a user's current filter matches no cards
- **THEN** the viewer sees usable content and permitted actions without edit-only controls, and a no-match state is distinguishable from an empty board or a read failure.

### Requirement: In-context Kanban creation
Planner SHALL let an authorized editor add a card from its destination column and add a list from the end of the Kanban lane without leaving the board. Common defaults SHALL be usable with title-only input, and existing type and placement choices SHALL remain available where permitted.

#### Scenario: Add work directly on the board
- **WHEN** an editor activates Add card in an eligible list or Add list at the end of the lane
- **THEN** the title input receives focus and a successful quick add keeps the editor on the board and shows the item in the selected list or at the end of the lane when included in the current view.
- **AND** if current filters or pagination hide the new item, Planner confirms creation and offers a way to find it without clearing the current view.
- **AND** cancel makes no change; a rejected write gives feedback without erasing the unsaved title or pretending the item was created.

### Requirement: Scroll-aware Kanban placement
Planner SHALL support direct pointer drag for eligible lists and cards with a visible insertion cue at the current valid destination. During a drag, the board lane SHALL auto-scroll at its horizontal edges, and the column under a dragged card SHALL auto-scroll at its vertical edges when more content is available. Drag scrolling SHALL stop when the pointer leaves the edge, the limit is reached, or the drag ends.

#### Scenario: Drop a card beyond the initial viewport
- **GIVEN** a board that extends beyond the viewport and a destination column with off-screen loaded cards
- **WHEN** an editor holds a dragged card near the board edge, then near the destination column's vertical edge
- **THEN** the lane and column expose the off-screen targets without a second gesture, and dropping on the displayed insertion point saves the indicated placement.

#### Scenario: Reorder or cancel a list drag
- **WHEN** an editor drags a list beyond the visible columns and drops at a valid insertion point
- **THEN** the list is saved at that position, and reloading reflects the same order.
- **AND** canceling or releasing outside valid targets stops scrolling, removes drag feedback and leaves the saved order unchanged.

#### Scenario: Use a touch screen or keyboard instead
- **WHEN** an editor swipes a narrow board without picking up a drag handle, drags from a handle with touch, or opens Move from the keyboard
- **THEN** ordinary scrolling remains available, touch dragging can reach eligible destinations, and keyboard Move can place the same item without pointer input and announces the result.

#### Scenario: Drop after the board changes
- **WHEN** an editor attempts to drop on a target that became stale or unauthorized during the drag
- **THEN** the interface does not claim success for a rejected move and refreshes or conceals affected content under the existing access rules.
