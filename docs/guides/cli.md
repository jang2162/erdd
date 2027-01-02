# CLI — 토큰 인증·push 동시성·멱등성·로컬 모드

`packages/cli`(`@erdd/cli`, 바이너리 `erdd`)와 그것이 기대는 서버 계약이다.
사용자용 레퍼런스는 [../manual/ko/cli-guide.md](../manual/ko/cli-guide.md)·
[../manual/ko/local-guide.md](../manual/ko/local-guide.md), 게시는 [release.md](release.md).

---

## 액세스 토큰 인증

> **새 tRPC 프로시저의 기본은 `authedProcedure`(세션 전용)다.** 액세스 토큰으로 호출 가능하게 하려면
> **`apiProcedure` 로 명시적으로 열어야 하고**, 그 목록은 CLI 가 실제로 쓰는 것으로 한정한다.
> 기본이 거부이므로 프로시저를 추가해도 토큰에 저절로 열리지 않는다.

토큰은 `erdd_pat_` 접두의 평문을 사용자에게 한 번 보여 주고 **SHA-256 해시만 저장**한다.
권한은 조직·프로젝트 역할에서 그대로 파생된다(새 축이 아니다). **만료가 없고 폐기만 가능하다.**

**지금 토큰에 열린 프로시저는 `apiProcedure` 를 grep 하면 나온다** —
`grep -rn "apiProcedure" apps/server/src/routers | grep -v "test\|import"`. 각각을 부르는 CLI 명령은 이렇다.

| 프로시저 | 쓰는 명령 |
|---|---|
| `auth.me` · `org.list` · `project.list` · `project.get` | `init`(연결 확인·선택), `pull` |
| `model.get` · `model.push` | `pull`·`push`·`diff`, `dict push`(계획), `layout`(서버 대상) |
| `project.create` | `init --create` |
| `resource.library.listForProject` · `resource.items.list` | `dict list`·`dict pull`·`dict push` |
| `resource.promote` · `promotion.create` | `dict push`(쓰기 권한이면 앞, 아니면 뒤) |
| `promotion.listForProject` | `dict requests` |
| `resource.library.list` · `resource.library.export` · `resource.library.import` | `library list`·`library export`·`library import` |

- **토큰의 폭발 반경은 발급자의 역할과 같다.** 조직 Owner/Admin 의 토큰은 **프로젝트를 만들고, 조직
  라이브러리를 만들거나 그 안에 직접 쓴다**(`project.create`·`resource.promote`·
  `resource.library.import`(`--create --scope org`)), 서비스 관리자의 토큰은 **전역 라이브러리도 만들고
  그 안에 쓴다**(`resource.library.import`(`--create --scope global`)). 에이전트·CI 에 줄 토큰은
  편집자 계정으로 발급하라고 매뉴얼이 안내한다
  (`cli-guide.md` 「개인 액세스 토큰 발급」). 역할 밖의 쓰기는 서버가 그대로 거절한다 — 토큰 경로라고
  권한 판정을 따로 두지 않는다.
- **`resource.promote` 는 토큰 경로면 Revision `source` 를 `'cli'` 로 남긴다**(`model.push` 와 같다).
- **새 서버 기능을 CLI 에서 부를 때는 `dict-shared.ts` 의 `guardFeature` 로 감싼다.** 옛 서버는 그
  프로시저를 세션 전용 거절(401 「액세스 토큰으로 할 수 없습니다」)이나 프로시저 부재(404)로 막는데,
  사용자가 고칠 수 있는 것은 서버 업그레이드뿐이라 둘을 「서버가 이 기능을 지원하지 않습니다 — 서버를
  업데이트하세요」로 번역한다. 감싸지 않으면 사용자는 토큰이 틀린 줄 알고 재발급한다. 토큰 자체가
  틀린 401 은 문구가 달라 이 번역에 걸리지 않는다.

## push 의 낙관적 동시성

- **`runMutation` 의 `deriveOps` 가 `(model, seq)` 를 받는다.** `currentSeq` 조회를 `deriveOps` 호출
  **위로** 끌어올려, `model.push` 의 `expectedSeq` 비교가 프로젝트 행 `FOR UPDATE` 락 안에서 이뤄지는
  유일한 지점이 됐다 — **이 지점이 CLI push 의 유일한 경합 방어선이다.** 락 밖에서 seq 를 읽으면
  읽기와 커밋 사이에 남이 끼어들 여지가 생긴다.
- 기존 호출자 `model.mutate`·`snapshot.restore` 는 두 번째 인자를 무시해 무영향이고
  `mutateAndPublish` 도 시그니처를 그대로 통과시킨다.

## push 의 신규 id 고정 (멱등성)

커밋 후 응답이 유실돼도 다음 push 가 사본을 만들지 않게 하는 층이다.

- **`filesToModel` 은 `newId` 를 받으면 입력 트리의 `structuredClone` 위에서 파싱하고, 발급한 id 를
  그 복사본에 되써 `assignedTree` 로 낸다.** `newId` 가 없으면 복사도 `assignedTree` 도 없다 —
  `pull`·`validate` 는 큰 트리를 다루므로 복사 비용을 지면 안 된다.
- **되쓰는 자리는 발급 자리(`idOf`) 하나뿐이다.** 별도 `assignMissingIds` 순회를 두면 컬렉션 아홉 중
  한쪽만 고쳐질 때 조용히 빈 자리가 생기고, **그 자리가 정확히 「매번 새 id 를 받는」 자리라 원래
  버그가 부분적으로 되살아난다.** 새 파일 종류가 붙어도 `idOf` 를 지나기만 하면 저절로 따라온다.
- **완전성은 두 단언으로 잠겨 있다** — 「채운 트리를 다시 파싱하면 임시 id 가 0건」과
  **「두 모델의 id 집합이 같다」**. ⚠️ **후자가 없으면 파일에 쓰는 id 와 op 가 서버로 나르는 id 가
  갈려도 아무 테스트가 안 잡는다** — 실제로 그 상태였고, 되쓰기를 완전히 다른 id 로 바꿔도 core
  스위트가 전부 통과했다. 그런 구현이면 다음 push 가 파일의 id 를 서버에서 못 찾아 원래 버그 그대로
  사본을 만든다.
- **사전 파일에 id 를 고정하는 경로가 하나 더 있다 — `dict pull`.** `dict-shared.ts` 의
  `readLocalModel` 이 `filesToModel(tree, { newId: uuidv7 })` 로 **실제 uuid** 를 발급하고 그 모델을
  `modelToFiles` 로 다시 쓰므로, 사람이 id 없이 적은 단어가 이 명령을 지나면 id 를 갖는다. ⚠️ **`newId`
  없이 조립하면 임시 id(`new:…`)가 사전 파일에 그대로 새어 나간다** — 다음 `push` 는 그 문자열을 서버
  id 로 보낸다. `dict-pull.test.ts` 「id 없는 로컬 단어가 있어도 파일에 new: 임시 id 를 쓰지 않는다」가
  잠근다.
