---
name: erdd
description: Use when reading or changing this project's database schema — the ER model lives as YAML files under .erdd/model/ and is handled with the erdd CLI, either standalone (local mode) or synced with an ERDD server.
---

# ERDD 스키마 다루기

이 프로젝트의 DB 스키마는 `.erdd/model/` 아래 YAML로 있다.
스키마를 알아야 하면 마이그레이션이나 ORM 코드를 뒤지지 말고 이 파일들을 읽는다.

## 먼저 모드를 판별한다

**무엇을 하기 전이든 `.erdd/config.yaml`의 `serverUrl`부터 본다.** 워크플로도 금지 사항도 여기서 갈린다.

```bash
grep '^serverUrl:' .erdd/config.yaml
```

| grep 결과                                            | 모드          | 진실 원천                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 값이 있다(`projectId`도 있다)                        | **서버 모드** | ERDD 서버. `.erdd/model/`은 작업 사본이다                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 값이 있는데 `projectId`가 없다                       | **설정 오류** | **config를 읽는 명령**(`status`·`validate`·`diff`·`pull`·`push`·`serve`·`dict`)이 종료 `1`로 거절한다 — `.erdd/config.yaml에 serverUrl과 projectId는 함께 있어야 합니다(둘 다 없으면 로컬 전용입니다)`. 하나만 적은 것은 오타로 본다. **복구는 막히지 않는다** — `erdd init`은 config를 읽지 않아 이 오류에 걸리지 않으니, 빠진 키를 채우거나 `.erdd/config.yaml`을 지우고 `erdd init`(서버 연결) 또는 `erdd init --local`로 다시 쓴다. `erdd skill install`과 `--help`도 그대로 된다 |
| `serverUrl: null`                                    | **로컬 모드** | `.erdd/model/` 파일 자체. 이력은 git 커밋이 남긴다. `erdd init --local`이 쓰는 형태라 `projectId`도 함께 `null`이다                                                                                                                                                                                                                                                                                                                                                                   |
| 아무것도 안 나온다(키 자체가 없다 — grep이 종료 `1`) | **로컬 모드** | 위와 같다. `serverUrl`·`projectId`가 **함께** 없으면(둘 다 `null`이든, 키 자체가 없든) 로컬 전용이다                                                                                                                                                                                                                                                                                                                                                                                  |

## 구조

```
.erdd/
├─ config.yaml            서버·프로젝트(로컬 모드는 둘 다 null — 키 자체가 없어도 같다)·방언·명명 규칙·공용 사전 구독(dictionaries)
├─ model/
│  ├─ tables/MBR.yaml     테이블 하나당 파일 하나(파일명 = 물리명)
│  ├─ groups.yaml         테이블 그룹
│  ├─ words.yaml          단어 사전(논리명 조각 → 약어)
│  ├─ terms.yaml          용어 사전(논리명 → 물리명)
│  ├─ domains.yaml        도메인(타입 표준)
│  ├─ custom-fields.yaml  커스텀 항목 정의
│  ├─ origins.yaml        공용 사전 출처(서버 모드) — `erdd dict`·`pull`이 쓴다. **손으로 고치지 않는다**
│  ├─ layout.yaml         배치 좌표·메모 본문 — **`erdd serve`로 편집하면 모드와 무관하게 생긴다**
│  ├─ changes/            변경 기록(`erdd changes new`가 쓴다). 커밋 대상이다
│  └─ snapshots/          스냅샷(`erdd serve`가 만든다). 커밋 대상이다
├─ lib/                   공용 사전 배포 파일(*.erdd-lib.yaml)을 두는 권장 자리. 커밋 대상이다
└─ local/                 내부 상태(git-ignore). 열지도 고치지도 않는다.
                          병합 기준선·자격 증명 / draft.json(`erdd serve`의 저장하지 않은 편집)
```

테이블 파일 안에 컬럼·인덱스·관계가 함께 있다. 관계는 **자식 테이블 파일에만** 적는다.

## 워크플로

