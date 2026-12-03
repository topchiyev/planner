# Tasks

## 1. Visual direction and branding

- [x] 1.1 Preserve the approved Slate & Teal light and dark palettes, WS-Din-Pro webfonts, and supplied branding in the [visual reference](reference/README.md).
- [ ] 1.2 Use `client/src/assets/images/branding.svg` on sign-in, in the shared signed-in header, and in About. Add an icon-only treatment for narrow headers and verify matching browser/app icons at 16, 24, and 32 pixels in both themes.

## 2. Default theme and sign-in

- [ ] 2.1 Apply the approved [light and dark palette](reference/palette.css) and local WS-Din-Pro font to the existing workspace using shared CSS values and component style overrides. Keep navigation, view structure, and behavior unchanged.
- [ ] 2.2 Remove the sign-in illustration and split-screen layout. Center a card containing the logo and existing form; restyle validation messages and authentication dialogs without changing the sign-in flow.

## 3. Verification

- [ ] 3.1 Check the sign-in page and key workspace views at narrow and wide viewport sizes. Verify text contrast, keyboard focus, and form states.
- [ ] 3.2 Verify the logo and icons in a clean browser session. Run the client build and tests, and smoke-test sign-in, invalid credentials, and TOTP on a disposable account.
