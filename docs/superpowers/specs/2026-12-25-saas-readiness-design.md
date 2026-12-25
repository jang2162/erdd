# SaaS 준비 구조: 조사와 계획

ERDD 를 sillplate(`@sillplate/*`) 규칙에 맞춰, 직접 설치해 쓰는 지금의 기능과 데이터를 지키면서 나중에 SaaS 로도 운영할 수 있는 구조로 바꾸는 계획이다. 이 문서는 1단계(조사와 계획)의 결과이고 코드는 바꾸지 않았다.

기준: ERDD `bee7c8b`(CLI 0.9.0), sillplate `4de84ce`(config 0.2.0, db 0.2.0, http 0.2.1, telemetry 0.1.1, testing 0.1.2). sillplate 의 ADR 이 이 문서보다 앞선다.

먼저 끝난 서비스들의 방식을 본보기로 삼았다. 이유가 같은 것은 되풀이하지 않고, 다르게 하는 것만 「본보기와 다르게 하는 것」 에 모았다.

## 판정

**일부 바꿈이다. 재작성 수준의 차이는 없다.** Fastify 5, PostgreSQL 17, TypeScript ESM, 하나뿐인 서버 프로세스가 모두 sillplate 가 요구하는 것 안에 있다. 조직, 멤버, 역할도 이미 있고 이름과 뜻이 ADR-0002 와 거의 같다.

일이 큰 자리는 넷이다.

1. **조직 데이터의 질의를 모두 `withTenant` 안으로 옮긴다.** 테이블 24개 가운데 17개가 조직 데이터다. 라우터에서 `ctx.db` 를 쓰는 줄이 140개다.
2. **`withTenant` 는 Kysely 를 받고 ERDD 는 Drizzle 을 쓴다.** 사이를 잇는 얇은 파일 하나를 둔다. ORM 은 바꾸지 않는다. 시험해서 되는 것을 확인했다.
3. **공개된 CLI 는 프로젝트나 라이브러리의 ID 만 보내고 조직을 보내지 않는다.** 서버가 ID 로 조직을 먼저 찾아야 한다.
4. **조직이 없는 데이터가 조직 데이터와 같은 테이블에 있다.** 전역 공용 라이브러리다. 모두가 읽고 서비스 관리자만 쓴다.

**화면과 CLI 의 코드는 바꾸지 않는다.** 서버의 `/trpc` 와 `/ws` 가 그대로이기 때문이다.

서버를 올리는 릴리스는 둘이다. 0.10.0 이 구조를 바꾸고 0.11.0 이 격리를 켠다.

## 조직: 가장 먼저 푼 것

### `org_id` 는 지금 조직의 ID 다

ADR-0010 「기본 조직」 이 이 경우를 정해 두었다. 「이미 자기 조직 테이블이 있는 서비스는 그 조직의 ID 를 그대로 쓴다.」 주인의 결정과 같다.

- `org_id` 는 `organizations.id` 의 값이다. 이미 UUIDv7 이라 바꿀 것이 없다.
- **`DEFAULT_ORG_ID` 와 slug `default` 는 쓰지 않는다.** 이 ID 의 조직을 만들지도 않는다. 이름만 예약으로 남긴다.
- 조직 데이터의 기본값으로도 쓰지 않는다. 빠뜨린 값은 그 행의 프로젝트에서 찾는다(「`org_id` 를 채우는 법」).

### core 의 조직과 어떻게 이어지는가

| ERDD | sillplate(ADR-0002) | 나중에 옮길 때 |
| --- | --- | --- |
| `organizations.id` | `core.organization` 의 ID | 같은 ID 로 넣는다. 조직 데이터는 고치지 않는다 |
| `kind`: `personal`, `team` | `personal`, `team` | 같다 |
| 계정을 만들 때 개인 조직을 함께 만든다 | `personalOrg: auto` | 같다. 개인 조직에 초대할 수 없는 것도 같다 |
| `members.role`: `owner`, `admin`, `member` | `owner`, `admin`, `member`, `guest` | 같다. `guest` 는 쓰지 않는다 |
| 소유자가 여럿일 수 있다 | 정확히 1명 | **그때 정한다.** 누구를 소유자로 남길지는 조직마다 사람이 고르게 한다 |
| 프로젝트의 역할(`admin`, `editor`, `viewer`) | 리소스 단위 권한. 서비스의 것 | ERDD 에 남는다 |
| 조직 초대, 조직 없는 초대 | 조직 초대, 인스턴스 관리자의 사용자 생성 | 둘로 나눠 옮긴다 |
| `users.role = admin` | 인스턴스 관리자 | 옮긴다 |
| 토큰은 사람에게 묶이고 그 사람의 모든 조직에 닿는다 | 토큰은 조직 하나와 사람에게 묶인다 | ADR-0010 「로그인을 옮길 때 풀어야 할 것」 이 미룬 문제다 |

**조직과 멤버를 가리키는 외래 키를 적게 둔다.** 조직 테이블마다 `organizations` 를 직접 가리키지 않고 `(org_id, project_id)` 로 프로젝트를 가리킨다. 나중에 `core.organization` 으로 바꿀 외래 키는 `projects`, `resource_libraries` 와 로그인 쪽의 `members`, `invitations` 넷뿐이다.

### 주소의 `{orgSlug}`

**이번에는 `{orgSlug}` 를 받는 주소가 없다.** 아래 「CLI 가 부르는 길」 에서 정한 대로 `/api/v1/orgs/{orgSlug}/…` 를 만들지 않는다.

- 만들게 되면 **지금 조직의 slug** 다. `default` 만 받는 규칙은 조직이 없는 서비스의 것이다. ERDD 에서 `default` 는 없는 조직이므로 404 다.
- **slug 열도 지금 만들지 않는다.** 쓰는 곳이 없고, 형식과 바꾸는 규칙은 core 의 조직 패키지가 정한다. 조직 이름이 대부분 한국어라 이름에서 만들 수도 없다. 만들 때는 ID 에서 뽑은 값으로 채우고 소유자가 바꾸게 한다.
- 화면의 주소 `/org/{조직 ID}` 와 `/p/{프로젝트 ID}` 는 그대로 둔다. 초대 링크와 북마크가 이 주소를 갖고 있다.

### CLI 가 부르는 길은 외부 공개 API 인가

**아니다. 우리 클라이언트의 내부 프로토콜이다. 다만 공개된 버전이 있으므로 계약은 얼린다.**

ADR-0006 「적용 범위」 는 외부 공개 API 를 「API 토큰으로 호출, 문서로 공개」 로 정한다.

| 조건 | ERDD |
| --- | --- |
| API 토큰으로 부르는가 | 그렇다. 토큰에 연 프로시저가 15개다 |
| 문서로 공개하는가 | **아니다.** 매뉴얼이 알려 주는 것은 `erdd` 명령이고, 주소와 입력의 모양은 어디에도 적지 않았다 |

그래서 「화면 전용 내부 API(tRPC 등): 자유. 단 오류 코드와 권한 확인은 맞춘다」 를 따른다.

- `/trpc` 는 옛 주소가 아니라 계속 쓰는 주소다. 없앨 날짜도 `Deprecation` 헤더도 없다.
- **토큰에 연 15개의 이름, 입력, 답, 오류의 `code` 를 바꾸지 않는다.** 공개한 CLI 를 새 서버에 붙이는 시험이 지킨다. npm 에는 0.4.0 부터 0.9.0 까지 일곱 버전이 있다.
- 사람이나 다른 서비스가 ERDD 를 직접 부를 일이 생기면 그때 `/api/v1/orgs/{orgSlug}/projects/…` 를 REST 로 새로 낸다. 이번 작업이 만드는 `Tenant` 위에 얹으면 되고, 지금 만든 것을 버리지 않는다.

## 조사 결과

### 기술 구성

