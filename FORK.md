# make3d fork of cadrs

This fork keeps the CADRS browser host integration and a small, reviewed patch set on top of
upstream. It is **not** intended to be merged into `rvdende/cadrs` as-is.

## Custom files

`tools/fork/custom-files.txt` is the reviewed allowlist. `tools/fork/check-custom-diff.sh`
fails when a diff against upstream touches anything else.

The main custom pieces are:

- `crates/cadrs_app/src/web_api.rs` — the `cadrs.api` postMessage bridge (isolated module);
- `crates/cadrs_app/src/export_dialog.rs` and `lib.rs` — wiring for that API;
- `crates/cadrs_app/src/document.rs` — ViewerMode keeps a read-only document tab strip;
- `crates/cadrs/src/web.rs`, `crates/cadrs_app/src/landing.rs`, `viewport_menu.rs` — mode flags;
- `tools/web/index.html`, `host/viewer.html` — host controls and wrapper pages;
- `Cargo.lock` and crate manifests — the fork's dependencies;
- this fork's docs and CI.

When upstream changes one of these files, resolve conflicts by keeping the upstream structure and
re-applying only our small hunk. Do not add unrelated edits to upstream files.

## Build and release

`.github/workflows/build-release.yml` builds the browser bundle on every push to the configured
branch (or by hand), archives it as `cadrs-web-bundle.tar.gz` with `SHA256SUMS`, and publishes:

- a dated tag `web-YYYYMMDD-HHMM-<sha>` with a GitHub Release;
- a moving `latest-web` tag/release with the same assets.

## Upstream sync

`.github/workflows/sync-upstream.yml` runs daily at 03:00 UTC or by hand. It fetches
`rvdende/cadrs` main and rebases the fork's commits on top. On success it force-pushes with lease
to the configured branch, which starts the build/release workflow. On conflict it aborts, leaves
the branch untouched, and opens an issue with the upstream SHA and the conflicting files.

Configure the fork branch as a repository variable `FORK_BRANCH`; the fallback is
`xitix-upstream-20261126`.

After a sync, run:

```sh
tools/fork/check-custom-diff.sh
```

and inspect the result before publishing.
