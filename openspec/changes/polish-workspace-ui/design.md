# Design

## Context

The existing [workspace contract](../launch-planner-v0-1/workspace.md) already supports direct card links, URL filters, per-tab view memory and keyboard Move. In `board-page.tsx`, management, affiliations, fields and clipboard are separate groups above the work surface. `board-cards.tsx` opens a dialog even for a title-only card and renders persistent action buttons beside each list. `board-lists.tsx` and `card-placement-dnd.tsx` already share a drag provider, but layouts and targets are built around `before` and temporary append blocks. The CSS has horizontal overflow but not a deliberately bounded, independently scrollable card stack in each column. The existing Chromium workspace tests verify pointer and keyboard moves, conflict handling and authorization; extend them rather than starting a separate harness.

The Planka Community v2.3.1 reference is [pinned in the development guide](../../../docs/development.md#planka-community-compatibility-baseline). Its board, list and card-detail components show a horizontal lane with contextual list addition, column-local card scrolling and creation, and details separated from board chrome. The public website's live demo is Pro, so the pinned Community client is the reference for features. Use these interaction patterns only; write Planner components and styles independently.

## Goals / Non-Goals

**Goals:** Make the project-to-board-to-card path feel like one app, keep board operations close to the items they affect, and support long boards without breaking the existing placement or navigation contracts.

**Non-Goals:** A pixel-for-pixel Planka clone, a new workspace data model, a board engine replacement, new permission semantics, changes to filters or pagination contracts, or a redesign of administration and settings workflows.

## Decisions

1. **Replace the visual language; keep the navigation contracts.** Start with a warm off-white workspace, deep ink navigation, restrained blue accents, and crisp type. Use a consistent icon family and shared tokens for typography, spacing, surfaces, focus and control states; establish hierarchy through spacing and contrast, not decorative gradients or borders around every group. This direction replaces the current theme and is not constrained by its mark or palette. Keep the Planner name, project navigation, and URL-backed view/context controls. Use compact project/board tiles, an easy-to-scan board header, and progressively disclosed filters and secondary actions; show a clear indication when filters are active. On Kanban, use a stable-height viewport lane with consistent-width columns, stacked cards, independent card-scroll areas and persistent list headers/actions. Grid and List retain their current model with matching styling. Do not apply a global overflow rule that clips unrelated routes.
2. **Make frequent creation local.** Reuse the current list/card mutation helpers for inline title-first forms and preserve revision checks, idempotency, permissions and error handling. Use the existing defaults for a quick add at the end; keep a clearly labeled path to advanced creation options and carry across any title already typed. Reveal the new item when it belongs to the current view; if filters or pagination exclude it, show confirmation and a way to open or find it without silently resetting the user's view.
3. **Use one scroll strategy per active drag.** Keep `@dnd-kit/react`, its existing sensors and command pipeline. Evaluate the installed auto-scroll plugin against a horizontal lane plus nested vertical scrollports; tune it or replace just that behavior with an axis-aware controller if it cannot reliably target the correct column. Never run two auto-scrollers together. Use a lightweight drag preview and stable insertion cues without mounting a large area that shifts the layout. Resolve the visible insertion point to a real before-ID or append operation; keep it current as containers scroll. Do not invent anchors for unloaded or filtered cards. Keep drag use separate from taps, scrolling and opening a card. Preserve the existing permission checks and the captured revisions and placement versions; only acknowledge a write when confirmed.
4. **Keep the routed inspector and non-pointer alternatives.** Use a wider, better structured detail surface on desktop and a full-width card view on narrow screens. Keep the title and close action easy to reach, group metadata and actions, and preserve description drafts, URL state, back navigation and focus return. Use named controls and keyboard menus with explicit focus management. Keep Move as the non-drag path and retain action announcements. Meet visible focus and contrast expectations and avoid decorative animation when reduced motion is requested.

## Risks / Trade-offs

- Nested scrollports can compete with page scrolling or leave stale collision rectangles → scope auto-scroll to the board lane and hovered eligible card stack, and test the actual final rank after scrolling, not just an indicator or changing scroll offset.
- Filtering and paging can hide real neighbors → use validated before-IDs, preserve explicit true append, and keep the existing paged Move picker for positions not loaded in Kanban.
- Moving actions into menus can make them harder to find or cause focus loss → keep daily actions primary, give other actions explicit accessible labels, and check editor/viewer and keyboard flows when opening and closing menus and details.
- Live updates or lost access can invalidate a gesture or form → retain existing mutation conflicts, route concealment, refresh behavior and draft handling; verify cancellation and refusal paths with real browser tests.

## Migration Plan

No migration or persisted preference rewrite is needed. Roll back by restoring the prior frontend build. Record checks in this change, and use an isolated demo with synthetic data for review, not a production or restored workspace.
