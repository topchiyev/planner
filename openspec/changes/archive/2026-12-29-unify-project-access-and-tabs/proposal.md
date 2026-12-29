# Proposal

## Why

Planner is a collaborative tool. People should choose the board or investigation they want to work on, not a project visibility type or a separate Discovery directory.

## What Changes

- One project model. Remove Private/Shared choices, conversions, ownership badges and type-based Home groups. Keep existing project creation roles, managers, favorites, hiding and membership controls.
- **BREAKING** Administrators gain full project read access even to formerly private projects, including their boards and shared investigation history. This does **not** make projects public to other accounts, confer editor or participant rights, or expose unsubmitted drafts. Preserve existing managers, memberships, data and links. Retire the ownership fields and reject obsolete visibility writes rather than silently accepting a request for privacy.
- Show a single project strip on boards and Discoveries. Each accessible board and each accessible Discovery gets its own named tab, in project order. Keep the compact compass **on Discovery tabs only** as a type indicator. Remove the aggregate Discoveries tab and global My Discoveries compass. No replacement global shortcut.
- Turn the existing **+** into a menu: **Create board** or **Create discovery**. Reuse the two forms and open the result. Support the first item in an empty project without a separate Create board button.
- Make Discovery-only projects reachable from Home. Keep scoped search, progress, unread indicators and direct links. Remove My Discoveries, redirect its old URL to Home and return to the parent project after successful deletion. Leave Answer, Review and Findings intact.

## Capabilities

### New Capabilities
- `project-access`: One project policy, administration, membership boundaries and safe retirement of ownership.
- `project-navigation`: A permission-filtered mixed tab strip, order, landing behavior and creation menu.

### Modified Capabilities
- `discovery-workspace`: Individual project entries, first creation and independent visibility under the single project model.
- `discovery-experience`: Project tabs around the three tasks and secondary access to investigation search without a header shortcut.
- `planka-migration`: Preserve legacy ownership evidence without activating removed privacy rules; make the administrator access change explicit.
- `planner-theme`: Preserve native appearance and usability without requiring the superseded navigation structure.

## Impact

Client Home, project settings and creation, project/board navigation, Discovery shell, routing, sockets, translations and accessibility; server project APIs, Swagger, authorization, manager/account cleanup, ordering, MongoDB upgrade and Planka import. Browser, REST and MCP must agree on visibility. No new MCP tools, OAuth scopes, account roles or ticket changes. Review the administrator access expansion before any rollout; rehearse with synthetic projects and paired database/file backups. This proposal authorizes no live conversion.