| 항목 | 지금 | 할 일 |
| --- | --- | --- |
| 런타임 | Node 22, pnpm 10.4.1 | **서버만 Node 24.** `@sillplate/*` 가 요구한다. 공개 패키지의 `engines` 는 22 이상 그대로다 |
| 실행 | `tsx` 로 소스를 바로 돈다 | 그대로 |
| 웹 프레임워크 | Fastify 5, tRPC 11, `@fastify/websocket` | 그대로 |
| DB | PostgreSQL 17, pg 8.22.0 | pg 를 8.23.1 이상으로 |
| 쿼리, 마이그레이션 | drizzle-orm 0.45.2, drizzle-kit 0.31.10. 마이그레이션 16개, 기록은 `drizzle.__drizzle_migrations` | 그대로. `kysely` 를 `withTenant` 에 넘길 때만 쓴다 |
| 로그인 | 이메일과 비밀번호(scrypt), 세션 쿠키 `erdd_session`, 개인 토큰 `erdd_pat_…`, 초대 링크, 재설정 링크 | 그대로 |
| 화면 | React 와 `@develma/ui`. 서버가 같은 출처에서 낸다 | 그대로 |
| 공개 패키지 | `@erdd/core`, `@erdd/cli` 0.9.0 | `@sillplate/*` 에 기대지 않는다 |
| 이미지 | `node:22-slim`, 루트 사용자, 태그 없이 두 서비스가 각각 빌드 | 7단계 |
| CI | 타입, 시험, 게시. 서버 시험은 PostgreSQL 서비스로 돈다 | Node 를 나누고 이미지 확인을 더한다 |

### 환경 변수

서버가 읽는 것이다. 지금은 네 파일이 `process.env` 를 직접 읽는다.

| 지금 이름 | 기본값 | 바꾼 뒤 |
| --- | --- | --- |
| `DATABASE_URL` | 없음. 없어도 뜨고 모든 호출이 412 | 그대로(core). **필수가 된다.** 없으면 이유를 말하고 뜨지 않는다 |
| `PORT` | `3000` | 그대로(core) |
| `NODE_ENV` | 없음 | 그대로. 쿠키의 `Secure` 가 이것으로 정해진다 |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | 없음 | **그대로**(「설정에서 다르게 하는 것」). 비밀번호는 비밀로 선언한다 |
| (없음) | | core 에서 온다: `DEPLOYMENT_MODE`, `PUBLIC_URL`, `HOST`, `TRUST_PROXY`, `DATABASE_POOL_MAX`(10, 지금과 같다), `MIGRATE_ON_START`, `LOG_LEVEL`, `LOG_FORMAT`, `TELEMETRY_DISABLED`, `OTEL_*` |

compose 만 읽는 것이다. 모두 이름을 그대로 둔다.

| 이름 | 기본값 | 정하는 것 |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | `erdd` | DB 비밀번호. 두 로그인이 함께 쓴다 |
| `ERDD_PORT`, `ERDD_DB_PORT` | `3000`, `5432` | 호스트의 포트 |
| `ERDD_NODE_ENV` | `production` | 컨테이너의 `NODE_ENV` |

서버와 무관한 것이다. 바꾸지 않는다: 개발 전용 `ERDD_SERVER_PORT`, `ERDD_WEB_PORT`, `ERDD_WEB_HOST`, CLI 의 `ERDD_TOKEN`.

- **이름이 바뀌는 변수가 하나도 없다.** 그래서 옛 이름을 알리고 멈출 자리도 없고, 운영의 Environment 도 그대로 둔다.
- **프론트엔드 빌드 시점의 설정값은 없다.** `VITE_*` 와 `import.meta.env` 를 쓰지 않는다. 빌드 때 들어가는 것은 버전 글자(`__ERDD_VERSION__`) 하나다. 설치 환경마다 달라지는 값이 아니고 `erdd serve` 에도 필요하므로 그대로 둔다.
- **화면이 `/api/config` 를 부르게 하지 않는다.** 같은 화면을 `erdd serve` 가 쓰는데 거기에는 이 주소가 없다.

### 테이블

24개다. 정본은 `apps/server/src/db/schema.ts` 다.

| 테이블 | 조직 데이터 | 이유 |
| --- | --- | --- |
| `projects` | 예 | 조직이 갖는 최상위. `org_id` 가 이미 있다 |
| `project_members` | 예 | 프로젝트의 역할. 조직 멤버가 아니라 ADR-0002 「리소스 단위 권한」 이다 |
| `model_table_groups`, `model_tables`, `model_columns`, `model_domains`, `model_words`, `model_terms`, `model_custom_fields`, `model_relationships`, `model_indexes`, `model_notes` | 예 | 프로젝트의 모델 |
| `revisions`, `snapshots` | 예 | 프로젝트의 이력 |
| `promotion_requests` | 예 | 프로젝트에서 조직 라이브러리로 올리는 요청 |
| `resource_libraries`, `resource_items` | 예. **전역은 아니오** | 한 테이블에 둘이 있다. 전역은 `org_id` 가 비어 있다(「전역 라이브러리」) |
| `users`, `sessions`, `access_tokens`, `password_reset_tokens` | 아니오 | 로그인. 한 사람이 여러 조직에 속한다 |
| `organizations`, `members`, `invitations` | 아니오 | ADR-0002 「행 수준 보안(RLS)」 이 인증 테이블로 뺀 것이다. 어느 조직에 속하는지 보려면 조직을 정하기 전에 읽어야 한다 |

`members` 와 `invitations` 에는 `org_id` 가 있지만 정책을 걸지 않는다. 지침의 「정책 없는 테이블 찾기」 질의가 이 둘을 잡으므로 시험에 이유와 함께 예외로 적는다.

### DB 밖의 데이터

| 종류 | 있는가 | 할 일 |
| --- | --- | --- |
| 파일, 오브젝트 스토리지 | 없다 | 없다. 서버는 디스크에 쓰지 않는다. 백업은 DB 하나다 |
| 실시간 채널 | 있다. `services/realtime.ts` 의 메모리. 키가 프로젝트 ID 다 | 키를 `org:{orgId}:project:{projectId}` 로 바꾼다. 들어올 때와 그 뒤의 권한 확인을 ADR-0002 에 맞춘다(6단계) |
| 백그라운드 작업, 큐, 예약 작업 | 없다 | |
| 서버 캐시 | 없다 | 프로젝트 ID 에서 조직 ID 를 찾는 메모리 캐시를 하나 더한다 |
| 외부 호출 | 없다. 메일도 보내지 않는다 | |
| 사용자의 저장소와 브라우저 | 있다. `.erdd/`, 토큰 파일, 브라우저 저장소 | 서버의 조직과 무관하다 |

실시간 채널이 메모리에 있어 **서버는 한 프로세스만 띄운다.** 지금도 그렇고 이 계획은 바꾸지 않는다.

### API 와 부르는 쪽

주소는 `/trpc/*`, `/ws`, 그리고 나머지를 받는 화면이다. 프로시저는 64개다.

| 누가 부를 수 있는가 | 수 | 부르는 쪽 | 조직 데이터 |
| --- | --- | --- | --- |
| 세션 또는 토큰(`apiProcedure`) | 15 | 웹, CLI | `auth.me`, `org.list` 밖의 13개 |
| 세션만(`authedProcedure`) | 36 | 웹 | 비밀번호와 토큰 4개, `org.*` 5개, `invitation.*` 3개 밖의 24개 |
| 서비스 관리자(`adminProcedure`) | 6 | 웹 | 없음 |
| 로그인 전 | 7 | 웹, 컨테이너의 상태 확인 | 없음 |

