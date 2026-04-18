# Vault Zero

Minimal first-person dungeon explorer for the Even device.

## Run

```bash
npm start
```

If port `3001` is busy:

```bash
PORT=3011 npm start
```

## Package

```bash
npm run build
npm run pack
```

This writes `vault-zero.ehpk`, which is the file to upload in the Even hub.

## Controls

- Glasses click: move forward
- Glasses double-click: move backward
- Glasses swipe up: turn left
- Glasses swipe down: turn right

## Notes

- The dungeon logic stays as a simple 2D grid map, but the player view is a textured first-person 3D raycast.
- `server.js` will try to serve `@evenrealities/even_hub_sdk` from local `node_modules`, then from `../flash`, then `../tabs`.
- `build.mjs` uses the same SDK fallback logic and writes a packaged `dist/` folder for `.ehpk` builds.
- For a fully standalone copy of this project, install the SDK in this folder too.
