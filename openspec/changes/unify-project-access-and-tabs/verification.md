# Unified projects and tabs — implementation verification

Base: `1551cd72861564b15291bdd702002a0e0ff3686a`, uncommitted local implementation. The development checks used synthetic local projects, disposable databases or a private copy of test files. The separately approved v1.3.0 rollout and subsequent local follow-up are distinguished below.

## Upgrade and recovery

- Started the previous v1.2.0 build with a dedicated loopback MongoDB replica set. Seeded Regional Athletics and Harbor Bikes: two managers, two boards, three investigations (including one archived), scoped accounts, a saved private draft and historical attachment bytes after source detachment.
- Stopped the application, backed up 276 rows across 50 collections and matching files/configuration, checked 52 checksums and restored independent rollback and upgrade databases. Booted the old release against the rollback copy. It still denied the unrelated administrator access to the private project.
- Read-only review reported one affected project, five missing ranks and the obsolete index. An unacknowledged apply and normal startup both refused; a repeat check was unchanged. Applied only the reviewed synthetic fingerprint and acknowledgement. Post-check: complete, no old owner index, no missing ranks. Compared 160 selected records including all project, board, membership, investigation, version, draft, file and card rows, excluding only retired/new internal metadata. Repeated the restore/upgrade on another isolated database.
- Verified board-first order, administrator reads, separate board-only and Discovery-only access, manager-only actions, deletion guards on both projects, archived state, draft isolation, unchanged ticket NC-FR-001, revision 53 and exact historical file bytes.
- The operational gate is documented in README.md. Production needs its **own** reviewed report, authorized administrator-read acknowledgement and coordinated backup. Recovery requires the matching application, database, files and configuration.

## Engineering and interaction evidence

- Server: `npm run server:test` against the dedicated replica set — 326 passing. Includes direct and socket project requests, manager replacement/rollback, concurrent deletion and first creation, subscription delivery, MCP HTTP and stdio, scoped reads and mixed placement. Server lint and Swagger generation passed.
- Planka: 23/23 tests with `PLANNER_TEST_MONGODB` enabled. Full local Compose rehearsal used Planka 2.3.1, the locally installed PostgreSQL 16 Alpine image and disposable bind storage instead of the default PostgreSQL 17/named volume. Passed refusal, capture-bound acknowledgement, interrupted publication and startup recovery, TOTP login, copied media, unchanged source checks and independent writes. PostgreSQL 17 with named-volume storage was not run.
- Real browser: created a project without a type and created each kind of tab both first and second. Checked empty states, invalid inputs, Escape and focus return, duplicate names, active tab selection, keyboard moves and project entry after reload. Live sessions verified scoped entry from Home, a manager move while Findings was being edited, retained unsaved text, nonmanager administrator updates and convergence after disconnect.
- Visual review: separate UI/UX Expert passed 29 actual application captures of the board, card, Home, Discovery, switcher, menus and forms, including both themes and 1280×830, 375×810, 320×640 and 375×440 viewports with Favorites. Added a narrow-screen edge fade after review and checked touch scrolling, active reveal and full keyboard/touch title previews. Physical devices, screen readers and live S3 were not tested.
- Independent engineering review: all seven access and migration findings and all three ordering findings passed recheck. Fixes include transactional membership and favorite writes, scoped history and notification delivery, mounted cookies, account locks, late append placement and originating-socket delivery.
- Independent client review and rechecks covered notification and board-cache eviction, stale access during initialization, invitations and reconnect, preservation of Review edits across management changes, creation recovery and Home retry. The final recheck confirmed initial snapshot replacement eliminates stale roster records. No remaining material review findings.
- On the integration server, removed and regranted management while a member was editing a Review conclusion. Their unsaved text and checked evidence survived both changes and a declined navigation. Verified removal and reinvitation of a different browser's sole board membership. In a short 375×440 touch viewport, scrolled the new Discovery form to its submit control and checked cancellation and focus restoration.

## Candidate checks

- Candidate fingerprint (SHA-256 of sorted per-file hashes and deleted-path markers for the 241 changed source, test and guidance files outside OpenSpec): `b77d6987ad4033bdbbce053ba0f2bac90115c9f095ad738810be9308633eb071`.
- Client: 87 Jest tests across 15 suites passed, including authorization races and resulting ORM state. Locale and plural checks passed. 74 focused Chromium tests passed for the strip, menu, route/snapshot handling and Discovery tasks. The subsequent initial-load changes were checked with Jest and the integrated application.
- Production EJS build passed (existing dependency, CSS and bundle-size warnings); the locally served `index-DWHqet3j.js` matched the build, SHA-256 `2096c857d669353229802f0e1f1e590021992bc9f0da60f1d81294d90117fa2c`.
- Final production-mode Chromium acceptance: 16 scenarios, 108 steps passed against a fresh isolated database (test-only login budget, 180 ms action spacing and 20 s timeout). Rechecked the upgraded fixture, login and deep links, phone form and overflow, scoped Home entry, retained edits, live moves and reconnect on the final served build.
- Client lint, tracked and untracked whitespace checks, strict change validation and strict validation of all nine OpenSpec items passed.

## Acceptance and rollout

Presented the isolated Regional Athletics preview for owner acceptance: open the boards and Athlete registration in one strip, create either type from **+**, and reorder in edit mode. Confirm the access change separately: administrators can read previously private project content, without implicit manager, board-edit or Discovery participation rights; other users' private drafts remain inaccessible. The owner subsequently approved conversion and deployment of v1.3.0. The approved upgrade completed on 2026-12-29 after verified backup and an exact match to the reviewed impact. The following navigation correction is not in that deployment.

## Post-release navigation follow-up

- Removed My Discoveries and its switcher link. The old list address returns to Home. Individual links and scoped search remain available.
- On a disposable production-mode instance (client entry `index-DTOd_hIH.js`), exercised the old address both signed in and through login, then performed real typed deletions at a 375px touch viewport. Verified the empty project and **+**, a Discovery ordered before a board, and the remaining board. No production data was used.
- Passed 87 client Jest tests, locale checks, changed-source lint and production build. Final focused rerun: 15 Chromium cases, 24 related Jest cases. Covered stale ordering, socket removal before confirmation, failed deletion, history replacement, retry, project denial and external access loss. Independent review identified a stale redirect after an empty landing; the fix and regression passed recheck. Physical iPhone Safari was not tested.
