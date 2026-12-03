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

The default [Compose configuration](docker-compose.yml) builds Planner from this checkout and starts a fresh PostgreSQL database. Before starting, set a unique `SECRET_KEY`, configure the database credentials and administrator, and set `BASE_URL` to the URL users will open. The example uses `http://localhost:3000`.

```sh
docker compose up -d --build
```

See the [Helm chart](charts/planner/) for Kubernetes. For development, use [the development Compose file](docker-compose-dev.yml) or run `npm install` and `npm start` from the repo root with Node.js 24. Configure the database and app environment using [the server sample](server/.env.sample).

## Contributing and licensing

See [CONTRIBUTING.md](CONTRIBUTING.md) to contribute and [SECURITY.md](SECURITY.md) to report security issues privately.

Upstream copyright notices and [license terms](LICENSE.md) still apply. See [NOTICE.md](NOTICE.md) for the upstream attribution and modification notice.