- 토큰에 연 15개: `auth.me`, `org.list`, `project.list`, `project.get`, `project.create`, `model.get`, `model.push`, `resource.library.list`, `resource.library.listForProject`, `resource.library.export`, `resource.library.import`, `resource.items.list`, `resource.promote`, `promotion.create`, `promotion.listForProject`.
- **MCP 서버는 없다.** 웹훅이나 밖으로 나가는 연동도 없다.
- **CLI 가 기대는 것:** 주소 `/trpc/<이름>`, `result.data`, 오류의 `error.message` 와 `error.data.code`(`UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `BAD_REQUEST`), 그리고 두 문구다. CLI 는 「액세스 토큰으로 할 수 없습니다」 와 tRPC 의 `procedure on path` 를 글자로 찾아 「서버를 업그레이드하세요」 를 보여 준다. **이 두 문구는 바꾸지 않는다.**

### `erdd serve`

`packages/cli/src/local/` 의 별도 서버다. 저장소의 파일을 읽고 쓰며 조직도 DB 도 없다. 같은 화면 묶음과 축소된 tRPC 라우터를 쓴다.

- 서버의 코드를 실행 중에 가져오지 않는다. `@erdd/server` 는 타입만 쓰는 개발 의존성이다.
- 지켜야 할 것은 셋이다: 화면이 새 주소를 요구하지 않는다, 공개 패키지에 `@sillplate/*` 가 들어가지 않는다, 서버 프로시저의 답에 새 필드가 새지 않는다(로컬 라우터와 견주는 타입 시험이 있다).

## sillplate 요구와 다른 점

| 요구 | 지금 | 할 일 |
| --- | --- | --- |
| Node 24 | 22 | 1단계 |
| 설정을 스키마로 검증, 문서 생성 | `process.env` 를 네 파일이 읽는다 | 1단계 |
| `serve`, `migrate`, `migrate status`, `config check` | `main.ts` 와 `drizzle-kit migrate` | 2단계 |
| core 마이그레이션 다음에 서비스 마이그레이션. 밀리면 앱이 뜨지 않는다 | 서비스 것만 있고 확인하지 않는다 | 2단계 |
| drizzle-kit 은 `public` 만 관리 | 필터가 없다 | 2단계 |
| `/health`, `/ready`, `/api/config` | `/trpc/health.ping`. DB 를 보지 않는다 | 3단계 |
| 내부 API 도 오류 코드를 맞춘다 | tRPC 의 `code` 만 있다 | 3단계 |
| 다른 조직의 리소스는 없는 것과 같은 404 | 프로시저마다 다르다 | 5단계 |
| `org_id`, RLS, `withTenant` | `projects`, `resource_libraries` 에만 `org_id` | 4, 5, 8단계 |
| 채널 이름에 조직 | 프로젝트 ID | 6단계 |
| 앱은 슈퍼유저가 아닌 로그인 | 한 로그인을 함께 쓴다 | 4, 7단계 |
| 비루트 이미지 | 루트 | 7단계 |

ADR 과 일부러 다르게 두는 것이다.

- **전역 라이브러리의 `org_id` 는 비어 있다.** ADR-0002 의 `NOT NULL` 은 조직이 가진 행의 규칙이고 이것은 조직의 것이 아니다.
- **OpenAPI, `Idempotency-Key`, `ETag`, 요청 한도 헤더는 넣지 않는다.** 외부 공개 API 가 없다. 동시 수정은 `expectedSeq` 와 프로젝트 행 잠금이 막는다.
- **목록의 모양을 `{ data, nextCursor }` 로 바꾸지 않는다.** 내부 API 이고 CLI 가 지금의 모양을 읽는다.

## 본보기와 다르게 하는 것

| 본보기 | 여기 | 이유 |
| --- | --- | --- |
| `org_id` 를 기본 조직을 기본값으로 더한다 | 비운 채 더하고 프로젝트에서 찾아 채운다. 옛 코드의 쓰기는 트리거가 채운다 | 조직이 이미 여럿이라 상수가 틀린 값이다 |
| 둘째 릴리스 전에는 조직이 하나다 | 이미 여럿이다 | 0.10.0 의 격리는 지금과 같은 수준(코드의 멤버십 확인)이다. 그 확인을 하나도 빼지 않는다 |
| 요청의 조직이 주소나 상수에서 나온다 | ID 로 찾는다 | 공개된 CLI 가 조직을 보내지 않는다 |
| Kysely 의 타입을 둘로 나눠 빠뜨린 질의를 잡는다 | 라우터에서 풀을 아예 없앤다 | Drizzle 의 `from()` 은 스키마 타입과 상관없이 아무 테이블이나 받는다. 타입으로 못 잡는다 |
| 모든 조직 테이블이 같은 정책이다 | 라이브러리 둘에 읽기 정책을 하나 더 건다 | 전역 라이브러리 |
| 옛 주소와 새 주소를 함께 낸다 | 단계가 없다 | 외부 공개 API 가 아니다 |
| 웹과 CLI 를 새 주소로 옮긴다 | 단계가 없다 | 위와 같다. 화면 시안을 만드는 일과 겹치지 않는다 |
| 옛 환경 변수 이름을 알리고 멈춘다 | 해당 없음 | 바뀌는 이름이 없다 |
| 되돌릴 때 `migrate` 를 건너뛴다 | 옛 코드로 그냥 다시 배포한다 | Drizzle 은 모르는 마이그레이션이 있어도 멈추지 않는다. 셸 없이 되돌릴 수 있다 |
| 주인이 배포 전에 백업한다 | compose 가 `migrate` 앞에서 덤프를 남긴다 | 배포하는 봇에게 셸이 없다 |

## 결정과 이유

### `org_id` 를 채우는 법

0.10.0 의 마이그레이션 `0016` 이 다음을 한다.

1. 15개 테이블에 빈 `org_id uuid` 를 더한다. `projects` 와 `resource_libraries` 에는 이미 있다.
2. 프로젝트의 `org_id` 로 채운다. `resource_items` 는 라이브러리의 것으로 채운다. 전역 항목은 비워 둔다.
3. **`org_id` 없이 들어온 행을 같은 방법으로 채우는 트리거를 건다.** 0.9.0 은 `org_id` 를 모르고 넣는다. 트리거가 있어야 0.9.0 으로 되돌려도 돈다.
4. 부모가 되는 `projects`, `members`, `model_table_groups`, `model_tables`, `model_domains`, `resource_libraries` 에 `UNIQUE (org_id, id)` 를 만든다.
5. 17개 테이블에 `core.grant_tenant_access` 를 부르고, 로그인 테이블의 필요한 열만 연다.

새 코드는 `org_id` 를 언제나 적는다. 트리거는 0.11.0 에서 없앤다. 남기면 빠뜨린 쓰기가 조용히 넘어간다.

### Drizzle 과 `withTenant` 를 잇는 법

```ts
export type Tenant = {
  orgId: string
  run<T>(work: (tx: OrgTx) => Promise<T>): Promise<T>
  /** 여러 테이블을 한 시점으로 읽는다(repeatable read) */
  snapshot<T>(work: (tx: OrgTx) => Promise<T>): Promise<T>
}
```

- 풀에서 연결 하나를 빌리고, 그 연결만 주는 Kysely 를 만들어 core 의 `withTenant` 에 넘긴다. 같은 연결 위에 Drizzle 을 얹어 `work` 에 준다. **역할과 `app.org_id` 는 core 만 정하고, ERDD 코드는 `SET ROLE` 이나 `app.org_id` 를 쓰지 않는다.**
- 이 일을 하는 파일은 `apps/server/src/tenant.ts` 하나다. core 가 다른 도구도 받게 되면 이 파일만 바꾼다.
- **`OrgTx` 에는 `transaction` 이 없다.** 빌린 연결 위의 Drizzle 은 `transaction()` 에서 SAVEPOINT 가 아니라 `BEGIN` 과 `COMMIT` 을 보낸다. 안에서 부르면 바깥 트랜잭션이 먼저 커밋된다. 타입에서 빼고, 불러도 던지게 한다. 지금 조직 데이터의 코드에 중첩 트랜잭션은 없다.
- **`snapshot` 이 따로 있는 이유:** `model.get` 과 `snapshot.create` 는 테이블 11개를 한 시점으로 읽는다. `withTenant` 는 질의를 하나 한 뒤에 `work` 를 부르므로 그 안에서는 격리 수준을 바꿀 수 없다. 빌린 연결의 `default_transaction_isolation` 을 먼저 바꾸고 끝나면 되돌린다. 되돌리지 못하면 그 연결을 버린다.
- `run` 안에서 풀, 다른 `run`, 비밀번호 해시, 파일 해석을 부르지 않는다. 연결 둘을 쥐면 풀이 찼을 때 서로 기다린다.

### 풀을 라우터에 주지 않는다

- 조직 데이터의 라우터는 `ctx.db` 대신 `ctx.tenants` 만 받는다. 로그인 쪽 라우터(`auth`, `admin`, `org`, `invitation`)는 `ctx.loginDb` 를 받는다.
- 조직 데이터의 파일이 `loginDb` 를 쓰면 실패하는 시험을 둔다.
- 그래도 새는 것은 앱 로그인이 막는다. `withTenant` 밖의 조직 질의는 권한 오류가 난다. **64개 프로시저를 모두 앱 로그인으로 한 번씩 부르는 시험**이 이것을 확인한다.

### ID 로 조직을 찾는다

```ts
ctx.tenants.forOrg(orgId)          // 멤버가 아니면 거절
ctx.tenants.forProject(projectId)  // 멤버인 조직의 프로젝트만 찾는다
ctx.tenants.forLibrary(libraryId)
ctx.tenants.forRequest(requestId)
```

- 찾는 질의는 조직을 알기 전에 돌므로 `withSystem` 을 쓴다. **`members` 와 조인해, 부른 사람이 멤버인 조직의 ID 만 돌려준다.** 다른 내용은 읽지 않는다.
- 프로젝트가 다른 조직으로 옮겨 가는 기능은 없다. ID 에서 조직 ID 로 가는 짝은 바뀌지 않으므로 메모리에 담아 둔다. 멤버인지는 담지 않고 요청마다 본다.
- **조직의 멤버가 아니면 없는 것과 똑같이 404 다.** 문구도 같다. 조직의 멤버인데 프로젝트의 역할이 모자라면 지금처럼 403 이다.
- CLI 는 이 둘로 다르게 동작하지 않는다. `init --create` 만 403 을 보고 안내를 바꾸는데, 그 자리는 조직의 멤버인 경우라 그대로다.

### `withSystem` 을 쓰는 곳

`apps/server/src/system.ts` 한 파일에만 둔다. 시험이 이 목록을 지킨다.

| 쓰는 곳 | 이유 |
| --- | --- |
| ID 로 조직 찾기 | 조직을 아직 모른다 |
| 전역 라이브러리의 읽기와 쓰기, 처음 뜰 때의 예시 넣기 | 조직의 것이 아니다. 쓰기는 서비스 관리자만 한다 |
| 전역 라이브러리로 승격 | 프로젝트와 전역 라이브러리를 한 트랜잭션에서 고친다. 서비스 관리자만 한다 |
| `promotion.pendingCount` | 내가 관리하는 모든 조직의 대기 건수를 센다. 내 조직의 ID 로만 거른다 |

### 전역 라이브러리

**테이블을 나누지 않고, `org_id` 가 빈 행을 읽는 정책을 하나 더한다.**

```sql
CREATE POLICY global_read ON resource_libraries FOR SELECT USING (org_id IS NULL);
CREATE POLICY global_read ON resource_items     FOR SELECT USING (org_id IS NULL);
```

- 조직의 트랜잭션에서 자기 조직의 것과 전역이 함께 보인다. 지금의 목록 질의가 그대로 돈다.
- 쓰기는 여전히 `tenant_isolation` 만 본다. 조직의 트랜잭션에서 전역 항목을 넣으면 거절되고, 고치거나 지우면 0행이다.
- `CHECK ((scope = 'global') = (org_id IS NULL))` 로 라우터만 지키던 규칙을 DB 에도 건다.
- **`resource_items` 의 옛 외래 키 `library_id` 를 남긴다.** `org_id` 가 비면 `(org_id, library_id)` 외래 키가 검사하지 않기 때문이다.
- **조직의 트랜잭션에서 전역 항목을 `FOR UPDATE` 로 잠그면 오류 없이 0행이 된다.** 0.10.0 에서는 잠기다가 0.11.0 에서 조용히 달라진다. 승격은 「항목이 없다」 고 보고 같은 이름을 또 만들려 든다. 전역으로 쓰는 길은 0.10.0 부터 `withSystem` 만 쓴다.

버린 방법: 전역을 별도 테이블로 떼면 목록, 승격, 가져오기가 두 벌이 되고 0.9.0 으로 되돌릴 수 없다. 전역에 가짜 조직을 주면 프로젝트와 라이브러리를 한 트랜잭션에서 볼 수 없다.

### 앱 로그인과 권한

로그인은 둘이고 비밀번호는 `POSTGRES_PASSWORD` 하나다. `grant` 서비스가 배포마다 `erdd_app` 을 만들고 비밀번호와 권한을 맞춘다.

| 받는 쪽 | 권한 |
| --- | --- |
| `erdd_app` | `core.grant_app_login`, 로그인 테이블 일곱의 `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `drizzle` 스키마의 `USAGE` 와 기록 테이블의 `SELECT` |
| `app_user`, `app_system` | 조직 테이블(core 의 함수가 준다), `users (id, email, name)`, `members (id, org_id, user_id, role)` 의 `SELECT` |

