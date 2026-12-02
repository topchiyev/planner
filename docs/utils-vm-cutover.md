# Reversible Planner trial on `utils-vm`

The trial uses the existing `https://planka.smartscoring.com` nginx listener; a final takeover requires the owner's approval. DNS, TLS, and the other nginx sites are not part of the move. Keep the PLANKA application and PostgreSQL containers, image digests, Compose configuration, deployment secrets, and bind mounts under `/app/planka` intact through acceptance. Do not run Compose `down`, remove volumes, or change the source database schema.

Use the [native operations guide](operations.md) for exact installation and migration commands and the [backup guide](development.md#native-backup-and-staged-restore) for the clean restore. Record candidate and capture digests, run and generation IDs, backup IDs and restore evidence in a restricted operator record. Do not put application records, attachment paths, account details, credentials or one-time grants in Git or chat.

## Before freezing PLANKA

1. Verify the signed amd64 candidate and dependencies. Pre-stage Planner using `setup --mode import --public-url https://planka.smartscoring.com`. Keep the existing public nginx site unchanged. Test Planner via a separate loopback-only TLS listener using the final hostname and TLS SNI through an SSH tunnel or local request overriding only the connection destination. Preserve the production authority in the request; do not expose setup or recovery on a public staging path. Use Planner’s Unix socket and a destination-specific proxy token. Validate the staged final nginx site without serving it publicly; preserve the original target of `/etc/nginx/sites-enabled/planka.conf` and verify `nginx -t` before any reload.
2. Identify a clean Noble amd64 VM with AVX for the Planner restore drill, and a protected off-host destination for the matched backups. Verify free disk and memory before running PostgreSQL restore and Planner together. Arrange a maintenance window and privately identify the enabled imported administrator who will complete recovery. Freeze automated clients and uploads as well as browser users. Agree that trial edits are disposable unless explicitly retained; do not allow independent production writes to both applications.

### Pre-staged paths on `utils-vm`

- `/root/planner-cutover/source/`: protected copies of the original nginx site and Compose YAML; these are **not** the database and media backup.
- `/root/planner-cutover/candidate/`: installed signed candidate and manifest. The verifier and trusted public key are in its parent directory.
- `/root/planner-cutover/work/planner-site.conf`: staged public nginx site; `/root/planner-cutover/work/test-nginx.conf` checks it alongside the unchanged nginx sites. Verify the live configuration again immediately before an actual switch.
- `planner-cutover-preview.service`: separate nginx process listening on `127.0.0.1:28443`. Use `curl --connect-to planka.smartscoring.com:443:127.0.0.1:28443 https://planka.smartscoring.com/health/live` from `utils-vm`. Before import, liveness should return 200 and readiness should return 503. Keep recovery access private.

## Final capture and validation

1. Stop only the PLANKA application service in `/app/planka/compose.yaml` and confirm that no PLANKA client can still write. Keep its PostgreSQL service available for a custom dump of the PLANKA database. Copy the matching live tree at `/app/planka/data` while the application remains stopped. Preserve source config and the nginx route separately from the Planner capture. Verify and securely copy the protected source backup off-host, then restore the PLANKA database into an isolated PostgreSQL 17 instance, never into the live service. Record the cutover timestamp and verify representative counts from the restored source.
2. Build the capture manifests from the frozen dump and exact file keys and run native prepare, preflight, stage and verify. Review the independent reconciliation; recover missing originals when possible or obtain explicit approval for the precise exceptions bound to this run and manifest. Hard verification failures abort the cutover. A failed or postponed cutover returns traffic to PLANKA and requires a fresh capture once PLANKA has accepted writes again.
3. Recover an enabled imported administrator privately, then activate the verified generation with workspace writes paused. Through the isolated TLS path confirm readiness, administrator/member access, denial outside the workspace scope, and a private migrated attachment. Standard import does not transfer passwords or MFA enrollment; use Planner's approved recovery flow at this stage.
4. Run `plannerctl backup create --json` before enabling writes. Preserve the complete archive and a separately trusted manifest SHA-256. On the isolated clean installation, run `plannerctl backup restore` and `plannerctl backup activate` with that exact digest. Confirm the expected generation and `activeReadOnly` state, and open a migrated private attachment as an authorized user. Do not enable test writes on the public instance until this drill succeeds.

## Live trial handoff

- During the Planner-at-root trial, `/etc/nginx/sites-enabled/planka.conf` pointed to `/etc/nginx/sites-available/planner-planka.conf`; its original PLANKA target remains `/app/planka/nginx/planka.conf`. The private preview and isolated PostgreSQL restore container were stopped. See the current side-by-side routing below.
- The pre-test backup is under `/var/lib/planner/backups/`. Look up its ID and exact path in the restricted operator record. Retrieve administrator credentials only through the approved private operator channel. A baseline restore reverts credential state along with workspace data; have a secure way to recover access after a reset.
- The final source rollback archive and Planner baseline have protected off-host copies. The independent restore receipt is in the restricted operator record. The restore verified the active generation, a private attachment digest, and refusal of an authenticated write. Leave the backup and its independently recorded manifest digest unchanged during the trial.

## Existing-password follow-up

If adopting existing PLANKA passwords, use only the independently reviewed signed upgrade and the [local adoption procedure](operations.md#adopt-existing-planka-passwords-after-cutover). Back up the current workspace before the upgrade. Do not change nginx, restart PLANKA, reimport its data, or replace the original pre-test Planner archive. When the current workspace is still free of trial edits, a separate verified post-adoption backup can preserve existing-password sign-in for future resets; keep both backups. Restoring the original pre-adoption archive does not restore adopted credentials.

## Current side-by-side trial

PLANKA serves `https://planka.smartscoring.com/` and Planner serves `https://planka.smartscoring.com/planner/`. Both applications are running against their own stores. Do not switch the root route to Planner again until the owner explicitly requests it. Edits made in either workspace do not flow to the other; reconcile the edits to retain before any switch.

The enabled vhost is `/etc/nginx/sites-available/planka-planner-side-by-side.conf`. It preserves the original PLANKA upstream and strips `/planner` once before forwarding to Planner's trusted Unix proxy. Planner's systemd drop-in sets `PLANNER_BROWSER_PREFIX=/planner` without changing the configured HTTPS origin. Planner's OAuth/MCP protocol is not published in this mode; use `/planner/account-recovery` for Planner recovery. Both apps share one browser security origin; separated upstream cookie handling does not provide browser isolation.

If withdrawing only the Planner trial, keep PLANKA public and keep the existing cookie filter and protocol exclusions in the PLANKA vhost. Preserve the Planner data, configuration and pre-mount backup. Restore Planner to `/` only in a separately approved cutover, after removing the prefix setting and validating the matching vhost.

## Switch, roll back, or reset

- **Switch to Planner:** Point only the existing `planka.smartscoring.com` nginx site at Planner. Require `nginx -t` before reload; verify public HTTPS readiness, login, boards, attachment access and an unrelated site. Keep PLANKA stopped. Enable Planner writes explicitly for the correct migration run after approval to start the trial.
- **Switch back to PLANKA:** Stop or fence Planner writes and preserve its current recovery backup if it has accepted any. Restart the retained PLANKA application against its original database and assets, verify it on loopback, and restore the original nginx site with a config test and reload. Verify HTTPS and unrelated sites. Planner's migration rollback is not an nginx switch and refuses after the first workspace write. No Planner edits flow back automatically; preserve and reconcile any real edits before discarding anything.
- **Reset Planner without returning to PLANKA:** Stop new test access; preserve the current Planner installation and a protected recovery backup. Restore and activate the saved pre-test archive into a clean destination using its original digest and a new destination proxy credential. Do not restore over the existing workspace. Confirm read-only, exact generation and private media. Route the original public HTTPS origin to the reset destination and explicitly enable writes using the backup's original run ID when ready to resume testing. Restored users sign in again; sessions, trust and linked consent are not restored.