|      | 서버 모드                 | 로컬 모드                |
| ---- | ------------------------- | ------------------------ |
| 받기 | `erdd pull`               | 없다 — 파일이 원본이다   |
| 편집 | `.erdd/model/` 아래 파일  | `.erdd/model/` 아래 파일 |
| 검사 | `erdd validate`           | `erdd validate`          |
| 반영 | `erdd diff` → `erdd push` | `git commit`             |

⚠️ **로컬 모드에서 `pull`·`push`·`diff`는 종료 코드 `1`로 멈춘다** — 부를 서버가 없다.
`.erdd/config.yaml에 연결 설정이 없습니다. erdd init으로 서버에 연결하거나 erdd serve로 로컬에서 여세요`

**`erdd serve`는 모드를 가리지 않는다** — 서버에 연결된 프로젝트도 그대로 열려 파일만 본다.
`Ctrl+C`까지 터미널을 붙잡는 장기 실행 프로세스이니 직접 띄우지 않는다.

⚠️ **`erdd serve`가 떠 있을 때 파일을 고치면 사람의 화면과 부딪칠 수 있다.** 화면의 편집은 사람이
**「저장」을 눌러야** 파일이 되므로, 그 전에 내가 파일을 고치면 사람의 화면에 「파일이 밖에서
바뀌었습니다 — 내 편집 유지 / 파일 다시 읽기」 배너가 뜨고, **사람이 고를 때까지 내 수정은 화면에
반영되지 않는다.** 사람이 「내 편집 유지」를 고른 뒤 저장하면 **내 수정이 지워질 수도 있다**(화면의
내용이 파일을 덮어쓴다). 내 수정이 화면에 안 뜬다고 같은 파일을 다시 쓰지 말고 사람에게 알려라.

**서버 모드**

```bash
erdd pull        # 최신 스키마를 받는다(로컬 변경을 덮어쓰므로 먼저 확인한다)
# ... .erdd/model/ 아래 파일을 편집 ...
erdd validate    # 서버 없이 참조 무결성·명명 규칙을 검사
erdd diff        # 올릴 변경 · 내려올 변경 · 충돌을 미리 본다
erdd push        # 서버에 반영(3-way 병합, 충돌이면 중단)
```

충돌이 나면 `erdd pull`로 서버 변경을 받은 뒤 파일에서 정리하고 다시 push한다.
`erdd status`는 서버를 부르지 않고 로컬 변경 유무만 본다.

**로컬 모드**

```bash
# ... .erdd/model/ 아래 파일을 편집 ...
erdd validate    # 참조 무결성·명명 규칙을 검사
git add .erdd && git commit -m "스키마: 회원 등급 컬럼 추가"
```

**git 커밋이 이력 전부다** — 되돌리기는 `git revert`, 비교는 `git diff`다. `.erdd/local/`은 커밋하지 않는다.

⚠️ **로컬 모드에서 `erdd status`로 변경을 확인하지 마라.** 비교 기준선(마지막 pull 시점)이 없어
**무엇을 고쳤든 언제나 「로컬 변경 없음」**을 종료 `0`으로 낸다 — 조용한 거짓 음성이다. 이것을
믿고 커밋을 건너뛰면 작업이 통째로 날아간다. 내가 고친 것은 `git status`·`git diff`로 본다.

## DDL·DBML로 주고받기

**두 모드가 같다.** 서버를 부르지 않고 `.erdd/model/` 파일만 읽고 쓴다.

**내보내기** — 스키마를 SQL로 보여 달라거나 다른 도구에 넘겨야 할 때. 마이그레이션을 손으로
짜 맞추지 말고 이것을 쓴다.

```bash
erdd export                          # DDL을 stdout으로 (기본 방언 = config의 dialects[0])
erdd export --format dbml -o s.dbml  # DBML을 파일로
erdd export --dialect mysql --json   # {format, dialect, path, content, warnings}
```

**본문만 stdout이고 경고는 stderr다** — `erdd export > schema.sql`이 깨지지 않는다.
`-o`를 주면 `--json`의 `content`는 `null`이고 `path`가 채워진다(본문은 그 파일에 있다).

**가져오기** — 남의 DDL/DBML이나 기존 DB 덤프를 이 프로젝트로 들여올 때.

```bash
erdd import schema.sql --dry-run     # 먼저 계획만 본다 — 파일을 하나도 건드리지 않는다
erdd import schema.sql --yes         # 반영
erdd validate                        # 반영 뒤 항상 검사한다
```

