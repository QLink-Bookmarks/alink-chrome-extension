# AGENTS.md

Write plans, issue bodies, and PR bodies in Korean. User decisions and confirmed requirements take precedence over this document.

## Stack and Structure

- Target desktop Chromium browsers with WXT (Manifest V3), React 19, strict TypeScript, Tailwind 4, and TanStack Query. Use Bun for packages and scripts, pin verified stable versions, and keep only `bun.lock`.
- Keep entry point setup and screen composition in `src/entrypoints`, domain features in `src/features/{domain}`, shared UI in `src/components/ui`, shared logic in `src/lib`, and providers in `src/providers`.
- Use kebab-case for files, PascalCase for components, and camelCase for functions and variables. Prefix event handlers with `handle` and event props with `on`.
- Manage server state in feature-level TanStack Query hooks. Name queries `use{Domain}Query` and mutations `use{Action}{Domain}Mutation`.

## Permissions and Security

- Read [Permissions](references/permissions.md) before changing permissions, the manifest, or resources exposed to pages. Use only the listed permissions.
- Read [Authentication](references/auth.md) before changing session handling, auth messages, or API access. Keep auth tokens in background memory only.
- Never execute remote code or insert values read from a page into HTML. When saving a link, send only the URL and title from the page to the server.
- Keep AWS identifiers and internal information out of the public repository.
- Get a security review before opening a PR that changes injected code. Record the result in the PR body.

## Page Isolation and Performance

- Read [Page Isolation](references/page-isolation.md) before changing injected code.
- Keep content UI and portals inside Shadow DOM. Use px sizes and keep global CSS out of the page. Preserve page shortcuts and hide the mate in fullscreen.
- Make no network calls from the content script on page load. Stop frame timers when the document is hidden and skip idle animations when reduced motion is enabled.

## Links

- Read [Saving and Managing Links](references/save.md) before changing link saving, management, link detail messages, or link search.
- Read [URL Matching](references/url-matching.md) before changing URL normalization or the local URL index.

## Mate and Product Copy

- Read [Mate States](references/mate-states.md) before changing mate playback, syncing sprite assets, or changing the sprite bundle. Read frame numbers from the manifest, including for new mates supplied in the same format.
- Use “링크 메이트” as the product name in the UI. Propose Korean product copy and let the user choose it.

## Build and Verification

- Bundle only the sprite catalog, atlases, manifests, and badge icons. Exclude `dev-` entry points from store builds and verify with `bun run check:bundle`.
- Prefer shared components and generated tokens. Check gray, pink, and blue accents in light and dark modes.
- Run `bun run typecheck`, `bun run lint`, `bun run format:check`, `bun run test:unit`, Chromium installation, `bun run build:e2e`, `bun run build:dev`, `bun run build`, `bun run check:bundle`, and `bun run test:e2e` in that order. Keep that order in one CI job. Run `bun run tokens:check` locally.
- Use Vitest for pure logic and component behavior and Playwright for flows with the extension loaded. Read [Test Criteria](references/test-criteria.md) when drafting issue test criteria, checking real sites, or recording evidence.

## Store Release

- Register the store extension ID in `http.cors.extensionIds` on the production server. Verify that requests from that ID with `Alink-Requester: extension` reach the production API.
- Deploy `GET /api/links/version` to production so the URL index can detect changes from the app or other devices.

## References

- Keep only rules, invariants, execution-context boundaries, contracts, and their reasons in `references/` when they are hard to infer from code.
- Keep screen composition, flows, states, sizes, colors, timing, copy, and typed request fields in code and tests. Write task-specific test criteria in the issue body.
- Update references only when a rule or boundary changes. Leave them untouched in feature-only PRs.

## Channel Conventions

Use `alink-channel/AGENTS.md` and `PRODUCT.md` as the source for structure, query hook names, tokens, accessibility, and verification. Use WXT entry points in place of Expo Router, semantic HTML in place of React Native primitives, and Tailwind 4 in place of NativeWind. Apply the security rules for background memory and `chrome.storage` to state that would use SecureStore. Safe area, ScrollView, expo-image, Platform, Storybook, and iOS simulator rules are out of scope. Follow the channel issue-workflow for project workflow and design candidates. Check viewports in desktop Chrome.