- `sessions`, `access_tokens`, `password_hash` 는 조직의 트랜잭션에서 읽히지 않는다.
- 비밀번호가 같으므로 로그인을 나누는 것은 **실수를 막는 장치**다. 앱 컨테이너를 빼앗긴 경우까지 막지는 않는다.
- 소스에서 직접 실행하는 설치는 DB 로그인이 슈퍼유저가 아닐 수 있다. 그러면 DB 모드가 `single` 이 되고 `grant` 를 쓰지 않는다. 같은 정책이 걸리는 것을 확인했다.

### 오류

tRPC 의 답은 그대로 두고 `error.data` 에 `problem` 을 더한다.

| tRPC `code`(그대로) | `problem.code` | `problem.reason` |
| --- | --- | --- |
| `UNAUTHORIZED` | `unauthenticated` | |
| `FORBIDDEN` | `permission_denied` | |
| `NOT_FOUND` | `not_found` | |
| `CONFLICT` | `conflict` | 서버가 앞서면 `revision_changed`, 미리보기 뒤에 바뀌면 `library_changed` |
| `BAD_REQUEST` | `validation_failed` | 죽은 링크면 `link_expired`, `link_used` |
| `INTERNAL_SERVER_ERROR` | `internal_error` | 넣지 않는다 |

- `problem.requestId` 도 싣는다. `linkDead` 와 `linkReissuable` 은 화면이 읽으므로 남긴다.
- 500 의 문구는 고정하고 내용은 로그에만 남긴다(ADR-0006 「오류 형식」).
- 새로 쓰는 문구는 `wording` 지침을 따른다. 지금 있는 문구를 고치는 것은 이 일에 섞지 않는다. CLI 가 글자로 찾는 문구가 있고 매뉴얼이 출력을 그대로 인용한다.

### 설정에서 다르게 하는 것

- **`ADMIN_EMAIL`, `ADMIN_PASSWORD` 의 이름을 그대로 둔다.** ADR-0004 대로면 `ERDD_` 를 붙인다. 그런데 이 둘은 core 의 로그인이 나오면 `INITIAL_ADMIN_*` 이 된다. 지금 바꾸면 주인이 같은 값을 두 번 고친다.
- **`PUBLIC_URL` 은 `selfhostDefault` 로 `http://localhost:3000` 을 둔다.** core 에서 필수인데 지금의 설치에는 없다. 지금 이 값을 쓰는 기능은 없다. 초대 링크는 브라우저의 주소로 만든다.
- **`SECRET_ENCRYPTION_KEYS` 와 `AUTH_SECRET` 은 넣지 않는다.** 원문이 다시 필요한 비밀을 저장하지 않는다.
- **`DEPLOYMENT_MODE=cloud` 면 뜨지 않는다.** 로그인, 가입, 한도가 아직 없다.

### 마이그레이션 도구

- `erdd-server migrate` 가 `runMigrations` 에 drizzle-orm 의 `migrate()` 를 잇는다. 기록 테이블이 `drizzle-kit migrate` 와 같아 지금의 16개를 다시 돌리지 않는다.
- **`pending` 은 「마지막 기록보다 `when` 이 늦은 것」 으로 센다.** 개수나 이름이 같은지로 세면 0.11.0 에서 되돌린 0.10.0 이 뜨지 않는다.
- **`when` 이 마지막 기록보다 앞선 새 파일은 Drizzle 이 말없이 건너뛴다.** 두 브랜치에서 마이그레이션을 만들면 생긴다. 기록에 없는 앞선 파일이 있으면 `migrate` 와 `serve` 가 멈추게 한다.
- 새 파일 둘은 `drizzle-kit generate --custom` 으로 만들고 SQL 을 손으로 쓴다. 트리거와 정책은 Drizzle 이 만들지 못한다.
- `drizzle.config.ts` 에 `schemaFilter: ['public']` 을 적는다.

### 이미지와 compose