- **`push` 는 `confirmDeletes` 뒤·`model.push` 앞에서만 `reserveIds` 를 부른다.** 앞에 두면 삭제
  확인에서 **취소한 사용자의 파일이 바뀌고**, 뒤에 두면 응답 유실 시 id 가 안 남아 사이클 전체가
  무의미해진다. 그리고 **`reserveIds` 의 호출처가 하나인 것이 `erdd diff` 가 파일을 건드리지 않는다는
  보장**이다(계획 미리보기가 파일을 쓰지 않는 것은 계약이다) — 두 번째 호출처를 만들 때 이 보장이
  먼저 깨진다.
- **`reserveIds` 는 `writeTree` 를 쓰지 않는다.** 그 함수의 삭제·개명 패스가 돌면 `tableFileName` 이
  파일명을 물리명으로 정규화해 **사용자가 만든 파일과 갈리고**, 같은 테이블이 두 파일에 남아 다음
  push 가 `idOf` 의 id 중복 검사에 걸려 아예 막힌다. 기록은 **사용자가 만든 원래 경로에** 한다 —
  push 가 성공하면 `syncDown` 이 어차피 정규 파일명으로 재작성하고 옛 파일을 지운다.
- **`filesToModel` 은 공유 객체 참조(YAML anchor/alias)를 `WeakSet` 으로 감지해 `ok:false` 로 세운다.**
  alias 는 배열의 두 원소를 **같은 객체 하나**로 파싱하고 `structuredClone` 이 그 공유를 보존하므로,
  감지가 없으면 두 엔티티가 한 id 를 받아 **조용히 하나로 합쳐진 채 `ok:true` 가 나간다.**
  ⚠️ **이 검사는 `newId` 유무와 무관해야 한다** — 발급 id 로 판별하는 방식은 되쓰기가 있는 push
  갈래에서만 성립해서, 같은 파일을 `push` 는 거절하고 `validate` 는 통과시켰다. **push 의 파일 오류
  문구가 「`erdd validate` 로 확인하세요」라고 바로 그 명령을 가리키므로, 지시를 따른 사용자·
  에이전트가 「문제 없음」을 받고 막히는** 형태였다. 참조 동일성은 id 와 무관하게 직접 보이므로 두
  갈래가 같은 판정을 낸다.
  - **공유 참조를 끊는 재귀 복사는 채택하지 않았다** — `yaml.stringify` 가 공유를 다시 anchor/alias 로
    내보내므로, 참조를 끊으면 `reserveIds` 가 사용자의 alias 파일을 전개형으로 덮어써
    **조용한 데이터 손실이 조용한 파일 파괴로 바뀐다.**

---

## 공용 사전 — `.erdd/model/origins.yaml` 과 `erdd dict`

사전 4종(도메인·단어·용어·커스텀 항목)을 조직·전역 라이브러리와 주고받는 CLI 층이다. 라이브러리 쪽
규칙(`origin.base` 투영, 승격 엔진, 요청 큐)은 [shared-resources.md](shared-resources.md) 가 갖는다.

### `origin` 은 파일이 진실인 일반 병합 필드다

- **사전 4종의 `origin` 은 `.erdd/model/origins.yaml` 에 실린다.** `file-merge.ts` 의 `FILE_FIELDS` 에 `출처`
  라벨로 들어 있고 `FILE_INVISIBLE_FIELDS` 에는 없다 — `push` 는 파일의 출처를 op 로 올리고 `pull` 은
  서버의 출처를 파일로 쓴다. 비교는 객체 전체를 한 값으로 본다.
- **출처를 모르는 옛 기준선(`origins.yaml` 이 없던 base)에서도 서버의 출처를 지우지 않는다.** base·로컬
  둘 다 출처가 없고 서버에만 있으면 3-way 가 「서버만 바뀜」으로 판정해 서버 값을 채택한다 — 첫 `pull`
  에서 `origins.yaml` 이 생기고, 첫 `pull` 전의 `push` 도 출처를 지우는 op 를 내지 않는다.
  `push.test.ts` 「업그레이드 직후(base·로컬에 origins.yaml 이 없음) push 는 서버의 origin 을 지우지
  않는다」가 잠근다.
- **삭제 판정은 출처를 빼고 본다**(`file-merge.ts` 의 `deleteJudgeFields`). 넣으면 옛 기준선에서 로컬이
  지운 항목이 「서버가 출처만 가졌다」는 이유로 삭제 충돌이 된다 — 사용자가 한 일은 삭제뿐인데 push 가
  막힌다. 대칭으로, 로컬이 출처만 바꾼 항목을 서버가 지우면 충돌 없이 지워진다.
- **파일이 진실이므로 `origins.yaml` 에서 줄이 사라지면 `push` 는 서버의 출처도 뗀다.** 사용자가 그런
  줄 모르는 경로(출처를 모르는 옛 스냅샷 복원, 옛 드래프트 유지)가 있어서, 떼는 update 가 있으면 확인
  프롬프트 **앞에** `공용 사전 출처를 제거하는 변경 N건이 포함됩니다 — 의도하지 않았다면 erdd pull 로
  되돌리세요` 를 stderr 로 내고 성공 봉투에 `detachedOrigins` 를 싣는다(0 이어도 싣는다).
- **같은 원본을 가리키는 서로 다른 id 는 필드 병합이 보지 못한다** — 병합이 id 단위라서다. 그래서
  `mergeModels` 가 따로 보고 `duplicate-origin` 충돌로 push·diff 를 막는다. 판정 규칙(로컬이 만든 중복만)과
  이유는 [shared-resources.md](shared-resources.md) 「같은 원본이 두 번 — 출처 중복 충돌」이 갖는다. 사람용
  문구가 갈래마다 **무엇을 지울지** 말하고 `erdd pull` 을 권하지 않는 것은 `conflict-report.ts` 의
  `DUPLICATE_ORIGIN_LABEL` 주석이 이유를 갖는다 — `pull` 은 지울 항목을 다른 로컬 작업과 함께 덮는다.

### `origins.yaml` 의 판독 규칙

`file-format.ts` 의 `filesToModel` 이 판정한다.

