# Building Extensions

Use the source catalogue when you want to add or change an extension.

## Scaffold

```powershell
npm run new -- my-extension
```

```sh
npm run new -- my-extension
```

This creates `packages/extensions/src/my-extension/` from `_template`, regenerates the
catalogue (`npm run catalog`) and prints the checklist below. The untouched scaffold passes
`npm run verify` (`tests/new-extension-smoke.ts`).

## Implement

Edit:

- `packages/extensions/src/my-extension/index.ts`
- `packages/extensions/src/my-extension/extension.json`

Keep the extension self-contained. Runtime code may import Node built-ins and declared package peers, but it must not import from sibling extensions or `packages/core/lib`.

## Add to a Profile

A new extension ships in no profile. To include it in a profile (for example `lite`), add its
stable extension name to the profile's `include` list in `packages/kit/profiles/<profile>.json`.
That one line is the whole change: the manifest does not restate its profiles, and the catalogue
reads membership from the profile files (`tests/profile-protections-smoke.ts`). A line added to
`balanced` also reaches the profiles that extend it. To add a module to one of those alone, add a
`place` entry to its source in `packages/kit/profile-sources/` and run `npm run catalog`
([Profiles that extend another](profiles.md#profiles-that-extend-another)). Then check:

```sh
npm run profile:check -- --profile lite
npm run smoke:package
```

## Update the Catalogue

After editing `extension.json`, regenerate the catalogue:

```powershell
npm run catalog
```

```sh
npm run catalog
```

The generated catalogue appears in [Extension Catalogue](EXTENSIONS.md).

## Verify

```powershell
npm run verify
```

```sh
npm run verify
```

For the full extension-writing reference, see [Writing Extensions](WRITING_EXTENSIONS.md).