파일은 루트의 `docker-compose.yml` 그대로 쓴다. 서비스 이름 `db`, `migrate`, `app`, 볼륨 `pgdata`, 컨테이너 포트 3000 을 바꾸지 않는다.

| 바꾸는 것 | 이유 |
| --- | --- |
| `migrate` 만 빌드하고 `grant`, `app` 은 그 이미지를 쓴다 | 두 서비스가 같은 이름을 동시에 내보내면 실패한다. 한쪽만 빌드하는 실수도 없어진다 |
| `grant` 서비스를 더한다 | 이미 데이터가 있는 볼륨에서는 초기화 스크립트가 돌지 않는다 |
| `backup` 서비스를 더한다 | 「올리고 되돌리기」 |
| DB 에 붙는 서비스에 `networks: [default]` 를 적는다 | 서버의 override 가 프록시 네트워크만 적어도 DB 에 닿는다 |
| DB 를 `erdd-db` 라는 별칭으로 부른다 | 앱은 프록시의 네트워크에도 붙는다. 거기에 다른 프로젝트의 `db` 가 있으면 그쪽으로 이어질 수 있다. 서비스 이름은 그대로다 |
| 비밀번호를 `PGPASSWORD` 로 준다 | 주소에 끼우면 `@`, `:`, `/`, `#`, `?` 가 주소를 깬다 |
| `app` 의 상태 확인을 `/ready` 로 | DB 와 마이그레이션까지 본다 |
| `node:24-slim`, 사용자 `node` | 서버는 디스크에 쓰지 않아 소유자 문제가 없다 |

서버 명령의 이름은 `erdd-server` 다. `erdd` 는 사용자가 까는 CLI 다.

## 구현하며 달라진 것 (0~7단계)

- **마이그레이션 번호가 하나씩 밀렸다.** 1부의 세션 해시가 `0016` 을 써서 `org_id` 는 `0017`, 8단계는 `0018` 이다.
- **서버 명령의 진입점은 `main.ts` 그대로다.** `cli.ts` 는 그 안에서 부른다. 소스에서 systemd 로 띄우는 설치가 유닛 파일을 고치지 않는다.
- **조직의 멤버가 아니면 `org.*` 와 `project.list` 는 404 가 아니라 지금처럼 403 이다.** 없는 조직에도 같은 답이라 있는지를 알 수 없다.
- **6단계는 1부에서 끝났다.** 채널에 조직이 들어 있고 붙어 있는 동안 다시 확인한다. 여기서는 질의만 조직의 트랜잭션으로 옮겼다.
- **5단계를 한 커밋으로 했다.** 읽기와 쓰기가 같은 함수를 써서 나누면 두 벌의 타입이 잠깐 함께 있어야 한다.
- **시험의 DB 에서는 트리거가 빠뜨린 `org_id` 를 거절한다.** 그대로 두면 조용히 채워져 8단계의 `NOT NULL` 에서야 드러난다.
- **연결 제한은 15초다.** 본보기의 5초로는 붐비는 컴퓨터에서 기다리면 될 요청이 500 이 됐다.
- **덤프는 core 가 아직 없는 DB 에서만 뜬다.** 새 설치와 이미 올린 DB 에는 `before-0.10.0` 이 뜻이 없다.
- **프록시의 네트워크에 다른 `db` 가 있으면 0.9.0 은 실제로 그쪽에 붙는다.** 별칭 `erdd-db` 가 막는 것을 확인했다.

## 구현하며 달라진 것 (8단계)

- **전역 항목의 정책이 라이브러리까지 본다.** 항목의 `org_id` 가 빈 것만 보면, 조직 라이브러리의 항목에 조직이 빠졌을 때 모든 조직에 보인다.
- **어긋난 행은 마이그레이션이 스스로 세고 멈춘다.** 0.10.0 의 `migrate` 가 로그로 알리던 것은 없앴다. 외래 키가 생긴 뒤에는 어긋날 수 없다.
- **덤프는 0.11.0 을 적용하기 전이면 언제나 새로 뜬다.** 파일이 있다고 건너뛰면, 멈췄다가 며칠 뒤 다시 올릴 때 옛 덤프만 남는다.
- **`single` 모드에서는 서버의 로그인으로 `pg_dump` 가 실패한다.** 테이블의 주인에게도 정책이 걸리기 때문이다. 설치 매뉴얼에 적었다.
- **컬럼 20만 개에서 `0018` 이 1초였다.** 컬럼 1만 개의 모델을 읽는 시간은 늘지 않았다.

## 단계

단계마다 `pnpm fmt:check`, `pnpm lint`, 타입 검사, 네 묶음의 시험을 통과하고 따로 커밋한다. 실행된 시험과 건너뛴 시험의 수를 적는다. 서버 시험은 건너뛴 것이 0 이어야 한다. `docs/manual/` 을 고치는 단계는 영어와 한국어를 함께 고친다.

**어느 단계도 `apps/web` 과 `packages/*/src` 를 고치지 않는다.** 고쳐야 할 것이 나오면 계약이 바뀌었다는 뜻이므로 멈추고 다시 본다.

### 0. 0.9.0 의 표본

- **하는 일:** 지어낸 데이터로 0.9.0 의 DB 덤프를 만든다. 조직 셋(개인 하나, 팀 둘), 두 팀에 속한 사람, 역할이 다른 멤버, 모델이 든 프로젝트, 이력, 스냅샷, 조직과 전역 라이브러리, 대기 중인 승격 요청, 토큰, 초대, 비활성 사용자를 담는다. npm 에서 받은 CLI 일곱 버전으로 `init`, `pull`, `push`, `dict`, `library` 를 도는 스크립트를 만들고 **0.9.0 서버에서의 결과를 먼저 적어 둔다.**
- **파일:** `apps/server/src/testing/fixtures/0.9.0/`, `scripts/published-cli.mjs`(모두 새 파일)
- **위험:** 옛 CLI 가 지금 서버에서도 못 하는 일이 있을 수 있다. 0.9.0 서버의 결과와 견줘 새로 생긴 실패만 본다.
- **검증:** 표본을 빈 DB 에 넣고 0.9.0 서버에서 스크립트가 끝까지 돈다. 두 번 돌려도 결과가 같다.

### 1. Node 24, 의존성, 설정

- **하는 일:** 서버를 Node 24 로 올린다(먼저 커밋한다). `@sillplate/*` 를 정확한 버전으로 넣고 pg 와 zod 를 올린다. 설정을 `config.ts` 하나로 모으고 `process.env` 를 읽는 네 자리를 없앤다. 설정 문서를 스키마에서 만든다.
- **파일:** `mise.toml`, `.github/workflows/ci.yml`, `apps/server/package.json`, `pnpm-lock.yaml`, `apps/server/src/config.ts`, `apps/server/scripts/gen-config.ts`(새 파일), `apps/server/src/main.ts`, `server.ts`, `routers/auth.ts`, `services/accounts.ts`, `.env.example`, `docs/guides/configuration.md`(새 파일), `docs/manual/`
- **위험**
  - 공개 패키지가 Node 22 에서 안 도는 것을 놓치는 것. CI 는 core 와 CLI 의 시험을 22 와 24 에서 모두 돈다.
  - zod 가 올라가며 CLI 의 오류 문구가 달라지는 것. 매뉴얼이 인용한다. 공개 패키지의 범위는 그대로 둔다.
  - `DATABASE_URL` 없이 뜨던 서버가 안 뜬다. 지금도 아무것도 못 하는 상태라 잃는 것은 없다. 매뉴얼의 문제 해결 절을 고친다.
- **검증:** 운영의 세 변수만 준 환경에서 뜬다. 틀린 값 여럿이 한 번에 나온다. 문서를 다시 만들어도 차이가 없다. `@erdd/cli` 의 tarball 에 `@sillplate` 가 없다.

### 2. core 마이그레이션과 서버 명령