| 상황 | 처리 | 이유 |
|---|---|---|
| 형식 불일치(필수 키 누락·`kind` 가 4종 밖·`version` 이 정수가 아님·`base` 가 객체가 아님), 비객체 줄 | **파일 오류** — `serve` 편집 잠금, `push`·`dict` 거절, `validate` 가 가리킨다 | 오류 좌표 `origins[i]` 는 거르기 **전** 번호다 — 사람이 파일에서 그 줄을 찾는다 |
| 같은 `(kind, id)` 가 두 번 | 파일 오류 | 어느 줄이 맞는지 고를 수 없다. 키에 종류를 넣는 것은 단어와 용어가 같은 id 를 쓸 수 있어서다 |
| 가리키는 엔티티가 다른 종류로 있음 | 파일 오류(`kind가 …로 적혀 있지만 실제로는 …입니다`) | 조용히 무시하면 출처가 엉뚱한 엔티티에 붙을 자리를 남긴다 |
| 가리키는 엔티티가 없음(댕글링) | **조용히 무시**하고 다음 쓰기(`modelToFiles`)에서 정리된다 | 출처는 부속 정보다 — 사람이 `words.yaml` 에서 항목을 지운 것만으로 편집을 잠그면 과잉이다 |
| 파일 없음 | 출처 0건 | 출처가 0건이면 **파일을 쓰지 않는다**(없음 = 0건) |

`TOP_LEVEL_FILES` 에서 이 파일이 마지막 원소여야 하는 이유는 [data-layer.md](data-layer.md)
「이미 등록된 엔티티에 필드를 추가할 때」.

### `dict pull` — 로컬 파일 모델에 재동기화를 돌린다

- **서버 프로젝트 모델은 건드리지 않는다.** 라이브러리 항목을 받아 **로컬 파일 모델**에 core
  `planResync` → `applyResyncPlan` 을 돌리고 파일에 쓴다. 보관함(서버 프로젝트)은 다음 `erdd push` 때
  따라온다.
- **`--file <경로>` 는 서버를 부르지 않는다.** 서버가 내보낸 라이브러리 파일을 그대로 항목 원천으로
  써서, 서버에 연결되지 않은(로컬 전용) 프로젝트에서도 받을 수 있다(→
  [shared-resources.md](shared-resources.md) 「파일 내보내기·가져오기」).
- **쓰는 파일은 `dict-shared.ts` 의 `DICTIONARY_FILES` 뿐이다** — 그룹·테이블 파일은 쓰지 않는다.
  `modelToFiles` 가 다시 만든 테이블 파일을 쓰면 사람이 다듬은 YAML 이 이유 없이 정규화된다.
  `dict-pull.test.ts` 「사전과 무관한 테이블 파일은 바이트 그대로다」가 잠근다.
- **라이브러리 항목은 id 순으로 정렬해 넘긴다**(`fetchItems` 의 기본 `order: 'id'`). 같은 입력이면 같은
  계획이 나와야 `--dry-run` 과 실제 실행이 갈리지 않는다. 정렬은 **코드 단위 비교**다 — `localeCompare`
  는 환경 로케일에 따라 대소문자 혼용 id 의 순서가 갈린다.
- **`--adopt` 의 배정과 내용 판정은 core `planAdoption` 한 곳에서 한다**(`sameContentOnly` 는
  `--conflicts ours` 가 아닐 때 켠다). 배정되지 않은 adopt 는 `defer` 로 내린 뒤 `applyResyncPlan` 에
  넘기고, 적용이 부르는 `adoptAssignments` 는 같은 루프의 판정 없는 판이라 남은 adopt 에 같은 대상을
  준다 — 보고가 실제와 갈라지지 않는다. `--adopt` 가 없어도 분류(「건너뜀 — --adopt 로 연결」 / 「내용이
  달라 연결하지 않음」 / 「연결할 수 없음」)에 쓰려고 부른다. 그래서 「건너뜀」은 **`--adopt` 를 주면 실제로
  연결되는 항목만** 센다. 항목별로 `adoptTargetOf` 를 보면 동명 원본 둘이 한 로컬 항목을 노릴 때
  「건너뜀 2」라 안내하고 `--adopt` 로는 1만 연결되는 거짓 안내가 된다. 내용이 같을 때만 연결하는
  규칙과 판정의 세부는 [shared-resources.md](shared-resources.md) 「`adopt` 는 내용이 같을 때만 연결한다」.
- **`--dry-run` 은 파일도 config 도 쓰지 않는다** — `erdd diff` 와 같은 미리보기 계약이다.
- **파일 쓰기는 `writeTreeChanges` 로 한다** — `origins.yaml` 이 마지막인 것은 그 함수가 보장한다(아래
  「`origins.yaml` 은 마지막에 쓴다」).
- **`dict pull`·`dict push` 도 저장하지 않은 편집(`hasDraft`)을 알린다**(`UNSAVED_NOTICE`, stderr). 두 명령의
  판정은 파일(= 보관함에 올라갈 값) 기준이라 `serve` 화면에 떠 있는 값과 다를 수 있다. 알림일 뿐이라
  판정·종료 코드·`--json` 봉투는 그대로다 — `push`·`status` 와 같은 규약이다.

### `dict push` — 서버의 승격 엔진을 부를 뿐이다

승격 판정과 쓰기는 서버의 기존 엔진이 **서버 프로젝트 모델** 기준으로 한다. CLI 는 core `planPromote`
로 같은 계획을 보이고 보낼 항목을 고른다([shared-resources.md](shared-resources.md) 「요청·승인 큐」).

- **전제가 둘이다 — 로컬 변경이 없고(`requireClean`), 서버 seq 가 마지막 `pull` 의 seq 와 같다.**
  승격 대상은 서버 엔티티라, 로컬에서 고친 값이 서버에 없으면 **보던 값이 아니라 보관함의 옛 값이**
  라이브러리에 올라간다. 서버가 앞서 나간 경우는 로컬이 깨끗해도 남의 새 값이 올라간다 — 로컬이
  깨끗하므로 `pull` 은 무해하니 받고 다시 보게 한다. **자동으로 `push` 하지 않는 이유**는 push 의 삭제
  확인·충돌 중단이 끌려와 두 명령의 실패 모드가 섞이기 때문이다.
- **계획은 서버가 준 순서 그대로 계산한다**(`fetchItems(…, { order: 'server' })`). 서버의
  `resource.promote`·`promotion.create` 는 `loadLibraryItems`(createdAt, 동률은 id) 순서로 `planPromote` 를
  **다시 계산**하고 동명 항목이 둘이면 먼저 나온 쪽이 `name-match` 대상이다. CLI 가 id 순으로 계산하면
  `expectedTargetItemId` 가 서버와 어긋나 그 항목이 `plan-changed` 로 조용히 건너뛰어진다.
- **승격이 커밋된 뒤의 실패는 「승격은 됐다」로 구분한다.** 성공하면 암묵적 pull(`syncDown`)로
  `origins.yaml` 을 받는데, 그 전에 로컬이 여전히 깨끗한지 **한 번 더** 본다 — 확인 프롬프트는 무기한
  기다리므로 그 사이 사람이 고친 파일을 `syncDown` 이 조용히 덮을 수 있다. 재확인이나 `syncDown` 이
  실패하면 재시도하지 않고 `{ mode: 'promote', ok: false, committed: true, syncError }` 로 끝낸다
  (`push.ts` 의 「반영됨 + 파일 갱신 실패」와 같은 규약 — 승격 실패로 보이면 사람도 에이전트도 다시
  올리려 든다).
