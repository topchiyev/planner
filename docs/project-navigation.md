# Project tab API

Use a browser session (not an API key). The project strip is a complete, ordered snapshot, not a page of the Discovery index. Identify a tab by **both** `type` and `id`, never by its name or array index.

`GET /api/projects/:id/tabs` returns, for example:

```json
{
  "items": [
    { "type": "board", "id": "41", "name": "Registration" },
    { "type": "discovery", "id": "72", "name": "Registration" }
  ],
  "revision": 5
}
```

Only managers receive `revision`. Administrators can read the entire list but cannot move tabs unless they also manage the project. Others see only current board and Discovery memberships, including readable archived investigations. There are no gaps, counts, ranks or other item fields. Use existing scoped notification and Discovery summaries for badges. An authorized empty project returns `items: []`; unavailable projects return 404. For untargeted entry, wait for the successful list and use its first item. Don't override an explicit destination on refresh.

After you delete the selected Discovery, Planner returns to its project and opens the first remaining tab you can read. An empty project stays open with **+** for managers. If the project is no longer available, Planner returns to the project list. A temporary loading failure offers retry instead. If someone else removes the current item, Planner doesn't switch you into a different editor.

`POST /api/projects/:id/tabs/move` accepts:

```json
{
  "item": { "type": "discovery", "id": "72" },
  "before": { "type": "board", "id": "41" },
  "expectedRevision": 5
}
```

Set `before` to `null` to move to the end. Use the manager's latest **order** revision, not an investigation content revision. Success returns the same format as GET. A no-op keeps the revision. Invalid input returns 400, an unavailable project, item or manager permission returns 404, and a stale revision returns 409. Refetch rather than replaying a stale move or guessing a new destination.

After commit, `projectTabsUpdate` carries only `{projectId}` to current readers of the moved item. Invalidate that project's list. Board position changes also send `boardUpdate` with `{item: {id, position}}` to each affected board's readers. Refresh on relevant creation, rename, deletion, lifecycle and access events and on reconnect. Keep the active editor keyed by typed identity, not order.

## Creating projects and tabs

An administrator or Project Owner can send `POST /api/projects` with `{"name":"Regional Athletics"}`. The creator becomes a manager. Do not send a project type or owner, even as `null`. Existing project settings remain manager-only; administrator rights include managing the roster and hiding projects, not general settings. Hiding a project is not access control.

Use the manager's **+** menu for a new tab. Send a distinct `creationKey` on each new submission to `POST /api/projects/:projectId/boards` or `POST /api/discoveries`. Use the current Unix time in milliseconds, a hyphen and a random UUID. Keep this key and the original inputs for retries. Omit board position to append after the latest tab at commit time, even if other managers have added work since the initial attempt. Explicit board positions remain supported and must be repeated exactly. Board `requestId` is event correlation only. Keys are scoped to the current account, project and item type. Reusing the same key with the same input within 24 hours returns the created ID without creating anything again, subject to current manager access and continued existence. A changed payload or expired key conflicts; never guess from matching titles. Check the project before intentionally starting over. Receipt expiry does not remove any board or Discovery. MCP uses its own grant-bound retry mechanism.

## Server integration

- Call `project-tabs.place(projectId, {type, id}, {position, userId})` inside the insertion or legacy board placement transaction, after assigning final board positions. Pass the manager ID for public requests. Discovery and final-board insertions append after all tabs. An earlier board goes immediately before its next board neighbor. A replay must not place twice.
- Call `touch(projectId)` in the removal transaction. Both paths write the project document to serialize with moves, project deletion and manager changes. For an existing board moved via legacy position controls, call `notify(projectId, {type: 'board', id})` only after commit.
- `project.tabs_revision` defaults to zero. `navigation_rank` is private to board and Discovery storage, initially spaced by 65536. Never copy either field into public models, history, snapshots or MCP output. Update Discovery content by field rather than replacing the storage row. Mixed moves update only ranks, the order revision and, when crossing boards, board-only positions. Discovery cursor order and content revisions are independent.
- From `server/`, with `MONGODB_TEST_URI` pointing to an isolated test replica set, run `node_modules/.bin/mocha test/lifecycle.test.js test/integration/controllers/project-tabs.test.js`. The fixtures insert synthetic records and exercise the placement hooks directly.
