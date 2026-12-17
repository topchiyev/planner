# Planner Theme Spec Delta

## Purpose

Give everyone using Planner a consistent visual theme and recognizable branding across the workspace and sign-in page.

## ADDED Requirements

### Requirement: Shared default theme
Planner SHALL present the refreshed theme to all users without requiring an opt-in. Existing views, navigation, controls, and workflows SHALL remain available in their current structure.

#### Scenario: A user opens an existing workspace
- **WHEN** a user opens Planner after the update
- **THEN** the workspace uses the new appearance without requiring a setting change or changing how the user navigates and works

#### Scenario: A user interacts at a narrow viewport or with a keyboard
- **WHEN** a user opens a restyled view on a narrow screen or navigates with a keyboard
- **THEN** the existing controls remain usable, with readable contrast and visible keyboard focus

### Requirement: Consistent Planner logo
Planner SHALL use the supplied logo on sign-in and in the shared header across authenticated pages, and matching artwork for browser and installable-app icons.

#### Scenario: A user encounters Planner branding
- **WHEN** a user opens sign-in, a signed-in page, the About dialog, or a browser tab
- **THEN** the branding uses the supplied Planner logo or its compact icon rather than the previous artwork

### Requirement: Refreshed sign-in page
Planner SHALL present the logo and existing sign-in form in a centered card on a plain background, without a decorative image panel. Authentication behavior SHALL remain unchanged.

#### Scenario: A user signs in or encounters an authentication error
- **WHEN** a user enters credentials, receives a validation error, or proceeds to an existing second-factor challenge
- **THEN** the same flow remains available and the existing messages and controls are readable and usable
