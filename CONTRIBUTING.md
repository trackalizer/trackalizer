# Contributing to Trackalizer

Thanks for your interest! Bug reports, importers, connectors, translations and fixes are all
welcome.

## Before you start

- **Bugs and ideas:** open an issue. For a larger change (a new area, a connector, a schema
  change), please describe it in an issue first, so that we can agree on the approach before you
  spend time on it.
- **Security problems:** do not open an issue, see [SECURITY.md](SECURITY.md).
- **Personal data:** Trackalizer handles health and financial data. Never commit real data, not
  even in test fixtures or exports used as examples (account and depot numbers, IBANs, plates,
  addresses, names, receipts): anonymise exports and keep only their structure.

## Development

Setup is in the [README](README.md#development). Before you open a pull request, run the same
checks as the CI:

```bash
pnpm typecheck
pnpm test
pnpm build
```

Conventions:

- Code, comments and design docs are in English. The web UI is German and English: every UI text
  goes into both `apps/web/src/i18n/de.ts` and `en.ts`; the server sends error codes, never UI texts.
- Schema changes: edit `packages/db/src/schema`, then `pnpm db:generate --name <name>`.
- Server code runs with Node's native TypeScript: only erasable syntax (no enums, no constructor
  parameter properties), relative imports with the `.ts` extension.
- Pin exact dependency versions in `package.json`.
- Android app: every native change (new native module, permission, config plugin) needs a higher
  `version` in `apps/mobile/app.json`.
- Keep pull requests focused: one topic per pull request, with tests for new behaviour.

## Pull requests

- Base your branch on `dev` and open the pull request against `dev`.
- The GitHub repository is a mirror: the maintainer merges pull requests locally and pushes the
  result, so your pull request is closed as merged once the commits arrive. Please do not be
  surprised that the merge button is not used.

## Licensing of contributions

Trackalizer is licensed under the [GNU AGPL-3.0-only](LICENSE). By submitting a contribution you
confirm that:

1. you wrote it yourself or otherwise have the right to submit it under this license, as
   described in the [Developer Certificate of Origin](https://developercertificate.org/) –
   sign off each commit with `git commit -s`;
2. your contribution is licensed under the AGPL-3.0-only; and
3. you grant Michael Harder, the maintainer, a perpetual, worldwide, non-exclusive, royalty-free
   and irrevocable license to use, modify and distribute your contribution and to license it
   under other terms as well (for example a commercial license next to the AGPL). You keep the
   copyright in your contribution.

If you cannot agree to point 3, say so in the pull request before it is merged.
