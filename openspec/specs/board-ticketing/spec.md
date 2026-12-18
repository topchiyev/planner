# board-ticketing Specification

## Purpose

Give cards stable, board-local references by request type that stay tied to their issuing board and are never reassigned there, even after deletion.

## Requirements

### Requirement: Board-controlled configuration
Ticketing SHALL be off by default. Only a user authorized to change board settings SHALL be able to enable it with a nonblank prefix. Prefixes SHALL NOT be required to be unique across boards. Enabling SHALL NOT issue codes to existing cards.

#### Scenario: Enable a second board with the same prefix
- **WHEN** a project manager enables boards A and B with prefix `WS`
- **THEN** both boards accept the prefix, both start with independent sequences, and existing cards keep their IDs and have no ticket code

#### Scenario: Invalid enablement leaves the board unchanged
- **WHEN** a manager supplies a blank prefix, or a board member without settings permission attempts to enable ticketing
- **THEN** the request fails and no board settings or counters change

### Requirement: Explicit choice for each new card
Creating a card on an enabled board SHALL require an explicit choice of Generic, Feature request (FR), Change request (CR), or Bug fix request (BG). The UI SHALL ask first, with no default or remembered choice. Ticket kind SHALL be independent of the existing project/story card type. Generic SHALL have no code and consume no index.

#### Scenario: Consecutive creates through the composer
- **WHEN** an editor chooses Bug fix request and creates a card, then starts another card
- **THEN** the second composer starts unselected, even if the board has a default project/story layout; choosing Generic creates an unnumbered card

#### Scenario: Programmatic create and copy
- **WHEN** REST or MCP creates a card, or an allowed copy creates a new card on an enabled board
- **THEN** a missing or unknown choice fails without creating a card or consuming an index; an explicit choice is honored and an existing code is never copied

#### Scenario: Board without ticketing
- **WHEN** a client creates a card on an ordinary board without a ticket choice
- **THEN** it succeeds under the existing rules, without a ticket prompt or code

### Requirement: Classification is fixed at creation
A card’s ticket classification SHALL NOT change after creation, whether it is Generic, FR, CR or BG. Moving, restoring or editing the card, or changing the board’s ticketing settings, SHALL NOT reclassify it. This rule concerns ticket classification, not the existing project/story layout.

#### Scenario: An editor requests a different classification
- **WHEN** an authorized editor attempts to turn a Generic card into a bug, a bug into a change request, or a feature request into a Generic card
- **THEN** the server rejects the edit without changing the card, its code or any counter, and the UI offers no reclassification control

#### Scenario: Copying does not reclassify the source
- **WHEN** a Generic card is copied to an enabled board and Feature request is chosen for the new card
- **THEN** only the new card receives an FR code; the source remains Generic

### Requirement: Independent, durable issuance
The server SHALL assign the next positive index for the issuing board and kind. It SHALL format the code as `<prefix>-<FR|CR|BG>-<index>` with a minimum of three decimal digits. Indexes SHALL be unique within that board and kind, codes within that board only. Clients SHALL NOT assign or overwrite issued identities.

#### Scenario: Sequence scope and formatting
- **GIVEN** board A uses `WS`, last issued BG index 5, and has never issued FR or CR
- **WHEN** an editor creates a feature request, a change request, and a bug fix request
- **THEN** their codes are `WS-FR-001`, `WS-CR-001`, and `WS-BG-006`; board B with prefix `WS` can independently issue `WS-BG-001`
- **AND** the successor to `WS-BG-999` is `WS-BG-1000`, not a wrapped or truncated code

#### Scenario: Concurrent creation, failure, and restart
- **WHEN** two clients create bugs concurrently after BG index 5
- **THEN** successful creates receive indexes 6 and 7 in either order; a rolled-back create issues no ticket, and a restart resumes from the last committed index

### Requirement: Visible and stable references
Planner SHALL show the issued code on the card in board views and in card details without changing its title, URL, or permissions. Editing, reordering, archiving, restoring, changing prefix, or disabling and re-enabling ticketing SHALL NOT rewrite existing codes or reset their sequences.

#### Scenario: A reference survives configuration changes
- **WHEN** a board with `WS-BG-006` is disabled, re-enabled with prefix `OPS`, and creates its next bug
- **THEN** the original card still displays `WS-BG-006`, the new one displays `OPS-BG-007`, and Generic cards show no code

### Requirement: Moves and copies depend on the source card
Generic cards SHALL be movable and copyable within or between any boards under normal Planner permissions. A ticketed card SHALL be movable between lists on its issuing board, but SHALL NOT move to another board or be copied to any board, including its own. These rules SHALL apply to individual and bulk operations, including when ticketing is subsequently disabled.

#### Scenario: Generic transfers across board configurations
- **WHEN** an authorized editor moves a Generic card into or out of a ticket-enabled board
- **THEN** it retains its ID, remains unnumbered, and consumes no index
- **WHEN** the editor copies the Generic card instead
- **THEN** the source remains unchanged; on an enabled destination the new card requires an explicit classification, and on an ordinary destination the copy is unnumbered

#### Scenario: Same-board move of a ticket
- **WHEN** an editor moves `WS-BG-006` from Backlog to Done on its own board
- **THEN** the card keeps its ID and code and no number is issued

#### Scenario: Forbidden ticket transfer
- **WHEN** an editor tries to move a ticket to another board or copy it to any board, even as Generic or to a board with the same prefix
- **THEN** the server rejects the request without creating a copy or consuming a number; a list or batch transfer containing that ticket is rejected without partially moving its Generic cards

### Requirement: Normal deletion without number reuse
Generic and ticketed cards SHALL follow Planner’s normal permission, Trash, restore and permanent deletion rules. Restoring a ticket SHALL preserve its code. Once issued, an index and code SHALL never be reissued within their board and ticket type, even if the last or all cards of that type are permanently deleted.

#### Scenario: Delete the most recently issued bug
- **GIVEN** `WS-BG-006` is the last bug issued on a board
- **WHEN** an authorized user permanently deletes it through the normal deletion flow and later creates another bug
- **THEN** the deleted card is gone and the new bug is `WS-BG-007`, even after a restart or disabling and re-enabling ticketing; other boards and types are unaffected

#### Scenario: Restore instead of deleting
- **WHEN** an authorized user restores a ticket from Trash before permanent deletion
- **THEN** the same card returns with its original code and the counter is unchanged
