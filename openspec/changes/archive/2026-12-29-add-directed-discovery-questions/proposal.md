# Directed Discovery questions

## Why

An investigator has seven draft questions for one person, but publishing them today alerts every other Discovery member and puts the questions in everyone's unanswered queue. People need to know whose input is expected without losing the ability to follow the investigation or volunteer useful evidence.

## What Changes

- Let working members choose **Everyone**, **Selected members** or **Use topic default** before publication. Show who will be asked, allow changes after publication and keep the original questions and links.
- Show who has responded, who is still expected and when only some requested answers have arrived. Count only shared answers to the current wording. Keep response coverage separate from a decision and from resolved-question progress.
- Add **For me**, **Everyone** and **All questions** in Answer. Prioritize personal requests without overriding direct links, saved work or an open editor. Keep voluntary contributions available.
- Group publication alerts per recipient. Direct requests for clarification to particular people even after they answered. Notify new respondents on reassignment, not the whole team.
- Give external agents equivalent targeting, atomic question batches and paged outstanding work by participant over both MCP transports. No new permission, approval or internal scheduler.
- Keep existing questions open to everyone unless deliberately targeted. No new roles, hidden questions, mandatory responses, deadlines, reminders or approval gates.

## Capabilities

### New Capabilities

None. Responsibility is part of the existing interview, not a separate assignment system.

### Modified Capabilities

- `discovery-interviews`: respondent selection, topic defaults, voluntary contributions, targeted clarification and coverage.
- `discovery-workspace`: publication, reassignment, clarification and reopening notifications.
- `discovery-experience`: authoring, personal priorities, filters, response indicators and navigation.
- `discovery-knowledge`: attributed targeting history and consistent snapshots.
- `mcp-access`: agent authoring, batches, retrieval and change tracking.

## Impact

Extends the existing Discovery commands, projections, journal, inbox, React workspace and MCP contracts. Browser and agent clients share the same authorization and validation. Existing question states, draft isolation, answer ownership, manager-only lifecycle and membership controls, card and board permissions remain unchanged. Use fictional test data; the real investigation stays in Draft until its manager chooses otherwise.
