# Planner

Planner is a self-hosted project management app for collaborating on Kanban boards, lists, and cards.

**Planner is a modified version of [Planka Community v2.3.1](https://github.com/plankanban/planka/tree/v2.3.1).** It uses its own app name, deployment defaults, and browser storage keys. Existing Planka installations are not supported as upgrade targets.

## Features

- Collaborative Kanban boards with drag-and-drop lists and cards
- Real-time updates, comments, Markdown, attachments, and custom fields
- Due dates, stopwatches, and checklists
- Notifications, webhooks, a REST API, and two-factor authentication
- Multiple interface languages

## Getting started

You need Linux or macOS with Bash, Node.js 24 or newer with npm, and a native build toolchain (Python 3 for Node.js native dependencies, a C/C++ compiler, and make). Provision a MongoDB 8 replica set and give the application user `readWrite` access to a dedicated database. A single-node replica set works for development; a standalone MongoDB server does not support the transactions Planner needs. The build supplies MongoDB binaries, but the scripts do not configure or start a replica set.

### Build

From the checkout, run:

```sh
./build.sh linux-x64
```

Run the build on the target machine; native dependencies are not cross-compiled. Supported targets are `linux-x64`, `linux-arm64`, `darwin-x64`, and `darwin-arm64`. Omit the argument to detect your platform. The Linux MongoDB binaries target Ubuntu 24.04.

The app builds in the checkout. The build stages MongoDB Community 8 executables and their license and notices in `dist/<platform>/mongodb/`, without creating a release archive. On the first build for a platform, it downloads and verifies the pinned archive. Later builds reuse the verified archive from `${XDG_CACHE_HOME:-$HOME/.cache}/planner/mongodb`. Set `PLANNER_MONGODB_CACHE_DIR` to use a different cache. A cache miss or checksum failure requires `curl` and internet access. Keep database files outside `dist/`; rebuilding replaces the MongoDB bundle.

### Configure and run

You can use the bundled `dist/<platform>/mongodb/bin/mongod` to run a local replica set or connect Planner to a MongoDB replica set you already operate.

On first setup, copy [`server/.env.sample`](server/.env.sample) to `server/.env`. Set `MONGODB_URI` to your MongoDB connection string, including the database name and any required authentication or TLS options. Percent-encode special characters in credentials. Generate `SECRET_KEY` with `openssl rand -hex 32` and set `BASE_URL` to the address users will open (default listener port: `1337`). Set `BIND_HOST=127.0.0.1` to bind only to loopback behind a local reverse proxy. To create an admin interactively, run `npm run server:db:create-admin-user` after building, or set the `DEFAULT_ADMIN_*` values in your configuration.

```sh
./run.sh
```

The runner creates MongoDB indexes and initial records, then starts Planner in the foreground. No terms are bundled. To require acceptance of your own terms, set `TERMS_PATH` to a directory of locale-named Markdown files such as `en-US.md`. Stop Planner before rebuilding. Back up `server/.env`, MongoDB, and `server/data/` (local uploads) separately from the build. Starting Planner does not import existing PostgreSQL data. Use the separate [Planka migration workflow](docs/planka-migration.md) to check and copy a Community 2.3.1 installation into a clean Planner bundle. No outbound proxy is started; configure a trusted `OUTGOING_PROXY` or enforce egress restrictions at the network level.

For development with hot reload, run `npm install`, `npm run server:db:init`, and `npm start` from the repo root once MongoDB and the environment are configured. To run server tests, set `MONGODB_TEST_URI` to a separate test replica set URI and run `npm run server:test`. The suite creates and drops its own isolated database, so use test credentials that can do both.

### Upgrade an existing Planner MongoDB installation

**Access changes:** All active administrators, including those using existing authorized MCP sessions, can read formerly private projects, boards, shared Discovery history and files. This does not grant editing, participation or access to another person's unsubmitted drafts or staged files. Former owners remain managers. Hiding a project is not a privacy control. Obtain approval before broadening access.

Fresh installations need no conversion. This is **not** a Planka importer: finish any incomplete [Planka migration](docs/planka-migration.md) through its own recovery procedure. Both database initialization and direct Sails startup refuse unconverted or inconsistent data and unfinished upgrades before serving requests.

1. Rehearse on an isolated copy with matching synthetic uploads. For an authorized rollout, stop every Planner instance and writer (including direct development processes, workers and MCP clients), disable automatic restarts and keep traffic closed. The bundle lock cannot stop another host. Take and verify a restorable, coordinated backup of MongoDB, `server/data/` or external object storage, configuration and secrets, and `server/.planner-migration/` if present. Retain the matching old release. Never mix old and new processes.
2. Build the new release. From `server/`, with the intended service environment and database, run `node db/upgrade-projects.js --check`. It takes the same lifecycle lock as `run.sh` but writes no database records, indexes or uploads. Review the counts, `privateProjects`, warning, `problems` and `review` fingerprint. Missing initial ranks are expected; tied board positions use ID order. Any reported problem (e.g. broken manager, missing parent or partially ranked project) blocks conversion. Stop and investigate against the backup; never clear owner fields or invent memberships to bypass the gate.
3. For `phase: required`, replace `REVIEW` below with the **exact** reviewed fingerprint. Use the acknowledgement flag only with approval; omit it if `privateProjects` is zero. Changes to the reviewed relationships, administrator roles, placements or affected set require a fresh review. `ready` needs no conversion (`oldOwnerIndex: true` permits optional index-only cleanup with the same command).

   ```sh
   node db/upgrade-projects.js --apply REVIEW --acknowledge-admin-read
   node db/upgrade-projects.js --check
   ```

4. Expect `complete` after conversion and empty `problems`. Conversion removes the owner reference and its index, preserves managers and IDs, and initializes board position/ID order followed by Discovery ID order. Repeating it does not reset later moves. Start the matched server and client via `./run.sh` from the repository root behind closed ingress. Require a browser reload. Check administrator read versus editing, manager retention, restricted membership, drafts, historical downloads, ticket links, tab order and socket reconnect before reopening access.

**Recovery:** Keep writers stopped on any error. If `server/.planner-lifecycle.lock` remains, remove it only after confirming the recorded PID, child processes and other operators are inactive. Rerun `--check`. Data conversion and the `planner_project_upgrade` verification marker commit together. Before commit, retry from the unchanged review; in `verifying`, repeat the original approved `--apply` command to finish index removal and verification. Never delete or edit the marker, import guard or migration journal. If verification differs, investigate offline. Before new writes, roll back only by restoring the entire matched backup and old release together. After writes, stop and reconcile or forward-fix; never run the old binary on converted data or silently discard newer work.

### Appearance

Open the account menu and choose **Settings → Account → Appearance**. **System** (the default) follows the device as it changes. **Light** and **Dark** override the device for this account, including on other devices. The sign-in page follows the device until an account is loaded.

### Board ticketing

Project managers can turn on **Board settings → Preferences → Board ticketing**. Enter a prefix (1–16 letters A–Z or digits, starting with a letter) and save. Planner trims and uppercases it. Existing cards stay Generic. Boards may share a prefix, so share a card link or include the board name with a reference.

Choose **Generic**, **Feature request (FR)**, **Change request (CR)** or **Bug fix request (BG)** for each new card. The choice is permanent and independent of the Project/Story layout. Generic cards have no number. Each board counts each request kind separately, starting at 001. Changing the prefix affects future codes only: after `WS-BG-005`, changing to `OPS` yields `OPS-BG-006`.

Generic cards move normally. Copying one requires a new choice if the destination uses ticketing. Numbered cards can move between lists on their board but cannot be copied or moved to another board, even as part of a list or after ticketing is turned off. Archive, Trash and restore work as usual. Permanent deletion never frees a number. Disabling and re-enabling preserves the counters.

### Discovery

Use [Discoveries](docs/discovery.md) to investigate a project question before opening
or changing tickets. Members can interview one another, discuss answers, capture
snapshots and download Findings. An external agent can lead the same workflow
[through MCP](docs/mcp.md#discovery-investigations) under the signed-in user's permissions.

### MCP

MCP is off by default. `MCP_ENABLED=true` enables the Streamable HTTP endpoint at `/mcp` (relative to `BASE_URL`). The transport negotiates version `2025-11-25` or compatible revisions such as `2025-06-18` with the SDK. Remote clients require HTTPS and a strong `SECRET_KEY`. Behind a reverse proxy, preserve the public Host, forward the HTTPS scheme, and set `TRUST_PROXY=true` only if clients cannot bypass the trusted proxy. For a subpath install, route the OAuth `/.well-known/` discovery URLs to Planner as well. Plain HTTP is for loopback development only.

Dynamic clients can register HTTPS callback URLs without an operator allowlist. Loopback HTTP redirects for local clients are also accepted. An authorization request must use the exact callback URI registered for that client. Use authorization code with S256 PKCE; the user signs into Planner and approves the connection in their browser. See the [MCP tool reference](docs/mcp.md) for workspace records and tool inputs. One connection covers workspace reads, card actions and attachment transfers. Planner checks the user's current permissions on each action. Only permanent card deletion requires separate approval in Planner. To disconnect a client, sign into Planner and visit `/mcp/oauth/connections` (relative to `BASE_URL`); to stop serving all MCP requests, turn off `MCP_ENABLED` and restart.

## Contributing and licensing

See [CONTRIBUTING.md](CONTRIBUTING.md) to contribute and [SECURITY.md](SECURITY.md) to report security issues privately.

Upstream copyright notices and [license terms](LICENSE.md) still apply. See [NOTICE.md](NOTICE.md) for the upstream attribution and modification notice.
