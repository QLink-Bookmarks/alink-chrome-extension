# Saving and Managing Links

## Data Transfer

- Send the page or link URL and title to the server through the background only when the user selects “저장” or “AI 정리”. Keep page-derived data on the client when fetching options, checking saved status, or rendering a saved indicator. Let the server supply the preview, favicon, and whether the link is a video.
- Use [verified targets](page-isolation.md#events-and-data) for links in the page. Limit folder choices for saving and management to folders owned by the signed-in account.
- Send only the keyword the user typed through the background for search. Make no request before input or for a blank keyword, and keep the current page address on the client.

## Messages

- Send save and management requests from content and popup to the background. Validate message inputs there. Keep server error bodies, tokens, and account IDs out of responses and logs. Keep server error codes out of save responses and logs too.
- Send `save/page-info` from the popup to the active tab. Respond only from content in HTTP(S) documents and never from PDFs. Send `save/entry` from the background to top-frame content and `save/archived` from the popup that saved the link to top-frame content in the relevant tab. Handle these messages in content only when they come from the same extension and have no sender tab. Check that the `save/archived` URL matches the current page.
- Send `save/open-link` from content to the background. Open ArcaLinki link details next to the sender tab only when a sender tab and a positive safe-integer link ID are present. Build the destination URL in the extension. Let the popup open the tab directly when opening details from the popup.
- Open the saved URL next to the sender tab for `search/open-link`. Have the background read the member detail by link ID and use its URL exclusively.

## Management

- Make no management API calls on page load or URL changes alone, except to fetch link details for the saved-state preview on a saved page when its actions or note option is enabled. Use only the link ID from the URL index for the preview request. Read the management list from the current account's URL index. Fetch details and the folder list when the user opens the relevant screen.
- Require the server's member detail for management and exclude responses containing only public detail. Shared-folder members may read management details. Only the link owner may change the title, folder, or note, delete the link, or create an action (“액션”). Only the action owner may edit, delete, or complete the action. Have the server check write access to the destination folder when saving a title or moving a link.
- Follow [Messages](#messages) when opening link details from within the page.
- Read the latest member detail for whole-link updates and preserve fields the user did not change. Send each step of a batch action save after the preceding step succeeds. If only some steps succeed, update the index to reflect the applied changes.
