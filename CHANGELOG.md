# Changelog

All notable changes to the ERDD npm packages, `@erdd/cli` and `@erdd/core`, are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Versions follow `@erdd/cli`, and each
release is tagged `cli-v<version>`. Releases before this file was started are listed on the
[GitHub tags page](https://github.com/jang2162/erdd/tags).

## [Unreleased]

### Changed

- **Breaking:** All project files now live in one `.erdd/` directory. `erdd.config.yaml` moved to
  `.erdd/config.yaml`, the model files in `erdd/` moved to `.erdd/model/`, and the state files that were
  in `.erdd/` (`base.json`, `sync.json`, `credentials.json`, `draft.json`) moved to `.erdd/local/`.
  `.erdd/lib/` is the recommended place for distribution files (`*.erdd-lib.yaml`).
- **Breaking:** `erdd init` adds `.erdd/local/` to `.gitignore` instead of `.erdd/`. If `.gitignore`
  still has a line that ignores the whole `.erdd` directory, `erdd init` prints a warning and leaves
  the line alone.
- **Breaking:** `TREE_ROOT` in `@erdd/core` is now `.erdd/model`, so the file trees that `modelToFiles`
  returns use the new paths.
- `erdd dict pull --file` refuses paths under `.erdd/local/`, because other checkouts do not have
  gitignored files.

### Removed

- **Breaking:** The CLI no longer reads the old layout and does not migrate it. To move a project,
  move `erdd.config.yaml` to `.erdd/config.yaml`, `erdd/` to `.erdd/model/`, and the files in the
  old `.erdd/` to `.erdd/local/`. Then replace the `.erdd/` line in `.gitignore` with `.erdd/local/`.
  Without that last step, git ignores `.erdd/config.yaml` and `.erdd/model/`.
- `erdd serve` no longer moves an old `.erdd/snapshots.json` into `erdd/snapshots/`.

## [0.7.0] - 2026-10-20

### Added

- English user manuals in `docs/manual/en/`. English is now the source language, and the Korean manuals
  in `docs/manual/ko/` are translations.
- `@erdd/cli` and `@erdd/core` ship a Korean README as `README.ko.md` next to the English `README.md`.

### Changed

- `@erdd/cli` bundles the manuals in one folder per language: `docs/en/` and `docs/ko/`. The bundled
  manuals were previously at the top level of `docs/`.
- The `@erdd/cli` and `@erdd/core` package READMEs and npm descriptions are now in English.

[Unreleased]: https://github.com/jang2162/erdd/compare/cli-v0.7.0...HEAD
[0.7.0]: https://github.com/jang2162/erdd/compare/cli-v0.6.0...cli-v0.7.0
