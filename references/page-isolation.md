# Page Isolation

## Host and Styles

- Run the content script only in the top frame. Keep UI and portals in a closed Shadow DOM. Use an open Shadow DOM only on the isolation verification page for measurement. Hide the mate in fullscreen. Make no network calls from the content script on page load.
- Give the host fixed positioning, zero size, and no pointer events to keep it out of page layout. Return input to the page in hidden UI areas.
- Keep styles and tokens inside the shadow root and reset styles inherited from the page. Add no global page CSS or web fonts. Use px and reject rem in store bundle checks.
- Use the toolbar popup on internal Chrome pages, the Chrome Web Store, new tabs, the PDF viewer, `view-source:`, and `file://` pages without permission.

## Events and Data

- Detect outside clicks with `event.composedPath()`. Preserve page shortcuts and default actions. Keep input, composition, and key events inside the shadow root from bubbling to the page. Capture-phase listeners on `document` or `window` receive these events first.
- Limit `window` key listeners to activity detection and Esc to cancel a drag. Keep both passive. Remove listeners for states such as dragging or an open speech bubble when the state ends.
- Resolve link targets from the `composedPath()` of trusted events. Use the cursor target only while it remains in the document and matches `:hover`. Use the right-click target only when its recorded URL matches the URL Chrome supplies. Keep tracking data in the content script and register passive tracking listeners.
- Subscribe to `storage.sync` in content for settings changes. Subscribe to `storage.local` changes in the background and send only the position value when syncing position.
