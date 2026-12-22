---
name: openspec-dashboard
description: Generate, refresh, show, serve, or stop the dashboard for an OpenSpec project. Use for dashboard requests and after you modify a project's OpenSpec specifications, changes, task status, or archives.
metadata:
  version: "0.2.0"
---

# OpenSpec Dashboard

Determine the project root from the current repository or the project the user named. Use its applicable project instructions for the dashboard output path. The default is `openspec/dashboard.html`. Resolve the scripts relative to the directory containing this `SKILL.md` and run them with Node.js 20.19 or newer.

Keep exported dashboard HTML out of Git. Before generating an offline export in a Git repository, check whether the output path is ignored with `git check-ignore`. For an untracked output that needs an ignore rule, add a pattern anchored to the repository root for that exact file to the local exclude file (`git rev-parse --git-path info/exclude`). Keep generated HTML out of staging and commits. If the dashboard is already tracked, tell the user and get approval before untracking it.

## Install

For an installation request, place the full skill folder in the target repository's project skills directory for the agent the user names. Default to the current agent when the user leaves the agent unspecified. Use a personal skills directory or install for multiple agents only when the user explicitly requests that scope or those targets.

If the intended repository, agent, or scope remains unclear after applying these defaults, ask the user to clarify before installing.

## Show or serve

When the user asks to see, open, or serve the dashboard, use the bundled server.

```sh
node /path/to/openspec-dashboard/scripts/serve-dashboard.mjs serve --project-root /path/to/project
```

Link the URL printed by the command. It reuses an active server for this project. The server reads `openspec/` directly and does not create or use an HTML export. Reload the browser to refresh the overview after edits. The server binds to loopback and picks an available port. For a fixed forwarded port, pass `--port PORT` when starting it. If the user is on another device, use the environment's forwarded URL when available. Otherwise, identify the URL as local to the machine running the server.

## Check or stop

Use `status` in place of `serve` to check whether the project's server is running. Use `stop` to stop it. Give both commands the same `--project-root`.

## Refresh or export

The live dashboard needs no regeneration after OpenSpec edits. For a live refresh, return the running server URL and tell the user to reload. Generate a standalone HTML snapshot only when the user requests a file or offline export, or when project instructions require one.

```sh
node /path/to/openspec-dashboard/scripts/generate-dashboard.mjs --project-root /path/to/project
```

Pass `--output` for a configured export path. Link the generated HTML. If the command fails, report the cause from its output.

If dependencies for serving or exporting are missing, run `npm ci --ignore-scripts` from the bundled skill directory.
