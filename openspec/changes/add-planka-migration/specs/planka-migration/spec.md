# Planka Migration Spec Delta

## Purpose

Let an operator copy a Planka installation into a fresh Planner installation without resetting accounts, losing data, or replacing the source.

## ADDED Requirements

### Requirement: Bounded installation detection
The migration script SHALL locate Planner only within its own native bundle. It SHALL detect Planka from documented standard installation paths and environment variables only, without searching arbitrary directories or unrelated installations. It SHALL refuse to run if either installation is missing, ambiguous, or outside the documented compatibility range.

#### Scenario: Both installations are detected
- **WHEN** a supported Planka installation is available through a documented location or environment configuration and Planner is present in the script's bundle
- **THEN** the script identifies both installations and their database, file storage, and startup configuration

#### Scenario: A source exists only at an undisclosed nonstandard location
- **WHEN** Planka cannot be detected from documented inputs, or the bundle has no usable Planner installation
- **THEN** the script exits with an actionable diagnostic without making changes or scanning other locations

### Requirement: Clean and independent Planner destination
The script SHALL refuse a destination already containing user data, workspace data, stored files, customized persisted settings, or a previous incomplete import. It SHALL accept only a fresh destination, including untouched schema and seed defaults. Source and target SHALL have independent writable storage and non-conflicting application endpoints.

#### Scenario: Planner has already been used
- **WHEN** Planner has an account, a workspace record, a stored file, or other non-default persisted state
- **THEN** migration is refused before copying data or changing either application's running state

#### Scenario: The installations cannot run independently
- **WHEN** the two configurations would share writable file storage or conflict on a listener
- **THEN** the script refuses migration and identifies the conflict without exposing credentials

### Requirement: Complete and confidential data migration
The script SHALL copy all application data and stored files from a supported Planka installation, preserving identities, relationships, and credential material. It SHALL preserve data for removed features without enabling them. Unmappable or missing data SHALL cause failure rather than a partial import reported as success. Secrets SHALL NOT appear in diagnostics.

#### Scenario: An existing account signs in after migration
- **WHEN** a local Planka account with a password and configured second factor is migrated
- **THEN** the same password and second factor work in Planner and the account keeps its permissions; the script never asks for or prints the plaintext password

#### Scenario: Source data belongs to a removed feature
- **WHEN** the source contains records or assets with no active Planner feature
- **THEN** the data is retained in protected destination migration storage and is not activated or exposed through the application

### Requirement: Verified import before starting both applications
The script SHALL use a consistent source snapshot, verify the destination copy, and leave the source data intact. After a successful import it SHALL start Planka through its detected installation method and Planner from the bundle, verify both are healthy, and report where to reach them.

#### Scenario: Normal Planka startup may change source data
- **WHEN** source startup options can rewrite accounts or quota settings, a persisted active-user limit can deactivate accounts, or source startup configuration cannot be verified
- **THEN** migration is refused before changing either application's running state, without changing the source or bypassing its startup procedure

#### Scenario: The import succeeds
- **WHEN** the copy and integrity checks pass
- **THEN** both applications are running independently and Planka's workspace has not been replaced or modified by the import

#### Scenario: The import or startup fails
- **WHEN** copying, integrity checks, or startup fail
- **THEN** the script reports failure, does not expose a partial Planner import, restores Planka's prior running state if interrupted, and gives recovery steps without overwriting existing data