- **하는 일:** `erdd-server` 에 `serve`, `migrate`, `migrate status`, `config check` 를 둔다. core 의 마이그레이션을 먼저 돌리고 Drizzle 을 잇는다. 밀린 것이 있으면 `serve` 가 할 명령을 말하고 끝난다. 로그와 텔레메트리의 진입점을 넣는다.
- **파일:** `apps/server/src/cli.ts`, `instrument.ts`, `db/migrate.ts`(새 파일), `main.ts`, `db/client.ts`, `drizzle.config.ts`, `package.json`, `apps/server/src/testing/`, 새 `cli.test.ts`, `migrate.test.ts`, `docs/guides/setup.md`
- **위험**
  - 기록 테이블을 못 찾아 처음부터 다시 돌리는 것. 스키마 `drizzle` 과 테이블 이름을 코드에 적는다.
  - DB 모드가 잘못 정해지는 것. 한 번 정해지면 바꿀 수 없다. `migrate` 가 모드를 로그에 남긴다.
  - 시험의 초기화가 core 의 기록까지 지우는 것. `resetDb` 는 `public` 의 정해진 테이블만 비운다.
- **검증:** 빈 DB 와 표본에서 `migrate` 가 되고 두 번째는 할 일이 없다. 0.9.0 서버가 이 DB 에서 스크립트를 끝까지 돈다. 앞선 `when` 의 파일을 넣으면 멈춘다.

### 3. 상태 확인과 오류 코드

- **하는 일:** `registerCore` 로 `/health`, `/ready`, `/api/config`, 요청 ID, 예약 경로 검사를 넣는다. 404 처리기는 지금 것을 남기고 `/api/` 아래는 화면 대신 404 로 답한다. tRPC 의 오류에 `problem` 을 더한다.
- **파일:** `apps/server/src/server.ts`, `trpc.ts`, `errors.ts`(새 파일), `services/one-time-token.ts`, `server.test.ts`, 시험 도구, `docs/manual/`
- **위험**
  - `registerCore` 를 기다려야 해서 `buildServer` 가 비동기가 되는 것. 부르는 곳이 넷이고 모두 이 패키지 안이다.
  - Fastify 가 직접 내는 오류(본문이 너무 큼)의 모양이 바뀌는 것. 0.9.0 CLI 는 모르는 모양이면 `서버 오류 (HTTP 413)` 를 보여 주고, 지금도 같은 글이 나온다.
  - 상태 확인의 뜻이 바뀌는 것. `/trpc/health.ping` 은 답까지 그대로 남긴다. 밖의 감시가 볼 수 있다.
- **검증:** DB 를 멈추면 `/ready` 가 몇 초 안에 503 이고 돌아오면 200 이다. 풀이 가득 차도 답한다. 표의 오류마다 옛 필드와 새 필드가 함께 있다. 화면 주소는 여전히 화면이다.

### 4. `org_id` 와 앱 로그인

- **하는 일:** 마이그레이션 `0016`(「`org_id` 를 채우는 법」). `erdd-server grant-app-login` 을 만든다. `migrate` 가 끝에 어긋난 행(다른 조직의 부모를 가리키는 것)의 수를 로그에 남긴다.
- **파일:** `apps/server/drizzle/0016_*.sql` 과 `meta/`, `apps/server/src/db/schema.ts`, `db/migrate.ts`, `cli.ts`, 새 `upgrade.test.ts`
- **위험**
  - 채우는 `UPDATE` 가 모델의 모든 행을 다시 쓴다. 컬럼 10만 개에 1~2초였다. compose 가 옛 `app` 을 먼저 멈추므로 요청과 겹치지 않는다.
  - 새 `org_id` 가 답에 새는 것. 행을 통째로 돌려주는 자리(`snapshot.get`, `resource.items.create`, `promotion.get`)를 열을 적는 것으로 바꾼다.
- **검증:** 표본을 올린 뒤 행 수와 내용이 같고, 모든 행의 `org_id` 가 그 프로젝트의 조직이다. `roles` 와 `single` 에서 다 된다. 0.9.0 서버와 공개한 CLI 가 이 스키마에서 돌고 새로 넣은 행에도 `org_id` 가 있다.

### 5. 모든 질의를 `withTenant` 로

- **하는 일:** 「결정과 이유」 의 `Tenant`, 조직 찾기, `system.ts` 를 만들고 조직 데이터의 라우터를 옮긴다. 넣는 행에 `org_id` 를 적는다.
- **나눠서 커밋한다:** ① `tenant.ts`, `system.ts`, 시험 도구 ② 읽기(`project`, `model.get`, `revision`, `snapshot`) ③ 모델 쓰기(`mutation.ts`, `mutate-publish.ts`) ④ 라이브러리와 승격 ⑤ 뜰 때의 예시 넣기, 라우터에서 풀 없애기, 시험의 앱을 앱 로그인으로
- **파일:** `apps/server/src/tenant.ts`, `system.ts`(새 파일), `context.ts`, `trpc.ts`, `routers/project.ts`, `model.ts`, `revision.ts`, `snapshot.ts`, `resource.ts`, `promotion.ts`, `services/perm.ts`, `model-store.ts`, `mutation.ts`, `mutate-publish.ts`, `promote.ts`, `resource-library.ts`, `library-import.ts`, `testing/`, 라우터 시험, 새 `app-login.test.ts`
- **위험:** 가장 크다.
  - 멤버십 확인을 옮기다 빠뜨리는 것. 0.11.0 전에는 RLS 가 대신 막아 주지 않는다. `Tenant` 를 얻는 길이 멤버십 확인을 지나는 것 하나뿐이게 한다.
  - 한 트랜잭션이던 것이 둘로 갈라지는 것. 승격과 승인은 요청, 모델, 라이브러리를 한 번에 고친다. 잠그는 순서도 그대로 둔다.
  - 방송이 커밋보다 먼저 나가는 것. `run` 이 끝난 뒤에만 보낸다. 지금의 시험이 지킨다.
  - 클라이언트가 보낸 op 에 `orgId` 를 끼워 넣는 것. `persistOps` 가 `projectId` 처럼 서버의 값으로 덮고, 고칠 때는 뺀다.
  - 요청마다 왕복이 느는 것. `run` 하나에 넷이 더 든다. 한 프로시저의 읽기는 `run` 하나로 묶는다.
- **검증:** 지금의 서버 시험이 앱 로그인으로 통과한다. 404 로 바뀐 것 말고 기대값을 고치지 않는다. 64개 프로시저를 앱 로그인으로 불러 권한 오류가 없다. 공개한 CLI 일곱 버전의 결과가 0단계와 같다. 컬럼 만 개의 `model.get` 과 `model.push` 의 시간을 앞뒤로 잰다.

### 6. 실시간 채널

- **하는 일:** 채널의 키에 조직을 넣는다. 붙어 있는 동안에도 30초마다 도는 확인에서 로그인과 권한을 다시 보고, 아니면 닫는다. 멤버를 내보내거나 계정을 끄는 프로시저는 그 자리에서 해당 연결을 닫는다.
- **파일:** `apps/server/src/services/realtime.ts`, `ws.ts`, `routers/org.ts`, `project.ts`, `admin.ts`, `realtime.test.ts`, `ws.test.ts`, `docs/guides/realtime.md`
- **위험**
  - DB 가 잠깐 끊긴 것을 권한이 없는 것으로 보고 모두를 끊는 것. 확인에 실패하면 끊지 않고 다음 차례에 다시 본다.
  - 화면은 닫힌 이유가 4401, 4403 이면 다시 붙지 않는다. 이 두 코드는 정말 권한이 없을 때만 쓴다.
- **검증:** 다른 조직의 채널에 들어가지 못한다. 권한을 잃은 사람만 닫히고 나머지는 이어진다. 연결 50개에서 확인에 드는 질의 수를 적는다.

### 7. 이미지, compose, CI, 문서

