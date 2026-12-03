# Refresh Planner's default theme

## Why

Give Planner a recognizable visual identity and make the sign-in page feel like part of the same product as the workspace.

## What Changes

- Replace the current default styling for everyone. There is no theme selector or per-user opt-in.
- Use the supplied Planner logo on the login page, the shared header on signed-in pages, and the About dialog. Use the icon for browser/app icons.
- Replace the login page's decorative image panel with a plain background and a centered card containing the logo and existing sign-in form. Restyle the authenticated workspace without rearranging its views or changing workflows.

## Capabilities

### New Capabilities

- `planner-theme`: The shared visual theme, brand assets, and sign-in appearance presented to everyone using Planner.

### Modified Capabilities

None.

## Impact

Frontend styles and static assets only. No redesign of view structure, new settings, application logic changes, dependencies, API changes, or data migrations. Minimal asset-reference updates are in scope if needed.
