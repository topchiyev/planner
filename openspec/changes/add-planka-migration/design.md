# Design

## Context

Planner's baseline is Planka Community v2.3.1. The source schema and environment examples survive in the upstream import commit `c407b0773ef9e905514a4f5084c1461379f6a4d6`. Planner builds in place, starts with `run.sh`, and uses a MongoDB replica set. Its schema has seed singletons, decimal-string IDs, and file-reference counters. Planka uses PostgreSQL and can store file bodies locally or in a configured S3-compatible store.

## Goals / Non-Goals

**Goals:** One operator command, a complete copy into a clean destination, and two independently runnable applications.

**Non-Goals:** Merge, ongoing sync, source upgrades, discovery by filesystem crawl, and new packaging. The initial compatibility target is the upstream Community v2.3.1 schema; reject unverified schemas rather than guessing. Support documented existing Planka launch methods without adding Docker to Planner.

## Decisions

1. **Resolve a fixed pair before changing anything.** Resolve Planner relative to the script and require the native build marker, runner, and bundled configuration. Use only a documented finite list of standard Planka locations and deployment environment inputs. Recognize upstream configuration conventions such as `DATABASE_URL` / `DATABASE_URL__FILE`, standard `server/.env` and data paths for native installs, and the declared service and data mount for an existing upstream Compose installation where found through documented inputs. Use only the detected deployment's regular start/stop mechanism. Parse configuration as data, follow only declared mounts and secret files, and refuse multiple plausible candidates or incomplete startup details. Do not enumerate unrelated containers, processes, or home directories.
2. **Check cleanliness before normal Planner initialization.** Inspect the destination database and configured file namespace without running bootstrap or creating an administrator. Allow absent objects or untouched seed defaults from `server/db/schema.js`; reject existing accounts, non-default persisted configuration, any application file, and any previous incomplete import. Recheck under an exclusive migration guard before copying. Preflight permissions, runnable configuration, distinct file namespaces, endpoint conflicts, and startup options that would reset imported credentials or overwrite data. Planner's own URL, port, and database connection remain its own.
3. **Copy from a stable snapshot using an explicit schema map.** Quiesce source application writes using the detected lifecycle controls while retaining read-only access to PostgreSQL and source file storage. Stream a consistent database snapshot and copy files to independent destination storage. Map every application table and field, including accounts, password hashes, 2FA and related records, API-key credential material, configuration, memberships, history, and notifications. Preserve IDs without JavaScript number coercion, advance the Planner sequence, and reconcile file references and storage totals. Preserve required compatible key material privately; keep existing browser credentials subject to each application's normal session and origin rules. Put incompatible legacy records and custom assets into a protected, versioned import store without enabling removed features. Classify source database-engine bookkeeping separately from application data; an unrecognized or unreadable application record is a hard failure, not a row to skip.
4. **Stage, validate, and start.** Stage imports in isolated destination storage; keep the target stopped until counts, referential integrity, file checksums, and database integrity pass. Publish the verified database and files behind a migration guard honored by the native runner. If publication is interrupted, use a journal to identify run-owned artifacts without deleting unrelated state. Once committed, bring up Planka through its detected installation method and Planner through the bundled runner. Check both endpoints; a startup-only failure leaves the verified import intact and directs the operator to repair startup without reimporting.
5. **Keep the script operable without leaking secrets.** Never log credentials, connection strings, sensitive values, or copied content. Use private temporary storage and permissions, least-privilege source read access, and configured TLS. Copy integration settings but tell the operator that two independently active installations can emit notifications or webhooks; there is no integration replay by the import itself.

## Risks / Trade-offs

- A live database snapshot alone cannot make mutable file storage consistent → quiesce application writes during both reads; fail when source write control cannot be established.
- Interrupted writes across MongoDB and file storage cannot share a transaction → stage them separately and block normal startup until publication is complete.
- Existing credentials and file references span multiple records and storage systems → verify with fixture logins, file reads, and destination checks before calling the procedure supported.

## Migration Plan

Build and configure the native Planner bundle against an unused destination, retaining the existing Planka deployment. Run the migrator from the bundle with the documented discovery inputs. On a pre-commit failure, Planka returns to its prior running state if interrupted; recover or remove only migration-owned staging as directed before retrying. After a successful import, the source remains available and neither installation synchronizes changes to the other.