- **라이브러리 원본이 앞선 항목(`sourceBehind`)은 `--name` 으로 지정해도 선택에서 뺀다** — 계획 뒤에
  note 로, `--json` 은 모든 봉투의 `behind` 로 알린다. 규칙과 이유는 [shared-resources.md](shared-resources.md)
  「승격 — 가져오기의 반대 방향」이 갖는다.
- **서버가 전부 건너뛰면 종료 코드 `1` 이다.** 웹의 「선택이 전부 no-op 이면 무반응」을 되풀이하지 않는다.
  **CLI 쪽 선택(원본 앞섬 제외·동명 제외·`--name` 불일치)으로 0건이면 서버를 부르지 않고 `0`** 이다
  (`올릴 항목이 없습니다`). 그러니 종료 코드 `0` 은 「올라갔다」가 아니다 — 스크립트·에이전트는 `--json` 의
  `selected: 0`·`behind` 로 가른다. 매뉴얼이 이 경계를 사용자에게 안내한다.
- **도메인 연결이 비는 용어는 행마다 알리고 `--json` 의 `danglingDomain` 에 싣는다.** 판정은 core
  `resource-promote.ts` 의 `danglingDomain` 하나이고 웹 승격 화면의 「도메인 연결 비움」 배지와 같은
  함수다 — 한쪽만 알리면 다른 쪽에서 조용히 빈다. 판정 집합은 **최종 선택**(`--kind`·`--name`·원본 앞섬
  제외·동명 제외 뒤)이다 — 도메인이 계획에 있어도 이 필터로 빠지면 연결이 빈다.

### `origins.yaml` 은 마지막에 쓴다

**`writeTreeChanges`(`tree.ts`)가 `ORIGINS_FILE` 을 쓰기든 삭제든 맨 마지막에 한다.** 그 함수를 쓰는
`dict pull` 과 `serve` 저장(`local/store.ts`)이 이 순서를 따로 챙기지 않아도 된다. `syncDown`·`import`
가 쓰는 `writeTree` 는 트리의 삽입 순서로 쓰고, `modelToFiles` 가 `origins.yaml` 을 마지막에 넣는다.

- **왜** — 파일 여럿의 쓰기는 원자적이지 않다. 출처를 먼저 쓰고 사전 내용 전에 끊기면 「출처는 새 버전,
  내용은 옛 값」이 되어 다음 `dict pull` 이 버전이 같다고 **조용히** 넘기고, 그 항목은 영원히 「프로젝트가
  고친 항목」으로 남는다. 출처가 마지막이면 끊겨도 옛 출처 대비 내용이 달라 다음 실행이 충돌로
  **시끄럽게** 알린다. 「pull 의 네 단계 쓰기」(아래 한계)와 같은 방향이다.
- **삭제도 마지막인 이유** — `serve` 의 스냅샷 복원처럼 출처가 0건이 되는 저장은 `origins.yaml` 삭제와
  사전 내용 쓰기를 함께 한다. 삭제를 먼저 하는 일반 규칙(대소문자 무시 파일시스템의 개명)은 테이블
  파일의 사정이라 이 파일에는 해당하지 않는다.
- ⚠️ **`writeTree` 의 삭제 패스는 쓰기보다 먼저 돈다** — `syncDown` 에서 서버 출처가 0건이 되면
  `origins.yaml` 삭제가 내용 쓰기보다 앞선다. 그 경로는 기준선을 트리 뒤에 쓰므로 중단이 `status` 로
  드러난다(「pull 의 네 단계 쓰기」).
- `tree.test.ts` 「origins.yaml 은 쓰기든 삭제든 사전 내용 파일 뒤에 한다」, `dict-pull.test.ts` 「사전 내용
  파일을 먼저 쓰고 origins.yaml 을 마지막에 쓴다」, `local/store.test.ts` 「사전 내용과 출처가 함께 바뀌는
  저장은 origins.yaml 을 마지막에 쓴다」가 잠근다.

### config 를 다시 쓰는 자리는 `dictionaries` 를 보존한다

**`ErddConfig.dictionaries` 는 필수 필드다 — 그것이 가드다.** `pull`(`syncDown`)은 서버 값으로 config 를
통째로 새로 만드는데, 거기서 구독을 빠뜨리면 **pull 할 때마다 구독이 사라지고** 사용자는 인자 없는
`dict pull` 이 왜 아무것도 받지 않는지 모른다. 옵셔널로 두면 새 쓰기 자리가 빠뜨려도 타입 오류가 없다.

- 지금 config 를 다시 쓰는 자리는 `syncDown`, `init`(연결·`--create`), `dict pull`, `import`(테이블 옵션
  반영), `serve` 의 `project.update` 다. **새 자리를 만들면 구독을 이어 싣는다.**
- `init --project` 재연결은 **같은 서버의 같은 프로젝트일 때만** 서버 구독을 잇는다(`keptSubscriptions`).
  다른 프로젝트의 서버 구독은 옛 프로젝트의 선택이라 비운다. 그래서 `serverUrl` 을 정규화해(`trim` + 끝
  슬래시 제거) 저장한다 — 저장값이 갈리면 같은 서버를 다른 서버로 읽어 구독을 지운다.
  **파일 구독(`file` 이 있는 줄)은 다른 서버·프로젝트로 연결해도 남긴다** — 저장소 안 파일을 가리킬
  뿐이라 서버 연결과 무관하고, 「다른 프로젝트의 선택이라 비운다」는 논리가 적용되지 않는다.
- **`serve` 의 `project.update` 는 쓰기 직전에 디스크 config 의 `dictionaries` 를 다시 읽어 싣는다.**
  화면은 구독을 보내지 않고, 구독은 `dict pull --library` 가 디스크에 더한다. 메모리의 `ctx.config` 를
  그대로 싣으면 파일 감시가 그것을 맞추기 전(디바운스 폭)에 저장한 설정이 방금 더한 구독을 옛 값으로
  덮는다. 디스크 config 가 손으로 깨져 있으면 이 저장은 `readConfig` 오류로 실패한다 — 깨진 파일을 조용히
  덮어 사람의 편집을 날리는 것보다 낫다. `router.test.ts` 「project.update 는 ctx.config 의 구독이 낡았어도
  디스크의 구독을 보존한다」가 잠근다.
- `serve` 의 파일 감시는 구독만 바뀐 config 를 reload 사유로 보지 않되, 메모리의 config 는 매번 갱신한다
  — `project.get` 이 낡은 구독을 내지 않게 한다.

### `init --create` — config 가 커밋 지점이다

