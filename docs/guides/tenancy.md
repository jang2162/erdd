# 조직과 데이터

한 DB 에 여러 조직의 데이터를 두고 서로 섞이지 않게 하는 규칙이다. 테이블, 질의, 프로시저를 더할 때 읽는다.
`org_id` 는 `organizations.id` 다 — sillplate 의 기본 조직을 쓰지 않는다.

## 테이블은 셋으로 나뉜다

| 갈래 | 테이블 | 닿는 길 |
| --- | --- | --- |
| 조직 데이터 | `projects`, `project_members`, `model_*`, `revisions`, `snapshots`, `promotion_requests`, `resource_libraries`, `resource_items` | `ctx.tenants` 로 얻은 문의 `run` 안에서만 |
| 로그인과 조직 | `users`, `sessions`, `access_tokens`, `password_reset_tokens`, `organizations`, `members`, `invitations` | `ctx.loginDb` |
| 전역 라이브러리 | `resource_libraries`, `resource_items` 가운데 `org_id` 가 빈 행 | 읽기는 어느 조직에서나, 쓰기는 `ctx.tenants.global` |

## 무엇이 막는가

| 막는 것 | 빠뜨리면 |
| --- | --- |
| 앱 로그인의 권한(`db/migrate.ts` 의 `grantAppLogin`) | `run` 밖의 조직 질의가 권한 오류(500)로 드러난다 |
| `ctx.tenants` 의 멤버 확인(`system.ts`) | 문을 얻는 길이 이것뿐이라 빠뜨릴 수 없다 |
| 질의의 `project_id`·`library_id` 조건 | ⚠️ **다른 조직의 행이 그대로 보인다. DB 는 아직 막지 않는다** |

⚠️ **행 수준 보안(RLS)은 아직 걸려 있지 않다.** `run` 은 DB 역할과 `app.org_id` 를 걸지만 그것을 보는 정책이 없다. 그래서 조직
데이터의 질의는 언제나 권한을 확인한 프로젝트나 라이브러리의 ID 로 거른다.

DB 를 슈퍼유저가 아닌 로그인으로 설치하면 DB 모드가 `single` 이 되고 앱 로그인을 나누지 못한다.

## 질의할 때

- **문은 `ctx.tenants` 로 얻는다** — `forOrg`, `forProject`, `forLibrary`, `forLibraryItem`, `forRequest`. 멤버가 아닌 조직의 것과 없는
  것에 같은 답을 준다. 그다음 역할은 `run` 안에서 `requireProjectAccess` 등으로 본다.
- **넣는 행에 `orgId` 를 적는다.** 트리거 `fill_org_id` 가 채워 주지만 그것은 0.9.0 으로 되돌린 서버를 위한 것이고 다음 버전에서
  없앤다. 시험의 DB 에서는 앱이 빠뜨리면 실패한다(`testing/db.ts` 의 `refuseMissingOrg`).
- **`run` 안에서 `transaction()` 을 부르지 않는다.** 이 연결 위의 Drizzle 은 SAVEPOINT 가 아니라 `BEGIN`·`COMMIT` 을 보내 바깥을 먼저
  커밋한다. 타입에 없고 불러도 던진다.
- **`run` 안에서 다른 `run`, 풀, 비밀번호 해시, 큰 파일 해석을 부르지 않는다.** 연결을 둘 쥔 요청이 모이면 풀이 차서 서로 기다린다.
- 한 연결 위라 `Promise.all` 로 질의를 겹치지 않는다.
- 여러 테이블을 한 시점으로 읽어야 하면 `tenant.snapshot` 을 쓴다.
- 행을 통째로 답에 싣지 않는다. 열을 적지 않으면 `orgId` 가 새 필드로 나간다.
- **조직을 가로지르는 질의는 `system.ts` 에만 둔다.** `tenant-access.test.ts` 가 그 자리를 지킨다.

## 조직 데이터의 테이블을 더할 때

1. `orgId: ownerOrg()` 를 둔다. 다른 테이블이 가리킬 것이면 `unique (org_id, id)` 도 둔다.
2. `pnpm db:generate` 로 만든 마이그레이션 끝에 `SELECT core.grant_tenant_access('public.<테이블>');` 을 손으로 더한다. 없으면 앱이
   권한 오류를 낸다.
3. 프로젝트에 딸렸으면 `db/migrate.ts` 의 `PROJECT_TABLES` 에, 언제나 `testing/db.ts` 의 `TEST_TABLES` 에 더한다.

로그인 쪽 테이블이면 대신 `db/migrate.ts` 의 `LOGIN_TABLES` 에 더한다. 배포할 때 `grant` 서비스가 권한을 준다.

## 프로시저를 더할 때

- `app-login.test.ts` 에 성공하는 호출을 더한다. 빠뜨리면 그 시험이 실패한다.
- 프로젝트, 라이브러리, 항목, 요청의 ID 를 받으면 `services/existence.test.ts` 에 더한다.
