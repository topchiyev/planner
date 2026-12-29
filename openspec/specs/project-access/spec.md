# project-access Specification

## Purpose

Give every collaborative project the same access rules without turning membership in one workspace into access to another.

## Requirements

### Requirement: One kind of project
Planner SHALL create projects without a visibility type or designated owner. Only active administrators and Project Owners may create projects; the creator SHALL become a manager. No project screen, API representation or control SHALL offer private or shared modes.

#### Scenario: Create a project
- **WHEN** an eligible account submits a valid name without a type
- **THEN** one project opens with that account as manager and no board or Discovery required
- **AND** an ordinary member cannot create a project through the UI or a direct request

#### Scenario: Manage projects from Home
- **WHEN** a user opens grouped or ungrouped Home, favorites, a project card or project settings
- **THEN** there are no ownership or visibility-type groups, badges, switches or owner transfer actions
- **AND** search, ordering, favorites, hide/show and manager controls still work where permitted, without hiding being an access control

#### Scenario: An old client requests privacy
- **WHEN** a client supplies a retired project type or owner field on create or update, including an explicit null
- **THEN** Planner refuses the whole request with actionable upgrade guidance, without creating a project, partially applying other changes or returning private data

#### Scenario: An update cannot reveal project details
- **WHEN** an outsider or Discovery-only member sends an empty, unrecognized or mixed project update over HTTP or a socket
- **THEN** the request fails as for an unavailable project with no detail or mutation, even when no recognized fields survive validation

### Requirement: Consistent project permissions
Active administrators and managers of a project SHALL have full project read access. Other active accounts SHALL see only projects reachable through current board or Discovery membership and only the resources each membership allows. Browser, REST, live events and MCP SHALL enforce the same access boundaries. Full read alone SHALL NOT confer editing, contribution or private draft access.

#### Scenario: Administrator without membership
- **WHEN** an administrator with no membership opens an existing project through the UI or an authorized MCP connection
- **THEN** boards, cards, shared investigations, their shared history and files are readable, but board editing and answering still require their respective rights
- **AND** no other person's unsubmitted answers or staged files are disclosed

#### Scenario: Partial readers and outsiders
- **WHEN** a board member, a Discovery-only member and an unrelated Project Owner inspect the same project
- **THEN** the first retains normal board scope, the second gets only project identity and authorized investigation data, and the third gets nothing solely from their account role
- **AND** no restricted sibling is disclosed by names, counts, order entries, search, downloads, notifications or direct links

#### Scenario: Rights change in an open session
- **WHEN** an administrator is demoted or a manager or member loses a role while connected
- **THEN** lists, tabs, active content, subscriptions and subsequent requests lose exactly the access no longer independently authorized
- **AND** promotion or invitation makes newly permitted resources reachable without duplicate entries or a fresh OAuth grant

### Requirement: Management without personal ownership
Planner SHALL retain administrator and manager authority to manage eligible managers, and require project management rights to create boards or Discoveries or delete a project. No account SHALL have special manager privileges by virtue of being the creator. Deleting a user SHALL NOT delete a project.

#### Scenario: Change managers
- **WHEN** an administrator or project manager adds another eligible manager and removes the original creator as manager
- **THEN** the project remains intact, including separately held memberships, and an attempt to remove the last manager directly is refused

#### Scenario: Delete a sole manager account
- **WHEN** an authorized administrator deletes an account that is the sole manager of a project
- **THEN** the deleting administrator takes over management before the project could be left unmanaged, or deletion fails without a partial change
- **AND** boards, investigations, files and history survive and explicit project deletion remains blocked by boards or any Discovery, including archived ones

#### Scenario: First item and deletion race
- **WHEN** a manager creates the first board or Discovery concurrently with project deletion
- **THEN** either creation commits and deletion is refused, or deletion commits and creation fails without an orphan, false success or cleanup of committed work

### Requirement: Safe transition from legacy projects
Upgrade SHALL apply the single policy to all projects, retaining IDs, relationships, files, history and existing managers, including former owners. Before broadening administrator access, the upgrade SHALL report the impact and require explicit operator acknowledgement for formerly private projects. Repeating an upgrade SHALL NOT duplicate records or restore obsolete controls.

#### Scenario: Upgrade both former types
- **WHEN** an operator rehearses an upgrade with one private and one shared project, then applies the acknowledged conversion twice
- **THEN** the rehearsal identifies the access expansion without writing data, each former owner remains a manager, both projects use identical rules and no unrelated member gains access
- **AND** bookmarks, ticket identifiers, investigation revisions, private drafts and membership roles remain intact

#### Scenario: Unsafe or interrupted upgrade
- **WHEN** acknowledgement is missing for affected projects, a manager reference cannot be reconciled, or conversion stops before verification
- **THEN** the new application does not serve mixed or silently broadened permissions and reports a safe recovery path without exposing project contents