- **하는 일:** 「이미지와 compose」 를 만든다. `docs/ops/saas-cutover.md` 에 적용 순서를 적고 끝나면 지운다. 조직 데이터의 규칙을 `docs/guides/tenancy.md` 에 적는다.
- **파일:** `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `.env.example`, `.github/workflows/ci.yml`, `docs/guides/setup.md`, `tenancy.md`(새 파일), `docs/ops/saas-cutover.md`(새 파일), `docs/manual/en/install.md`, `docs/manual/ko/install.md`, `.ruler/90-reference.md`, `CHANGELOG.md`
- **위험**
  - 서버의 override 가 깨지는 것. 프록시 네트워크만 적은 override 와 합쳐 실제로 띄워 본다.
  - 이미지에 이름을 붙이면 배포 전의 `pull` 이 실패할 수 있다. 빌드하는 서비스에 `pull_policy: build`, 나머지에 `never` 를 둔다. 먼저 끝난 서비스들이 이렇게 돈다.
  - `POSTGRES_PASSWORD` 를 적지 않은 설치. 기본값 `erdd` 를 두 로그인이 함께 쓴다. 지금처럼 뜬다.
- **검증:** 빈 볼륨과, 0.9.0 의 compose 로 띄워 표본을 넣은 볼륨에서 각각 `up -d` 한 번으로 올라간다. 운영과 같은 세 변수만 준다. 앱의 접속 사용자가 슈퍼유저도 `BYPASSRLS` 도 아니다. **0.9.0 의 파일로 다시 `up -d --build` 해서 되돌아가고 그사이에 쓴 데이터가 남는다.** 특수문자가 든 비밀번호로도 된다.

**여기까지가 0.10.0 이다.**

### 8. 제약과 RLS

- **하는 일:** 마이그레이션 `0017`. 트리거를 없애고, 전역이 섞이지 않는 14개 테이블의 `org_id` 에 `NOT NULL` 을 건다. 아래 표의 제약을 바꾸고, 17개 테이블에 `core.enable_tenant_rls` 를, 라이브러리 둘에 `global_read` 를 건다.
- **파일:** `apps/server/drizzle/0017_*.sql` 과 `meta/`, `apps/server/src/db/schema.ts`, 새 `isolation.test.ts`, `docs/guides/tenancy.md`, `docs/manual/`, `CHANGELOG.md`
- **위험**
  - 0.9.0 으로는 백업을 복원해야만 돌아간다.
  - 운영에 어긋난 데이터가 있으면 외래 키를 거는 데서 멈춘다. 예: 다른 조직의 멤버를 가리키는 프로젝트 역할. **0.10.0 의 `migrate` 가 어긋난 행의 수를 세어 로그에 남긴다.** 0.11.0 을 배포하기 전에 봇이 로그로 확인한다. 하나의 트랜잭션이라 멈추면 아무것도 바뀌지 않는다.
  - 이 뒤의 데이터 마이그레이션이 `single` 모드에서 오류 없이 0행을 고친다. 고친 행 수를 확인하는 규칙을 가이드에 적는다.
  - `@sillplate/db` 의 버전을 0.10.0 과 같게 둔다. 새 core 마이그레이션이 끼면 되돌린 0.10.0 의 `migrate` 가 멈춘다.
- **검증:** 「격리 시험」 전체. 빈 DB, 0.9.0 표본에서 바로, 0.10.0 을 거쳐 올린 스키마가 같다. 0.10.0 의 코드가 이 스키마에서 돈다. 되돌리기를 실제로 해 본다.

**여기까지가 0.11.0 이다.**

### 바꾸는 제약

| 지금 | 0.11.0 |
| --- | --- |
| 14개 테이블의 `project_id → projects (id)` | `(org_id, project_id) → projects (org_id, id)` |
| `project_members.member_id → members (id)` | `(org_id, member_id) → members (org_id, id)` |
| 모델 테이블끼리의 외래 키 7개(`group_id`, `table_id` 둘, `domain_id` 둘, `parent_table_id`, `child_table_id`) | 앞에 `org_id` |
| `promotion_requests.library_id → resource_libraries (id)` | `(org_id, library_id) → resource_libraries (org_id, id)` |
| `resource_items.library_id → resource_libraries (id)` | **남기고** `(org_id, library_id)` 를 하나 더 건다 |
| `unique (project_id, member_id)`, `unique (project_id, seq)` | 앞에 `org_id` |
| 조직 테이블의 나머지 인덱스 | 앞에 `org_id`. 전역 라이브러리를 찾는 `(library_id, kind)` 는 그대로 |

- `users` 를 가리키는 외래 키와 `id` 하나짜리 기본 키는 그대로 둔다.
- 제약의 이름은 바꾸지 않는다.
- 프로젝트를 지우거나 멤버를 내보낼 때의 연쇄 삭제는 정책이 걸려도 그대로 된다.

## 격리 시험

- **정책 없는 테이블 찾기:** `org_id` 가 있는데 정책이나 `FORCE` 가 없는 테이블이 있으면 실패한다. 예외는 `members`, `invitations` 둘이다.
- **분류하지 않은 테이블 찾기:** `org_id` 가 없는 테이블은 허용 목록에 있어야 한다.
- **조직 둘:** 17개 테이블마다 조직 A 에서 B 의 행을 읽기, 고치기, 지우기는 0행이고 넣기와 옮기기는 거절된다. `roles` 와 `single` 에서 돈다.
- **외래 키:** A 의 행이 B 의 프로젝트, 테이블, 도메인, 멤버, 라이브러리를 가리키면 거절된다.
- **전역 라이브러리:** 어느 조직에서나 읽힌다. 조직의 트랜잭션에서는 넣기가 거절되고 고치기와 지우기가 0행이다. 전역 승격이 같은 이름을 또 만들지 않는다.
- **API:** 두 조직의 사람이 서로의 프로젝트, 스냅샷, 라이브러리, 항목, 요청의 ID 로 조직 데이터의 프로시저 37개(토큰 13, 세션 24)를 부른다. 없는 ID 와 답이 글자까지 같다. 새 프로시저가 이 표에 없으면 시험이 실패한다.
- **두 조직에 속한 사람:** A 의 프로젝트에서 B 의 라이브러리로 올리지 못한다.
- **실시간:** B 의 사람이 A 의 채널에 들어가지 못하고 A 의 변경을 받지 못한다.

## 릴리스

| 버전 | 담는 것 | 바로 앞으로 되돌리기 |
| --- | --- | --- |
| 0.10.0 | 0~7단계. 서버의 구조 | 0.9.0 으로 된다. DB 를 그대로 둔다 |
| 0.11.0 | 8단계. 격리 | 0.10.0 으로 된다. DB 를 그대로 둔다 |

- 서버는 `main` 의 코드로 배포하고 npm 은 `cli-v*` 태그로 낸다. **CLI 의 동작은 바뀌지 않는다.** 제품의 버전이 `@erdd/cli` 의 버전 하나라 태그도 함께 낸다. 동봉하는 설치 매뉴얼도 바뀐다.
- **서버를 먼저 배포해 확인한 뒤 태그를 단다.** 어느 순서든 CLI 와 서버의 짝은 모두 돈다.
- 둘로 나누는 것은 ADR-0010 을 따른 것이다. 0.10.0 은 코드를, 0.11.0 은 스키마를 바꾼다. 문제가 나면 어느 쪽인지 바로 갈린다.

## 올리고 되돌리기

이 작업에서 운영 DB 와 서버에는 접근하지 않았다. 배포는 봇이 Komodo 의 배포와 로그로만 한다.

### 백업

**compose 의 `backup` 서비스가 `migrate` 앞에서 덤프를 볼륨에 남긴다.** `pg_dump -Fc` 로 `before-0.10.0.dump` 를 만들고, 이미 있으면 건너뛴다. 0.11.0 은 `before-0.11.0.dump` 다. 실패하면 배포가 거기서 멈추고 DB 는 그대로다.

- 막는 것은 마이그레이션의 사고다. 같은 디스크에 있으므로 디스크의 고장은 막지 못한다.
- 0.11.0 이 자리 잡으면 이 서비스를 뺀다.

### 0.10.0

1. 봇이 배포한다. `db` → `backup` → `migrate` → `grant` → `app` 의 순서로 뜬다. 가운데 셋은 끝난 것으로 보이는 것이 정상이다.
2. 로그에서 덤프의 크기, DB 모드 `roles`, 적용한 마이그레이션, 어긋난 행 0 을 본다.
3. `/ready` 가 200 인지, 로그인해 오래된 프로젝트를 열고 고칠 수 있는지, 다른 브라우저에 바로 보이는지, 공개한 CLI 0.9.0 의 `erdd pull` 이 되는지 본다.

**DB 모드가 `roles` 가 아니면 멈추고 알린다.** compose 의 접속 사용자는 슈퍼유저라 `roles` 가 될 것이다.

### 0.11.0

0.10.0 이 문제없이 돌고 어긋난 행이 0 인 것을 확인한 뒤 같은 순서로 올린다. 0.9.0 에서 바로 올려도 되지만 되돌리는 길이 백업뿐이다.

### 되돌리기

| 길 | 방법 | DB |
| --- | --- | --- |
| 0.10.0 → 0.9.0 | `main` 을 되돌리는 커밋을 넣고 봇이 다시 배포한다 | 그대로. 그 뒤에 쓴 것도 남는다 |
| 0.11.0 → 0.10.0 | 같다 | 그대로 |
| 0.11.0 → 0.9.0 | 덤프를 복원한다. 서버의 셸이 필요하고 그 뒤에 쓴 것을 잃는다 | 복원 |

- 옛 버전의 `migrate` 는 자기가 모르는 마이그레이션이 있는 DB 에서 아무것도 하지 않고 성공한다. 그래서 다시 배포하는 것만으로 되돌아간다.
- 0.9.0 은 슈퍼유저로 붙으므로 앱 로그인이 남아 있어도 상관없다.
- 되돌렸다가 다시 0.10.0 으로 올려도 된다. 그사이의 행도 트리거가 채운다.

### Komodo 에서 바꿀 것

| 항목 | 0.10.0 | 0.11.0 |
| --- | --- | --- |
| Name, Source, File Paths, Webhook | 그대로 | 그대로 |
| Environment | **그대로.** `POSTGRES_PASSWORD`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | 그대로 |
| override 파일, 프록시 | 그대로 | 그대로 |

`PUBLIC_URL` 은 더하지 않아도 된다. 더하면 `/api/config` 가 맞는 주소를 준다.

## 주인이 정할 것

**답이 있어야 시작할 수 있는 것은 없다.** 아래는 추천대로 가고, 바꾸려면 적힌 때까지 말하면 된다.

| 질문 | 추천 | 언제까지 |
| --- | --- | --- |
| CLI 가 쓰는 길을 REST(`/api/v1/orgs/{orgSlug}/…`)로도 낼까 | 지금은 내지 않는다. 직접 부르는 사람이 없고, 내면 두 벌을 함께 지켜야 한다. 나중에 내도 버리는 것이 없다 | 언제든. 별도 단계로 더한다 |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` 에 `ERDD_` 를 붙일까 | 그대로 둔다. ADR-0004 의 접두어 규칙에서 벗어나지만, core 의 로그인이 나오면 어차피 한 번 더 바뀐다. 운영에서 고칠 것이 없다 | 0.10.0 배포 전(1단계) |
| 배포할 때 compose 가 덤프를 남기게 할까 | 남긴다. 주인이 할 일이 없어진다. 디스크를 DB 의 덤프 두 개만큼 쓴다 | 0.10.0 배포 전(7단계) |

