# Proposal

## Why

Discovery currently opens on Overview. A contributor looking for an unanswered question can land in a list of authoring controls or start on a resolved question, while an investigator has to interpret technical IDs to check evidence. The approved Fieldwork concept gives both people a direct path to their work.

## What Changes

- Organize a Discovery around **Answer**, **Review** and **Findings**. Open an active interview on the member's work, not an administration page. Keep existing links, including notifications and login returns.
- Give one question visual priority. Pair it with a searchable outline on desktop and a Questions sheet on mobile. Show progress, private save status, sharing audience and discussion without a management toolbar.
- Preserve work when switching answer modes. Make it clear which response will be shared, and keep submission distinct from navigation.
- Put evidence and decisions together in Review. Present citations by person, excerpt and revision. Keep authoring, follow-ups and structural changes accessible without making everyone navigate through them.
- Lead Findings with the report. Put history, sources and workspace management in named menus; retain every permitted action, including those absent from the prototype.
- Integrate the approved light and dark layouts into Planner's existing shell, using its account appearance, controls and branding. Fieldwork is a visual reference, not a second application.

## Capabilities

### New Capabilities

- `discovery-experience`: Navigation, action hierarchy and interaction across the three tasks, including safe entry, responsive presentation and access to secondary workflows.

### Modified Capabilities

None. This adds a browser interaction contract over the completed, unarchived `add-discovery-module` change. It does not redefine the workspace, interviews, knowledge, MCP or global theme contracts.

## Impact

Primarily the React Discovery workspace, routing, styling, localized labels, browser tests and user guides. Private resume requires a narrowly scoped browser read; shared records, write authorization, publication rules, notifications, card relationships, exports and MCP remain unchanged. No data migration, global theme change, standalone deployment or production demo content.