- **config 를 마지막에 쓴다.** 먼저 쓰면 그 뒤에서 끊겼을 때 **기준선 없이 연결된 config** 가 남고,
  사용자의 자연스러운 다음 수(`erdd pull`)가 `.erdd/model/` 을 서버의 빈 상태로 덮는다. 이 순서면 중간 실패는
  「로컬 전용(또는 없는) config + 쓸모없는 base」로 남고 재실행이 전부 다시 쓴다.
- **기준선은 빈 모델·seq 0 이다.** `pull` 없이 `push` 가 요구하는 base 를 세우므로, 이관이면 `erdd diff`
  가 로컬 스키마 전부를 「추가」로 보인다. **`.erdd/model/` 이 비어 있으면 빈 트리를 함께 쓴다** — 안 쓰면
  base 만 파일을 갖고 `.erdd/model/` 은 비어 `push`·`diff` 가 「.erdd/model/ 아래에 파일이 없습니다」 가드에 막힌다.
  파일이 하나라도 있으면(이관) 한 바이트도 건드리지 않는다.
- **로컬 트리와 config 규칙을 서버 호출 전에 읽고 검사한다.** YAML 오류나 서버 strict 스키마에 안 맞는
  명명 규칙으로 서버 호출 뒤에 멈추면 반쯤 만들어진 서버 프로젝트가 남는다.
- **이관 중 생성 권한이 없으면 `--project` 연결을 권하지 않는다.** 그 연결에는 기준선이 없어 다음 `pull`
  이 `.erdd/model/` 을 덮는다 — 커밋해 두고 되얹는 수동 절차(로컬 모드 매뉴얼)를 가리킨다.

---

## 프로젝트 파일은 `.erdd/` 하나에 있다

경로는 상수 셋에서만 나온다 — core `file-format.ts` 의 `TREE_ROOT`(`.erdd/model`), CLI `config.ts` 의
`CONFIG_FILE`(`.erdd/config.yaml`)·`STATE_DIR`(`.erdd/local`). `layout.yaml`·`changes/`·`snapshots/` 는
`TREE_ROOT` 에서 조립한다 — 문자열 경로를 따로 두면 다음 이동 때 그 자리만 옛 경로에 남는다.

| 자리 | 커밋 | 무엇 |
|---|---|---|
| `.erdd/config.yaml` | 한다 | 방언·명명 규칙·테이블 옵션·연결·구독 |
| `.erdd/model/` | 한다 | 모델 파일 트리 — `tables/`·사전 파일·`origins.yaml`·`layout.yaml`·`changes/`·`snapshots/` |
| `.erdd/lib/` | 한다 | 사전 배포 파일(`*.erdd-lib.yaml`)의 권장 자리. CLI 가 만들지 않는다 |
| `.erdd/local/` | 하지 않는다 | `base.json`·`sync.json`·`credentials.json`·`draft.json`·`layout-undo.json` |

- **`.gitignore` 에는 `.erdd/local/` 만 넣는다**(`ensureGitignore`). ⚠️ `.erdd` 전체를 가리는 줄
  (`wholeErddIgnoreLine` 의 집합 — `.erdd/`·`.erdd/*`·`**/.erdd` 등)이 있으면 `config.yaml`·`model/` 이 커밋에서
  **조용히** 빠진다. 그 줄을 보면 **`readConfig` 와 `ensureGitignore` 가 프로세스·디렉터리당 한 번** stderr 로
  경고만 하고 줄은 고치지 않는다(사용자가 쓴 줄이다).
  - **경고를 `init` 에만 두지 마라.** 손으로 옮긴 프로젝트는 `init` 을 다시 돌리지 않는다 — `readConfig` 에서
    빠지면 그 사용자는 경고를 볼 길이 없다. `commands.test.ts` 「status 는 경고 한 줄을 stderr 로 내고 --json
    출력은 그대로다」 가 잠근다.
  - **줄은 끝 공백만 벗겨 비교한다.** git 은 앞 공백을 패턴의 일부로 보므로 `  .erdd/` 는 아무것도 가리지
    않는다 — `trim` 으로 바꾸면 그 줄에 헛경고를 낸다.
  - **`.gitignore` 를 못 읽어도 `readConfig` 는 멈추지 않는다.** 경고는 편의 기능이다. `init.test.ts`
    「.gitignore 쓰기 실패 — 이관」 이 그 자리를 디렉터리로 막아 확인한다.
- **`erdd serve` 의 감시는 `.erdd/model/`(재귀)과 `.erdd/config.yaml` 만 본다**(`watchProject`).
  `.erdd/` 를 재귀로 보면 서버 자신이 쓰는 `local/draft.json` 이 저장마다 감시를 깨운다. `model/` 이 아직
  없을 때의 `.erdd/` 비재귀 감시도 `local` 항목 이벤트를 거른다. `watch.test.ts` 「.erdd/local/draft.json
  쓰기는 알리지 않는다」 와 「.erdd/model/ 이 아직 없을 때도 .erdd/local/ 쓰기는 알리지 않고 config 쓰기는
  알린다」 가 잠근다.
- **`dict pull --file` 의 경로는 프로젝트 안, `.erdd/model/` 밖, `.erdd/local/` 밖이어야 한다**
  (`subscriptionPath`). config 가 커밋되므로 다른 체크아웃에도 같은 파일이 있어야 하는데, `local/` 은
  gitignore 라 없다. 판정은 대소문자를 가리지 않는다 — 대소문자 무시 파일시스템에서는 `.erdd/LOCAL/` 이 곧
  `.erdd/local/` 이다(돌려주는 경로는 적은 그대로다). 손으로 고친 `dictionaries[].file` 도 `readConfig` 가 같은
  함수로 다시 검사한다.
- **`writeConfig` 는 `.erdd/` 를 먼저 만든다.** 빈 디렉터리의 `init --local` 이 ENOENT 로 죽지 않게 하는
  자리다.

---

## 로컬 라우터는 서버 라우터의 계약을 따른다

`packages/cli/src/local/router.ts` 다.

- **웹은 `AppRouter` 타입으로 클라이언트를 만든다.** 그래서 로컬 라우터의 입출력이 어긋나도
  **컴파일에 안 잡히고 런타임에 깨진다.** `router.test.ts` 의 `inferRouterInputs/Outputs<AppRouter>`
  대조와 **프로시저 이름 집합 대조**를 지우지 마라 — 이 안의 유일한 실질 리스크를 닫는 자리다.
  - **손으로 적은 목록만으로는 샜다** — 실제로 `project.update` 의 입력과 `snapshot.delete` 의
    양축을 빠뜨렸다. 그래서 로컬이 구현한 프로시저를 **전부 훑는** 세 타입
    (`InputGaps`·`OutputGaps`·`LocalOnly`)을 함께 둔다. 어긋난 것이 있으면 타입이 그 **이름**이 되어
    오류 메시지가 어느 프로시저인지 말해 준다(`toEqualTypeOf<never>()` 로 적으면 이름을 잃는다).
