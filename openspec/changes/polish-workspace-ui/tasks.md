# Tasks

## 1. Visual redesign and navigation

- [ ] 1.1 Replace the signed-in workspace visual identity with original Planner UI tokens, navigation, project tiles and board links. Verify a populated and empty project index and a project with several boards at 1440×900 and 390×844, including active state, keyboard focus, text contrast and long titles.
- [ ] 1.2 Rework the board header and action hierarchy and lay out the horizontal Kanban lane with independent column scrollports, compact cards, sticky controls where useful and legible empty/loading/error states. Style Grid and List consistently. Verify visible work area, normal touch scrolling, active filter indication, access-appropriate controls and unchanged filter/view behavior in Chromium.
- [ ] 1.3 Reorganize the desktop and narrow card inspector without changing its routes or data workflows. Verify deep links, opener and fallback focus, board view/filter/scroll restoration, long content, keyboard actions and draft or access-loss behavior in the existing Chromium tests.

## 2. Contextual creation and direct manipulation

- [ ] 2.1 Add title-first inline card and list creation to Kanban and make secondary actions accessible through named controls. Verify default and advanced creation, title handoff, cancellation, visible success or a link when filtered out, and title retention on a server refusal; verify the viewer has no create controls.
- [ ] 2.2 Improve card and list drag feedback, using stable placement cues and horizontal lane/vertical column edge scrolling with the existing placement commands. Add Chromium coverage with a wide board and a tall destination: move a card within and across lists and past both scroll edges, reorder a list past the visible columns, and assert the committed placement after reload. Verify drag cancel/outside-drop, stale placement refusal, stopping at edges, touch drag, and ordinary touch scrolling. Rerun keyboard Move and access checks.

## 3. Integrated visual review

- [ ] 3.1 Build the app, run the workspace Chromium regression suite and self-check the integrated diff. Prepare a runnable browser preview using synthetic data, with a board that demonstrates both scroll axes; capture labeled desktop project/board/card and narrow board/card screenshots for side-by-side review. Verify the preview or its Orca tab is accessible before presenting it; record actual checks and any remaining acceptance items. Do not use subagents.
