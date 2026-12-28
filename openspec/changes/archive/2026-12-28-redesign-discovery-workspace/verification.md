# Verification — Discovery workspace redesign

Working tree based on `70d0ab7` (2026-12-28). This extends the completed, unarchived
`add-discovery-module`; it neither supersedes its permissions nor synchronizes its
specifications. Tested on Linux, Node 24, MongoDB 8 on a dedicated local replica
set and Playwright Chromium. The production-mode application used a separate
database, file directory and synthetic accounts. No production service, ticket
or real registration material was used.

## Integrated journeys

| Entry / stimulus | Observed result |
| --- | --- |
| Regional Athletics, login via a targeted Answer URL as a Discovery-only member | Returned to the exact question, not the first unanswered one. A forbidden project and its card data were absent. Keyboard and touch navigation, search with no results, Escape, return focus and Back worked. A manager could search for Harbor Bikes, open its boardless project and return to My Discoveries. Both Project and Story layouts exposed the permitted link. |
| Active member, 101 saved responses in reverse outline order | Chromium sent two distinct Sails continuation queries after the first page of 50. The first outline question (last by ID) resumed with the correct text. Re-selecting Answer was a no-op; explicitly discarding a new edit left the acknowledged value unchanged after the debounce. |
| Race-day registration, two independent browser sessions and the same user's OAuth MCP grant | Switched Yes/Other/No/Other without losing the alternative. The acknowledged response, explanation and staged file resumed on the second device with no inactive choice in the payload. Busy upload blocked navigation. Skip, stay, discard, Back and a competing save preserved the winning draft. MCP answered without consuming it. After **Keep my draft**, Share revision updated a second account without moving the respondent. The other account downloaded the exact file bytes, commented and mentioned the author; the author could not edit that comment. |
| Harbor Bikes, two contributors, an open Review decision | Revising selected evidence unchecked it, preserved the conclusion and prevented saving. Explicit reselection committed the exact answer revision. A further answer revision flagged the decision; the original quotation and newer text remained independently readable. |
| Desktop Review preparation and revision | An unpublished question and child remained shared in Draft. Activation enabled publication. Selecting only the child was refused; a three-question group generated one publication alert with count three. Moving a subtree, retiring the parent with a replacement, following the replacement and confirming new wording preserved both versions in question history over the real socket. |
| Mobile Findings, compare Kickoff with live, read snapshot, return to current | Comparison showed changes. Live Markdown/PDF (496 / 18,668 bytes) and snapshot Markdown/PDF (136 / 16,371 bytes) differed; both PDFs had the PDF signature. The live decision was not synthesized into the report. Returning restored the live editor. |
| Membership and lifecycle | After leaving, a manager could read the member's submitted answer but had no editor. Rejoining restored it. Removing a member during revision with a menu open removed the menu, answer and editor and denied draft access. Upload, detach and replacement worked in Active; completion removed upload and detach. |
| Concurrent changes during editing | Another author created the first question while a question form was dirty. The local form remained visible and stale until confirmed discard. A refresh during typing after outline search kept focus in Answer. Retiring a question preserved an unrelated unsaved brief and provided a route to that exact obsolete question in Review. |

## Screens and independent review

- Compared the five [approved references](references/) with settled, production-built
  Chromium captures: 1280 × 830 and 375 × 810, both system-resolved account themes.
  Answer, Review, Findings and workspace More were checked in both sizes and themes.
  The local comparison gallery pairs the reference and real application, then the
  light and dark states. The real header uses Planner branding, real prompts in the
  rail, and initials for accounts without photos. Only the focused prompt uses the
  local Source Serif 4 font; observed font requests stayed local.
- Verified keyboard focus in the question sheet, on selected headings, in Findings
  and in the decision editor. Tested a ten-response Review fixture, a 375 × 440
  reduced viewport and 320 CSS-pixel reflow in German, French, Russian and Ukrainian.
  These are browser simulations, not physical-device or screen-reader tests.
- UI/UX Expert: **pass** after explicit disclosure of members and full project readers,
  keeping Review actions alongside long evidence, restoring visible keyboard focus
  and strengthening field borders. Also applied the nonblocking border suggestion to
  search, secondary inputs and Findings. The final scoped mix (65% field border,
  35% muted text) exceeds 3:1 against canvas, field, column and surface in both themes.
