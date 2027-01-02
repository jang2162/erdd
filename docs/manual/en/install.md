# ERDD installation and operations manual

This document is for the person who installs and runs ERDD on their own server. For using the editor,
see the [user guide](user-guide.md). For the command-line tool, see the [CLI manual](cli-guide.md).
For the contributor workflow, see the [development environment guide](../../guides/setup.md).

> [!WARNING]
> **If you work alone, you do not need this document.** ERDD has a local mode that opens the same web
> editor from the YAML files in your repository, with no server, account, or database. It takes one
> command: `erdd serve`. This document covers Docker, PostgreSQL, a reverse proxy, and account
> management. You need it only when several people edit one project at the same time and you need
> separate accounts, permissions, and organizations. The [local mode manual](local-guide.md) explains how
> to decide and how to use it.

## 1. Overview

You install **two things**.

```text
  Browser ──HTTPS──▶ [ Reverse proxy ] ──HTTP :3000──▶ ┌─────────────────────────┐
                      TLS termination (9.6)            │ ERDD server (Node 24)    │
                                                       │  /        static web(SPA)│
                                                       │  /trpc/*  API            │
                                                       │  /ws      real-time      │
                                                       └───────────┬─────────────┘
                                                         TCP :5432 ▼
                                                       [ PostgreSQL 17 ]
```

- **The server is a single process.** One process serves the API, the static web files, and the
  WebSocket. When `apps/web/dist` exists, the server registers it as the static root. It sends every
  unmatched path that does not start with `/trpc` to `index.html` (SPA fallback). You do not need a
  separate web server.
- **All state lives in PostgreSQL.** There is no file upload storage and nothing is written to disk.
  The database is the only thing you back up (8.2).
- **The server does not do TLS.** If you need HTTPS, put a reverse proxy in front of it (section 7).

There are two ways to install: Method A (Docker Compose) and Method B (run from source). Use
Method A unless you already run Postgres or cannot use Docker.

## 2. Requirements

| Item | Method A | Method B | Source |
|---|---|---|---|
| Docker | Engine + Compose v2 | — | |
| Node.js | (included in the image) | 24 | `mise.toml` |
| pnpm | (included in the image) | 10.4.1 — set it with `corepack enable` | `packageManager` in `package.json` |
| PostgreSQL | (`db` in compose) | 17 | `docker-compose.yml` |
| Ports to open | `3000` (app; change the host side with `ERDD_PORT`). The DB binds only to the host loopback, so do not open it | `3000` (app; change with `PORT`) · `5432` (DB) | |

Supported architectures are those of the base image `node:24-slim` (x86_64 / arm64). The build needs
access to the npm registry. On an air-gapped network, build the image elsewhere and move it with
`docker save`/`load`.

## 3. Method A: Docker Compose (recommended)

### 3.1 Get the source and write `.env`

```bash
git clone <repository URL> erdd
cd erdd
cp .env.example .env
```

Open `.env` and fill in these four values. **This file is not committed to the repository.**

```dotenv
POSTGRES_PASSWORD=<DB password>
PUBLIC_URL=https://erdd.your-domain.example
AUTH_SECRET=<output of: openssl rand -base64 32>
SECRET_ENCRYPTION_KEYS=k1:<output of: openssl rand -base64 32>
```

- **`PUBLIC_URL` is the address people open in a browser.** The links in the log, the login cookie, and passkeys
  follow it. Write `https://…` when a reverse proxy handles TLS. To try ERDD without TLS, write the `http` address you
  open, such as `http://localhost:3000`.
- **`AUTH_SECRET` and `SECRET_ENCRYPTION_KEYS` are keys, not passwords.** You never type them to log in. Generate each
  one separately. If you change `AUTH_SECRET`, everyone logs in again. **If you lose `SECRET_ENCRYPTION_KEYS`, everyone
  who uses an authenticator app has to register it again**, so keep a copy somewhere other than your DB backups.
- If one of these three is missing, compose stops before it changes any container.

- **Set `POSTGRES_PASSWORD` now, before the first start.** Postgres applies this value only when it first
  initializes the data directory. On an installation that already has a `pgdata` volume, compose then
  connects with the new value while the DB keeps the old password. The app then fails to start with an
  authentication error (verified). To change it later, run `ALTER USER postgres PASSWORD …` inside the DB
  and update `.env` at the same time. If you leave it out, the default `erdd` is used. Always change it
  in production.
- Write the password as is. Any character works, and you do not percent-encode it.
- `docker compose` **reads `.env` in the same directory automatically** and substitutes the `${...}`
  references in the compose file.
- **The containers do not use `DATABASE_URL` from `.env`.** The compose file has its own addresses. The value
  in `.env` is for tools such as `psql` that you run on the host.
- The server connects as `erdd_app`, a DB login with fewer rights than `postgres`. Compose creates it and
  gives it the same password, so you do not manage it.
- The compose project name comes from the **directory name**, and the volume name
  (`<project>_pgdata`) depends on it. If you move or rename the directory, the DB appears to be lost. If
  you plan to move it, pin `COMPOSE_PROJECT_NAME` in `.env`. When you deploy with a compose management
  tool, the stack name is the project name (3.5).

### 3.2 Build, migrate, and start in one step

```bash
docker compose up -d --build
docker compose ps -a
```

