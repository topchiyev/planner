# Copy Planka Community 2.3.1 into Planner

The migration makes a one-time copy into a clean Planner bundle. It does not merge, upgrade, or replace the Planka installation. `--detect` and `--preflight` are read-only checks that do not copy data or start or stop either application. Do not initialize the destination first.

From the natively built Planner checkout, configure the destination's `BASE_URL` and `MONGODB_URI` (or `MONGODB_URI__FILE`) as in the [native setup](../README.md#configure-and-run). The detector resolves Planner relative to its own script; it does not search for other Planner installations or run database initialization. Then run:

```sh
node scripts/migrate-planka.mjs --detect
```

## Known source locations

Without a selector, detection looks only at `/app/planka` and `/opt/planka`. At each root it checks for the native `server/.env`, `server/app.js`, and `server/db/knexfile.js`, and for the top-level files `compose.yaml`, `compose.yml`, `docker-compose.yaml`, and `docker-compose.yml`. It never searches subdirectories or lists unrelated containers. If more than one candidate exists, select the intended root or exact Compose file explicitly.

### Native Planka (systemd)

```sh
PLANKA_ROOT=/absolute/path/to/planka PLANKA_SYSTEMD_UNIT=planka.service \
  node scripts/migrate-planka.mjs --detect
```

The native checkout must be Community 2.3.1 and have a dedicated systemd service named `planka.service` or `planka-<name>.service` with its `WorkingDirectory` set to the detected `server/` directory. Native local data lives in `server/data/`. Read its `BASE_URL`, PostgreSQL, and storage settings from `server/.env` as data, not as shell code. If systemd supplies different database settings, pass the *same source values* under the `PLANKA_` prefix: `PLANKA_DATABASE_URL`, `PLANKA_DATABASE_URL__FILE`, `PLANKA_DATABASE_PASSWORD`, `PLANKA_DATABASE_PASSWORD__FILE`, or `PLANKA_DATABASE_SCHEMA`. A `__FILE` path is absolute or relative to the source's `server/` directory. Keep secrets in files rather than shell history. Native detection requires `psql` on the operator's PATH.

### Existing upstream Compose deployment

```sh
PLANKA_COMPOSE_FILE=/absolute/path/to/compose.yml node scripts/migrate-planka.mjs --detect
```

Use the same Docker context, Compose project name and interpolation inputs as the existing installation. The file must declare the `planka` service using the official `ghcr.io/plankanban/planka:2.3.1` image explicitly, or its locally installed official digest with the matching version label. Floating tags are not accepted. The service must declare a bind or named volume at `/app/data`, or configure S3 storage. PostgreSQL `__FILE` values must refer to declared Compose file secrets or exact bind-mounted files. For the upstream `postgres` service, its already-running container supplies `psql`; if PostgreSQL is configured externally, it must be reachable with host `psql` using the configured URL and TLS files. No helper containers are launched. Neither method supports an arbitrary shell command as a lifecycle manager.

Detection reads the PostgreSQL migration ledger and lock in a read-only transaction and requires the exact Community 2.3.1 ledger. Specify the PostgreSQL user in the source URL. The check recognizes `sslmode`, `sslrootcert`, `sslcert`, `sslkey`, and `application_name` URL options. It prints no database URLs, credentials, or raw command errors. It does not verify the complete source catalog.

## Read-only destination preflight

Run the same command with `--preflight` in place of `--detect`. Leave Planner stopped. Use a MongoDB replica set with a writable primary and an explicit, dedicated database. The check accepts no application records beyond untouched seed defaults. It refuses unknown collections, a prior migration guard, or startup overrides such as `DEFAULT_ADMIN_EMAIL`, `STORAGE_LIMIT`, or `ACTIVE_USERS_LIMIT`.

Configure a distinct `BASE_URL` and an available fixed `PORT` for Planner, with both public endpoints accessible from the migration host. Planner can be served on a distinct nested path such as `/planner/` while Planka serves `/`. Configure the reverse proxy to strip Planner’s prefix before forwarding HTTP and WebSocket requests. Mounted Planner uses separate authentication cookie names. Use different hostnames to isolate the two browser origins; cookie names are not an origin security boundary. Local Planner storage must be empty aside from empty directories and the checked-in empty `.gitkeep`; it cannot overlap Planka storage. When the source uses a Compose named volume, preflight only accepts a plain local Docker volume, not a volume using driver options to alias another store. For S3, use a separate Planner bucket name and credentials that can list the bucket. An existing object causes refusal.

Preflight also refuses a Planka source whose normal restart could change its data. The upstream startup seed can update accounts when `DEFAULT_ADMIN_EMAIL` is set and apply `STORAGE_LIMIT` or `ACTIVE_USERS_LIMIT`. Remove such overrides only through the normal Planka administration process before attempting migration. A persisted active-user limit also causes refusal. The migrator does not disable the seed or edit credentials, quota settings, or source startup configuration. Compose preflight requires one existing `planka` container whose database environment matches the declared configuration. Native preflight requires that the database settings be in `server/.env` and refuses a unit that can inject unverified environment through `EnvironmentFile`, `PassEnvironment`, or PAM. The narrower `--detect` check can still identify these installations. For an already-running Compose source, set `PLANKA_COMPOSE_PAUSE=1` to pause and unpause the selected container instead of restarting it. This preserves its process and does not run startup seeds. Keep the same setting for recovery. If the container exits, pause mode refuses to restart it.

A passing preflight reports the state at check time. It does not take a migration lock or copy data.

## Review administrator access before importing

**All Planner administrators will have full project read access**, including projects that were private in Planka. This includes board content, files and shared work available through authorized integrations. Read access alone does not grant editing, participation or access to another person's unsubmitted drafts. Former owners remain managers, with no special ownership rights. Review the audience and obtain authorization before proceeding.