- **서버에 프로시저를 더할 때 로컬에도 더할 필요는 없다** — 로컬 UI 에서 그 화면이 숨겨져 있으면
  된다(로컬은 의도적으로 축소된 라우터다). **반대로 로컬 모드에 보이는 화면이 부르는 프로시저는
  반드시 로컬 라우터에도 있어야 한다.**
  - ⚠️ **숨기는 것은 「다이얼로그를 닫아 두는 것」이 아니라 「렌더하지 않는 것」이다.**
    `ResourcePanel` 은 `enabled` 가드 없이 마운트 즉시 라이브러리 목록을 부르고,
    `PendingPromotionsBadge`(`AppShell`)는 대기 건수를 주기적으로 폴링한다 — 조건부 렌더가 아니면
    로컬에 없는 이름을 불러 화면에 오류가 뜬다.
  - ⚠️ **`AppShell` 의 `isLocal` 은 필수 prop 이다.** `useIsLocal()` 은 `MeContext`(= `RequireAuth`
    안)를 요구하는데 `AppShell` 은 단독으로도 렌더되므로, 계산은 `routes.tsx` 의 `Protected` 가 하고
    prop 으로 내린다. **옵셔널로 두면 호출부가 빠뜨려도 타입 오류 없이 서버 동작(배지 폴링)으로
    조용히 열린다.**
- **로컬 서버의 주소는 `/trpc` 와 `/local` 뿐이다.** 로그인하는 서버의 `/api/*` 에는 `index.html` 이 아니라 404 를 준다.
  - **그 주소를 부르는 화면(`apps/web/src/auth/` 를 쓰는 것)의 라우트에는 `serverOnly` 를 준다**(`routes.tsx`). 로컬 모드에서는 에디터로
    돌려보낸다. 주지 않으면 주소를 직접 친 사용자가 이유 없는 오류를 본다.
  - `local-mode-requests.test.tsx` 가 라우트 표에서 로그인이 필요한 화면을 모두 뽑아 로컬 모드로 그리고, 부른 주소를 본다. 화면을 더하면
    시험도 저절로 는다.
- ⚠️ **서버 쪽 반환 타입이 좁아지면 계약이 깨진다.** `auth.me` 의 `mode` 를 core 의 `RunMode` 로
  **명시**하지 않으면 tRPC 추론이 리터럴 `'server'` 로 좁혀 로컬의 `'local'` 과 서로를 만족하지
  못한다. **서버가 로컬과 공유하는 값은 core 의 타입으로 적어라.**

---

## 배치 정리 — `erdd layout`

`packages/cli/src/commands/layout.ts` 다. 좌표 계산은 core 의 `computeLayout` 이고 CLI 는 dagre 를
`LayeredFn` 으로 감싸 넣는다(`layout-dagre.ts`, 웹 `auto-layout.ts` 와 같은 호출).

- **바꾸는 것은 테이블 `position` 하나다.** 스키마·`groupId`·이름·메모·`groupPosition` 은 건드리지 않는다.
  서버 대상은 `diffModels(서버, 서버 + 새 좌표)` 로 op 을 만들므로 좌표만 바꾼 모델의
  diff 라는 사실이 이 범위를 지킨다 — 다른 필드를 함께 얹으면 그대로 op 이 된다.
- **서버 대상 쓰기는 `model.push` 한 번이다**(`expectedSeq` 필수, summary `자동 정렬 (CLI)`). 그래서
  `mutateAndPublish` 를 지나 열린 웹 화면에 실시간으로 반영된다. 로컬 파일과 `base.json` 은 건드리지 않는다.
  - `CONFLICT` 면 **한 번만** 다시 받아 다시 계산한다(push 와 같은 횟수). 이 횟수 가드를 지우면 서버가
    계속 앞서는 동안 마이크로태스크 루프가 되어 테스트가 실패 대신 끝나지 않는다.
  - op 이 `MAX_OPS_PER_MUTATION` 을 넘으면 보내지 않는다 — 쪼개 보내면 중간 상태가 실시간으로 퍼진다.
  - 확인 갈래는 `push` 의 `confirmDeletes` 와 같다(`--yes` 면 건너뜀, `ctx.confirm` 이 없으면
    `확인이 필요한 변경입니다 — …`, 거절은 `CANCELLED`). 재시도 때는 다시 묻지 않는다.
- **`file` 대상은 미저장 편집(`draft.json`)이 있으면 거절한다.** serve 의 미저장 편집을 덮지 않기 위해서다.
  모델은 `applyLayout(filesToModel(readTree), readLayout)` 이고, 쓰는 모양은 serve 의 저장과 같은
  `stringifyYaml(layoutFromModel(…))` 다.
- **좌표는 정수로 반올림한다.** `--revert` 가 「지금 좌표 = 넣은 좌표」 를 정확히 비교하므로 YAML·jsonb 를
  오가며 흔들릴 소수를 남기지 않는다.
- **되돌리기는 한 단계다.** 적용이 성공한 뒤에만 `.erdd/local/layout-undo.json` 을 덮어쓰고, `--revert` 는
  `revertPlan` 이 **지금 좌표가 `after` 와 같은 테이블만** 돌려 보낸다 — 그 사이 누가 옮긴 테이블과 지워진
  테이블은 건너뛰고 센다. 서버 기록의 `projectId` 가 지금 연결과 다르면 VALIDATION 이다.
- **크기는 추정(`estimateTableSizes`, 물리+논리)이다.** 겹치지 않는다는 보장은 엔진에 넣은 크기 기준이므로
  추정이 실측보다 작으면 웹에서 겹친다.
  - 높이는 `table-node.tsx` 의 구성(행 28px, 컬럼 행 + 복합 앵커의 합성 행, 혼합 보기의 두 줄 헤더,
    그룹 색 띠 4px, PK 묶음 아래 선 1px)을 그대로 셈한다. `layout-engine.test.ts` 가 렌더와 맞춘 값(혼합 보기
    41컬럼 1203, 합성 행 3개 419, 부모 쪽 168)을 잠근다. 노드에 행이나 줄을 더하는 변경은 이 추정도 함께
    고쳐야 한다 — 안 고치면 테스트는 그대로 통과하고 CLI 배치만 겹친다.
  - 폭은 글자 수 추정(라틴 0.62 × 글꼴 크기, 전각 1.0 ×)이고 헤더 경고 알약·`NN` 칩 자리 몫이 테스트로
    잠겨 있다.
    실측 대조는 한 브라우저·한 글꼴에서만 했다 — 사용자 브라우저의 글꼴 대체는 보지 않는다.
  - 보지 않는 것: 다른 사용자가 선택했을 때 노드 위에 붙는 표식 줄(일시적이다).
- 힌트 해석은 core 의 `resolveLayoutHints` 다. 오류를 **전부 모아** 돌려주고(형식 오류가 있어도 테이블 검사를
  이어 간다), 한 테이블 그룹이 한 묶음에 들도록 끌어오기·갈림 거절을 한다.