This one command does the following, in order.

1. **Build the image.** `migrate` builds it, and `grant` and `app` use the same image. The first build takes a
   long time because it installs dependencies and builds the web app.
2. **Start `db`.** Compose waits until the `pg_isready` healthcheck passes and the service is healthy.
3. **Run `backup`.** When you upgrade from 0.11.0 or earlier, it dumps the DB into the `backups` volume before
   anything changes (8.2). Otherwise it does nothing.
4. **Run `migrate`.** It brings the DB to the latest schema and exits. If there is nothing to apply, it does
   nothing, so running it again on every `up` is harmless.
5. **Run `grant`.** It creates the server's DB login, sets its password, and gives it the rights it needs.
6. **Start `app`.** It starts only after the three services above exit with 0.

Expected result (`docker compose ps -a`, relevant columns only):

```text
SERVICE   STATUS
app       Up … (healthy)
backup    Exited (0) …
db        Up … (healthy)
grant     Exited (0) …
migrate   Exited (0) …
```

`backup`, `migrate`, and `grant` staying at `Exited (0)` is normal. They run once and exit
(`restart: "no"`). Because of the healthcheck interval, `app` can take tens of seconds to become
`(healthy)`.

**The server does not apply migrations itself.** If any are missing, it says so and exits (9.3).

**If one of the three fails, the app does not start.** `up` ends with a line like the following and returns
exit code `1`. In `docker compose ps -a`, the failed service shows `Exited (1)` and `app` stays at `Created`.

```text
service "backup" didn't complete successfully: exit 1
```

The log of that service shows the cause. A wrong DB password appears in `backup` as
`password authentication failed for user "postgres"` (9.8). After you fix the cause, run the same
`docker compose up -d --build` again.

```bash
docker compose logs backup migrate grant
```

> [!WARNING]
> `db` binds only to the host loopback (`127.0.0.1`) (the port defaults to `5432`; move it with
> `ERDD_DB_PORT`). You can attach `psql` from that server, but other machines cannot reach it. The other
> services connect over the compose network, so this port does not affect them. If you need to expose
> it, edit `db.ports` in `docker-compose.yml` directly. When you do, keep in mind that **ports published
> by Docker bypass the host firewall (ufw and others)**.

### 3.3 Startup log and first setup

```bash
docker compose logs app
```

Expected output on the first start (the identifier and the key differ every time):

```text
예시 전역 공용 리소스 라이브러리 생성: <식별자>
ERDD server listening on :3000
ERDD의 초기 설정이 필요합니다.
24시간 안에 아래 링크를 여세요. 한 번만 사용할 수 있습니다.

  https://erdd.your-domain.example/setup#<키>

다른 주소로 접속하면 그 주소의 /setup에서 키를 입력하세요: <키>
새 키 발급: docker compose exec app erdd-server setup key
```

- **Open that link to create the first admin.** You choose an organization name, a username, a password, and whether
  this server asks everyone for a second factor. ERDD creates a team organization with that name and makes you its
  owner. The link works once, for 24 hours.
- Until you finish, the server refuses everything except this screen, so nobody else can take over a new server.
- If the link expired or you lost it, get a new one. The old one stops working.

  ```bash
  docker compose exec app erdd-server setup key
  ```

- You can also create the first admin without a browser. The command asks for the password (12 characters or more).

  ```bash
  docker compose exec app erdd-server admin create <username> "<organization name>"
  ```

- The first line (example global shared resource library created) appears when the server seeds the example global
  shared resource ("표준 사전(예시)", the example standard dictionary). If a global library already exists, the server
  skips this step, so from the second start on only the listen line remains.
- A server that already has accounts does not print the link.

### 3.4 Check the connection

```bash
curl -s http://127.0.0.1:3000/ready
```

Expected result:

```json
{"status":"ready","checks":{"db":"ok","migrations":"ok"}}
```

`/ready` checks the DB as well. See 8.3.

Now open the link from 3.3. If `PUBLIC_URL` is an `https` address, set up the reverse proxy in section 7 first.
**The server does not accept a password that came over plain HTTP** in that case (9.6).

### 3.5 Deploying with a compose management tool (Komodo and others)

Some tools build and deploy a compose file from a Git repository on your server. The procedure with them
is the same as 3.1–3.4. This section covers only what the tool does for you and what changes because of
the tool.

- **Use the repository's `docker-compose.yml` as is, and enable builds on deploy.** This compose file
  builds images from source rather than pulling them from a registry. If one deploy is equivalent to
  `docker compose up -d --build` in 3.2, the build, migration, and start all happen there.
- **Do not add a separate pre-deploy command (hook) for migrations.** The `migrate` service does that.
  If you run it from a hook, you must match the compose project name (`-p`) to the tool exactly. If it
  does not match, the migration runs against a separate, empty DB and stops there.
- **It is fine if the tool runs `docker compose pull` before deploying.** `migrate` and `app` have no
  image name, so they are skipped with `Skipped No image to be pulled`, and only `postgres:17` is pulled.
- **Put environment variables into the tool.** If the tool writes them to a `.env` next to the compose
  file, substitution works exactly as in 3.1. The values to set are the four from 3.1 and the compose
  variable table in section 5.
- **Set `POSTGRES_PASSWORD` before the first deploy** (3.1). Suppose the first deploy initializes the DB
  with the default `erdd`. Changing the value in the tool later makes `migrate` stop with an
  authentication failure (9.8).