⚠️ **머지다. 덮어쓰기가 아니다.**

- **만들어질 이름이 이미 있는 테이블은 건너뛴다**(갱신하지 않는다). `--json`의 `skipped`와
  `table-conflict` 경고에 그 이름이 나온다. 기존 테이블을 DDL로 **고치려는** 시도는 통하지
  않으니, 그럴 때는 테이블 파일을 직접 편집한다.
- DDL에 없는 기존 테이블은 지우지 않는다.
- **파일은 건드려도 서버에는 아무것도 안 간다.** 서버 모드라면 이어서 `erdd diff` → `erdd push`다.
- **테이블 파일 이름이 물리명 기준으로 재작성된다**(`pull`과 같은 동작). 사람이 지은 파일명은
  이 명령을 지나면 `<물리명>.yaml`이 된다.
- 형식은 `--format` > 확장자(`.sql`·`.ddl`→ddl, `.dbml`→dbml) 순이고 **내용은 추정하지 않는다** —
  확장자가 다르면 `--format`을 준다(종료 `2`).
- 방언은 `--dialect` > (DDL) 본문 감지 / (DBML) `Project { database_type }` > config의
  `dialects[0]` 순이다. 무엇을 왜 골랐는지 출력 첫 줄과 `--json`의 `dialectSource`에 나온다.
- `unknown-type`·`unknown-word` 같은 경고는 `warnings`에 실려 온다 — 무시하지 말고 사전
  (`words.yaml`·`terms.yaml`)이나 타입을 정리한다.
- **테이블 옵션**(`ENGINE`·`DEFAULT CHARSET`·`COLLATE`)은 다수결로 하나를 골라
  `.erdd/config.yaml`의 `tableOptions`에 반영한다 — 그 방언 칸이 **비어 있을 때만** 쓴다. 채택값과
  반영 여부는 `--json`의 `tableOptions`·`tableOptionsApplied`에 나온다. 연결된 프로젝트에서는
  서버에 올라가지 않고 다음 `pull`이 덮어쓴다.
- **부호 없음**(`int unsigned`)은 논리 타입 `INT UNSIGNED`로 들어온다. 정수 3종
  (`SMALLINT`·`INT`·`BIGINT`) 밖에 붙으면 떨어뜨리고 `unsigned-dropped` 경고를 낸다.

## 물리명 짓는 법

물리명을 임의로 만들지 않는다. 이 프로젝트는 사전 기반 명명 규칙을 쓴다. **두 모드가 같다.**

1. `.erdd/model/terms.yaml`에서 논리명이 일치하는 용어를 찾는다 → 그 `physicalName`을 그대로 쓴다
2. 없으면 `.erdd/model/words.yaml`의 단어들을 조합해 만든다(예: 회원=MBR + 번호=NO → `MBR_NO`)
3. 조합에 필요한 단어가 사전에 없으면 `words.yaml`에 함께 추가한다

`erdd validate`가 미등록 단어와 용어 불일치를 경고로 잡아 준다. 경고가 남으면 사전을 먼저 정리한다.

## 도메인과 커스텀 항목

- 컬럼 타입은 가능하면 `domain`(도메인 이름)으로 지정한다. 방언별 타입·기본값·허용값이 함께 따라온다
- `type`은 도메인이 있어도 함께 적는다(모델이 둘 다 들고 있다). 실효 타입은 도메인이 우선한다
- 정수에는 부호 없음 접미를 쓸 수 있다 — `SMALLINT UNSIGNED`·`INT UNSIGNED`·`BIGINT UNSIGNED`
  셋뿐이다(대문자, 공백 하나). MySQL DDL 은 접미 그대로, 나머지 방언은 `CHECK (컬럼 >= 0)`로 나간다.
  `int(11)`·`tinyint unsigned` 같은 **방언 원문을 `type`에 쓰지 마라** — 가져오기가 논리 타입으로
  바꿔 주지만 직접 적으면 미지 타입이 된다
- `custom-fields.yaml`에 `required: true`인 항목이 있으면 대상 테이블·컬럼의 `custom`에 값을 반드시 채운다

