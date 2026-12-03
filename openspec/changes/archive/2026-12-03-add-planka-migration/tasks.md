# Tasks

## 1. Detection and refusal

- [x] 1.1 Add the bundled migration entry point and document the finite Planka path/environment lookup and supported launch methods. Test successful resolution, missing or ambiguous installations, unsupported schemas, and no search outside declared inputs.
- [x] 1.2 Implement read-only preflight and clean-target checks for MongoDB, file storage, prior imports, and endpoint conflicts. Test refusal with accounts, modified settings, stored files, and shared storage, and prove neither installation is changed on refusal.

The `--detect` and `--preflight` entry points passed against the official Planka Community v2.3.1 Compose image, PostgreSQL 17, and a fresh MongoDB 8 replica set on a native Planner build. Eleven focused tests passed, covering bounded detection, ledger refusal, repository and storage refusal, port conflicts, and clean, seeded, and non-clean MongoDB states. The server and client regression suites passed (138 and 5 tests). No import was performed.

## 2. Complete copy

- [x] 2.1 Implement source write quiescence and the PostgreSQL-to-MongoDB schema map. Test full fixture table coverage, preserved IDs and relationships, login with unchanged password and TOTP, and protected preservation of retired-feature data. Test that diagnostics omit secrets.
- [x] 2.2 Copy and verify local and configured S3-compatible file data into independent storage. Test representative attachments, avatars, and backgrounds, failure on missing files, matching checksums, and correct reference and storage totals.

**Source restart decision:** Refuse configurations whose ordinary startup could modify accounts or quota state rather than skipping upstream seeding. Preflight now checks declared/effective seed options and the persisted active-user limit. All 15 focused checks passed; with an active-user limit set in the real Planka fixture, refusal left the source process, source setting, and empty destination intact. The import stops only the selected service, checks the exact upstream catalog and compares two read-only PostgreSQL snapshots. The official fixture preserved decimal IDs and relationships, accepted the original password and TOTP, and retained retired notification records and custom terms outside the live app. The media fixture covered attachments, avatars and backgrounds, missing-file refusal, references and totals. S3 migration was exercised through the AWS SDK against a disposable S3-compatible HTTP fixture, including independent buckets, checksums, no overwrite and replay.

## 3. Publication and startup

- [x] 3.1 Stage and verify the import behind a startup guard, with safe recovery. Document recovery and test interruption during copying and publication, no partial Planner startup, and restoration of Planka's pre-migration running state on failure.
- [x] 3.2 Start and health-check both applications only after successful import; document the one-command workflow and startup-only recovery. Test healthy independent endpoints and failure reporting without redriving a committed import.
- [x] 3.3 Run the documented migration against a real Planka Community v2.3.1 fixture and a clean, natively built Planner bundle. Verify logins, data and file integrity, separate writes, unchanged source data, and refusal to rerun against the migrated destination.

`bash scripts/test-planka-migration.sh` passed with the official Planka v2.3.1 image, PostgreSQL 17, MongoDB 8, and the native Planner build. The check forced a missing-file capture failure and a MongoDB publication failure, verified startup refusal while incomplete, verified Planka resumed, resumed publication from the journal, and verified startup-only recovery after a deliberately occupied Planner port. The source PostgreSQL data digest was unchanged before separate-write checks; independent writes, private file download, TOTP sign-in, and repeat migration refusal passed. Final verification also passed 18 focused checks, 138 server tests, 5 client tests, lint on the changed database modules, and strict OpenSpec validation. The initial qualification did not touch live installations. The follow-up deployment on `utils-vm` verified digest-pinned Compose detection, pause/unpause without a Planka restart, public `/planner/` routing and WebSocket upgrade, and exact acknowledgment of three pre-existing missing attachment originals and their six thumbnails.
