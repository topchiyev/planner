# Tasks

## 1. Detection and refusal

- [ ] 1.1 Add the bundled migration entry point and document the finite Planka path/environment lookup and supported launch methods. Test successful resolution, missing or ambiguous installations, unsupported schemas, and no search outside declared inputs.
- [ ] 1.2 Implement read-only preflight and clean-target checks for MongoDB, file storage, prior imports, and endpoint conflicts. Test refusal with accounts, modified settings, stored files, and shared storage, and prove neither installation is changed on refusal.

## 2. Complete copy

- [ ] 2.1 Implement source write quiescence and the PostgreSQL-to-MongoDB schema map. Test full fixture table coverage, preserved IDs and relationships, login with unchanged password and TOTP, and protected preservation of retired-feature data. Test that diagnostics omit secrets.
- [ ] 2.2 Copy and verify local and configured S3-compatible file data into independent storage. Test representative attachments, avatars, and backgrounds, failure on missing files, matching checksums, and correct reference and storage totals.

## 3. Publication and startup

- [ ] 3.1 Stage and verify the import behind a startup guard, with safe recovery. Document recovery and test interruption during copying and publication, no partial Planner startup, and restoration of Planka's pre-migration running state on failure.
- [ ] 3.2 Start and health-check both applications only after successful import; document the one-command workflow and startup-only recovery. Test healthy independent endpoints and failure reporting without redriving a committed import.
- [ ] 3.3 Run the documented migration against a real Planka Community v2.3.1 fixture and a clean, natively built Planner bundle. Verify logins, data and file integrity, separate writes, unchanged source data, and refusal to rerun against the migrated destination.