---

## 알려진 한계

### 파일·설정

- **`.erdd/config.yaml` 의 방언·명명 규칙·테이블 옵션은 pull 시점 사본이다.** 서버에서 바꾸면 다음 pull 전까지
  로컬 `validate` 결과가 서버와 다를 수 있다.
- **서버와 오가는 파일에 `notes`·배치 좌표를 담지 않는다.** `push` 는 「파일에 없는 것은 서버에서
  건드리지 않는다」를 계약으로 지킨다(`applyMerge` 가 서버 값을 그대로 통과시킨다) — 그래서
  **파일에서 서버의 메모를 관리할 수 없다.** 공용 사전 출처는 이 한계에 들지 않는다(`origins.yaml`,
  위 「공용 사전」).
- **CLI 파일에는 최종 이름이 아니라 부분만 싣는다.** 파일 형식은 그대로 유지하기로 했고, 같은 마찰은
  **출력 쪽에서** 없앴다 — `erdd validate` 의 경고가 좌표(`.erdd/model/tables/MBR.yaml  MBR.MBR_NO`)를 함께
  내므로 최종 이름을 말하는 경고에서도 한 줄에 부분 이름과 최종 이름이 같이 보인다.
  - ⚠️ **최종 이름을 문구에 쓰는 경고는 셋뿐이다** — `too-long` · `reserved` ·
    `duplicate-physical-table`. 나머지는 이미 부분 이름으로 말한다. **범위를 넓혀 잡지 마라.**
  - ⚠️ **관계 경고에는 `tableId` 가 없다** — `relationships[entityId].childTableId` 로 푼다.
    관계는 **자식 테이블 파일**에 실리므로 부모로 풀면 틀린 파일을 가리킨다.
- **인덱스 컬럼 방향을 `"MBR_NM DESC"` 한 문자열로 적는다.** 물리명이 정확히 `' ASC'`/`' DESC'` 로
  끝나면 되읽기가 모호하다. 사용자 판단으로 현행을 유지했고, DDL 파서도 리포 전역으로 같은 가정을 쓴다.
- **`.erdd/model/tables/` 아래에 `.yaml` 로 끝나는 디렉터리가 있으면** `writeTree` 가 `EISDIR` 로 실패하고
  최상위 파일 정리까지 건너뛴다.
- **루트에 `erdd.config.yaml`·`erdd/` 를 두는 배치는 읽지도 옮기지도 않는다.** 그 배치에서 명령을 돌리면
  `NO_CONFIG` 로 멈춘다. 옛 배치를 알아채는 자리는 위 「프로젝트 파일은 `.erdd/` 하나에 있다」 의 `.gitignore`
  경고 하나뿐이다. ⚠️ 경고는 cwd 의 `.gitignore` 한 파일의 줄만 본다 — 상위 디렉터리의 `.gitignore`,
  `.git/info/exclude`, 전역 excludes 에 있는 줄은 경고 없이 `.erdd/` 를 가린다.
- **`.erdd/` 자체가 없을 때 `watchProject` 의 폴백은 없다.** `serve` 는 `.erdd/config.yaml` 이 있어야
  뜨므로 닿지 않는 경로다. config 없이 감시를 거는 호출부가 생기면 감시가 조용히 없다 — 그때는 프로젝트
  루트를 비재귀로 보고 `.erdd` 가 생기기를 기다리는 단계를 더한다.
- **재귀 감시가 막힌 플랫폼에서 `model/tables/` 가 나중에 생기면 그 안을 보지 않는다.** 비재귀 폴백은
  `model/` 과 `model/tables/` 를 등록 시점에 한 번씩 걸고, `tables/` 가 없어 ENOENT 로 실패하면 다시 걸지 않는다.
  새로고침으로 보인다. 고친다면 `addModel` 의 폴백에서 `model/` 감시 콜백이 `tables` 항목을 보면 재등록한다.
- **`.erdd/` 비재귀 감시는 `filename` 이 없는 이벤트를 거르지 않는다.** 일부 플랫폼은 파일 이름 없이 이벤트를
  낸다 — 그때는 `local/` 쓰기도 감시를 깨워 헛된 재읽기를 한 번 한다. 모델 서명이 그대로라 브라우저에
  보내는 것은 없다.
- **깨진 YAML·손상된 JSON 이 `CliError` 로 감싸이지 않고** 원본 예외가 새어 `run()` 이 `NETWORK` 로
  감싼다(파일 파싱 실패에 `NETWORK` 는 의미상 부정확하다).
- **확인 프롬프트가 stdin 의 EOF 를 받으면 `CANCELLED`(종료 1)가 아니라 종료 코드 13 으로 끝난다.**
  대화형 `confirm`(`main.ts` 의 `interactive`)의 `readline` 질문이 EOF 에서 끝나지 않은 채 남고, 진입점의
  top-level `await` 가 풀리지 않아 Node 가 unsettled top-level await 로 13 을 낸다. 반영은 일어나지 않는다.
  `--json` 은 `confirm` 자체가 없어 이 경로를 타지 않는다. 고치지 않은 기존 동작이다 — 비대화형은 `--yes`
  를 준다.

### push·병합

- **배열 안 원소 단위 병합이 없다** — `index.columns` 한 원소만 달라도 필드 전체가 충돌한다.
- **충돌의 대화형 해소가 없다** — `erdd pull` 로 서버 변경을 받은 뒤 파일에서 손으로 정리한다.
- **한 push 가 op 상한(5000)을 넘으면 거부한다.** 웹 에디터는 넘는 편집을 조각으로 나눠 보내지만
  ([data-layer.md](data-layer.md) 「한 요청의 op 상한은 `MAX_OPS_PER_MUTATION`(5000)이고, 넘는 편집은 웹이
  나눠 보낸다」) push 는 `expectedSeq` 하나로 지키는 단일 배치다. 나누려면 조각마다 `expectedSeq` 를 이어 받고,
  중간 실패로 서버에 반쪽이 남았을 때 로컬 파일과 기준선을 어떻게 되맞출지를 먼저 정해야 한다 — 별도 설계 대상이다.
- **`--json` 실패 응답이 두 형태다** — `{error:{code,message}}` 와 `{ok:false,conflicts:[…]}`.
  충돌은 오류가 아니라 **계획 결과**라 후자를 쓴다(exit 1 은 동일하다).
- **`expectedSeq` 재시도는 1회다.** 매우 활발한 프로젝트에서는 반복 실패할 수 있다.
- **`pull` 의 네 단계 쓰기는 원자적이지 않다.** 중단되면 base 가 트리보다 오래된 상태로 남아 다음
  `status` 가 오탐한다. **순서를 뒤집으면 낡은 트리를 숨기게 되어 더 나쁘므로 「시끄럽게 틀리는」
  쪽을 의도적으로 골랐다.** `pull --yes` 재실행으로 수렴한다.
