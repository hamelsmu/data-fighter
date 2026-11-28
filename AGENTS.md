# Data Fighter

Use [README.md](README.md) for Node setup, local multiplayer, and controls.

## Making changes

- **Combat and moves.** Start in `engine.mjs` and `roster.mjs`. Keep game rules in the simulation. Use `fighterMoves()` to list a fighter’s moves, since a super is optional. Fighter select previews run the same engine as a match.
- **Multiplayer.** The host simulates the fight and the guest renders snapshots and events. For new replicated fields, update both serialization and validation in `app.mjs`. Use `e2e/fixtures.mjs` to check both seats over WebRTC, WebSocket, or HTTP relay. Room membership and access live in `server/` and `api/`.
- **Browser builds.** Edit the source files and run `npm run build` after changes that affect the bundled game. Commit the regenerated `Play Data Fighter.html` with its source changes. `site-files.mjs` discovers assets from literal references, so verify new assets with both the offline build and `node build-site.mjs` when changing the asset graph.

## Verification

Run `npm test` for logic changes. For browser changes, install Chromium with `npx playwright install chromium` and run the relevant specs with `npm run test:e2e -- <spec>`. Playwright starts an isolated local server with fixture passwords and in-memory room storage. Set `DF_E2E_PORT` if the test port is busy. Run the offline specs against a freshly generated HTML file.

## Public repository

Keep real credentials in your ignored `.env.local` or in your deployment’s environment. Use fixture values for local tests. Review staged files, including generated bundles, for secrets, private deployment details, machine-specific paths, and debug captures before committing.