- ⚠️ **The stack name is the compose project name, and the volume name (`<stack name>_pgdata`) depends
  on it.** If you rename the stack or create a new stack from the same repository, a new, empty DB is
  created. The old volume remains but is not attached. This is the same trap as the project name item
  in 3.1.
- **For HTTPS and `/ws`**, put a proxy in front as described in section 7. If the proxy runs on the same
  server, set `ERDD_PORT` to `127.0.0.1:3000` (section 7).
- **It is normal for the tool to show `migrate` as an exited service.** It runs once and exits, so
  `Exited (0)` is its normal state (3.2). `Exited (1)` is abnormal, and in that case `app` is not
  running.
- **When you run backup or `exec` commands from the server shell, add `-p <stack name>`.** The tool
  keeps the compose file in its own working directory, so if you run `docker compose` outside it, compose
  cannot find the project. With `-p`, `exec` and `logs` work even from a directory without a compose
  file.

  ```bash
  docker compose -p <stack name> exec -T db pg_dump -U postgres erdd > erdd-$(date +%F).sql
  docker compose -p <stack name> logs migrate
  ```

The Komodo Stack settings for this repository are in the [appendix](#appendix-komodo-stack-settings).

## 4. Method B: Run from source

This method assumes PostgreSQL 17 is already running and you have an empty DB and its connection
details.

### 4.1 Build

```bash
git clone <repository URL> /opt/erdd
cd /opt/erdd
corepack enable                 # activates pnpm 10.4.1
pnpm install --frozen-lockfile
pnpm --filter @erdd/web build   # creates apps/web/dist; the server needs it to serve the web app
```

Check that `apps/web/dist/index.html` exists. Without it, the server serves only the API and a browser
gets 404.

### 4.2 Migrate

```bash
export DATABASE_URL='postgres://<user>:<pass>@<host>:5432/<db>'
export PUBLIC_URL='https://erdd.your-domain.example'
export AUTH_SECRET='<output of: openssl rand -base64 32>'
export SECRET_ENCRYPTION_KEYS='k1:<output of: openssl rand -base64 32>'
pnpm --filter @erdd/server db:migrate
```

Every server command checks all of these values, so the migration needs them too. Keep the two keys: the server must
get the same ones (3.1).

The same command works with any PostgreSQL login that owns the database. When that login is not a superuser, the
migration log shows `DB 모드: single` instead of `roles`. Both are fine, and the choice is permanent for that
database.

### 4.3 Run

With the values from 4.2 still exported:

```bash
pnpm --filter @erdd/server start
```

Expected result: `ERDD server listening on :3000`, followed by the first-setup link on an empty DB (3.3). In this method,
the commands that 3.3 and 8.6 run with `docker compose exec app erdd-server` are
`pnpm --filter @erdd/server start <command>`.

### 4.4 Example systemd unit

Change the path (`/opt/erdd`) and `User` to match your environment. `ExecStart` calls `tsx` directly
instead of going through pnpm or corepack. This is the same invocation the Docker image uses.

`/etc/systemd/system/erdd.service`:

```ini
[Unit]
Description=ERDD server
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=simple
User=erdd
Group=erdd
WorkingDirectory=/opt/erdd
EnvironmentFile=/etc/erdd/erdd.env
ExecStart=/opt/erdd/apps/server/node_modules/.bin/tsx /opt/erdd/apps/server/src/main.ts
Restart=on-failure
RestartSec=5
# On SIGTERM the server closes its connections and exits on its own.
KillSignal=SIGTERM

[Install]
WantedBy=multi-user.target
```

`/etc/erdd/erdd.env` (mode `0600`, owner `erdd`):

```dotenv
PORT=3000
DATABASE_URL=postgres://erdd:<pass>@127.0.0.1:5432/erdd
PUBLIC_URL=https://erdd.your-domain.example
AUTH_SECRET=<key>
SECRET_ENCRYPTION_KEYS=k1:<key>
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now erdd
journalctl -u erdd -f      # you should see: ERDD server listening on :3000
```

## 5. Environment variables

The server checks these values once, when it starts. If any of them is wrong, it prints every problem at
once and exits.

| Name | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | **Yes** | None | PostgreSQL connection string. Without it, the server does not start (9.1). |
| `PUBLIC_URL` | **Yes** | None | The address people open in a browser. Links in the log, the `Secure` attribute of the login cookie, and passkeys follow it. If you change the host name, passkeys registered under the old one stop working. |
| `AUTH_SECRET` | **Yes** | None | Key that signs the login cookie, 32 characters or more. If you change it, everyone logs in again. |
| `SECRET_ENCRYPTION_KEYS` | **Yes** | None | Keys that encrypt the authenticator-app secrets in the DB, as `id:base64` separated by commas. The first key encrypts. To replace a key, see 8.6. |
| `DATABASE_POOL_MAX` | No | `10` | Maximum number of database connections. |
| `PORT` | No | `3000` | Listen port. **Compose does not pass this value to the app container.** To move the port in Method A, use `ERDD_PORT` below. |
| `HOST` | No | `0.0.0.0` | Bind address. |
| `TRUST_PROXY` | No | `loopback,linklocal,uniquelocal` | Addresses of the reverse proxies whose `X-Forwarded-For` the server believes, separated by commas. The default covers a proxy on the same host or in the same private network. Set it when the proxy connects from a public address. |
| `LOG_LEVEL` | No | `info` | `fatal`, `error`, `warn`, `info`, `debug`, or `trace`. |
| `LOG_FORMAT` | No | `json` | `json` or `pretty`. |

You can also give `DATABASE_URL`, `AUTH_SECRET`, and `SECRET_ENCRYPTION_KEYS` as a file. Add `_FILE` to the name and set it to the
path of the file.

**The server does not read `.env` files itself.** It does not use dotenv or similar, so values must come
in through the shell environment, systemd `EnvironmentFile`, or compose.

Versions before 0.12.0 read `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `NODE_ENV` (`ERDD_NODE_ENV` in compose). They do nothing
now. If the first two are still set, the server logs that you can remove them.

Compose passes `PUBLIC_URL`, `AUTH_SECRET`, `SECRET_ENCRYPTION_KEYS`, and `TRUST_PROXY` from `.env` to the server. The
following variables are read by **compose only**, not the app:

| Name | Default | What it controls |
|---|---|---|
| `POSTGRES_PASSWORD` | `erdd` | The password of the DB. Every service that connects to the DB uses it. **`db` applies it only when the data directory is initialized** (the trap in 3.1). |
| `ERDD_PORT` | `3000` | Which host port the app container binds to. A port alone binds to all interfaces. **Prefix a host address, as in `127.0.0.1:3000`, to bind only to that address** (when it sits behind a reverse proxy; see section 7). The container side is fixed at `3000` (the port mapping and healthcheck use that value). |
| `ERDD_DB_PORT` | `5432` | Which port on the host **loopback (`127.0.0.1`)** the `db` container binds to. This is for attaching tools such as `psql` from the host. The other services do not depend on it. For external exposure, see 3.2. |

Other variables that do not affect operations:

| Name | Used for |
|---|---|
| `ERDD_SERVER_PORT` | **Development only.** The proxy target port of the vite dev server (`apps/web/vite.config.ts`). It does not affect production builds. |
| `ERDD_WEB_PORT` | **Development only.** The port the vite dev server listens on (`apps/web/vite.config.ts`). Unset or empty means the default `5173`. A value that does not parse as a port does not silently fall back to the default; it fails with an error. It does not affect production builds. |
| `ERDD_WEB_HOST` | **Development only.** The bind address of the vite dev server (`apps/web/vite.config.ts`). Unset or empty means the default `127.0.0.1`. An empty value also falls back to the default because a browser cannot connect when vite binds only to IPv6 `[::1]`. It does not affect production builds. |
| `ERDD_TOKEN` | The access token the `erdd` CLI uses (`packages/cli`). It does not affect the server (→ [CLI manual](cli-guide.md)). |

## 6. After the first start

There is no self sign-up. Accounts are invite-only: an admin issues a one-time invite link and
hands it over. **ERDD does not send email.** The link appears on screen, and the admin delivers it.

1. **Finish the first setup** with the link from the log (3.3). This creates the admin account and a team organization.
2. **Turn on a second factor for the admin.** In **설정** (Settings), register an authenticator app or a passkey and
   store the recovery codes.
3. **Invite users.** On the admin page, enter an email and a service role, issue an invite link, and
   send it. When the invitee opens the link and sets a name and password, ERDD creates the account and a
   personal organization together.
4. **Add members to the team organization.** Find users who already have an account by email or username and add them.
   For people without an account, issue an organization invite link.

For the screens themselves, see the [user guide](user-guide.md).

> [!WARNING]
> Invite links are built from "the address the admin is using". The link URL is assembled by appending a path to the
> origin the browser is currently connected to. If an admin connects through `http://10.0.0.5:3000` and creates a link,
> that address is baked into the link. The link does not open from outside the office. **Admins must connect through the
> same public address as users** when they issue invite links. Password reset links use `PUBLIC_URL`.

## 7. Reverse proxy

**The server does not terminate TLS.** If you need HTTPS, put a proxy in front of it and write the
`https` address in `PUBLIC_URL`.

nginx example:

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 80;
    server_name erdd.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;
    server_name erdd.example.com;

    ssl_certificate     /etc/ssl/certs/erdd.crt;
    ssl_certificate_key /etc/ssl/private/erdd.key;

    # The server's body limit is 16 MiB (large bulk-edit batches must pass).
    # If this is smaller, nginx cuts large edits off with 413.
    client_max_body_size 16m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Real-time collaboration. Without the upgrade, edits save but others' changes do not appear (9.4).
    location /ws {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade           $http_upgrade;
        proxy_set_header Connection        $connection_upgrade;
        proxy_set_header Host              $host;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        # The server sends a ping every 30 seconds. A shorter idle timeout keeps dropping the connection.
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}
```

Keep in mind:

- **Make the proxy send `X-Forwarded-For`.** The server uses it to count failed logins per client address (8.5). It
  reads the header only on connections from a private address, such as a proxy on the same host or Docker network.
  Without it, everyone looks like one address. If the proxy connects from a public address, add that address to
  `TRUST_PROXY`.
- **Make the proxy send `X-Forwarded-Proto`.** When `PUBLIC_URL` is an `https` address, the server uses it to refuse
  passwords that came over plain HTTP (9.6).
- **If the proxy changes `Host`, make it send `X-Forwarded-Host`.** The server rejects changes and `/ws` connections
  that a page on another host asked for, and compares host names to decide. It also accepts the host in `PUBLIC_URL`. A rejection is logged (8.4).
- To restrict the app to the proxy, put `ERDD_PORT=127.0.0.1:3000` in `.env`. Compose expands the port
  mapping to `"127.0.0.1:3000:3000"` and binds only to the loopback. You do not need to edit the compose
  file. Apply it with `docker compose up -d` (the app container is recreated).
- Serving under a subpath (such as `/erdd/`) is not a verified setup. Use a subdomain or a dedicated host.

## 8. Operations

### 8.1 Upgrade

**Order matters: update the code → build → migrate → restart.** If you start code that needs a new schema
first, the server fails while querying the DB at startup and enters a restart loop. In Method A, compose
keeps this order for you.

```bash
cd /opt/erdd
docker compose exec -T db pg_dump -U postgres erdd > erdd-$(date +%F).sql   # back up (8.2)
git pull
docker compose up -d --build
docker compose ps -a
docker compose logs app | tail -3
```

`up -d --build` builds the new image, stops the old `app`, and then runs `backup`, `migrate`, and `grant` before
it starts the new `app`. **The old `app` is already stopped before `backup` starts**, so nothing is written
between the dump and the migration (verified with `docker events`, Docker Compose v5.1.4).

- **If one of the three fails, the service stays down.** Fix the cause and run the same command again.
- **To go back one version, deploy the old code again.** Leave the DB as it is. 0.11.0 runs on the 0.12.0 schema,
  and what you wrote in the meantime stays (verified). If anyone uses a second factor, run one command first; see
  "Going back from 0.12.0 to 0.11.0" below. **0.9.0 does not run on it.** To go back that far, restore a dump (8.2). You
  lose what was written after the dump.
- **If `migrate` stops with `다른 조직의 데이터를 가리키는 행이 있어 업데이트하지 않았습니다`** ("Not updated because some rows
  refer to another organization's data"), the DB is unchanged. The message lists the tables and the number of rows.
  Deploy the old code again to bring the service back, and fix those rows before you retry.
- **If the image is unchanged** (the code did not change), compose leaves the `app` container alone
  and only runs the three services again.

In Method B, keep the order by hand: `systemctl stop erdd` → `git pull` →
`pnpm install --frozen-lockfile` → `pnpm --filter @erdd/web build` → `db:migrate` →
`systemctl start erdd`.

- **The service is down during an upgrade.** There is only one process, so zero-downtime rolling
  replacement is not supported.
- **Back up before you upgrade** (8.2). Migrations have no rollback scripts.

#### Upgrading to 0.12.0

0.12.0 replaces the login. **Before you upgrade, add `PUBLIC_URL`, `AUTH_SECRET`, and `SECRET_ENCRYPTION_KEYS` to
`.env`** (3.1). Without them compose stops, and the running version keeps working.

- **Everything people use keeps working**: emails and passwords (even ones shorter than the new 12-character minimum),
  current logins, open editors, access tokens, the CLI, and invite links.
- **Password reset links issued before the upgrade stop working.** Issue new ones.
- The server does not print the first-setup link, because it already has accounts.
- After the upgrade you can remove `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ERDD_NODE_ENV`. If you relied on
  `ERDD_NODE_ENV=development` to log in without TLS, write the `http` address in `PUBLIC_URL` instead.

#### Going back from 0.12.0 to 0.11.0

> [!WARNING]
> 0.11.0 does not know about second factors. **If you skip this command, people who turned one on can log in to 0.11.0
> with only their password.**

```bash
docker compose exec app erdd-server admin lock-for-rollback
```

Run it right before you deploy the old code. It locks the accounts that use a second factor out of 0.11.0 and lists
them. Starting 0.12.0 again unlocks them, and their second factor is still on.

- **If the command says that no admin is left**, turn off the second factor of one admin in **설정** and run it again.
  Otherwise nobody can manage the 0.11.0 server. If you already went back, set `ADMIN_EMAIL` to an email that has no
  account and `ADMIN_PASSWORD` to a temporary password, and start 0.11.0 again. It creates a new admin. Deactivate that
  account after you return to 0.12.0.
- An account without an email, such as the first admin, logs in to 0.11.0 as `<username>@noemail.invalid`.
- People who changed their password or logged in on 0.12.0 log in once more.

### 8.2 Back up and restore

All state lives in PostgreSQL. There is no file upload storage, so **one DB dump is a full backup**.

```bash
# Back up
docker compose exec -T db pg_dump -U postgres erdd > erdd-$(date +%F).sql

# Restore into an empty DB
docker compose stop app                      # stop writes
docker compose exec -T db psql -U postgres -d erdd < erdd-2026-08-10.sql
docker compose up -d app
```

- The commands above correctly have no password. `docker compose exec` runs **inside** the container,
  and the default Postgres `pg_hba.conf` sets local and loopback connections to `trust` (verified). These
  commands keep working after you change `POSTGRES_PASSWORD`.
- The target DB must be empty. To restore over an existing DB, drop and recreate it, or use
  `pg_dump -Fc` + `pg_restore --clean --if-exists`.
- **On a new server, run `docker compose up -d` once before you restore.** It creates the DB roles, which a dump does
  not contain. Then drop and recreate the DB and restore into it. If you restore first, the server fails with
  permission errors.
- **In Method B, dump with a superuser login.** Since 0.11.0 the tables have row-level security, and `pg_dump` with the
  server's own login fails with `query would be affected by row-level security policy`.
- **The dump that `backup` made before the 0.12.0 upgrade** is `before-0.12.0.dump` in the `backups` volume. It is
  on the same disk as the DB, so it does not replace your own backups. To restore it:

  ```bash
  docker compose stop app
  docker compose run --rm --no-deps --entrypoint sh backup -euc '
    psql -d postgres -c "DROP DATABASE erdd WITH (FORCE)" -c "CREATE DATABASE erdd"
    pg_restore --exit-on-error -d erdd /backups/before-0.12.0.dump'
  ```

  Then start the version you want. The version you upgraded from starts as is, and 0.12.0 migrates the DB again.
- **Delete the dumps in `backups` once the new version has settled in.** They contain password hashes. An installation
  that went through 0.11.0 also has `before-0.11.0.dump`.

  ```bash
  docker compose run --rm --no-deps --entrypoint sh backup -euc 'rm -f /backups/before-*.dump'
  ```
- You can also snapshot the whole compose volume (`<project>_pgdata`), but you must copy it **with the
  containers stopped**.

### 8.3 Health checks

| Purpose | Command | Healthy |
|---|---|---|
| Is the process alive? | `curl -s http://127.0.0.1:3000/health` | `{"status":"ok"}` |
| Can it serve requests? | `curl -s http://127.0.0.1:3000/ready` | 200 with `"status":"ready"`. It answers 503 when the DB is unreachable or a migration is missing, and `checks` shows which one failed |

Neither needs a login. Point your load balancer or external monitoring at `/ready`. `/trpc/health.ping` also still
works, but it answers 401 until the first setup is finished.

`docker compose ps -a` shows the status of all services at once. `db` and `app` have healthchecks.
`backup`, `migrate`, and `grant` run once and exit, so `Exited (0)` is normal (without `-a` it drops out of the list).

| Service | Check | Notes |
|---|---|---|
| `db` | `pg_isready -U postgres -d erdd -h 127.0.0.1` | `-h 127.0.0.1` is required. During initialization a temporary server runs with `listen_addresses=''` and does not open TCP. A check over the Unix socket reports "ready" before the DB exists. |
| `app` | `/ready`, the second row of the table above | The image has no curl or wget, so it calls the endpoint with Node's `fetch`. |

### 8.4 Logs

```bash
docker compose logs -f app     # Method A
docker compose logs migrate    # Method A, last migration run
journalctl -u erdd -f          # Method B
```

**The server does not write HTTP access logs.** Standard output contains only the following.

- `ERDD server listening on :<port>` — the server started
- The first-setup link and key (3.3), only while the server has no accounts
- `경고: …` — a setting that is no longer used or is probably misspelled
- `예시 전역 공용 리소스 라이브러리 생성: <식별자>` — the server seeded the example global shared resource
- The cause of a startup failure (the process exits after it)
- One JSON line for each of these events. They never contain passwords, tokens, or query values.
  - `예상하지 못한 오류` — an unexpected error. The user sees only a request number, which is the `requestId` here
  - `시도 제한` — an invite-link attempt was refused (8.5)
  - `다른 주소의 화면에서 온 요청을 거절했습니다` — a page on another host sent the request
  - `실시간 연결의 권한을 확인하지 못해 전송을 미룹니다` — a DB error held back real-time updates. They resume by themselves
  - `프록시(…)가 X-Forwarded-For를 보내지만 TRUST_PROXY에 없습니다…` — add the proxy's address to `TRUST_PROXY` (7)
  - `PUBLIC_URL의 호스트가 달라져 쓸 수 없는 패스키가 …` — passkeys belong to the host name they were registered under

For per-request access records, response times, and status codes, use the **reverse proxy's access
log**.

### 8.5 Login attempt limits

| What is counted | Limit in 15 minutes | Notes |
|---|---|---|
| Wrong passwords for one account from one address | 10 | The same person can still log in from another address |
| Wrong passwords from one address for any account | 50 | Skipped for private addresses |
| Wrong setup or reset keys from one address | 10 | 100 in total from all addresses. A correct key always works |
| Invite links that do not work, from one address | 30 | Skipped for private addresses |

A browser that logged in to an account before is counted on its own, so other people at the same address cannot block it.
Over the limit, the server answers 429 with the waiting time. Existing logins and access tokens keep working. The
counts are in memory, so restarting `app` clears them.

### 8.6 Accounts from the command line

These commands work while the server is running. Each one starts with `docker compose exec app`.

| Command | What it does |
|---|---|
| `erdd-server admin reset-link <username or email>` | Prints a link for setting a new password. **Use this when the only admin forgot the password.** Add `--reset-2fa` when the person also lost the authenticator app and the recovery codes |
| `erdd-server admin list` | Lists usernames and roles |
| `erdd-server admin create <username>` | Adds a service admin. It asks for the password |
| `erdd-server admin grant <username>` | Makes an existing account a service admin |
| `erdd-server admin sign-in-policy password-and-second-factor` | Asks everyone for a second factor. People who have not registered one do it at their next login. `password` turns it off again |
| `erdd-server secrets renew` | Encrypts the authenticator-app secrets with the first key in `SECRET_ENCRYPTION_KEYS` |

**To replace an encryption key**, put the new key first (`k2:<new>,k1:<old>`), run `docker compose up -d`, and then run
`secrets renew`. Remove the old key only after the command says it is no longer needed.

## 9. Troubleshooting

### 9.1 The server does not start and names an environment variable

**Cause:** a required value did not reach the server process, or a value is wrong. The log lists every problem with the name of the variable. In Method A,
compose itself stops with a message such as `AUTH_SECRET is required` when a value from 3.1 is missing.

**Fix:** check whether the value actually reached the process.

```bash
docker compose exec app printenv DATABASE_URL     # Method A
sudo systemctl show erdd -p Environment           # Method B (does not show EnvironmentFile contents)
```

There are three common mistakes. You wrote it only in `.env` and did not export it in the shell (the
server does not read `.env`). There is a typo in the systemd `EnvironmentFile` path. In compose, you
edited `DATABASE_URL` in `.env` instead of the `app` service (the container does not use that value).

### 9.2 The port is already in use

**Symptom:** In Method A, `docker compose up` fails with `port is already allocated`. In Method B, the
process prints a `listen EADDRINUSE` error right after startup and exits. The compose app keeps
restarting because of `restart: unless-stopped`.

```bash
ss -lntp | grep -E ':(3000|5432)\b'        # who holds the port
echo 'ERDD_PORT=3100' >> .env              # Method A: move only the host-side port
docker compose up -d app
PORT=3100 ... pnpm --filter @erdd/server start   # Method B
```

If 5432 conflicts (for example, Postgres already runs on the same server), move only the host-side port
in `.env`, as in `ERDD_DB_PORT=5433`. If you never connect to the DB directly from the server, you can
remove `db.ports` from `docker-compose.yml`. The app and `migrate` connect over the compose network, so
they do not need a host port.

### 9.3 Migrations were not applied

**Symptom:** the server exits during startup, and the log says how many migrations are missing and which command
to run. This happens in Method B, or when you point the server at a DB without the schema. In Method A, `migrate`
always runs before `app`.

**Fix:** run 4.2, then start the server again.

### 9.4 Real-time collaboration does not work

**Symptom:** Your edits are saved (they remain after a reload), but you cannot see other people's
changes and cursors. Or it works for a while and then drops periodically.

Saving edits goes through `/trpc`, and receiving others' changes goes through `/ws`. That is why
**saving works but collaboration does not**. The cause is almost always the proxy.

To check: open the browser developer tools → Network → WS tab and look at the `/ws?projectId=…`
request.

| Observation | Cause |
|---|---|
| The request is not `101 Switching Protocols` | The proxy does not forward the `Upgrade`/`Connection` headers → the `location /ws` block in section 7. |
| 101 works, but it drops every few tens of seconds | The proxy's idle timeout is short. The server pings every 30 seconds, so give `proxy_read_timeout` plenty of room (for example, 300s). |
| It closes immediately | There is no login session, or you lack permission to view that project. Socket authentication uses the same session cookie as tRPC. |

### 9.5 Invite or password reset links do not open

The expiry times are as follows.

| Link | Valid for | Reuse |
|---|---|---|
| Invite | **7 days** | Single use |
| Password reset | **24 hours** | Single use |
| First setup | **24 hours** | Single use |
| Login session | 14 days | Extended while you use ERDD |

- If an invite says **"만료되었거나 유효하지 않은 링크입니다"** (the link has expired or is not valid), it expired or was
  revoked → an admin issues a new one.
- If it says **"이미 사용한 링크입니다"** (the link has already been used), someone already used it.
  This invite cannot be reissued. Being used means an account for that email already exists. The person logs in, or if
  they do not know the password, an admin issues a reset link.
- **A reset link** does not say why it stopped working. It expired, was used, was replaced by a newer one, or the
  person changed the password or was deactivated in the meantime. An admin issues a new one.
- **Reissuing a link kills the previous unused link.** Two links cannot be alive at once, so anyone
  holding an old link needs the new one.
- A link is shown only once, at the time it is issued, and cannot be looked up again. If you lose it,
  reissue it.

### 9.6 You cannot log in because of the address

**`PUBLIC_URL` is `https`, but the connection is plain HTTP.** The server refuses the password, because it would travel
unencrypted. Open the `https` address. If you already do, the proxy does not send `X-Forwarded-Proto` (7).

**The links in the log or the reset links do not open.** They are built from `PUBLIC_URL`. Fix the value and run
`docker compose up -d`. Then get a new link (3.3, 8.6).

**To try ERDD without TLS**, write the address you open, such as `PUBLIC_URL=http://localhost:3000`, and run
`docker compose up -d`. **Do not use this in production.** Passkeys work only on `https` addresses and on `localhost`.

**Two servers on one host that differ only by port** do not log each other out. When `PORT` is not 3000, the cookie name
contains the port.

### 9.7 The browser shows only 404

**Cause:** `apps/web/dist` is missing. The server registers static files and the SPA fallback only when
that directory exists. Otherwise it answers only the API.

- Method A: the image build includes the web build. Check the `docker compose build` output again to
  see whether the build failed (do not name a service; see 3.2).
- Method B: you skipped `pnpm --filter @erdd/web build` (4.1).

### 9.8 The app does not start after changing `POSTGRES_PASSWORD`

**Symptom:** In Method A, `up` ends with `service "backup" didn't complete successfully` and `app` does not
start. `docker compose logs backup` shows `password authentication failed for user "postgres"`.

**Cause:** Postgres applies `POSTGRES_PASSWORD` **only when it first initializes the data directory**
(verified). If you change the value on an installation that already has a `pgdata` volume, the DB keeps the old
password while the other services use the new one.

**Fix: choose one of the following.**

```bash
# (A) Change the actual password inside the DB (keeps data). exec connects locally, so no password prompt.
docker compose exec db psql -U postgres -c "ALTER USER postgres PASSWORD '<new password>';"
docker compose up -d

# (B) Revert .env to the old password and start again
docker compose up -d
```

If you are right after installation and can discard the data, you can also remove the volume with
`docker compose down -v` and start over. **`-v` deletes the entire DB.** Do not use it if you have
production data.

---

## Appendix: Komodo Stack settings

| Item | Value |
| --- | --- |
| Name | Any name. It becomes the compose project name and the prefix of the volume name, so do not change it after the first deploy (3.5) |
| Source | Git Repo — `github.com` / `jang2162/erdd` / branch `main` |
| File Paths | `docker-compose.yml` |
| Environment | `PUBLIC_URL`, `AUTH_SECRET`, `SECRET_ENCRYPTION_KEYS`, `POSTGRES_PASSWORD`, `ERDD_PORT`. Optional: `ERDD_DB_PORT` (when port 5432 on the host is already in use) and `TRUST_PROXY` (when the proxy connects from a public address) → section 5. Reference secrets as Komodo Variables (Secret), for example `[[ERDD_POSTGRES_PASSWORD]]` |
| Webhook | Off — a redeploy recreates `app` and drops the real-time editing connections (`/ws`) |
| Override file | Optional. To attach `app` to your reverse proxy's network, list only that network under `services.app.networks`. The connection to the DB stays |

The Stack Environment becomes the `.env` that compose uses for `${VAR}` substitution. To add a new
variable, write it in the compose file's `environment:` first, then add it to Environment.

## Appendix: Verification status

**Verified with real commands.** The image build and, inside the image, Node 24 · pnpm 10.4.1 ·
`apps/web/dist` · `apps/server/drizzle/`. The `db:migrate` execution path, the `health.ping` response,
and the refusal to start without `DATABASE_URL`. Static serving and the SPA fallback. The `app` healthcheck command.
Compose syntax and the variable substitution result. In addition:

- **Method A from start to finish.** One `docker compose up -d --build` ran against an empty volume in an
  isolated project (`docker compose -p <name>`). The host ports were free ones set through `ERDD_PORT`
  and `ERDD_DB_PORT`. The values from 3.1 came from the command-line
  environment. Result: `backup`, `migrate`, and `grant` at `Exited (0)`, `app` at `(healthy)`, the first-setup link in
  the `app` log, `/ready` 200, the first setup, and login. Running the same command again leaves the `app` container as is and
  keeps the data. `scripts/compose-smoke.sh` repeats this, and CI runs it.
- **Upgrade from 0.11.0 to 0.12.0, back, and forward again.** With real data in the volume: row counts stay the same,
  logins and passwords survive, a locked account cannot log in to 0.11.0, and the second factor is still on afterwards.
- **Upgrade order.** The `docker events` observation in 8.1 (Docker Compose v5.1.4).
- **DB port.** `docker port <project>-db-1` shows only `5432/tcp -> 127.0.0.1:<port>`. From the host,
  `pg` connects through both `localhost` and `127.0.0.1` (even when `localhost` resolves to `::1` first,
  it falls back to IPv4).
- **`ERDD_PORT=127.0.0.1:3000`.** `docker compose config` shows the app port expanded with
  `host_ip: 127.0.0.1`. The app was not started with this value.
- **`docker compose pull`.** It exits with 0 and skips the services that use the image built here.
- **`exec` and `logs` with `-p` only.** `docker compose -p <project> exec` and `logs` work from a
  directory without a compose file (3.5).
- **`db` healthcheck.** Starting an isolated project with `docker compose up -d db` moved it to
  `Up (healthy)` in about 6 seconds.
- **`POSTGRES_PASSWORD` is applied only at initialization.** After restarting the same volume with a
  changed password and connecting over the network, the new password gave
  `password authentication failed` and the old password succeeded.
- **Local and loopback are `trust` in `pg_hba.conf`.** That is why `docker compose exec db psql` works
  without a password (8.2).
- **The temporary server during initialization uses `listen_addresses=''`.** Confirmed in the image's
  `docker-entrypoint.sh`. This is why the healthcheck passes `-h 127.0.0.1`.

**Not verified.** The following were written from reading the code and configuration: login behind a
real HTTPS proxy, nginx, systemd, and all of Method B. The same is true of deployment
through a real compose management tool (Komodo and others). They still need verification in a real environment.

---

**Next** — After the first start, the [user guide](user-guide.md) covers the screens you and your users work in. To
sync the schema with files in a repository, read the [CLI manual](cli-guide.md).
