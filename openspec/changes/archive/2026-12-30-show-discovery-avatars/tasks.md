# Tasks

## 1. Live participant thumbnails

- [x] 1.1 Add the optional protected cover180 URL to the default workspace roster only and document it in docs/discovery-workspace.md. Verify with server tests for Discovery-only and full readers, unauthorized board users, active and unavailable accounts, profile replacements and removals, unchanged eligibility, and no new private, historical, paged or MCP fields.

## 2. Existing identity circles

- [x] 2.1 Use one display-only avatar treatment in the participant stack and Members. Cover mixed uploads, existing permitted Gravatar fallback, initials, failed then replaced images, unknown users, missing directory records, +N, and working role and membership controls in browser tests. Document the fallback in the workspace guide.
- [x] 2.2 Use the same treatment in Answer’s discussion summary and Review response rows. Test duplicate names, repeated authors, removed participants, three-person limit, evidence selection, disclosure controls and unchanged keyboard navigation.

## 3. Integrated verification

- [x] 3.1 Exercise real uploaded thumbnails and profile changes with a synthetic Discovery-only reader on an isolated build. Verify the protected image loads, refresh and removal work without stale photos, and record passing affected tests, lint, build, strict OpenSpec validation and independent engineering review.
- [x] 3.2 Obtain and record a separate UI/UX Expert visual fidelity PASS on the final integrated build against approved Fieldwork references, accepted Members and Planner peers. Check 28/24px stacks, 32px rows, mixed photos and initials, contrast, overflow, spacing, long names and controls on desktop and phone in both themes. Recheck after visible fixes.
