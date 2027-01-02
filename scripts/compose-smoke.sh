#!/usr/bin/env bash
# 배포용 compose 를 실제로 띄워 본다: 새 설치, 0.9.0 의 DB 에서 올리기. CI 의 compose 잡과 손으로 하는 확인이 함께 쓴다.
#
#   bash scripts/compose-smoke.sh
#
# 제 프로젝트 이름(erdd-smoke)의 컨테이너와 볼륨만 만들고 끝나면 지운다.
set -euo pipefail
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME=erdd-smoke ERDD_PORT=127.0.0.1:${SMOKE_PORT:-55580} ERDD_DB_PORT=${SMOKE_DB_PORT:-55581}
export PUBLIC_URL=http://$ERDD_PORT
AUTH_SECRET=$(openssl rand -base64 32)
SECRET_ENCRYPTION_KEYS=k1:$(openssl rand -base64 32)
export AUTH_SECRET SECRET_ENCRYPTION_KEYS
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
post() { # 주소 본문 → HTTP 코드
  curl -s -o /dev/null -w '%{http_code}' -X POST "$base$1" -H 'content-type: application/json' -d "$2"
}
login() { post /api/auth/sign-in "{\"login\":\"$1\",\"password\":\"$2\"}"; }
expect() { [ "$2" = "$3" ] || fail "$1: 기대 $3, 실제 $2"; echo "확인: $1"; }

clean
# 필수 값이 없으면 아무 컨테이너도 바꾸기 전에 멈춘다. 쓰던 서버가 그대로 돈다.
for name in AUTH_SECRET SECRET_ENCRYPTION_KEYS PUBLIC_URL; do
  if out=$(env -u "$name" docker compose --env-file /dev/null -f docker-compose.yml config -q 2>&1); then
    fail "$name 이 없어도 멈추지 않는다"
  fi
  case "$out" in *"$name is required"*) ;; *) fail "$name 이 없는데 다른 까닭으로 멈췄다: $out" ;; esac
done
echo '확인: 필수 값이 없으면 멈춘다'

echo '== 새 설치 (주소를 깨는 글자가 든 비밀번호)'
export POSTGRES_PASSWORD="p@:/#?'x%20y"
compose up -d --build
ready
key=$(compose logs --no-log-prefix app | sed -n 's|.*/setup#||p' | tail -1)
# 본문은 변수에 담아 넘긴다. macOS 의 bash 3.2 는 "$(… "{…}")" 의 중괄호를 펼쳐 실패를 통과로 적는다.
body="{\"key\":\"$key\",\"organizationName\":\"스모크\",\"username\":\"smoke\",\"password\":\"first-door-41\"}"
expect '로그의 키로 첫 설정을 마친다' "$(post /api/auth/setup "$body")" 200
expect '첫 관리자로 로그인된다' "$(login smoke first-door-41)" 200
compose exec -T app erdd-server admin reset-link smoke | grep -q "$PUBLIC_URL/recover#" || fail '복구 링크가 나오지 않는다'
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
expect '행의 수가 그대로다' \
  "$(sql "SELECT (SELECT count(*) FROM model_columns), (SELECT count(*) FROM revisions), (SELECT count(*) FROM users)")" "$before"
expect '있던 사람이 로그인된다' "$(login alice@t.dev password-1)" 200
expect '올리기 전의 덤프가 있다' \
  "$(compose run --rm --no-deps -T --entrypoint sh backup -c 'pg_restore -l /backups/before-0.12.0.dump | grep -c "TABLE DATA public users"')" 1
compose up -d >/dev/null 2>&1
expect '다시 올리면 백업하지 않는다' "$(compose logs --no-log-prefix backup | tail -1)" \
  '0.12.0의 마이그레이션이 이미 적용되어 백업하지 않습니다'
echo '모두 통과'
