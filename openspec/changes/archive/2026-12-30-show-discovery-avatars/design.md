# Design

## Context

The workspace, discussion summary and Review render custom initials. Members uses the directory-backed UserAvatar only for known active users. Discovery-only readers can legitimately lack those records. The existing authorized workspace read already joins participant accounts for names and eligibility.

## Goals / Non-Goals

**Goals:** Use one visual treatment without depending on directory visibility or changing Discovery state.

**Non-Goals:** No new photo store, profile links, expanded Gravatar access, avatar settings, broad user subscriptions or redesign of text-only mentions, pickers and history.

## Decisions

1. **Use the live roster, not directory fetches.** In server/discovery/eligibility.js opt into minimal avatar metadata on the existing join for the default workspace read only. In server/discovery/index.js expose optional `members[].avatarUrl` for current eligible participants with an upload. Share the protected cover180 URL construction with the user presenter, not the full presenter or account. Do not copy raw metadata, original URLs or email-derived data into the response. Leave paged reads, MCP, history and eligibility calculations alone.
2. **Use a small display-only circle.** Follow Planner’s UserAvatar sizes, initials and colors, reusing presentation helpers where practical. The existing component assumes a Redux user and uses a CSS background without load error handling. Use a clipped, centered cover image with empty alt text over a fixed-size fallback, resetting on source change. Keep the existing Members-only configured Gravatar fallback for already available active users without an upload; never derive one from roster data. Use initials or a neutral unknown mark on failure. No new buttons or tab stops.
3. **Fit the existing layouts.** Workspace: small (28px), first four and +N. InterviewDiscussion: tiny (24px), first three distinct named answer authors still in the roster, keyed by user ID in answer order rather than display name. Overview and Questions: medium (32px) beside names. Scope stack styles to direct slots rather than all descendant spans. Keep overlap rings, current 1020px and 540px stack hide rules, row controls and touch targets. Leave text-only references alone.

## Risks / Trade-offs

- Image access → roster visibility controls who receives a thumbnail link here. Planner’s existing avatar route requires a session, not Discovery membership. The original and thumbnail share an upload identifier; omitting the original URL does not make the original private. Do not change global image access in this feature.
- Outdated photos or permission changes → treat the latest authorized roster as authoritative; drop old images on refresh, denial or removal. No real-time profile update guarantee. Do not recover absent people from a wider cache.
- New sizes or nested elements can obscure names and controls → test both themes against approved Fieldwork references, accepted Members screens and Planner board/card peers with mixed images, long names and narrow screens.

## Migration Plan

Ship the optional read field and client together. Existing clients ignore the field; a missing field still yields a usable fallback. No migration or backfill. Reverting this change does not affect stored data.
