# Spec Delta

## ADDED Requirements

### Requirement: Participant thumbnails in the live workspace
The authorized live Discovery roster SHALL provide the current Planner upload thumbnail for active participants who have one, without requiring board membership or directory access. This addition SHALL NOT expose other account fields, broaden permissions or store avatars in Discovery history.

#### Scenario: Discovery-only access
- **WHEN** a Discovery-only participant and a full project reader separately open the same workspace
- **THEN** both receive the same participant thumbnail references without a directory lookup, original image URL, raw upload record, email or email hash
- **AND** a board member without Discovery read access cannot retrieve the roster

#### Scenario: Refresh after profile and membership changes
- **WHEN** a participant replaces or clears their photo and the workspace is fetched again
- **THEN** the roster reflects the change without a Discovery edit, notification or change to question responsibility
- **AND** removed, missing or deactivated accounts supply no thumbnail even if known elsewhere in Planner

#### Scenario: Keep workspace presentation separate from evidence
- **WHEN** a participant has a photo and a reader inspects Discovery member records, history, snapshots, comparisons, exports or MCP results
- **THEN** no new avatar data is included in those results or in Discovery update notifications
