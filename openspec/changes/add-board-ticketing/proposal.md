# Proposal: Board ticketing

## Why

Teams need short, stable references for feature requests, change requests, and bugs without managing a spreadsheet or leaving their board. A reference identifies a ticket within its issuing board, not across Planner.

## What Changes

- Add an optional board setting that requires a prefix. Boards can share prefixes. Existing boards start with ticketing off; enabling does not number existing cards.
- On an enabled board, explicitly choose **Generic**, **Feature request (FR)**, **Change request (CR)**, or **Bug fix request (BG)** before creating each card. This is separate from the existing project/story card layout. Generic has no ticket number. The choice is final for that card: it cannot be promoted, demoted, or switched to another request type.
- Maintain three independent sequences per board in Planner’s existing MongoDB. With prefix `WS` and last bug number 5, the next bug is `WS-BG-006`. Show the assigned code on the card and in its details; do not create a separate ticket view.
- **BREAKING for creation on enabled boards:** reject creates without a choice. A copy of a Generic card is a new card and follows the destination’s creation rules; moving a card is not creation.
- Generic cards, including unnumbered pre-existing cards, may be moved or copied between any boards and deleted under normal Planner permissions. A ticketed card may move between lists of its issuing board, but cannot move to another board or be copied anywhere, even within its board. Apply these rules to UI, REST, MCP and bulk actions.
- Both kinds follow normal archive, Trash, restore and permanent deletion rules. Deleting a ticket permanently retires its board/type index and code; its sequence never rewinds, even after disabling and re-enabling ticketing.

## Capabilities

### New Capabilities
- `board-ticketing`: Board-level configuration, explicit classification, board/type-local issuance, display, transfer rules, and non-reuse of issued numbers.

### Modified Capabilities
None. The active MCP change is an integration surface, not a new ticket-management API.

## Impact

Board settings; card creation, duplication, placement and deletion paths; MongoDB schema/index initialization; card and board payloads, realtime events, REST documentation and MCP tools; client settings, composer and card views. No new database service, global prefix registry, ticket-list screen, or retroactive conversion is required.
