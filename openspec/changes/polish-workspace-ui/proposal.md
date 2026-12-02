# Proposal

## Why

Planner already supports the core Kanban workflows, but its working screens give management controls as much visual weight as the work itself. Make projects easier to scan, give boards more room for cards, and make moving work feel as direct and predictable as it does in Planka.

## What Changes

- Replace the current visual identity across the signed-in workspace shell, project index, project boards, board views, and card details. Keep the Planner name, but design a new palette, typography, icon treatment, and component language. Prioritize readable titles, clear active states, and a compact layout that leaves room for work on desktop and narrow screens.
- Put **Add card** in its list and **Add list** at the end of the board. Support quick title-first creation while retaining existing creation options. Group secondary actions without hiding essential actions or permission-dependent states.
- Make Kanban a horizontally scrolling work surface with independently scrollable long lists. Give card and list drags visible placement feedback and edge auto-scroll so destinations outside the initial viewport can be reached without releasing the item.
- Keep keyboard Move, focus return, direct card links, search, filters, alternate views, archive and trash workflows, and existing access and live updates intact.

## Capabilities

### New Capabilities

- `kanban-workspace`: No synced main spec exists yet. Reuse the capability path defined by the active `launch-planner-v0-1` change and add presentation, contextual creation and drag/scroll requirements without replacing its requirements.

### Modified Capabilities

None in the synced main specs.

## Impact

- React frontend and Chromium workspace coverage; reuse the current drag-and-drop integration and workspace commands. No API, persistence, authorization, migration, or deployment behavior changes.
- Planka Community is an interaction reference, not a reskin or a commitment to feature parity. Keep the Planner name and design a fresh visual identity; do not copy upstream code, visual assets or styles. No new account, admin or integration workflows.
