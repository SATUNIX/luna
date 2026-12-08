# kit-update

Tells you when something in your pi setup can be updated, and `/update` applies it.

It checks three things:

- **Luna**: the package, on the channel it is registered on. The channels are the same however
  the kit is delivered:
  - `latest`: the newest release (a stable release once one exists, otherwise the newest beta).
  - `next`: every commit on `main`.
  - `trunk`: the head of the integration branch `integration/luna` (canary, opt-in).
  - an exact version such as `0.2.1-beta.0`: a pin, never moved on its own.

  With **git delivery** (the current setting, `packages/core/distribution.json`), a release is a
  `vX.Y.Z` tag of Luna's repository, checked with `git ls-remote` using your own git
  credentials, and `next` is the repository's `main` branch. With **npm delivery**, the
  channels are dist-tags of `@satunix/pi-system`. A local checkout on a branch with an upstream
  is checked against that upstream; a detached checkout, or one on a branch with no upstream,
  is checked against origin's newest release tag and the heads of `main` and the trunk branch.
- **pi** itself (`@earendil-works/pi-coding-agent`, from the npm registry).
- **Linked packages**: the other npm packages in your pi settings. A companion that Luna pins
  (`packages/core/sources.json`) is moved to Luna's reviewed pin when Luna changes it.
  Unpinned packages move to their latest release. Other pinned packages are listed but not moved.

## Commands

| Command | What it does |
|---|---|
| `/update` | Check now, then pick what to update from a list |
| `/update status` | Show installed and available versions |
| `/update all` | Update the kit, linked packages and pi, re-apply the profile, reload |
| `/update kit` / `pi` / `packages` | Update one part |
| `/update kit latest\|next\|trunk` | Move a local checkout that cannot be pulled to that ref of its origin |
| `/update undo` | Return the kit and its configuration files to how they were before the last update (pi itself is not rolled back) |
| `/update channel latest\|next\|trunk\|X.Y.Z` | Switch Luna's channel, or pin a release. From a checkout, this installs the released kit instead |

Updates go through pi's own package manager (`pi update`, `pi install`). A new release on
`latest` re-points Luna's registration to the new tag; `next` is pulled. After Luna or a
companion changes, the recorded profile is re-applied with Luna's installer
(`--settings-only`), so extensions a new release adds to your profile load. A pi update needs a
restart of pi; everything else reloads in place. For a local checkout on a branch with an
upstream, `/update kit` runs `git pull --ff-only`. A detached checkout, or one on a branch with no
upstream, is moved forward instead: `git fetch` of the ref, `git checkout --no-overwrite-ignore
--detach` of its commit, `npm ci`, then the checkout's installer in local mode for the recorded
profile, under one confirmation. It is refused, naming the commands left, when tracked files have
uncommitted changes, an operation (rebase, merge, bisect, ...) is in progress, the detached HEAD
holds commits no ref holds, origin is missing, unreachable, unrecognised or a retired private
source, or nothing is newer; a newer release that cannot be applied yet is still reported as an
update, with the reason. A copy that is not the top level of its own git checkout (one vendored
inside another repository) is never fetched, checked out or pulled. `/update undo` moves back only what the update moved: after a move it
checks the branch out again (or detaches at the recorded commit) and resets no branch. See
[Updates](../../../../docs/updates.md#checkouts) (`tests/kit-update-local-smoke.ts`).

pi is updated only up to the version Luna's `package.json` pins for its test suite. A newer pi
is reported, not offered, because `pi update --self` always installs the newest pi (see
[Updates](../../../../docs/updates.md); `tests/kit-update-smoke.ts`).

If a kit release changes its delivery (for example from git to npm), `/update kit` moves the
install to the new delivery, keeping its channel and profile.

When the kit is installed from git, the check also counts how far the repository's `main` branch
is ahead of your checked-out commit. If it has moved ahead, the line `main is N commits ahead —
/update channel next` appears at start-up (subject to the background throttle), on `/update`, and
under `/update status`. It names `next`, the channel that follows `main`, so the suggested command
really applies the newer commits; the installed release channel would not. The notice is silent
when your copy is in sync or already ahead, and when git could not be reached (offline, or no
credentials): a failed count is never reported as a gap. When the gap exists, this line is
the whole start-up kit notice: the generic `Updates available: ...` summary is not stacked on it
(pi's own built-in update notice is separate and may still appear).

## Background check

At session start, at most once a day, the check runs in the background (a 5 second timeout per
registry lookup, 20 seconds for git; it never delays startup, and git is never allowed to prompt
for credentials). When something can be updated you get one notice, and the status bar shows
`updates: /update` until you update.

| Variable | Effect |
|---|---|
| `PI_KIT_UPDATE_CHECK=0` | Turn off the background check (`/update` still works) |
| `PI_KIT_UPDATE_CHECK_HOURS` | Hours between background checks (default 24) |
| `PI_KIT_DELIVERY` | `git` or `npm`: override the kit's delivery on this machine |
| `PI_SYSTEM_GIT_SOURCE` | Git source of the kit, e.g. `git:git@github.com:SATUNIX/luna` for SSH; a value that names a retired private source is ignored and reported |
| `PI_KIT_NPM_REGISTRY` | Registry to query (default `https://registry.npmjs.org`) |
| `PI_OFFLINE` | pi's offline switch: no background check |

State: `~/.pi/agent/pi-kit/update-check.json` (time of the last check, and its result).

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | ui |
| Tools | none |
| Commands | `/update` |
| Hooks | `session_start` |
| Provides | none |
| Consumes | none |
| Protection | none |
| Environment | `PI_KIT_NODE`, `PI_KIT_UPDATE_CHECK`, `PI_KIT_UPDATE_CHECK_HOURS`, `PI_KIT_DELIVERY`, `PI_SYSTEM_GIT_SOURCE`, `PI_KIT_NPM_REGISTRY`, `PI_KIT_ROOT`, `PI_OFFLINE` |
| Tests | `tests/kit-update-channel-smoke.ts`, `tests/kit-update-local-smoke.ts`, `tests/kit-update-smoke.ts`, `tests/update-notice-smoke.ts` |
<!-- /generated:interface -->
