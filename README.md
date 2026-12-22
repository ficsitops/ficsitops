<p align="center">
  <a href="https://ficsitops.app"><img src="branding/readme-banner.png" alt="FicsitOps: Less calculating. More building." width="100%"></a>
</p>

<p align="center">
  <a href="https://ficsitops.app"><img src="https://img.shields.io/badge/live-ficsitops.app-ff9e38?style=flat-square" alt="Live at ficsitops.app"></a>
  <a href="https://github.com/ficsitops/ficsitops/actions/workflows/web.yml"><img src="https://github.com/ficsitops/ficsitops/actions/workflows/web.yml/badge.svg" alt="Checks"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-PolyForm%20Strict%201.0.0-293744?style=flat-square" alt="License: PolyForm Strict 1.0.0"></a>
</p>

# FicsitOps

An unofficial production planner for Satisfactory. Pick what to make and how fast, and FicsitOps works out the machines, clocks, belts, power and raw resources, then keeps a build list you can check off while playing.

## Run locally

Use the Node version in `.node-version`.

```sh
npm ci
npm run dev
```

The dev server uses the game data in `.local/game-data` when it exists, and the synthetic sample otherwise.

## Verify

```sh
npm run lint
npm run typecheck
npm run test:unit
npm run build
npx playwright install chromium
npm test
```

Tests run on an invented sample dataset. Set `FICSITOPS_SYNTHETIC_DATASET`, `FICSITOPS_PROGRESSION_FIXTURE` and `FICSITOPS_INSTALLED_DATASET` to run the extra checks against the normalizer's output.

## Deploy

`npm run build:public` builds the site with the game data. The Deploy workflow runs it after the checks pass on `main` and publishes to Cloudflare Pages.

## Layout

| Path                      | What it holds                                         |
| ------------------------- | ----------------------------------------------------- |
| `apps/web`                | The site: front page, planner and browser tests       |
| `packages/solver`         | The production solver, independent of the UI          |
| `tools/extract-game-data` | Reads the game's `Docs` export into a dataset         |
| `docs`                    | Game mechanics, data contract, solver notes and plans |
| `branding`                | Logo and icon sources                                 |

## License

Source-available under the [PolyForm Strict License 1.0.0](LICENSE): noncommercial use only, with no changes or copies outside this repository. Contributions come only as pull requests here; see [CONTRIBUTING.md](CONTRIBUTING.md). Game data in `game-data/` belongs to Coffee Stain Studios and is not covered by this license.
