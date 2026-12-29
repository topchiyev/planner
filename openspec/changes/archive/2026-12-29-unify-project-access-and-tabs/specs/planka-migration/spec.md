# Planka migration

## MODIFIED Requirements

### Requirement: Complete and confidential data migration
The script SHALL copy application data and stored files, preserving identities, relationships, and credential material. It SHALL preserve data for removed features without enabling them. Unmappable data, incorrect file lengths, and unacknowledged missing files SHALL cause failure. Secrets SHALL NOT appear in diagnostics.

#### Scenario: An operator acknowledges missing source files
- **WHEN** the source is already missing referenced files and the operator provides an acknowledgment matching that exact set
- **THEN** the script retains the references, reports the absence, and does not synthesize any missing contents

#### Scenario: An existing account signs in after migration
- **WHEN** a local Planka account with a password and configured second factor is migrated
- **THEN** the same password and second factor work in Planner and the account keeps its roles and memberships under Planner's single project policy; the script never asks for or prints the plaintext password

#### Scenario: Source data belongs to a removed feature
- **WHEN** the source contains records or assets with no active Planner feature
- **THEN** the data is retained in protected destination migration storage and is not activated or exposed through the application

#### Scenario: Source contains a former private project
- **WHEN** a supported source contains a project with an owner-manager reference
- **THEN** the operator is warned that all Planner administrators will have full project read access and import cannot publish without acknowledging that impact
- **AND** the verified import preserves the project, manager and membership identities and retains the former owner relationship only in protected migration evidence, not as an active restriction
- **AND** restart or resume cannot bypass the acknowledgement or reactivate the old policy
