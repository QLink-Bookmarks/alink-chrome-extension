# Mate States

## Playback

- Follow the character manifest and [animation contract](mate-sprite/animation_contract.json) for frames, playback duration, transitions, and idle conditions. Apply the same rules to new characters in the same format.
- Stop frame timers when the document is hidden or enters fullscreen. Skip idle animations when reduced motion is enabled.

## Bundle

Sync [sprite packages](mate-sprite/README.md) with `bun run sync-mates --package <package-dir>`. Bundle only the catalog, character atlases and manifests, icon manifests and overlay coordinates, and icon PNGs in both sizes. Follow [Web-Accessible Resources](permissions.md#web-accessible-resources) for assets exposed to pages.
