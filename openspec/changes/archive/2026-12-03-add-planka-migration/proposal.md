# Proposal

## Why

Planner uses MongoDB, so an existing PostgreSQL-backed Planka installation cannot be opened directly in Planner. An operator needs a one-time migration that preserves the installation's data and leaves both applications running independently.

## What Changes

- Add a migration script alongside the native Planner bundle. It locates Planner relative to itself and locates Planka only through documented standard paths and environment variables.
- Refuse to migrate if either installation is missing, cannot be identified safely, or the bundled Planner destination is not clean. Do not merge or overwrite an existing Planner instance.
- Copy the complete supported Planka installation data, including accounts, password hashes, permissions, workspace records, configuration, and stored files. Do not silently drop records for features Planner no longer offers.
- Verify the copy before starting both applications with their own databases, storage, and endpoints. Do not replace or remove Planka.

## Capabilities

### New Capabilities

- `planka-migration`: Detect, validate, and copy a Planka installation into a clean bundled Planner installation, then start both.

### Modified Capabilities

None.

## Impact

Adds a native migration entry point, a PostgreSQL reader, MongoDB import logic, file transfer, and a short operator guide. This is a one-time copy, not a synchronization service, in-place upgrade, or new distribution format.
