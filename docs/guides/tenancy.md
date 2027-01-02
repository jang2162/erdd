# 조직과 데이터

한 DB 에 여러 조직의 데이터를 두고 서로 섞이지 않게 하는 규칙이다. 테이블, 질의, 프로시저를 더할 때 읽는다.
`org_id` 는 `organizations.id` 다 — sillplate 의 기본 조직을 쓰지 않는다.

## 테이블은 넷으로 나뉜다

| 갈래 | 테이블 | 닿는 길 |
| --- | --- | --- |
| 조직 데이터 | `projects`, `project_members`, `model_*`, `revisions`, `snapshots`, `promotion_requests`, `resource_libraries`, `resource_items` | `ctx.tenants` 로 얻은 문의 `run` 안에서만 |
| 로그인과 조직 | `users`, `sessions`, `access_tokens`, `password_reset_tokens`, `organizations`, `members`, `invitations` | `ctx.loginDb` |
| 로그인의 표 | `core."user"`, `core.session` 등 `@sillplate/auth` 의 것 | `ctx.logins`(`auth/logins.ts`). 질의가 필요하면 거기에 더한다 |
| 전역 라이브러리 | `resource_libraries`, `resource_items` 가운데 `org_id` 가 빈 행 | 읽기는 어느 조직에서나, 쓰기는 `ctx.tenants.global` |

## 무엇이 막는가

| 막는 것 | 빠뜨리면 |
| --- | --- |
| 앱 로그인의 권한(`db/migrate.ts` 의 `grantAppLogin`) | `run` 밖의 조직 질의가 권한 오류(500)로 드러난다 |
| `ctx.tenants` 의 멤버 확인(`system.ts`) | 문을 얻는 길이 이것뿐이라 빠뜨릴 수 없다 |
| 행 수준 보안(정책 `tenant_isolation`) | 조건을 빠뜨린 질의에도 다른 조직의 행은 0건이다. 넣거나 옮기면 거절된다 |
| 조직까지 함께 가리키는 외래 키 | 다른 조직의 프로젝트·테이블·멤버·라이브러리를 가리키는 행은 만들 수 없다 |
| 질의의 `project_id`·`library_id` 조건 | ⚠️ **같은 조직의 다른 프로젝트가 보인다. DB 는 조직까지만 막는다** |

조직 데이터의 질의는 언제나 권한을 확인한 프로젝트나 라이브러리의 ID 로 거른다. 행 수준 보안은 그것을 빠뜨렸을 때 피해가 조직을
넘지 않게 하는 마지막 벽이다.

**전역 라이브러리는 `org_id` 가 비어 있고 정책 `global_read` 로 읽기만 열려 있다.** 조직의 문에서 고치거나 지우면 오류 없이 0행이다.
⚠️ **`FOR UPDATE` 로 잠가도 0행이다** — 항목이 없는 것으로 읽혀 같은 이름을 또 만들게 된다. 전역에 쓰는 길은 `ctx.tenants.global` 이나
`forLibrary` 가 준 문을 쓴다. 조직 라이브러리의 항목에 `org_id` 가 빠지면 어느 조직에도 보이지 않는다(정책이 라이브러리까지 본다).

DB 를 슈퍼유저가 아닌 로그인으로 설치하면 DB 모드가 `single` 이 되고 앱 로그인을 나누지 못한다. 배포 하나가 통째로 지나는 길은 두 모드
모두 `upgrade.test.ts` 가 본다.

## 질의할 때

- **문은 `ctx.tenants` 로 얻는다** — `forOrg`, `forProject`, `forLibrary`, `forLibraryItem`, `forRequest`. 멤버가 아닌 조직의 것과 없는
  것에 같은 답을 준다. 그다음 역할은 `run` 안에서 `requireProjectAccess` 등으로 본다.
- **넣는 행에 `orgId` 를 적는다.** 빠뜨리면 거절된다.
- **`run` 안에서 `transaction()` 을 부르지 않는다.** 이 연결 위의 Drizzle 은 SAVEPOINT 가 아니라 `BEGIN`·`COMMIT` 을 보내 바깥을 먼저
  커밋한다. 타입에 없고 불러도 던진다.
- **`run` 안에서 다른 `run`, 풀, 비밀번호 해시, 큰 파일 해석을 부르지 않는다.** 연결을 둘 쥔 요청이 모이면 풀이 차서 서로 기다린다.
- 한 연결 위라 `Promise.all` 로 질의를 겹치지 않는다.
- 여러 테이블을 한 시점으로 읽어야 하면 `tenant.snapshot` 을 쓴다.
- 행을 통째로 답에 싣지 않는다. 열을 적지 않으면 `orgId` 가 새 필드로 나간다.
- **조직을 가로지르는 질의는 `system.ts` 에만 둔다.** `tenant-access.test.ts` 가 그 자리를 지킨다.

## 조직 데이터의 테이블을 더할 때

1. `orgId: ownerOrg()` 를 둔다. 외래 키, 고유 제약, 인덱스는 `org_id` 로 시작한다. 다른 테이블이 가리킬 것이면
   `unique (org_id, id)` 도 둔다. 외래 키에는 이름을 준다 — 주지 않으면 drizzle 이 만드는 이름이 63자를 넘어 잘린다.
2. `pnpm db:generate` 로 만든 마이그레이션 끝에 `SELECT core.enable_tenant_rls('public.<테이블>');` 을 손으로 더한다. 권한도 이것이
   준다. 없으면 앱이 권한 오류를 낸다.
3. `testing/db.ts` 의 `ORG_TABLES` 와 `TEST_TABLES` 에 더하고, `isolation.test.ts` 에 그 테이블의 행과 가리키는 열을 더한다. 빠뜨리면
   그 시험이 실패한다.

## 조직 데이터의 행을 고치는 마이그레이션

⚠️ **정책이 걸린 테이블의 `UPDATE`·`DELETE` 는 DB 모드가 `single` 이면 오류 없이 0행을 고친다.** 테이블의 주인에게도 정책이 걸리기
때문이다(`roles` 의 마이그레이션 로그인은 슈퍼유저라 걸리지 않아, 개발과 CI 에서는 드러나지 않는다). 그 마이그레이션에서는 문장 앞뒤로
`ALTER TABLE … NO FORCE ROW LEVEL SECURITY` 와 `FORCE ROW LEVEL SECURITY` 를 두고, `upgrade.test.ts` 의 `single` 시험에 고친 결과를
확인하는 줄을 더한다.

로그인 쪽 테이블이면 대신 `db/migrate.ts` 의 `LOGIN_TABLES` 에 더한다. 배포할 때 `grant` 서비스가 권한을 준다.

## 프로시저를 더할 때

- `app-login.test.ts` 에 성공하는 호출을 더한다. 빠뜨리면 그 시험이 실패한다.
- 조직 데이터의 프로시저면 `services/existence.test.ts` 에도 더한다. 다른 조직의 ID 와 없는 ID 의 답이 같은지 본다. 빠뜨리면 그 시험이
  실패한다.