## 변경 기록 — 마이그레이션을 쓸 때 (로컬 모드)

로컬 모드 프로젝트는 스키마 수정 내역을 `.erdd/model/changes/*.erddc` 에 남긴다. ERDD 는 SQL 을 만들지 않는다 —
**마이그레이션은 이 기록을 보고 이 프로젝트의 도구(Flyway·Liquibase·ORM 등)와 DB 문법으로 직접 쓴다.**

- 스키마(`.erdd/model/tables/*.yaml`·도메인·명명 규칙)를 고쳤으면 `erdd changes` 로 미기록 변경을 보고
  `erdd changes new <이름>` 으로 기록한다. 기록 하나가 마이그레이션 하나다.
- 새 객체(`id` 없이 쓴 항목)를 추가했으면 `erdd changes new` 전에 `erdd serve --no-open` 을 한 번 띄워
  `id` 를 채운다(또는 사람이 화면에서 저장한다) — 그러지 않으면 「id 가 없는 항목이 있습니다」로 거절된다.
- 마이그레이션을 쓸 때는 아직 옮기지 않은 기록 파일을 **위에서 아래로** 옮긴다 — 문장 순서가 이미
  SQL 로 안전한 순서다. 줄 끝 `@…` 꼬리표는 옮기지 않는다. `baseline: true` 인 기록은 이미 DB 에
  있는 것이므로 건너뛴다.
- `after: X` 는 이 기록이 끝난 뒤 최종 순서에서 바로 앞 컬럼이다. 컬럼 순서를 지원하지 않는 DB 면 무시한다.
- 삭제 문장에는 삭제 직전 정의가, 변경에는 `이전 -> 이후` 가 있다 — 되돌리기(down) 마이그레이션도 이것으로 쓴다.
- `rename column A -> B` 와 `rename column B -> A` 가 함께 있으면 맞바꾸기다 — 임시 이름을 거친다.
- **기록 파일을 고치지 않는다.** 잘못 만들었고 아직 공유(push)하지 않았다면 파일을 지우고 다시 만든다.
- `erdd changes --check` 는 미기록 변경이 있으면 종료 코드 `1` 이다(CI 용). 서버 연결 프로젝트에서는
  `erdd changes` 가 종료 코드 `1` 로 멈춘다.

## 배치 정리 — `erdd layout`

사용자가 「배치를 정리해 줘」라고 하면 **좌표를 직접 쓰지 않는다.** 테이블 크기를 모르고 기하 계산에 약해 좌표를 손으로
쓰면 겹친다. 대신 **묶음과 순서만 정한 힌트 파일**을 쓰고, 좌표는 `erdd layout` 이 계산하게 한다.

1. 테이블·관계·그룹을 읽는다 — `.erdd/model/tables/*.yaml` 의 `name`·`logicalName`·`group`·`relations`(이 테이블 → `to` 부모), `.erdd/model/groups.yaml`.
2. 업무상 한 덩어리인 테이블끼리 묶음을 만들고 놓을 순서를 정한다(예: 회원 → 주문 → 결제, 코드 테이블은 맨 끝).
3. 힌트 파일을 쓴다(저장소 밖이나 임시 경로여도 된다).
4. `erdd layout --hints <파일> --dry-run` 으로 옮겨질 수와 영역을 본다. 오류가 나면 나열된 것을 전부 고쳐 다시 돌린다.
5. 사용자에게 보여 주고 동의를 받은 뒤 적용한다. 서버 모드는 확인 프롬프트가 있으므로 비대화형이면 `--yes` 를 함께 준다.
6. 마음에 들지 않으면 `erdd layout --revert` 로 한 단계 되돌린다(그 사이 누가 옮긴 테이블은 건너뛴다).

```yaml
direction: TB # 묶음 안쪽 방향. 기본 TB
flow: LR # 묶음끼리 놓이는 방향. 기본 LR
clusters: # 순서 = 놓는 순서. 지켜진다
  - name: 회원 # 표시용. 선택
    tables: [MBR, MBR_ADDR] # 물리명(또는 id)
  - name: 주문
    tables: [ORD, ORD_ITEM, PAY]
  - name: 코드
    tables: [CD, CD_GRP]
    direction: LR # 이 묶음만 다르게. 선택
```

