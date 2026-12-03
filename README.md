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

You need Linux or macOS with Bash, Node.js 24 or newer with npm, Python 3 with `venv` and pip, and a native build toolchain (a C/C++ compiler and make). Provision a PostgreSQL database and user that can create tables in it; the scripts do not install or start PostgreSQL.

### Build

From the checkout, run:

```sh
./build.sh linux-x64
```

Use the target's Node.js platform, such as `linux-arm64` or `darwin-arm64`, or omit the argument to detect it. Run the build on that machine: native dependencies are installed for the current host, not cross-compiled. The build stays in the checkout; it does not produce a release archive.

### Configure and run

On first setup, copy [`server/.env.sample`](server/.env.sample) to `server/.env`. Set `DATABASE_URL` to your PostgreSQL connection string, generate `SECRET_KEY` with `openssl rand -hex 32`, and set `BASE_URL` to the address users will open (default listener port: `1337`). To create an admin interactively, run `npm run server:db:create-admin-user` after building, or set the `DEFAULT_ADMIN_*` values in your configuration.

```sh
./run.sh
```

The runner applies database migrations and seeds, then starts Planner in the foreground. Stop Planner before rebuilding. Keep `server/.env`, the PostgreSQL database, and `server/data/` (local uploads) backed up separately from the build. No outbound proxy is started; configure a trusted `OUTGOING_PROXY` or enforce egress restrictions at the network level. Apprise notifications are opt-in with `APPRISE_ENABLED=true`.

For development with hot reload, run `npm install`, `npm run server:db:init`, and `npm start` from the repo root once the database and environment are configured.

## Contributing and licensing

See [CONTRIBUTING.md](CONTRIBUTING.md) to contribute and [SECURITY.md](SECURITY.md) to report security issues privately.

Upstream copyright notices and [license terms](LICENSE.md) still apply. See [NOTICE.md](NOTICE.md) for the upstream attribution and modification notice.
