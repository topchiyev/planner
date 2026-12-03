# Approved Planner visual reference

[Open the reference preview](preview.html) from an HTTP server serving the repository root. For example:

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

While this change is active, open `http://127.0.0.1:4173/openspec/changes/refresh-planner-theme/reference/preview.html`. The Light/Dark switch is for review only; the preview is not the application and does not sign in.

- **Palette:** [palette.css](palette.css) records both approved Slate & Teal palettes. The light primary action is `#00828A` with white text and a separate `#007480` focus ring. In dark mode, the primary action and focus color are both `#60E1E0`, with dark slate `#244653` button text.
- **Typography:** Use the local WS-Din-Pro WOFF2 faces in `client/src/assets/fonts/ws-din-pro/`; use a system sans-serif fallback. The wordmark is already outlined in the logo and must not be typeset again.
- **Branding:** The source of truth is `client/src/assets/images/branding.svg`. Preserve its shape and spacing. Style the SVG’s `icon` group with the active theme’s teal; keep the wordmark black in light mode and off-white in dark mode. Use the full logo on sign-in and in the shared signed-in header where space allows; on narrow headers, use the icon alone. Derive favicons and installed-app icons from the same source mark.
- **Layout:** Sign-in is a centered card on a plain background, with no decorative image or split-screen panel. Signed-in pages retain their existing layout, navigation and controls.
