# Colossus — Single-player edition

Explore the archipelago as a growing Titan, defeat island guardians, and earn persistent upgrades and Titan Essence. The browser runs the entire world simulation locally; no game server, online rooms, socket connection or multiplayer mode is included. The separate original project is not part of this repository.

- **Solo Journey:** explore, fight and collect Essence; spend three in Pause for up to 20% vitality and 30% shield recovery. Major guardian victories unlock lasting upgrades.
- **Solo Expedition:** guided exploration and challenge progression.
- Progress and preferences are saved on the current device/browser. Saves do not sync between devices.
- Keyboard: WASD + drag camera, Shift sprint, Space jump/ground slam, F punch, B block, Q dodge, E stomp, L/K target lock/switch; on-screen touch controls and optional gamepad supported.

## Run locally

Requires Node 24 and npm.

```sh
npm ci
npm test
npm run dev
npm run build
npm run preview
```

Vercel builds the static Vite site from the repository into `dist/` (no server functions or credentials). The supplied production release excludes development logs, backups and local save files. Optional offline save caches the game on the user's device. The `?debug=1` query enables opt-in local-only diagnostics for testing.

## Assets

The game artwork and original procedural geometry belong to the project. Runtime field recordings, Foley and background track are from locally verified CC0 1.0 sources, with author, title, source/license links and SHA-256 fingerprints in `audio-sources/processed-manifest.json`. Only the processed runtime audio files are included; no source download is required. Three.js, Rapier and other dependencies retain their own licenses. No claim of open-source licensing is implied for the original game.