## sillplate 에 필요한 것

막힌 것은 없다. 앞의 것이 급하다.

| # | 필요한 것 | 이유 | 그때까지의 길 |
| --- | --- | --- | --- |
| 1 | Kysely 가 아닌 도구도 쓰는 `withTenant`, `withSystem`(pg 연결을 받거나 주는 것) | Drizzle 을 쓰는 서비스가 연결을 감싸는 같은 코드를 각자 만든다 | `tenant.ts` 에서 잇는다 |
| 2 | `withTenant` 의 격리 수준 선택지 | 안에서는 `repeatable read` 로 바꿀 수 없다 | 빌린 연결의 기본값을 잠깐 바꾼다 |
| 3 | 조직이 이미 여럿인 서비스의 순서(ADR-0010) | 「기본 조직을 기본값으로」, 「둘째 릴리스 전에 조직을 만들지 않는다」 를 따를 수 없다 | 부모에서 채우고 트리거를 둔다 |
| 4 | 모든 조직이 읽는 공용 데이터의 규칙 | `org_id` 가 빈 행을 어떻게 둘지 ADR 에 없다 | 읽기 정책을 하나 더 건다 |
| 5 | 조직 패키지가 자기 조직을 가진 서비스에 기본 조직을 만들지 않는 길 | ADR-0010 대로면 멤버 없는 조직이 하나 생긴다 | 조직 패키지를 들일 때 |
| 6 | 소유자가 여럿인 조직을 옮기는 규칙 | ADR-0002 는 정확히 1명이다 | 조직 패키지를 들일 때 |
| 7 | 여러 조직에 닿는 토큰을 옮기는 규칙 | core 의 토큰은 조직 하나에 묶인다 | `api-tokens` 를 들일 때 |
| 8 | tRPC 에서 오류 `code`, `reason`, 요청 ID 를 싣는 자리의 이름 | ADR-0006 은 「맞춘다」 만 정했다 | `error.data.problem` |
| 9 | 「정책 없는 테이블 찾기」 질의의 예외 | 지침의 질의가 인증 테이블의 `org_id` 를 잡는다 | 시험에 예외를 적는다 |

## 범위 밖으로 남는 일

- 결제, 요금제, 클라우드 인프라, 새 로그인, 조직과 멤버와 권한의 이전, 감사 로그.
- `registerTenantData` 의 내보내기, 가져오기, 삭제, 사용량. 가져올 때는 `org_id` 를 다시 매긴다. 출처(`origin.libraryId`)와 스냅샷 안의 ID 도 함께 본다.
- 조직 삭제. 지금도 없다.
- 실시간 채널을 여러 프로세스가 나누는 것.
- 지금 화면과 서버의 문구를 `wording` 지침에 맞춰 고치는 것.

## 확인한 것과 추정한 것

**읽고 확인했다**

- 이 저장소의 스키마, 마이그레이션, 라우터, 실시간 층, compose, CI, CLI 의 클라이언트와 로컬 서버, 매뉴얼. npm 에 있는 `@erdd/cli` 의 버전.
- sillplate 의 ADR 0002, 0004, 0005, 0006, 0007, 0010, 시작 가이드, `config`, `db`, `http`, `testing` 의 소스.
- drizzle-orm 0.45.2 의 트랜잭션과 마이그레이션 코드.

**PostgreSQL 17 을 일회용으로 띄워 확인했다.** 이 저장소의 실제 마이그레이션 16개에 `0016`, `0017` 의 초안을 얹고, npm 에서 받은 `@sillplate/db` 0.2.0 을 썼다. `roles` 42개, `single` 38개의 확인이 모두 통과했다.

- 빌린 연결 위에서 core 의 `withTenant` 와 Drizzle 이 한 트랜잭션으로 돈다. 던지면 되돌아간다. 한 시점 읽기가 되고, 돌려준 연결은 기본 격리 수준이다.
- 앱 로그인은 `withTenant` 밖에서 조직 테이블을 읽지 못하고, 안에서 비밀번호 해시를 읽지 못한다.
- 기존 행이 모두 채워지고, `org_id` 없이 넣은 행도 맞는 조직으로 간다.
- 조직 A 에서 B 의 행을 보거나 고치지 못하고, B 의 프로젝트, 테이블, 멤버를 가리키지 못한다.
- 전역 라이브러리는 어느 조직에서나 읽히고 조직의 트랜잭션에서 쓰지 못한다. `FOR UPDATE` 가 0행이 되는 것도 보았다.
- 정책이 걸린 뒤에도 프로젝트 삭제와 멤버 제거의 연쇄가 된다.
- 0.9.0 의 마이그레이션 폴더를 새 DB 에 돌리면 아무것도 하지 않고 성공한다. `drizzle-kit migrate` 도 더 새로운 기록이 있는 DB 에서 종료 코드 0 이다.
- 컬럼 10만 개에서 `0016` 이 1.2~1.6초, `0017` 이 0.3~0.5초였다.

**추정이다. 해당 단계에서 확인한다**

- 공개한 CLI 일곱 버전이 새 서버에서 도는 것. 계약을 바꾸지 않으므로 될 것이다(0, 5단계).
- 운영 DB 의 크기와 어긋난 행의 수. 0.10.0 의 로그로 처음 알게 된다.
- 운영의 접속 사용자가 슈퍼유저인 것. compose 가 `postgres` 로 붙는 것만 확인했다.
- 서버의 override 와 프록시의 모양. 프록시 네트워크를 더하는 형태로 가정했다(7단계).
- 요청마다 느는 왕복이 체감되지 않는 것. 같은 서버의 DB 라 작을 것이다(5단계에서 잰다).