The full capture, not `--detect` or `--preflight`, validates each owner against a manager of that same project and requires managers to reference existing accounts. Missing managers or board placements stop the import. The source catalog and raw project rows, including former owner links, stay intact in the protected `server/.planner-migration/planka-snapshot.ndjson`. Planner stores no project owner field. It keeps IDs, manager and membership rows, and board positions; it initializes each project's tab revision to zero and ranks boards in position then ID order. Publication verifies these mapped records, not a byte-for-byte copy of the old project schema.

## Run the migration

1. Back up PostgreSQL and its matching Planka storage. Stop or fence all **other** writers to the source database and file namespace (workers, direct integrations, and other Planka replicas). Leave the selected Planka service and its PostgreSQL available; the migrator stops or pauses only the selected app. Keep Planner stopped and reserve its dedicated MongoDB and file storage for this run. For S3, provision separate buckets, and keep the destination empty and free of other writers. The source credentials need read access and the destination credentials need list, read, and write access. Conditional writes must be supported.
2. Allow protected disk space in the Planner bundle for two PostgreSQL captures and two copies of Compose local files during verification. For a local destination, `server/data` and its staging directory must support same-filesystem rename. Do not use an independently mounted destination `server/data` with this release.
3. From the built bundle, run:

   ```sh
   node scripts/migrate-planka.mjs --preflight
   node scripts/migrate-planka.mjs --migrate --confirm-exclusive-source
   ```

   The confirmation means no other writer can access the source during the copy. The command compares two read-only PostgreSQL snapshots, verifies file bodies and references, and blocks Planner until the import commits. It starts the original Planka service and the bundled Planner runner, then checks both configured URLs. The Planner runner stays up as a detached process by default. To have the migrator start a dedicated systemd service instead, set `PLANNER_MIGRATION_SYSTEMD_UNIT` to a `planner*.service` unit with the bundle root as `WorkingDirectory`. Configure the unit to run `run.sh` as the Planner service account with access to the published media and the committed marker.
4. **If there are formerly private projects**, expect a nonzero exit at `verified` before any database or media publication. The command reports the affected count and an acknowledgement token, not project names. It restores the source's prior running state. Keep other writers fenced and Planner stopped. Review the protected capture; the import will use this snapshot, not any later changes in Planka. To accept administrator access for exactly this run and capture, use the token from the warning:

   ```sh
   node scripts/migrate-planka.mjs --resume --acknowledge-admin-access <capture-token>
   ```

   Replace `<capture-token>` with the printed value. A bare `--resume` repeats the warning until approval. A wrong or stale token will not publish. If you decline or need a new capture, use `--abort` before publication. No acknowledgement is needed when no projects have owners.
5. Sign in to Planner with the same password and TOTP. Existing browser sessions and trusted-device grants are **not** activated in Planner; sign in again. API-key hashes and ordinary integration settings are copied. Planka and Planner do not sync, and integrations configured in both may send notifications or webhooks independently.

The protected journal in `server/.planner-migration/` retains the source record snapshot (including retired notification-service records and old authentication records), custom terms if present, and file checksums. These records are not exposed by Planner. Restrict access and backups of that directory as you would access to the source database. Do not publish or commit the files. The migration does not print source records or credentials.

By default, a missing referenced file fails capture. If originals or thumbnails are already missing and cannot be restored, an operator can explicitly acknowledge the exact missing storage keys in a protected JSON array and set `PLANKA_MISSING_MEDIA_MANIFEST` to its absolute path. The import still rejects unexpected missing files and wrong lengths, preserves the attachment records, and records the exact unavailable files in the journal. It cannot recreate their contents. Keep the manifest unchanged for recovery.

## Recover an interrupted run

- **Capture incomplete:** Run `node scripts/migrate-planka.mjs --abort` with the original source and target configuration. It restores the prior source running state if necessary and discards the incomplete staging directory. Fix the reported problem before trying a new migration.
- **Verified or publishing:** Approval is recorded with the transition to `publishing` and checked against the protected journal and database guard on recovery. It cannot be supplied retroactively for an unapproved publication. Run `node scripts/migrate-planka.mjs --resume` with the original configuration. It checks the staged manifests, continues from the same records and file checksums, and refuses unexpected destination state. Do not initialize or clean up the database by hand. `--abort` refuses once publication has begun.
- **Committed but a health check failed:** Fix the endpoint or startup problem, then run `node scripts/migrate-planka.mjs --start-only`. This does not reimport data. The protected `planner-start.log` in the journal contains Planner launch diagnostics. If the source cannot be safely restarted automatically, recover it using the original deployment's normal lifecycle and check its startup settings.
- **Older journal from before unified projects:** An unpublished `verified` capture must pass the new mapping and approval checks. Older `publishing` or `committed` runs lack the matching receipt; `--resume` and `--start-only` cannot finish them under the new policy. Keep Planner stopped. Recover an interrupted publication with the matching old bundle and paired backups in isolation, then follow the native project upgrade procedure for an existing installation. For an already committed old import, use the native upgrade directly. Do not mix releases or edit the guard or journal.
- **Abrupt process termination:** If `server/.planner-lifecycle.lock` remains, verify its recorded PID is no longer a live migration or Planner runner, there is no surviving child process, and no other operator is working on the bundle. Only then remove that stale lock and use the appropriate recovery command above. Never remove the journal or the MongoDB guard to force startup.

A migrated destination is never an acceptable input for a second migration. See `bash scripts/test-planka-migration.sh` for a disposable qualification using the official Compose image and a natively built Planner bundle. It requires Docker Compose, `rsync`, `curl`, and `jq` in addition to the normal build tools.
