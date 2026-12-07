# Authentication

## Sessions

- Share the session between the web app and extension in the same Chrome profile. Make refresh and sign-out calls from the background and let the browser send and update the HttpOnly cookie. Signing out of the extension ends the web session. Reflect a web sign-out at the extension's next auth check.
- Coalesce refresh requests in the background. Let the request finish after the wait times out so it can update the cookie. The server applies a grace period for the previous cookie on concurrent refreshes. If concurrent refreshes break the web session during development verification, get a user decision before switching to extension-only sessions.
- End the session only when a refresh response has both status 401 and an `AUTH_401_*` code. Treat network failures, CORS or CSRF rejections, server errors, and invalid refresh responses as transient errors and retain user data.

## Data and Messages

- Keep access tokens in background memory only. Use `storage.session` only for session metadata needed on worker restart. Read and write it only from the background.
- Call the API through the shared background client with `Alink-Requester: extension`. Use messages to query state and subscribe to changes from content, popup, and options. Accept only registered message types from the same extension ID in the runtime router.
- Send only sign-in status, session generation, and whether the auth check failed to the UI. Keep tokens, cookies, account IDs, and server error bodies out of messages and logs. Show only temporary names in development verification UI to conceal account identifiers.
- Discard responses from earlier generations on sign-out, session expiry, or account change. Register features holding user data to clean up storage, memory, and in-flight work. After cleanup, announce the state and generation and clear UI query caches. Preserve device settings such as theme and mate selection.

## Build and Server

- Derive the manifest's API host permission from `WXT_API_BASE_URL`. Pin the extension ID with a public key in the manifest only for development and e2e builds. Update `http.cors.extensionIds` on the development server when the development ID changes. For the store ID, follow [Store Release](../AGENTS.md#store-release).
- Use the same keychain settings for the sign-in window and Playwright when opening a signed-in test profile on macOS. Pass `--use-mock-keychain --password-store=basic` to the sign-in window to match Playwright defaults. Record only cookie presence and names in verification evidence.
