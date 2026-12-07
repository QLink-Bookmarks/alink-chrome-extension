# Permissions

| Item                                                | Reason                                                      | Install warning                               |
| --------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------- |
| `storage`                                           | Store extension settings.                                   | No separate warning                           |
| `contextMenus`                                      | Register the menu for saving web links.                     | No separate warning                           |
| Content script `<all_urls>`                         | Mount the mate in the top frame of eligible pages.          | Read and change all your data on all websites |
| Production API host `https://api.archivelink.app/*` | Check the web session and call the API from the background. | Covered by the `<all_urls>` warning           |

Limit `host_permissions` to the single [API host for the build](auth.md#build-and-server). Use the default Manifest V3 content security policy. Register keyboard shortcuts with the manifest's `commands` key and keep it out of the permissions list.

## Web-Accessible Resources

Expose only the following resources to `<all_urls>` through dynamic URLs. Bundle shadow styles and sprite manifests in the content script.

- `mates/characters/*/{32,64}/atlas.png`
- `mates/icons/for-{32,64}/hover-rays-{blue,gray,pink}.png`
- `mates/icons/for-{32,64}/{bookmark-plus,check,folder-check,saving-chain,error}.png`

Get user approval before adding or broadening permissions. Update the table, manifest, and allowlist in `scripts/check-bundle.ts` together after approval. Let the user choose the Korean permission explanations for the store.
