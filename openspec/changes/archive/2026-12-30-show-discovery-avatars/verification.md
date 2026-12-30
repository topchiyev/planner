# Verification — Discovery avatars

Local integration on 2026-12-30 against `97a07f6`. Synthetic Regional Athletics data only. These local checks preceded the production rollout below.

## Workspace and client

- Ran Mocha with the server lifecycle plus discovery-avatars, core, role-history, coverage and workspace suites on an isolated MongoDB replica set: 25 passing. The default live workspace exposed only the uploaded thumbnail for eligible members, including to a Discovery-only reader. Board-only access was denied. Verified removal, missing and paused accounts, unchanged eligibility, revision, questions and alerts, and no new fields in the member journal, history, snapshot, comparison, paged reads, MCP, update events or Markdown export.
- Four new Chromium cases passed in isolation: the header retains four people and +N, Members handles missing directory entries and failed images followed by a valid replacement, the discussion distinguishes namesakes and limits distinct contributors, and Review preserves evidence selection after an author leaves. The fixtures include a non-square image and mocked Gravatar, without external traffic.
- The production EJS build served `index-BloUXzOW.js`, SHA-256 `3bd2fb9e43ecdca53cc3136244ab4b3a49d0a2a2403bb02441c82b6e059c2d5b`, matching the built bytes. Existing dependency eval, tooltip CSS, mixed import and large chunk warnings remain.

## Real upload rehearsal

Six current participants, three uploaded illustrations, three answers and a private draft. Used the normal Planner avatar upload and clear endpoints, and opened the workspace from a fresh login as a Discovery-only participant. The signed-in browser loaded 180px thumbnails while a request without a session returned 401. On another participant’s replacement, removal and restoration, each refresh showed the new image or initials and removed the obsolete source. Revision, eligibility token and questions stayed unchanged. Keyboard evidence toggling and discussion disclosure passed.

A separate Orca login confirmed two loaded 28px images in the stack and three loaded 32px row images for this participant. Chromium captured 24px discussion photos and 32px response photos. At 375px both compact stacks remained hidden; the named rows retained their photos. Tested local storage, not S3 or a live Gravatar service. No physical device or screen-reader audit.

## Reviews and regression checks

- **Independent engineering review: PASS.** Reviewed tracked and new source, tests and guide against the change, including identity, disclosure and adjacent behavior. No material findings.
- **Visual fidelity: PASS.** The UI/UX Expert compared 16 final captures with the corresponding pre-change screens from `index-2Q8cXofz.js`, Planner board and card peers and all five approved Fieldwork references under `openspec/changes/archive/2026-12-28-redesign-discovery-workspace/references/`. At 1280×900 and 375×812 in both themes, the participant stack, Members (participant and manager), Answer and Review kept the accepted hierarchy, controls and responsive layout. Optional polish only: slightly heavier fallback initials than on a card.
- Ran all three affected client suites serially from client: `node --test --test-concurrency=1 src/components/discovery/{Interview,Review,Overview}.browser.mjs` (62 passed, none skipped). The four focused cases above are part of this count.
- Standard client and server lint scripts, strict OpenSpec validation (11 items), and whitespace checks passed. The client lint script checks JS/JSX; the Chromium MJS suites were run directly. No full server or general acceptance run for this scoped change.
- Local logs and captures: `/tmp/planner-avatars.cO2IhqJE/` (sv1, cases1, build1, preview1, client1, engineering, visual). Isolated services stopped. The 21 client, server and guide paths against the planning commit hash to `d8527a2bc5461d3f9a965a13da14049d2601b3054b0b76afc055c913745630b5` (sorted SHA-256 manifest, then SHA-256 of manifest).

## Production verification — 2026-12-30

Planner 1.3.0 on `utils-vm` served the approved avatar build. Implementation commit `7bf63302cf23fa5798bb94a7bdfce3e89dfde6e0` matches the deployed tree `f2ec5e63bb05193069ff956bfaec05837e84ddda`. The owner accepted the result and requested finalization.

- Traffic paused from 08:30:44 to 08:30:57 UTC. Verified the offline database, files and configuration backup and retained the previous release and frontend assets. No migration ran. The compared record counts and digest, including account avatar references, matched across startup.
- The public client matched the tested asset and checksum above. Public bootstrap, WebSocket, OAuth metadata and authenticated MCP read passed. Anonymous avatar, Discovery and MCP requests returned 401. Both services were active with zero automatic restarts. No production profile or Discovery edits were used to verify this release.
