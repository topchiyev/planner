# Proposal

## Why

Participants who are recognizable by photo on cards and boards appear as initials in Discovery. Even the Members list can omit their avatar when a reader belongs only to the Discovery.

## What Changes

- Use existing Planner profile thumbnails in the participant stack, Members rows, Answer discussion summary and Review response rows. Keep readable initials when an image is missing or fails.
- Match Planner’s compact and standard avatar sizes, preserving names, stack limits, phone layouts and existing actions. Distinguish contributors by account, even when names match.
- Supply the thumbnail with the authorized live roster. No new profile settings, directory access, external lookups, permissions or avatars on text-only references.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `discovery-experience`: Show consistent participant circles at the four existing locations.
- `discovery-workspace`: Provide the current uploaded thumbnail to authorized workspace readers independently of board or directory access.

## Impact

Small addition to the live Discovery read and shared rendering in the Discovery client. Reuse Planner’s avatar storage and protected image route. No new dependencies, migration, MCP changes or changes to captured evidence.
