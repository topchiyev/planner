// A non-square local image makes the crop test independent of external services.
export default function serveAvatars(page) {
  return page.route('**/avatars/*', (route) =>
    route.request().url().endsWith('/broken')
      ? route.fulfill({ status: 404 })
      : route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="teal"/></svg>',
        }),
  );
}
