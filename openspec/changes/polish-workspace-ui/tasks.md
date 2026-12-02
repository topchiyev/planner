# Tasks

## 1. Visual redesign and navigation

- [x] 1.1 Replace the signed-in workspace visual identity with original Planner UI tokens, navigation, project tiles and board links. Verify a populated and empty project index and a project with several boards at 1440×900 and 390×844, including active state, keyboard focus, text contrast and long titles.
- [x] 1.2 Rework the board header and action hierarchy and lay out the horizontal Kanban lane with independent column scrollports, compact cards, sticky controls where useful and legible empty/loading/error states. Style Grid and List consistently. Verify visible work area, normal touch scrolling, active filter indication, access-appropriate controls and unchanged filter/view behavior in Chromium.
- [x] 1.3 Reorganize the desktop and narrow card inspector without changing its routes or data workflows. Verify deep links, opener and fallback focus, board view/filter/scroll restoration, long content, keyboard actions and draft or access-loss behavior in the existing Chromium tests.

## 2. Contextual creation and direct manipulation

- [x] 2.1 Add title-first inline card and list creation to Kanban and make secondary actions accessible through named controls. Verify default and advanced creation, title handoff, cancellation, visible success or a link when filtered out, and title retention on a server refusal; verify the viewer has no create controls.
- [x] 2.2 Improve card and list drag feedback, using stable placement cues and horizontal lane/vertical column edge scrolling with the existing placement commands. Add Chromium coverage with a wide board and a tall destination: move a card within and across lists and past both scroll edges, reorder a list past the visible columns, and assert the committed placement after reload. Verify drag cancel/outside-drop, stale placement refusal, stopping at edges, touch drag, and ordinary touch scrolling. Rerun keyboard Move and access checks.

## 3. Integrated visual review

- [x] 3.1 Build the app, run the workspace Chromium regression suite and self-check the integrated diff. Prepare a runnable browser preview using synthetic data, with a board that demonstrates both scroll axes; capture labeled desktop project/board/card and narrow board/card screenshots for side-by-side review. Verify the preview or its Orca tab is accessible before presenting it; record actual checks and any remaining acceptance items. Do not use subagents.

## Verification

- Built and typechecked on Node.js 24. Chromium exercised populated/empty projects, view and filter navigation, card focus and scroll restoration, inline and advanced creation, and permission and draft recovery. Core text/background token pairs were checked for contrast at 5.79:1 or higher.
- All 44 Chromium cases passed across the final sharded regression run and focused rerun. Two test waits were tightened during verification: retry a stale drag only once the source is re-enabled, and wait for Grid to become active before asserting its URL. The drag cases verified persisted order after reload, both scroll axes, cancellation/outside release, conflict handling and touch.
- The loopback **Website launch** preview was opened in Orca on synthetic data. At 1440×900, the board and Backlog had 1,135 px and 332 px of horizontal and vertical scroll range respectively. Captured project index, Kanban and card details at desktop, plus Kanban and card details at 390×844.
- Coordinator self-review and strict OpenSpec validation passed. No subagents, production deployment, or data/API changes. Visual acceptance remains with the user.
