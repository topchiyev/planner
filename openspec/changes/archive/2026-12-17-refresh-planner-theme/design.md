# Planner theme design

## Context

The client has a global stylesheet, component SCSS modules, and existing static image assets. The sign-in page has its own stylesheet and shares the current logo with the About dialog. Browser and installable-app icons are served from `client/public`.

## Goals / Non-Goals

- Give the workspace and sign-in page one visual identity, including a new logo.
- Keep the current page structure, navigation, controls, and authentication behavior.
- No theme picker, view restructuring, new UI dependencies, or server-side changes.

## Decisions

- Use the approved [Slate & Teal visual reference](reference/README.md) and its light and dark palette values. Set the locally hosted WS-Din-Pro family from WebScoring as the UI typeface with a system sans-serif fallback. The reference’s mode switch is for review only, not an application setting.
- Use shared CSS custom properties for recurring colors and component SCSS for local styling. Keep existing component boundaries, DOM structure, and user workflows.
- Use the supplied `branding.svg` lockup, copied unchanged into `client/src/assets/images/`. Preserve its geometry and outlined lowercase wordmark. Style the inline SVG’s `#icon` group with the theme’s teal action color using CSS, independently from the wordmark, which stays black in light mode and light in dark mode. Derive browser/app icons from the same `icon` group. Check legibility at 16, 24, and 32 pixels before exporting icons.
- Use the lockup in the shared signed-in header: replace the home page’s text wordmark and show the brand alongside the existing back control and project name in project and board views. Use the icon alone when header space is limited. Preserve existing links and actions. Replace existing brand assets in place where practical.
- Remove the login page's decorative image and its split-screen styling. Center a compact card on a plain background, placing the logo and existing form inside it. Keep the fields, validation, and authentication steps unchanged.

## Risks / Trade-offs

- Shared styles can cause inconsistent contrast or invisible states in less common views. Check boards, cards, dialogs, menus, forms, and keyboard focus at narrow and wide widths.
- Browser icons may be cached. Verify the new artwork in a clean browser profile or after clearing the cached asset.