- **한 테이블 그룹은 한 묶음에 든다.** 그룹 멤버 일부만 적으면 나머지가 그 묶음으로 끌려오고(출력에 알린다), 여러 묶음에 나누어 적으면 오류다.
- 힌트에 없는 테이블은 마지막 묶음 하나로 모인다.
- 없는 테이블·두 묶음에 든 테이블·알 수 없는 키는 오류(종료 `1`)이고, 걸린 것이 전부 나열된다(`--json` 이면 `error.issues`).
- 쓰는 곳은 서버 모드면 서버 좌표(로컬 파일은 그대로), 로컬 모드면 `.erdd/model/layout.yaml` 의 `position` 뿐이다. `erdd serve` 에 저장하지 않은 편집이 있으면 거절한다 — 사용자에게 먼저 저장하라고 알린다.
- 묶음 없이 정리만 하려면 `--strategy tb|lr|groups|grid` 를 쓴다(에디터의 「자동 정렬」 메뉴와 같은 방식).

## 하지 말 것

**두 모드 공통**

- **기존 객체의 `id`를 고치거나 지우지 않는다.** identity다. **새 객체는 `id` 없이 쓴다** — 발급은 자동이고, **두 모드 모두 CLI가 uuidv7을 만들어 파일에 되쓴다**(서버 모드의 `push`도, `erdd serve`도). 서버가 발급하는 것이 아니다
- **파일을 복사해 새 테이블을 만들 때는 `id`를 반드시 지운다.** 컬럼·인덱스·관계의 `id`도 함께 지운다. 남겨 두면 `erdd validate`가 종료 `1`로 막는다 — `id …가 …에도 있습니다`. 막는 이유는 그대로 두면 새 테이블이 생기는 대신 원본이 복사본 내용으로 덮어써지기 때문이다
- **테이블 파일 이름을 직접 바꾸지 않는다.** 파일명은 물리명을 따라간다 — 이름을 바꾸려면 파일 안의 `name`을 고친다(서버 모드는 `pull`이 파일명을 맞춰 준다)
- **배치 좌표를 손으로 고치지 않는다** — `erdd serve` 화면에서 옮기거나, 정리가 필요하면 `erdd layout` 을 쓴다(위 「배치 정리」). 그리고 **스키마 파일(`.erdd/model/tables/*.yaml`)에서 좌표를 찾지 마라, 거기에 없다.** 좌표와 메모 본문은 `.erdd/model/layout.yaml`에 있다
- **`.erdd/model/layout.yaml`을 잔재로 보고 지우지 않는다.** `erdd serve`로 편집하면 **모드와 무관하게** 생기고 갱신되는 **커밋 대상** 파일이고, 안에 배치 좌표뿐 아니라 **메모 본문(`notes[].content`)** 이 들어 있다 — 사용자가 쓴 콘텐츠다
- **`.erdd/local/` 아래를 편집하지 않는다.**

**모드에 따라 갈리는 것**

|                            | 서버 모드                                                                                                                                                                                            | 로컬 모드                           |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `.erdd/model/layout.yaml`  | **서버와 오가지 않는 로컬 산출물이다** — `push`가 보내지도 `pull`이 덮어쓰지도 않는다. 서버 DB의 배치·메모는 따로 있고 둘은 서로 모른다. 서버 쪽 배치를 손보려면 웹 에디터나 `erdd layout` 으로 한다 | 배치 좌표·메모의 **유일한 자리**다  |
| 공용 리소스 출처(`origin`) | `.erdd/model/origins.yaml`에 있다 — **손으로 고치지 않는다.** 사전 항목을 지우면 다음 저장에서 그 줄이 정리된다. 이 파일에서 줄을 지우고 push하면 서버의 출처도 떨어진다(push가 경고 한 줄을 낸다)   | 해당 없다 — 공용 리소스 자체가 없다 |

## 공용 사전 — `erdd dict`