- **`skill install` 은 Claude Code 형식만 낸다**(`AGENTS.md` 는 범위 밖이다).

### 공용 사전·`init --create`

- **`origins.yaml` 에 「손으로 고치지 않는다」는 머리 주석이 없다.** 쓰기가 `modelToFiles` 의 plain
  object → CLI 의 YAML 직렬화(`tree.ts` 의 `stringifyYaml`)라 파일별 주석을 실을 자리가 없다. 안내는
  매뉴얼·스킬 문서에만 있다. 고친다면 자리는 직렬화 층이고, 주석을 달면 `pull` 마다 재작성돼도 같은
  바이트가 나와야 `status` 가 오탐하지 않는다.
- **출처의 이름이 표시 자리마다 다르다.** `erdd diff`·웹 비교·Excel 은 `model-diff.ts` 의 `FIELD_LABEL`
  (「원본 참조」)을, push 충돌 보고는 `file-merge.ts` 의 `FILE_FIELDS`(「출처」)를 쓴다. 값 표시는
  `formatOrigin` 하나로 같다. 한쪽으로 맞추면 웹 문구가 함께 바뀌므로 사용자 가이드 인용을 같이 고친다.
- **`dict pull` 의 충돌 줄은 필드 키 그대로다**(`단어 고객  (abbreviation)`) — 값의 전후를 보이지
  않는다. 무엇이 바뀌었는지는 `--dry-run` 뒤 라이브러리 화면이나 `--conflicts theirs` 후 `git diff` 로 본다.
- **대형 사전의 첫 `dict pull` 은 다음 `push` 에서 op 상한(5000)에 걸릴 수 있다.** 로컬 적용에는
  상한이 없고 보관함으로 올리는 `push` 에만 있다(위 「push·병합」의 청크 한계와 같은 뿌리다).
- **`dict requests` 에 요청 항목의 이름이 없다** — 서버 행은 엔티티 id 만 갖고, 이름을 풀려면 모델이
  필요하다. `promotion.create` 가 돌려주는 `dropped` 는 사람용 출력에 건수로만 보인다(`--json` 에는 id 가
  실린다).
- **`init --create` 는 서버 생성과 로컬 쓰기가 원자적이지 않다.** `project.create` 뒤 로컬 쓰기가 실패하면
  서버에 빈 프로젝트가 남고, config 는 연결되지 않은 채라 재실행은 **새 프로젝트를 또 만든다.** config 를
  마지막에 쓰는 순서(위 「init --create」)가 로컬 쪽 피해는 막지만 서버 쪽 잔재는 웹에서 지운다.
- **이관 직후 `erdd status` 가 빈 최상위 파일을 `-`(삭제)로 보인다.** 기준선이 빈 모델의 트리(최상위
  다섯 파일)라 `.erdd/model/` 에 없는 파일이 삭제로 잡힌다. 내용이 빈 목록이라 `erdd diff` 는 추가만 보이고,
  `push` 한 번으로 사라진다.

### 멱등성 잔여

- **서버는 여전히 멱등이 아니다.** 같은 요청을 그대로 두 번 보내면 리비전이 둘 생긴다. CLI 는
  재전송을 하지 않으므로 이 경로를 만들지 않지만, 다른 클라이언트가 `model.push` 를 직접 쓰면
  가능하다. 막으려면 `revisions.request_id`(마이그레이션)가 필요하다.
- **기록된 id 는 회수되지 않는다.** push 가 영영 실패하고 사용자가 그 항목을 파일에 남겨 두면 서버가
  모르는 id 가 계속 있고 `status` 가 계속 「로컬 변경」이라고 말한다(맞는 표시이나 지우는 길이 없다).
- **push 가 실패해도 기록 대상 파일이 한 번 재작성된다** — YAML 재직렬화라 주석·서식이 사라진다.
  트리는 원래 pull 마다 재작성되므로 새로운 종류의 손실은 아니지만 **실패 경로에서도 일어난다.**
- **던져서 끝나는 경로의 봉투에는 `reservedFiles` 가 없다.** `push.ts` 가 직접 만드는 두 봉투
  (conflicts · op 상한 초과)에는 실었지만, `throw err` 로 `run()` 이 만드는 봉투 — 서버 거절과
  CONFLICT 2회 — 는 그대로다. 둘 다 재시도 뒤에 닿을 수 있고 그때 워킹트리는 이미 재작성돼 있다.
  `CliError` 에 `details` 가 있으므로 수단은 이미 있다.
- **`reserveIds` 의 일부 가드는 프로덕션에서 도달하지 않는다.** `assigned` 가 `localTree` 의
  `structuredClone` 이라 키 집합이 항상 같다(가드를 지워도 cli 스위트가 전부 통과한다).
  테스트는 그 갈래를 검증하는데 코드 주석은 「닿지 않는다」고 적어 **둘이 다른 이야기를 한다** —
  방어 코드로 남기는 것 자체는 타당하나 어느 쪽이 사실인지 한 번 정리해야 한다.
- **id 를 나르지 않는 공유 참조는 검사에 걸리지 않는다.** `idOf` 를 지나지 않는 자리(두 도메인이 같은
  매핑을 alias 로 공유하는 것 등)는 합쳐질 id 가 없어 검사 대상이 아니고, 그 파일이 기록 대상이 되면
  직렬화가 **생성된 이름**으로 anchor 를 다시 쓴다.
- **전송 실패 시 자동 재시도는 없다** — 사용자가 다시 실행해야 한다(exit 1 유지). 보고 문구가
  「다시 push 하면 중복 없이 수렴합니다」이고 그 문장은 참이다.

### 토큰·인증

- **토큰에 만료가 없다.** 폐기만 가능하다.
- **`validateModelIntegrity` 는 CLI `validate` 경로에서 죽은 코드다.** `filesToModel` 이 파싱 단계에서
  참조 실패를 전부 잡고 키 === id 를 보장하므로 `ok:true` 인 모델에서는 그 검사들이 구조적으로 도달
  불가하다. `filesToModel` 이 느슨해질 때의 방어망으로 남겨 뒀다.
- **`tokensEqual`(`apps/server/src/auth/token.ts`)은 호출처가 없다.** 인증이 `tokenHash` unique 인덱스
  조회 한 방이라 상수시간 비교를 쓸 자리가 없다.
- **`context.ts` 의 `lastUsedAt` UPDATE 가 인증 경로 안에 있다.** 이 쓰기가 실패하면 유효한 토큰도
  인증 실패가 된다. 현재 단일 `pg.Pool` 이라 실사용 리스크는 낮으나 **리드 레플리카 도입 시 재검토
  대상**이다.
- **토큰 발급 화면의 「복사」 버튼이 `navigator.clipboard` 결과를 확인하지 않는다.** 비-HTTPS
  환경에서 복사되지 않아도 성공 토스트가 뜬다.
