# Contributing

FicsitOps is source-available under the [PolyForm Strict License 1.0.0](LICENSE). You may read and use it for noncommercial purposes, but you may not change it outside this repository, publish copies, or keep a fork.

## How to contribute

- Contributions come in only as pull requests to this repository, from a branch in it. Forks are turned off.
- Report bugs and ideas as issues here.
- By opening a pull request, you agree that your contribution is licensed to the licensor, wuffbyte, with the right to use, change, relicense and distribute it as part of FicsitOps or otherwise, and you confirm that you have the right to grant that.

## Conventions

- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `chore:`, `ci:`, `refactor:`, `test:`.
- Pull request titles are in Title Case.
- No code comments. Explain decisions in the pull request, and record game facts with their sources in `docs/GAME_FILES.md` or `docs/GAME_DATA.md`.
- Before opening a pull request, run `npm run lint`, `npm run typecheck`, `npm run test:unit`, `npm run build` and `npm test`.