조직·전역 공용 사전(표준 단어·용어·도메인·커스텀 항목)을 받고 올린다. **로컬 모드에서는 배포 파일로 받는 것만
된다** — `erdd dict pull --file .erdd/lib/<이름>.erdd-lib.yaml`. 한 번 받으면 파일이 구독으로 남아 그 뒤의
`dict pull`과 `dict list`도 서버 없이 돈다. `dict pull --library`·`dict push`·`dict requests`는 종료 `1`로 멈춘다.

```bash
erdd dict list                                  # 보이는 라이브러리(* 구독 중, 「쓰기 가능」 여부)
erdd dict pull --library "<이름|id>" --dry-run  # 먼저 계획만 본다
erdd dict pull                                  # 구독 전부를 받는다 — 사전 파일과 origins.yaml이 바뀐다
erdd dict push --library "<이름|id>" --yes      # 공용으로 올린다 — 쓰기 권한이 없으면 승격 요청이 된다
erdd dict requests                              # 승격 요청의 상태·처리 메모
```

- **`dict push` 전에 `erdd push`로 로컬 변경을 서버에 올려 둔다.** 로컬 변경이 있거나 마지막 pull 뒤에
  서버가 바뀌었으면 종료 `1`로 멈춘다 — 안내대로 `erdd push`나 `erdd pull`을 먼저 한다.
- **라이브러리가 공유 자원이다.** `dict push`는 다른 프로젝트가 쓰는 표준을 바꾼다 — 사람이 시키지 않았으면
  돌리지 말고, 돌릴 때는 계획(stderr의 `+`·`~`·`=` 목록)을 사람에게 보인다.
- **`dict push`가 `라이브러리 원본이 마지막 dict pull 이후 변경된 항목 N건은 제외했습니다`라고 하면** 남이 그
  항목을 먼저 고친 것이다. 그대로 두면 올라가지 않는다(`--name`으로 지정해도 빠진다). `erdd dict pull`로 먼저
  받고, 로컬에서도 고친 항목이라 충돌이 나면 어느 값을 남길지 사람에게 묻는다.
- `dict pull`의 충돌은 기본이 보류다(파일을 바꾸지 않는다). 원본 값으로 맞추거나(`--conflicts theirs`)
  로컬 값을 지키는(`--conflicts ours`) 것은 사람이 정한다.
- **`dict pull --adopt`는 내용이 같은 이름 중복만 연결한다.** `이름 중복 N — 내용이 달라 연결하지 않음`이 나오면
  어느 값을 남길지 사람에게 묻는다 — 로컬 값을 남기며 연결은 `--adopt --conflicts ours`, 원본 값으로 바꾸기는
  그 로컬 항목을 지우고 다시 `dict pull`. `--conflicts ours`로 연결한 항목은 다음 `dict push`에서 원본 갱신으로
  잡혀 라이브러리 값을 덮으므로, 그것이 사람의 뜻일 때만 쓴다. 그 외의 연결은 위 `dict push --yes`에 끌려가지 않는다.
- `dict push` 계획의 용어 행에 `(도메인 연결 비움 — …)`이 붙으면 라이브러리 용어의 도메인이 비어 들어간다 —
  도메인도 함께 올릴지 사람에게 묻는다.
- **`dict push`의 종료 `0`은 「올라갔다」가 아니다.** 제외로 올릴 것이 없으면 `올릴 항목이 없습니다`로 `0`이다 —
  `--json`의 `selected: 0`·`behind`로 확인한다.
- `push`가 `같은 공용 사전 항목이 두 번 들어왔습니다 — …`로 멈추면 **`erdd pull`하지 말고** 문구대로 그 항목
  (또는 `origins.yaml`의 그 줄)만 지우고 다시 `push`한다. `pull`은 지울 항목을 다른 로컬 작업과 함께 덮는다.
- 새 단어를 만들기 전에 사전 파일에 같은 이름이 있는지 먼저 본다 — 공용 사전에서 받은 단어가 이미 있을 수 있다.

## 자동화

모든 명령이 `--json`을 지원한다(stdout은 항상 파싱 가능한 JSON, 진행 메시지는 stderr).
확인 프롬프트(삭제 반영 등)는 `--yes`로 건너뛴다.

종료 코드: `0` 성공 · `1` 실패(검증 실패·충돌·서버 오류·취소) · `2` 사용법 오류.