- Independent engineering review: six findings fixed and rechecked (Sails GET query
  transport, code-only unauthorized responses, retirement during unrelated edits,
  base-path inbox links, pending decision edits and same-target discard). Three
  follow-up findings on first-question concurrency, dialog typing during a save and
  search focus were fixed and approved on targeted recheck. The reviews were read-only;
  the Coordinator ran the integrated journeys and regression suites.

## Reproduction and outcomes

Run from the repository root with installed dependencies, Chromium and isolated
test services. The acceptance command expects a disposable Planner with a demo
account, not the owner's preview or a production instance.

| Check | Result |
| --- | --- |
| `MONGODB_TEST_URI=<isolated-replica-set-uri> npm run server:test` (server phase of `npm test`) | 268 passed. Includes session-only owner projection, strict paging, consumed counters, loss of membership between pages, same-account MCP isolation, notification, historical authorization, storage and project deletion checks. |
| `npm run client:test` | 61 passed across 9 Jest suites including 15 Knowledge cases. A first integrated run caught translation drift from parallel edits; the rerun includes corrected keys and Russian/Ukrainian plural forms. |
| `cd client && node --test --test-concurrency=2 src/components/discovery/*.browser.mjs` | 47 passed in Chromium. Controlled providers exercise reconnect and conflict timing, late and denied responses, session expiry, history pagination, guarded navigation, Review and administration. Real socket and storage checks above complement these fixtures. |
| `BASE_URL=<isolated-url> TIMEOUT=20000 PLAYWRIGHT_SLOW_MO=180 npm run test:acceptance --prefix client` | 16 scenarios / 108 steps passed: appearance, IME, login and ticketing. Repeated test sign-ins hit the login limiter on earlier attempts. The passing run used a separate local database and process with test-only per-identifier/IP budgets of 80/100. No defaults changed. |
| `npm run lint`, `npm run client:locales:check`, `git diff --check` | Passed. Discovery label and interpolation checks are in Jest, separate from the core/login checker. |
| `INDEX_FORMAT=ejs npm run client:build` | Passed. The local preview served the built entry `index-BdHeHdbr.js`. Existing dependency, CSS/bundling and chunk size warnings remain nonblocking. |
| `openspec validate --all --strict` | Six items passed, no failures. |

## Follow-up — separate Close from Review actions

Owner feedback identified Close blending into the action list. Review dialogs
now have a labeled 44 × 44 close icon in a fixed header, with a divider and a
separate scrolling body. The targeted Chromium Review suite passed 11/11,
including desktop and mobile positioning, focus return and declining/accepting
discard. Component ESLint, production build and whitespace checks passed.
Verified the rebuilt preview (`index-FhzPQ0bi.js`) in Orca on the topic actions,
publication and follow-up dialogs. The full-suite totals above precede this
follow-up.

## Follow-up — keep reorder arrows together

Grouped the question and topic arrows at the right of each Position row in
the Review actions menu. All 12 Review browser tests passed, including a new
1280/375/320px layout regression and the existing keyboard reorder coverage.
Component ESLint, formatting, build and whitespace checks passed. Verified both
rows in the rebuilt Orca preview (`index-CtBH6AYi.js`): each pair has two
44px targets with a 4px gap.

## v1.2.0 pre-push checks

After both layout fixes, all 49 focused Chromium tests and all 61 Jest tests
passed. Full lint, locale checks, strict OpenSpec validation and the production
client build passed. The new build entry is `index-BIaSZysS.js`. The 269-test
server run followed the MCP source-detachment change and preceded the version
bump. The earlier acceptance run was not repeated for the final layout fixes.

Local run evidence (temporary, not required by the app) is in
`/tmp/planner-fieldwork.UkDAEB4R/`: `alltest1` (server section), `final-jest`,
`browser8`, `lint7`, `build8`, `accept8`, `shell2`, `athlete1` (through share),
`discussion1` (download and reply after correcting a collapsed-summary test selector),
`pagination1`, `author2`, `harbor3`, `rights8`, `race8`, `ux8`, `gallery/index.html`,
`uxreview2.log`, `engineering2.log` and `engineering3.log`. The two-project owner
preview is a fresh seed separate from the automation fixtures.

Not exercised: physical mobile input methods, assistive-technology announcement
quality, live S3, or production deployment. Browser coverage is Chromium, not a
cross-engine certification. Owner acceptance, commit/push, baseline sync,
archival, versioning and deployment are separate decisions.
