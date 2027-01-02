# Changelog

All notable changes to the ERDD npm packages, `@erdd/cli` and `@erdd/core`, are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Versions follow `@erdd/cli`, and each
release is tagged `cli-v<version>`. Releases before this file was started are listed on the
[GitHub tags page](https://github.com/jang2162/erdd/tags).

## [Unreleased]

### Fixed

- In the editor, `Cmd`/`Ctrl`+`C` and `X` work on servers without HTTPS too, and cutting deletes nothing if the copy
  fails.

### Changed

- `erdd serve` also provides `favicon.ico`, larger app icons, and a web manifest. The logo is the same.
- In local mode, `/settings`, `/admin`, and `/org/…` open the editor. Those screens need a server.

### Server

These changes are in the ERDD server 0.12.0, not in the npm packages.

- **Before you upgrade, set `PUBLIC_URL`, `AUTH_SECRET`, and `SECRET_ENCRYPTION_KEYS`.** Without them
  `docker compose up` stops and the running version stays. See the installation manual, section 8.1.
- The first admin no longer comes from `ADMIN_EMAIL` and `ADMIN_PASSWORD`. A new server prints a one-time link for its
  first setup. Both variables, and `NODE_ENV`, do nothing now.
- Existing emails, passwords, logins, access tokens, and invite links keep working. Password reset links issued before
  the upgrade do not.
- In **설정** (Settings), you can turn on a second factor with an authenticator app, or log in with a passkey. A server
  can also ask everyone for a second factor.
- You log in with your email or your username. The login page tells people with a deactivated account why they cannot
  get in.
- The account list shows who uses a second factor. A password reset link can also reset it, for a user who lost the
  device and the recovery codes.
- New passwords need 12 characters or more, and common ones are refused.
- **복사** (Copy) works on servers without HTTPS too: one-time links, access tokens, recovery codes, and exported SQL.
  Before, it always failed there.
- A login lasts while you use ERDD, and ends 14 days after your last visit. Before, it ended 14 days after you logged in.
- If the only admin forgot the password, `erdd-server admin reset-link` on the server prints a link to set a new one.
- To go back to 0.11.0, run `erdd-server admin lock-for-rollback` first if anyone uses a second factor.
- Errors in the server log have a new shape: `type` instead of `name`, and `stack` is one string with every frame. As
  before, they carry no row values, query parameters, or passwords.

## [0.10.1] - 2026-12-27

### Fixed

- Edits made while the editor cannot reach the server, or `erdd serve`, are kept and saved when the connection is back.
  Before, the editor closed with an error and could show an unsaved value as if it were saved.
- If someone else changed the same field in the meantime, their value stays and the editor shows what you typed.
- Undo and redo no longer overwrite a value that someone else changed after your edit.
- A name you just typed is saved even if you click another table right away.
- The dictionary window keeps its height while you search.
- On a phone, the editor no longer shifts sideways, and tables no longer show empty rows.
- The editor shows when it is disconnected, and connection errors are in Korean instead of the browser's English text.

### Changed

- `erdd` commands show reworded messages, such as `변경 없음` instead of `그대로` in the `library import` summary. Codes,
  exit codes, and JSON fields are the same. If a script matches the message text, match the code instead.

### Server

These changes are in the ERDD server 0.11.0, not in the npm packages.

- The database itself keeps organizations apart. A query can no longer read or change another organization's data, and
  a row can no longer refer to it.
- **You can go back to 0.10.0, but not to 0.9.0, without restoring a dump.** Docker Compose dumps the database once
  before this upgrade.
- If old data refers to another organization, the migration stops, lists the tables, and changes nothing.
- When your role changes, the open editor follows at once. It turns read-only, or closes the project with a message.

## [0.10.0] - 2026-12-25

### Added

- Importing a PostgreSQL schema warns about everything the model cannot hold, such as `ON DELETE`, partial indexes,
  `CHECK`, and a primary key whose order differs from the column order. The new warning kind is `not-preserved`, and
  skipped statements show their text.

### Fixed

- Importing a `pg_dump` file keeps indexes (`USING btree`), index sort directions, array and enum types, time zones
  after a precision, foreign key names, and auto-increment columns.
- An array default, a function body, or `COPY` data in a dump no longer hides or adds tables.
- Tables with the same name in two schemas no longer mix their keys and indexes.
- A dump with identity columns is no longer detected as SQL Server.
- Exported PostgreSQL DDL runs when a foreign key refers to columns that are not the primary key, and it quotes more
  reserved words such as `window` and `to`.

### Changed

- Exported PostgreSQL DDL lists indexes before foreign keys. If you keep the exported file in your repository, expect a
  one-time diff. Other dialects keep their order.
- The editor in `erdd serve` uses shorter, reworded text.
- `erdd validate`, `erdd import`, and library import show reworded messages. Codes, exit codes, and JSON fields are the
  same. If a script matches the message text, match the code instead.

### Server

These changes are in the ERDD server, not in the npm packages. A migration runs when you upgrade, and users stay logged in.

- Real-time updates follow your access. After you log out, change your password, or lose access to a project, its open
  editors stop receiving changes.
- Unexpected errors show a request number that an operator can look up in the server log.
- Repeated wrong passwords pause login from that address for a while. Others can still log in.
- Login sessions are stored as hashes.
- A project or library you cannot see gives the same answer as one that does not exist.
- The server accepts changes and real-time connections only from its own pages. The CLI is not affected.
- The server checks its environment variables at startup and lists every problem at once. It no longer starts without
  `DATABASE_URL`.
- Organization data is read and written only inside a transaction bound to that organization, and the server uses its
  own database login with fewer rights. You do not change any setting.
- Docker Compose dumps the database once before this upgrade. You can go back to 0.9.0 without restoring it.
- The database password can contain any character. If yours is percent-encoded in `.env`, write it as is.
- The password reset page tells you that a link has expired before you type a new password.
- Error messages say what to do next in plain words. Developer details move to `error.data.problem.detail`.
- `/health` and `/ready` report whether the server is alive and whether it can serve requests.

## [0.9.0] - 2026-12-25

### Changed

- The editor in `erdd serve` uses a new set of interface components. Text, spacing, and buttons in the editor are more
  compact, and icon buttons show a tooltip.
- Deleting a word, term, domain, or custom field shows a message with **되돌리기** (Undo). Deleting a custom field no
  longer asks first.

### Fixed

- After you delete something in the panel on the right, pressing `Backspace` no longer deletes the selected table.
- In `erdd serve`, a screen that asks for many things at once no longer gets a 404 response.
- In the editor, a table or column name no longer comes back after you undo it, reload the files, or someone else
  changes it. The name field kept the old text and saved it again when you moved through the field.
- Text you are typing in the edit panel stays when someone else changes the same item.
- Shared resources and promotion requests no longer show zero items while the list is still loading or when it
  could not be loaded.

## [0.8.1] - 2026-12-21

### Changed

- The editor, including in `erdd serve`, shows the new ERDD logo, and the browser tab now has an icon.
- The editor's accent color now follows the logo: slate blue instead of teal. Selected rows, hovered rows, and
  keyboard focus are easier to tell apart.
- `@erdd/core` 0.6.1 changes only source comments. Its behavior is the same as 0.6.0.

### Fixed

- Groups on the canvas no longer have a second, black frame around them.
- With the operating system in dark mode, parts of the light interface no longer pick up dark-theme colors.
- The bundled agent skill no longer says that every `erdd dict` command needs a server. A local-only project can
  receive a distribution file with `erdd dict pull --file`.
- The manual links in the `@erdd/cli` README now open on npmjs.com and GitHub. They used to work only inside the
  installed package.

## [0.8.0] - 2026-11-18

### Added

- `erdd layout` recalculates table coordinates. `--strategy tb|lr|groups|grid` uses the same four methods
  as the editor's auto layout menu. `--hints <file>` takes clusters, their order, and directions from a
  YAML file, so an agent can arrange tables by business grouping without computing coordinates. In a
  local-only project it writes `.erdd/model/layout.yaml`; in a server-connected project it changes the
  server coordinates after confirmation (`--yes` skips it). `--dry-run` previews, and `--revert` undoes
  the last run, skipping tables that someone moved in the meantime.
- `@erdd/core` exports the layout engine (`computeLayout`, `strategyRequest`, `estimateTableSize`,
  `estimateTableSizes`) and hint parsing (`resolveLayoutHints`). The hierarchical layout step is
  injected by the caller (`LayeredFn`), so `@erdd/core` gains no dependency.
- The bundled agent skill explains how to write layout hints.

### Changed

- The editor's **자동 정렬** (Auto layout) button, including in `erdd serve`, opens a menu of four methods:
  top to bottom, left to right, by table group, and compact grid.
- The editor screen, including in `erdd serve`, is reworked for readability. Warnings use their own
  amber color instead of the primary key gold. Table nodes show a link icon on foreign key columns (the
  child side of a relationship), an `NN` chip, a band in the group color above the header, and, in mixed
  view, the logical name on a second header line. The bottom bar's **삭제** (Delete) appears only while
  tables are selected, next to **N개 선택됨** (N selected), and the view mode is a segmented control. The
  header shows the **모델 검사** (Model check) count as a badge and **설정** (Settings) as a gear icon. The
  edit panel lists columns as compact rows that expand when selected, with move and delete in a **더보기**
  (More) menu, and shows **테이블 추가** (Add table) and shortcuts when nothing is selected. After a click in
  the edit panel, `Delete` and `Backspace` delete nothing until you click outside the panel (such as the
  canvas or the table list), and they do nothing while a menu is open.
- `@erdd/cli` depends on `@dagrejs/dagre`.
- **Breaking:** All project files now live in one `.erdd/` directory. `erdd.config.yaml` moved to
  `.erdd/config.yaml`, the model files in `erdd/` moved to `.erdd/model/`, and the state files that were
  in `.erdd/` (`base.json`, `sync.json`, `credentials.json`, `draft.json`) moved to `.erdd/local/`.
  `.erdd/lib/` is the recommended place for distribution files (`*.erdd-lib.yaml`).
- **Breaking:** `erdd init` adds `.erdd/local/` to `.gitignore` instead of `.erdd/`.
- If `.gitignore` has a line that ignores the whole `.erdd` directory (such as `.erdd/` or `.erdd/*`),
  every command that reads `.erdd/config.yaml`, and `erdd init`, prints a warning to stderr once. The
  CLI leaves the line alone.
- **Breaking:** `TREE_ROOT` in `@erdd/core` is now `.erdd/model`, so the file trees that `modelToFiles`
  returns use the new paths.
- `erdd dict pull --file` refuses paths under `.erdd/local/`, because other checkouts do not have
  gitignored files. The `.erdd/model/` and `.erdd/local/` checks ignore case.

### Removed

- **Breaking:** The CLI no longer reads the old layout and does not migrate it. To move a project, do
  these steps in order:
  1. Move the files in the old `.erdd/` (`base.json`, `sync.json`, `credentials.json`, `draft.json`)
     to `.erdd/local/`.
  2. Move `erdd/` to `.erdd/model/`, and `erdd.config.yaml` to `.erdd/config.yaml`.
  3. If you kept distribution files in `erdd-lib/`, move them to `.erdd/lib/`, and change each
     `dictionaries[].file` path in `.erdd/config.yaml` to match.
  4. Replace the `.erdd/` line in `.gitignore` with `.erdd/local/`. Without this step, git ignores
     `.erdd/config.yaml` and `.erdd/model/`.
  5. Check that `git check-ignore -v .erdd/config.yaml` prints nothing.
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

[Unreleased]: https://github.com/jang2162/erdd/compare/cli-v0.10.1...HEAD
[0.10.1]: https://github.com/jang2162/erdd/compare/cli-v0.10.0...cli-v0.10.1
[0.10.0]: https://github.com/jang2162/erdd/compare/cli-v0.9.0...cli-v0.10.0
[0.9.0]: https://github.com/jang2162/erdd/compare/cli-v0.8.1...cli-v0.9.0
[0.8.1]: https://github.com/jang2162/erdd/compare/cli-v0.8.0...cli-v0.8.1
[0.8.0]: https://github.com/jang2162/erdd/compare/cli-v0.7.0...cli-v0.8.0
[0.7.0]: https://github.com/jang2162/erdd/compare/cli-v0.6.0...cli-v0.7.0
