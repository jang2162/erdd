#!/usr/bin/env bash
# 배포용 compose 를 실제로 띄워 본다: 새 설치, 0.9.0 의 DB 에서 올리기. CI 의 compose 잡과 손으로 하는 확인이 함께 쓴다.
#
#   bash scripts/compose-smoke.sh
#
# 제 프로젝트 이름(erdd-smoke)의 컨테이너와 볼륨만 만들고 끝나면 지운다.
set -euo pipefail
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME=erdd-smoke ERDD_PORT=127.0.0.1:${SMOKE_PORT:-55580} ERDD_DB_PORT=${SMOKE_DB_PORT:-55581}
export ERDD_NODE_ENV=development ADMIN_EMAIL=admin@smoke.test ADMIN_PASSWORD=smoke-pass-1
base=http://$ERDD_PORT
# --env-file 로 저장소의 .env 를 읽지 않게 한다
compose() { docker compose --env-file /dev/null -f docker-compose.yml "$@"; }
sql() { compose exec -T db psql -U postgres -d erdd -XAtc "$1"; }
clean() { compose down -v --remove-orphans >/dev/null 2>&1 || true; }
fail() {
  echo "실패: $1" >&2
  compose ps -a >&2
  compose logs --tail 40 backup migrate grant app >&2
  exit 1
}
trap clean EXIT

ready() {
  for _ in $(seq 60); do
    if curl -sf "$base/ready" >/dev/null; then return; fi
    sleep 1
  done
  fail '/ready 가 200 이 되지 않는다'
}
login() { # 이메일 비밀번호 → HTTP 코드
  curl -s -o /dev/null -w '%{http_code}' -X POST "$base/trpc/auth.login" \
    -H 'content-type: application/json' -d "{\"email\":\"$1\",\"password\":\"$2\"}"
}
expect() { [ "$2" = "$3" ] || fail "$1: 기대 $3, 실제 $2"; echo "확인: $1"; }

clean
echo '== 새 설치 (주소를 깨는 글자가 든 비밀번호)'
export POSTGRES_PASSWORD="p@:/#?'x%20y"
compose up -d --build
ready
expect '최초 관리자로 로그인된다' "$(login "$ADMIN_EMAIL" "$ADMIN_PASSWORD")" 200
expect '서버의 DB 로그인은 RLS 를 우회하지 못한다' \
  "$(sql "SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = 'erdd_app'")" f
expect '서버는 그 로그인으로만 붙어 있다' \
  "$(sql "SELECT string_agg(DISTINCT usename, ',') FROM pg_stat_activity WHERE client_addr IS NOT NULL AND datname = 'erdd'")" erdd_app
expect '조직 데이터의 테이블마다 정책이 있다' \
  "$(sql "SELECT count(*) FROM pg_policies WHERE policyname = 'tenant_isolation'")" 17
expect '새 설치에는 덤프가 없다' "$(compose run --rm --no-deps -T --entrypoint ls backup /backups | wc -l | tr -d ' ')" 0
clean

echo '== 0.9.0 의 DB 에서 올리기'
export POSTGRES_PASSWORD=smoke
compose up -d --wait db
compose exec -T db psql -U postgres -d erdd -q -v ON_ERROR_STOP=1 \
  <apps/server/src/testing/fixtures/0.9.0.sql >/dev/null
before=$(sql 'SELECT (SELECT count(*) FROM model_columns), (SELECT count(*) FROM revisions), (SELECT count(*) FROM users)')
compose up -d
ready
expect '행의 수가 그대로다(최초 관리자 하나만 늘었다)' \
  "$(sql "SELECT (SELECT count(*) FROM model_columns), (SELECT count(*) FROM revisions), (SELECT count(*) FROM users WHERE email <> '$ADMIN_EMAIL')")" "$before"
expect '있던 사람이 로그인된다' "$(login alice@t.dev password-1)" 200
expect '올리기 전의 덤프가 있다' \
  "$(compose run --rm --no-deps -T --entrypoint sh backup -c 'pg_restore -l /backups/before-0.11.0.dump | grep -c "TABLE DATA public users"')" 1
echo '모두 통과'
