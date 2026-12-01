

<!-- Source: .ruler/90-reference.md -->

# ERDD 참조 문서

아래 작업을 할 때는 **시작하기 전에** 그 파일을 읽는다. 규칙의 상세는 이 파일들이 갖는다.

| 언제 | 읽을 파일 |
| --- | --- |
| 문서를 고치거나 주석을 걷을 때(연대기 금지, `파일:줄번호` 인용 금지, 사본과 정본, 「알려진 한계」 쓰는 법) | `docs/guides/doc-conventions.md` |
| 코드 변경 작업을 시작할 때 — 병렬 여부 무관, 단일 작업 포함(워크트리 생성·정리, Orca 워커 띄우기와 제출 확인, 사이클 흐름, 리뷰·스모크, 병렬 트랙) | `docs/guides/worktree-workflow.md` |
| 테스트를 돌리거나 DB·포트·서버를 만질 때(아래 경고 둘, 브라우저 스모크 준비) | `docs/guides/setup.md` |
| CLI 패키지를 게시할 때(릴리스 전에 사용자에게 묻는 조건과 게시물 차이 판정, 태그 규약, 게시를 막는 가드 넷, core 버전 가드, 게시 경로·trusted publisher 설정 값, 새 패키지 첫 버전의 OTP 손 게시, 게시 직후 레지스트리 반영 지연, 웹 번들·매뉴얼 동봉) | `docs/guides/release.md` |
| 새 op 엔티티나 엔티티 필드를 추가할 때(등록처 여섯 + 일곱 번째, `ENTITY_KINDS` 순서가 정확성 제약인 이유, 하위호환, op 상한, diff 함수 둘) | `docs/guides/data-layer.md` |
| 명명 규칙·사전·형식 템플릿·경고를 건드릴 때(논리명 구분자, `composeTablePhysicalName`/`composeTableLogicalName` 이 유일한 출구인 이유, 그룹 별칭 등록처 일곱, 새 `Warning['kind']` 체크리스트) | `docs/guides/naming.md` |
| DDL·DBML 을 파싱하거나 가져오기를 고칠 때(마스킹 길이 보존 계약, `IDENT_PART`, `detectDialect` 를 DBML 에 태우지 않는 이유) | `docs/guides/ddl-parser.md` |
| 내보내기 포맷·머릿말·Excel 정의서를 건드릴 때(`erdd:v2` 머릿말이 가져오기 계약인 이유, 이름 충돌 판정 키, 경고 문구 갈래) | `docs/guides/export-format.md` |
| 캔버스·사이드바 선택 상태나 다이얼로그를 건드릴 때(선택의 진실 원본은 하나, React Flow 와의 창구는 `onNodesChange` 하나, 단축키 가드 셋) | `docs/guides/editor-state.md` |
| 변경 기록(`.erdd/model/changes/`, `packages/core/src/changeset/`)을 건드릴 때(투영이 DDL 과 같은 함수를 쓰는 이유, 문장 순서, `after` 의 뜻, `@id` 재생, 생성 시 자기검증) | `docs/guides/changeset-format.md` |
| 실시간 채널·`seq`·소켓을 건드릴 때(모델 변경은 전부 `mutateAndPublish`, `store.seq` 에 의미는 하나) | `docs/guides/realtime.md` |
| CLI 를 고치거나 서버 프로시저를 토큰에 열 때(`apiProcedure` 는 명시적 opt-in, push 의 경합 방어선과 신규 id 고정, 로컬 라우터 계약) | `docs/guides/cli.md` |
| 공용 리소스 fork·승격·승인 큐를 건드릴 때(`origin.base` 규칙, 승격의 유일한 엔진, 경합 테스트를 실제로 잠그는 법) | `docs/guides/shared-resources.md` |
| 초대·비밀번호 재설정 링크나 공개 프로시저를 건드릴 때(공개 표면 일곱과 그 잠금, `assertLive` 한 곳 판정, 링크 오류의 종료성 판정) | `docs/guides/auth-links.md` |
| 다음에 무엇을 할지 고를 때(범위 밖으로 미룬 제품 결정, 배제한 것, 기획 대비 미구현) | `docs/ops/known-issues.md` |
| 제품 동작·화면 문구를 바꿨을 때 — 아래 「제품 동작·화면 문구를 바꿨을 때 — 매뉴얼을 함께 고친다」 | `docs/manual/en/` 네 편, 그다음 `docs/manual/ko/` |
| 왜 그렇게 만들었는지가 궁금할 때(⚠️ 지금 참인 규칙의 근거로 인용하지 마라 — 그 시점의 판단이다. 규칙은 `docs/guides/` 가 갖는다) | `docs/superpowers/specs/` |

`docs/guides/setup.md` 의 경고 둘은 그 문서를 열기 전에도 알아야 한다.

- 🔥 **`.env` 를 로드해 `pnpm verify` 를 돌리면 개발 DB 가 통째로 날아간다.**
- ⚠️ **`pnpm -s -r typecheck` 는 오류가 있어도 출력이 비고 종료코드만 1 이다.** 종료코드를 본다.

## 제품 동작·화면 문구를 바꿨을 때 — 매뉴얼을 함께 고친다

`docs/manual/en/` 네 편을 먼저 고치고, 같은 PR 에서 `docs/manual/ko/` 번역본도 고친다. 번역본을 못 고쳤을 때의 표시와 번역본 맨 위 source 주석은 `public-docs` 스택 「원본을 바꾸면 같은 PR 에서 번역본도 고치고, 못 하면 뒤처졌다고 표시한다」 를 따른다.

- 화면 문구를 바꾸면 사용자 가이드의 인용이 어긋난다.
- 환경변수·compose·마이그레이션을 건드리면 설치 매뉴얼의 표와 절차가 어긋난다.
- **CLI 의 명령·옵션·출력 문구·종료 코드·파일 포맷을 바꾸면 CLI 매뉴얼이 어긋난다**(그 문서는 실물 출력을 그대로 인용한다).
- **로컬 모드 분기를 늘리거나 줄이면** 로컬 모드 매뉴얼의 대조표와 사용자 가이드의 「Not available in local mode」(번역본 「로컬 모드에는 없습니다」) 표시가 함께 어긋난다.



<!-- Source: .ruler/base/00-agent.md -->

# 에이전트 기본

## 사용자 응답은 한국어로 하고, 코드와 식별자는 원래 형태를 지킨다

요약·설명·대화형 답변은 한국어로 한다. 코드, 식별자, 커밋 메시지는 자연스러운 형태(영문·코드)를 유지한다. 파일 안의 주석은 그 파일의 기존 관례를 따른다.

- **Why:** 식별자와 커밋 메시지까지 한국어로 옮기면 `grep`·도구 연동·외부 참조가 함께 끊긴다. 주석을 파일마다 다른 언어로 쓰면 한 파일 안에서 언어가 갈린다.
- **How to apply:** 설명은 한국어로, 코드 블록 안은 그대로 둔다. 기존 파일을 고칠 때는 그 파일이 쓰던 언어를 따른다.

## 에이전트의 메모리 기능에 프로젝트 지식을 저장하지 않는다

알게 된 결정·제약·관례는 전부 문서에 기록하고 커밋한다.

- **Why:** 메모리는 에이전트별·머신별·세션별로 갈라진다. 다른 에이전트나 다른 사람은 그 내용을 볼 수 없고, 리뷰도 되지 않으며, 코드와 함께 버전 관리되지 않는다. 문서로 남겨야 모든 에이전트에 동일하게 전달된다.
- **How to apply:** 사용자가 "기억해"라고 하거나 재사용할 결정이 확정되면 그 프로젝트의 지침 문서에 추가하고 커밋한다.
- **예외 — 메모리에 남겨도 되는 것은 저장소와 무관한 개인 환경 문제뿐이다.** 로컬 경로, 개인 계정·툴 설정, 머신 특이사항 등. 프로젝트 코드·아키텍처·컨벤션·의사결정은 예외가 아니다.

## 지침을 고쳐야 할 일이 생기면 사용자에게 보고하고 진행한다

작업 중에 지침이 틀렸거나 비어 있는 것을 발견하면 그 자리에서 말한다. 그 자리에서 못 고치는 것은 **어느 문서의 어느 절에 무슨 문장을 넣어야 하는지까지 써서** 보고에 남긴다.

- **Why:** 발견은 세션 안에만 있다. 보고하지 않으면 다음 세션과 다른 에이전트는 같은 지침을 같은 상태로 다시 받고, 같은 자리에서 다시 넘어진다. 「어디에 무슨 문장」이 없는 보고는 다음 사람이 그 판단을 처음부터 다시 하게 만든다.
- **How to apply:** 보고에 세 가지를 적는다 — 무엇이 틀렸는가, 어느 문서 어느 절인가, 넣을 문장은 무엇인가.

## 브라우저 탭과 창은 백그라운드로 연다

에이전트가 여는 탭·창이 사람의 화면을 최전면으로 끌어오지 않게 한다.

- **Why:** 검증은 대개 탭을 여러 번 열므로 **확인 한 번이 사람의 작업을 여러 번 끊는다.** 고장으로 보이지 않아 그냥 참고 넘기게 되는 종류의 손해다.
- **How to apply:** 탭을 새로 여는 API 에 백그라운드 옵션이 있으면 항상 준다. 앞으로 띄우는 것은 사람이 그렇게 해 달라고 했을 때만이다. 이미 열린 탭을 옮기는 것(`navigate` 류)은 포커스를 건드리지 않으므로, 새로 열지 말고 쓰던 탭을 옮기면 이 문제 자체가 생기지 않는다. 창 생성 API 에 백그라운드 옵션이 없으면 창 대신 탭으로 연다.



<!-- Source: .ruler/base/01-git.md -->

# Git 과 워크트리

## 최상위 체크아웃에서는 브랜치를 갈아타지 않는다

최상위 프로젝트 디렉터리(워크트리가 아닌 원본 체크아웃)에서 `checkout`/`switch` 를 하지 않는다.

- **Why:** 최상위는 IDE·개발 서버·다른 에이전트 세션이 함께 보고 있는 공유 자원이다. `HEAD` 를 옮기면 그 디렉터리를 보고 있는 작업이 전부 영향을 받아 병렬 작업이 깨진다.
- **How to apply:**
  - 다른 브랜치에서 작업해야 하면 브랜치를 갈아타지 말고 **워크트리를 새로 만든다.**
  - 최상위에서 허용되는 것은 읽기 작업이다(`status`·`log`·`diff`·`show`·`fetch`).
  - 체크아웃이 꼭 필요하면 **먼저 사용자에게 확인**을 받는다.
  - 워크트리 내부에서는 그 워크트리의 브랜치를 자유롭게 다뤄도 된다.

## `git add -A` / `git commit -a` 로 작업 트리를 쓸어 담지 않는다

커밋할 파일을 **경로로 명시**해서 stage 한다.

- **Why:** 최상위 체크아웃은 다른 에이전트가 동시에 만지고 있을 수 있다. 쓸어 담으면 남의 작업 중인 파일이 내 커밋에 섞인다 — 실제로 발생한 사고다.
- **How to apply:** 커밋 직전에 `git status` 로 stage 목록을 확인한다. 내가 건드리지 않은 파일이 있으면 멈추고 사용자에게 알린다.

## 코드 변경 작업의 기본값은 워크트리다

브레인스토밍도 스펙 명세도 구현계획도 없이 **바로 구현할 수 있는 작업만** 워크트리 없이 처리한다.

- **Why:** 최상위 체크아웃은 공유 자원이다(위 절). 설계 판단이 남아 있거나 빌드·테스트를 반복해야 하는 작업을 거기서 하면 그 시간 내내 다른 작업이 막힌다.
- **How to apply — 직접 처리해도 되는 것:** 오타·문구 수정, 주석·문서 갱신, 상수·설정값 조정, 이미 진단이 끝난 버그 수정, 정해진 패턴의 기계적 일괄 변경. 판정은 둘이다 — ① 무엇을 어떻게 고칠지가 요청만으로 확정되고 ② 현재 브랜치에 그대로 커밋할 수 있는가.
  - **파일 개수는 기준이 아니다.** 여러 파일에 걸쳐도 구현 방법이 확정돼 있으면 직접 처리한다.
  - **애매하면 워크트리로 간다.**
  - 직접 작업 중에 설계 판단이 생기거나, 스펙·구현계획을 써야 하거나, 빌드·테스트를 반복해야 하면 **거기서 멈추고 워크트리로 옮긴다.** 그대로 밀고 나가지 않는다 — 「바로 구현하면 되는 줄 알았는데 아니었다」가 실제 이탈 경로다.
    ```bash
    git stash                                   # 최상위를 원래대로 되돌린다
    git worktree add -b feat/x .worktrees/feat-x
    (cd .worktrees/feat-x && git stash pop)     # 워크트리에서 이어서 작업
    ```



<!-- Source: .ruler/base/02-delegation.md -->

# 워커에게 일을 맡길 때

## 메인 세션은 디스패치·판정·병합만 한다

워크트리 작업의 **실행은 전부 워커가 한다.** 메인 세션은 일을 나눠 주고, 올라온 보고를 판정하고, 병합한다.

- **메인 세션이 하는 것:** 워크트리 생성, 워커·리뷰어를 띄우고 브리프를 쓰는 것, 받은 보고를 두고 무엇을 고치고 무엇을 이월할지 **판정**하는 것, 병합, 최상위 지침 문서 갱신.
- **워커가 하는 것:** 구현, 리뷰, 테스트 실행, 수정의 구분력 실증, 개발 서버 스모크 — **실행은 전부** 워크트리 안에서 워커가 하고 메인 세션은 결과를 보고로 받는다.
- **「리뷰」는 리뷰어를 띄우는 것이지 메인 세션이 코드를 뜯어보는 것이 아니다.** 보고가 미검증 주장인 것은 맞지만 그 검증도 워커에게 시킨다 — 구현자와 리뷰어가 **각각 독립적으로** 실증하므로 두 소스가 이미 교차 검증돼 있다. **둘이 갈리거나 한쪽이 「확인했는데 실패하지 않았다」고 보고할 때만** 제3의 워커를 띄워 재현시킨다.
- **예외는 메인 세션만 가진 자원이 필요한 확인이다.** 사람의 브라우저에 붙는 확장처럼 워커가 가질 수 없는 것이 그렇다. 터미널로 끝나는 검증(테스트·타입체크·빌드·포맷·린트)과 **워크트리 전용 포트로 띄우는 개발 서버 확인**은 전부 워커에게 시킨다.

**Why — 둘 다 이유다.**

1. **메인 세션의 셸은 작업 디렉터리가 유지된다.** 최상위와 워크트리를 오가다 지금 어디에 있는지 착각하기 쉽다. 메인 세션이 워크트리에 아무것도 쓰지 않으면 이 사고 자체가 성립하지 않는다.
2. **워커가 도는 중에 메인 세션이 같은 파일을 만지면 워커의 작업을 덮어쓴다.** 순차로 돌 때 안 겹치는 것은 우연일 뿐이다.



<!-- Source: .ruler/base/05-verification.md -->

# 검증

## 생성물을 직접 편집하지 않는다 — 소스를 고치고 그 자리에서 재생성한다

생성기가 만드는 파일은 소스를 고치고 생성기를 돌려 만든다.

- **Why:** 생성물은 다음 재생성에서 통째로 덮어써진다. 더 나쁜 것은 **재생성을 안 돌렸을 때다** — 생성물이 gitignore 면 `git status` 에 뜨지 않아 아무 경고가 없고, 리뷰에도 안 걸리고, 테스트도 통과한다. 그동안 다른 에이전트와 다음 세션은 **낡은 것을 최신인 줄 알고 받는다.** 소스에는 새 규칙이 적혀 있는데 실제로 읽히는 건 옛 것이다.
- **How to apply:**
  - **소스를 고쳤으면 그 자리에서 재생성한다.** 한 줄을 고쳤든 절을 통째로 다시 썼든, 만들었든 옮겼든 지웠든 예외가 없다. **커밋 전에, 작업이 끝난 그 턴에** 돌린다.
  - **지침 파일을 생성물에 써 넣지 않는다.** 생성물이 다시 소스로 읽히면 재생성마다 자기 자신을 덧붙여 중복으로 오염된다.
  - **옮길 때가 가장 티가 안 난다.** 안 돌리면 옛 위치의 생성물이 그대로 남아 낡은 것이 **새 것과 나란히** 계속 주입된다.
  - **소스를 지웠을 때도 돌린다.** 생성기는 대개 소스가 사라진 경로의 생성물을 치워 주지 않으므로 남은 파일을 직접 지운다.
  - 의심스러우면 그냥 돌린다. 멱등이라 두 번 돌려도 손해가 없다.

## 「통과」를 보기 전에 몇 개가 실행됐는지 확인한다

테스트가 **0개 실행되고도 성공으로 끝나는** 빌드 도구가 있다.

- **Why:** 캐시가 최신이라고 판단했거나 필터가 아무것도 고르지 못하면, 실행이 0건인 채로 성공 메시지가 뜬다. **실패가 없으므로 통과로 읽히고**, 그 상태로 「테스트 통과」를 보고하면 아무도 검증하지 않은 코드가 병합된다.
- **How to apply:** 출력에서 **실제 실행 개수**를 확인하고 보고에 함께 적는다. 개수가 0이면 통과가 아니라 **실행되지 않은 것**이다. 캐시를 무시하는 옵션이 있으면 그것을 쓴다.

## 수를 셀 때는 두 번 세고 표본을 열어 본다

세는 `grep` 은 **틀려도 오류를 내지 않는다.**

- **Why:** 함정이 셋이고 **셋 다 그럴듯한 수**를 내놓는다 — ① BSD `grep` 의 BRE 는 `\|` 를 교대가 아니라 글자로 본다 ② **배타 조건으로 세면 걸러진 쪽이 통째로 빠진다** ③ **공백 변형**(`foo (` 대 `foo(`)을 놓치면 실제보다 적게 나온다.
- **How to apply:**
  - `grep -E` 를 쓰고, 공백은 `\s*`, 따옴표는 `["']` 로 흡수한다.
  - **zsh 에서는 패턴을 작은따옴표로 감싼다.** `?`·`*`·`[…]` 가 든 인자는 셸이 먼저 파일 이름으로 펼친다 — 맞는 파일이 없으면 `no matches found` 로 명령이 아예 돌지 않고, 맞는 파일이 있으면 패턴 대신 파일 이름이 넘어가 **오류 없이 엉뚱한 수**가 나온다.
  - 센 뒤 **표본을 열어 보고, 같은 것을 다른 방법으로 한 번 더 센다.**
  - **세는 범위를 라벨에 밝힌다.** 같은 이름도 「식별자 줄」·「호출 자리」·「특정 디렉터리 안」에 따라 수가 갈린다. 범위를 안 적으면 두 문서가 다른 수를 말하게 된다.
  - **수치를 고쳤으면 그 수치에서 나온 것을 전부 다시 센다.** 파생 수치를 함께 고치지 않으면 두 문서가 서로 다른 수를 말하고, 겉으로는 어느 쪽이 옛 값인지 구별되지 않는다.
  - **도구를 문서에 실을 때는 그 도구가 보지 않는 것을 같은 자리에 적는다.** 침묵이 보증으로 읽히면 사람은 확인을 건너뛴다.
  - **도구가 「없다」고 말하는 것과 실제로 없는 것은 다르다.** 정적으로는 영영 못 잡는 것이 섞인다(런타임에 조립되는 이름 등). **버킷 이름을 지을 때 그 이름이 사람에게 어떤 행동을 허가하는지 생각한다** — 「죽었다」는 삭제 허가로 읽힌다.



<!-- Source: .ruler/base/10-package-manager.md -->

# 패키지 매니저

## Node 패키지를 쓰는 저장소는 패키지 매니저로 pnpm 을 쓴다

`package.json` 이 있는 저장소에서 의존성 설치·추가·제거·스크립트 실행은 `pnpm` 으로 한다. `npm`·`yarn` 을 쓰지 않는다.

| 하려는 일 | 명령 |
| --- | --- |
| 설치 | `pnpm install` |
| 추가 | `pnpm add <패키지>` (개발 의존성은 `-D`) |
| 스크립트 실행 | `pnpm <스크립트>` 또는 `pnpm run <스크립트>` |
| 설치본 실행 | `pnpm exec <도구>` |
| 일회성 실행 | `pnpm dlx <도구>` |

- **Why:** 매니저가 섞이면 lockfile 이 둘이 되고(`pnpm-lock.yaml` 과 `package-lock.json`·`yarn.lock`), 어느 쪽이 의존성 버전의 원천인지 갈린다. 다른 매니저로 설치하면 pnpm 이 만든 `node_modules` 구조도 덮어써져 사람과 머신마다 설치 결과가 달라진다.
- **How to apply:**
  - `npm install` 이 습관으로 나오기 쉽다. 명령을 쓰기 전에 `pnpm-lock.yaml` 이 있는지 본다.
  - 다른 매니저의 lockfile(`package-lock.json`, `yarn.lock`)을 만들거나 커밋하지 않는다. 실수로 생겼으면 지운다.
  - 이미 다른 매니저를 쓰는 저장소를 pnpm 으로 옮길지는 사용자에게 묻는다. 말없이 lockfile 을 바꾸지 않는다.
  - MCP 서버 기동 명령과 저장소 밖 도구의 일회성 실행(`mcp/*` 항목의 `npx -y …`, 인덱서 초기화 등)은 이 규칙의 대상이 아니다 — 저장소의 lockfile·`node_modules` 를 건드리지 않는다. 저장소의 스크립트·훅·셋업 안에서 부를 때만 `pnpm dlx` 로 쓴다.



<!-- Source: .ruler/base/99-reference.md -->

# base 참조 지침

아래 작업을 할 때는 **시작하기 전에** 그 파일을 읽는다. 이 규칙들은 상시 지침에 없다.

| 언제 | 읽을 파일 |
| --- | --- |
| 코드나 문서의 주석을 쓰거나 고치거나 걷을 때 | `docs/guideline/base/03-comments.md` |
| 문서·주석에서 다른 파일이나 문서를 가리키거나, 지침·문서를 쓰거나 고칠 때 | `docs/guideline/base/04-citation.md` |
| 워크트리를 만들 때 | `docs/guideline/base/06-worktree-setup.md` |
| 워크트리를 지우거나 회수할 때 | `docs/guideline/base/07-worktree-cleanup.md` |
| 워크트리에서 개발 서버·컨테이너·시험 앱처럼 포트나 화면을 잡는 것을 띄우거나 조작하거나 끌 때 | `docs/guideline/base/08-shared-resources.md` |
| 워커에게 브리프를 쓰거나 보내거나, 워커의 결과를 병합할 때 | `docs/guideline/base/09-worker-brief.md` |
| 문서를 새로 만들거나 옮길 때, README 나 지침에서 문서를 가리킬 때 | `docs/guideline/base/11-docs-layout.md` |
| 워커나 다른 에이전트에게 문서를 경로로 넘기거나, 넘겨받은 문서를 읽을 때 | `docs/guideline/base/12-handoff-docs.md` |



<!-- Source: .ruler/base/orca/05-switch.md -->

# Orca 가 살아 있을 때

## Orca 가 살아 있으면 워크트리도 Orca 로 만든다

`base` 스택 「워크트리는 저장소 안에 만들고, 하나의 작업이 하나를 갖는다」 의 **생성 명령(`git worktree add`)과 위치(`.worktrees/`)만** 바꾼다. 위치는 Orca 앱 설정이 정하는 자리(기본 `~/orca/workspaces/<저장소>/`)를 그대로 쓴다. 브랜치·「하나의 작업 = 하나의 워크트리」·정리 규칙은 그 절을 따른다. 만드는 절차와 그 함정은 `orca-worker` 스킬.

일을 시작하기 전에 `orca status --json` 으로 환경을 먼저 확인하고, running runtime 이면 `orca worktree create` 를 쓴다.

- **Why:** 셋 다 `git worktree add` 에는 없다 — ① 반환 JSON 에 워크트리 **id** 가 들어 있어 워커를 붙일 때 그대로 쓴다(따로 찾을 필요가 없다) ② 프로젝트에 설정된 셋업 훅이 돈다(`orca.yaml` 의 `scripts.setup`. 구성은 `06-orca-yaml.md`) ③ 워크트리 생성과 워커 기동을 한 번에 할 수 있다.
- **How to apply:**
  - **Orca 가 만든 워크트리는 저장소 밖에 있어도 된다.** 찾을 때는 경로를 짐작하지 말고 `orca worktree list --json`(또는 `git worktree list`)으로 본다. 저장소 밖이라 `.gitignore` 의 `/.worktrees/` 와 무관하다.
  - **환경 확인은 워크트리를 만들기 전에 한다.** 만든 뒤에 확인하면 「이미 만들었으니 그냥 여기서 하자」로 새어 나간다.
  - `git worktree add` 로 만든 것도 Orca 는 인식한다(`orca worktree list --json` 에 id 로 나온다). 그러니 **이미 손으로 만들었더라도 워커는 Orca 로 붙인다.**
  - Orca 환경이 아니면 워크트리는 그대로 만들고, 그 안에서 서브에이전트로 진행하거나 사용자에게 워크트리 경로를 알려 직접 세션을 띄우게 한다.



<!-- Source: .ruler/base/orca/99-reference.md -->

# base/orca 참조 지침

아래 작업을 할 때는 **시작하기 전에** 그 파일을 읽는다. 이 규칙들은 상시 지침에 없다.

| 언제 | 읽을 파일 |
| --- | --- |
| 프로젝트에 orca.yaml 을 만들거나 고칠 때, 워크트리 셋업·아카이브 스크립트를 정할 때 | `docs/guideline/base/orca/06-orca-yaml.md` |



<!-- Source: .ruler/browser/99-reference.md -->

# browser 참조 지침

아래 작업을 할 때는 **시작하기 전에** 그 파일을 읽는다. 이 규칙들은 상시 지침에 없다.

| 언제 | 읽을 파일 |
| --- | --- |
| 브라우저로 화면을 확인해야 할 때 — 어느 도구로 볼지 고르기 전에 | `docs/guideline/browser/00-tool-choice.md` |
| 브라우저 MCP 서버가 안 붙거나, 워커에게 브라우저 확인을 맡길 때 | `docs/guideline/browser/01-mcp-lifecycle.md` |
| 브라우저 콘솔이나 네트워크 요청을 읽어 판단할 때 | `docs/guideline/browser/02-console-network.md` |
| Playwright 같은 페이지 자동화 도구를 이미 떠 있는 브라우저에 붙일 때 | `docs/guideline/browser/03-cdp.md` |
| 여러 세션이나 워커가 한 브라우저를 함께 쓸 때 | `docs/guideline/browser/04-shared-profile.md` |
| Playwright 같은 페이지 자동화 스크립트로 비동기로 정해지는 값을 기다릴 때 | `docs/guideline/browser/05-page-scripts.md` |



<!-- Source: .ruler/codegraph/99-reference.md -->

# codegraph 참조 지침

아래 작업을 할 때는 **시작하기 전에** 그 파일을 읽는다. 이 규칙들은 상시 지침에 없다.

| 언제 | 읽을 파일 |
| --- | --- |
| codegraph MCP 로 구조 질문(호출 관계, 영향 범위, 심볼 위치)을 하려 하거나, codegraph 가 「not initialized」 로 답할 때 | `docs/guideline/codegraph/00-index.md` |
| orca.yaml 의 scripts.setup 을 만들거나 고칠 때, codegraph 를 쓰는 저장소에서 Orca 워크트리를 세팅할 때 | `docs/guideline/codegraph/01-orca-setup.md` |



<!-- Source: .ruler/container-deploy/99-reference.md -->

# container-deploy 참조 지침

아래 작업을 할 때는 **시작하기 전에** 그 파일을 읽는다. 이 규칙들은 상시 지침에 없다.

| 언제 | 읽을 파일 |
| --- | --- |
| 배포용 compose 파일을 새로 만들거나 서비스·볼륨·이미지 빌드·컨테이너 이름을 고칠 때, 또는 배포 가이드를 쓸 때 | `docs/guideline/container-deploy/00-compose.md` |
| 배포하는 compose 에 환경 변수를 추가·변경하거나, 서버의 .env(Komodo 면 Stack Environment)를 채울 때 | `docs/guideline/container-deploy/01-environment.md` |
| 서버용으로 compose 의 네트워크·볼륨·포트 등을 덮어쓰는 override 파일을 쓰거나 고칠 때 | `docs/guideline/container-deploy/02-override.md` |
| 이 compose 를 Komodo 의 Git Repo Stack 으로 올리려고 Stack 을 만들거나, Stack 의 Source·Environment·File Paths·Webhook 을 고치거나, 서버에 override 파일을 둘 때 | `docs/guideline/container-deploy/03-komodo.md` |



<!-- Source: .ruler/container-deploy/override.md -->

# container-deploy 바꿈 (ERDD)

## DB 비밀번호에만 기본값을 둔다

바꾸는 절: `container-deploy/01-environment.md` 「필수값은 `${VAR:?메시지}`, 선택값은 `${VAR:-기본값}` 으로 쓴다」

```yaml
API_URL: ${API_URL:?API_URL is required}   # 없으면 up 단계에서 바로 실패
LOG_LEVEL: ${LOG_LEVEL:-info}              # 없으면 info
```

비밀값·접속 주소에는 기본값을 두지 않는다. **예외는 `docker-compose.yml` 의 `POSTGRES_PASSWORD` 하나다** — `${POSTGRES_PASSWORD:-erdd}` 로 기본값 `erdd` 를 둔다. `db`·`migrate`·`app` 세 서비스가 같은 기본값을 쓴다.

- **Why:** 아무 표기 없는 `${VAR}` 는 값이 없으면 빈 문자열이 되어, 앱이 떠도 잘못 설정된 채 돈다. `:?` 는 배포를 compose 단계에서 멈춘다. DB 비밀번호만 예외인 것은 `.env` 없이 `docker compose up` 한 번으로 뜨는 빠른 시작을 설치 매뉴얼이 전제하기 때문이다. `db` 의 포트는 호스트 루프백(`127.0.0.1`)에만 붙고 앱은 compose 네트워크로 붙으므로, 기본값이 그대로 남아도 외부에서 닿는 길이 없다.
- **How to apply:**
  - 기본값이 있어도 안전한지(운영에서 틀리면 곤란한 값이 아닌지) 보고 `:-` 를 쓴다. 비밀값·접속 주소에는 기본값을 두지 않는다 — 위 예외 하나만 빼고.
  - ⚠️ **예외의 전제는 `db.ports` 가 루프백에만 붙는 것이다.** 그 줄을 `0.0.0.0` 이나 포트만으로 바꿔 외부에 열면 알려진 비밀번호로 DB 가 열린다 — 그때는 이 예외를 걷고 `${POSTGRES_PASSWORD:?…}` 로 바꾼다.
  - 운영 설치(Komodo 포함)에서는 `POSTGRES_PASSWORD` 를 Komodo Variable(Secret)로 넣는다(→ 「비밀값은 Komodo Variables(Secret)에 두고 Environment 에서 `[[KEY]]` 로 참조한다」). 값은 데이터 디렉터리를 **처음 초기화할 때만** 반영되므로 첫 기동 전에 넣는다.



<!-- Source: .ruler/guideline.md -->

# 공용 지침 관리

이 프로젝트의 지침 일부는 지침 서버에서 받은 사본이다.

- 받은 사본은 `.guideline/` 에 있다(`.guideline/rules/<스택>/NN-*.md` 등). 사본과 `guideline.json`·`guideline-lock.json`, 이 파일은 직접 고치지 않는다. 사본을 고쳐 원본에 올릴 것은 `guideline propose` 로, 새 지침은 `guideline-export` 스킬로 제안한다.
- `.ruler/` 의 지침 파일(`.ruler/<스택>/`, `.ruler/guideline.md`, `.ruler/skills/`)과 `docs/guideline/`, `.ruler/ruler.toml` 은 `guideline apply` 가 `.guideline/` 에서 만든 생성물이라 `.gitignore` 에 들어 있다. 거기서 고친 것은 다음 `guideline apply` 때 덮이므로 그 폴더에 프로젝트 파일을 두지 않는다. 프로젝트에만 쓰는 규칙은 `.ruler/*.md`(예: `.ruler/50-project.md`)나 바꿈에 둔다.
- 이 프로젝트에만 다르게 할 것은 바꿈에 쓴다. 자리는 `.guideline/overrides/<스택 경로>/override.md`(하위 스택은 `.guideline/overrides/<부모>/<자식>/override.md`), 파일이 여럿이면 `.guideline/overrides/<스택 경로>/override.d/*.md` 다. 바꿈 절마다 제목 바로 아래 첫 줄에 ``바꾸는 절: `<스택>/<파일>` 「<절 제목>」`` 을 쓰고(파일 전체를 바꾸면 「」 를 뺀다. 절 제목은 원본의 `## ` 뒤를 글자 그대로 옮긴다), 그 아래에 이 프로젝트의 규칙을 쓴다. 바꿈이 사본보다 우선한다.
- 이 프로젝트의 ruler 설정(에이전트, 출력 경로, 프로젝트가 직접 쓴 MCP 서버)은 `.ruler/ruler.project.toml` 에 둔다. `guideline apply` 가 그 파일과 받은 MCP 서버로 `.ruler/ruler.toml` 을 만든다.
- 코딩 에이전트(claude·codex·opencode)를 더하거나 뺄 때는 `guideline agents add <이름>` / `guideline agents remove <이름>` 을 쓴다. 폼을 띄우지 않고, `guideline.json` 과 `.ruler/ruler.project.toml` 의 `default_agents` 를 함께 고친 뒤 apply 한다. 둘을 손으로 고치지 않는다.
- 새로 클론했거나 새 워크트리를 만든 직후에는 `guideline apply` 를 돌려(서버가 필요 없다) 생성물을 만든다.
- 지침을 최신으로 맞출 때는 `guideline status` 로 보고 `guideline update` 를 쓴다(에이전트는 `guideline-sync` 스킬).
- 프로젝트를 세팅할 때(그 스택을 처음 받았을 때, 새로 클론했을 때, 세팅이 맞는지 의심될 때)는 아래 문서를 읽고 따른다. 스택을 고른 것은 그 기술을 이 프로젝트에 들이기로 한 결정이다. 프로젝트가 아직 그 기술을 쓰지 않는다는 이유로 세팅을 건너뛰지 않는다 — 세팅이 바로 그 기술을 들이는 단계다. 세팅할 수 없으면(권한, 사람이 앱에서 해야 하는 설정 등) 건너뛰지 말고 사용자에게 알린다.

| 스택 | 세팅 문서 |
| --- | --- |
| base | `docs/guideline/base/SETUP.md` |
| base/orca | `docs/guideline/base/orca/SETUP.md` |
| codegraph (개인) | `docs/guideline/codegraph/SETUP.md` |
| mise | `docs/guideline/mise/SETUP.md` |
| ruler | `docs/guideline/ruler/SETUP.md` |

## 이 작업자의 개인 범위

이 작업자는 프로젝트 선택 위에 아래 개인 선택을 얹었다. 개인 선택은 이 작업자의 git 저장소에만 있고 커밋되지 않는다. 개인 범위에서만 나온 생성물은 `.gitignore` 가 아니라 git 의 `info/exclude` 에 적힌다.

- 더한 것: `mcp/codegraph`, `mcp/context7`, `rules/codegraph`
- 개인 범위 스택(세팅 표에서 「개인」 표시)의 세팅은 세팅 문서를 따르되 커밋되는 파일을 바꾸지 않는다. 바꿔야 하는 단계(커밋되는 설정 파일, `.gitignore` 등)는 건너뛰지 말고 사용자에게 알린다.



<!-- Source: .ruler/lefthook/99-reference.md -->

# lefthook 참조 지침

아래 작업을 할 때는 **시작하기 전에** 그 파일을 읽는다. 이 규칙들은 상시 지침에 없다.

| 언제 | 읽을 파일 |
| --- | --- |
| lefthook 훅이 부르는 명령을 쓰거나 고칠 때 | `docs/guideline/lefthook/00-toolchain.md` |
| lefthook 의 pre-commit·pre-push 검사 범위를 정하거나 고칠 때 | `docs/guideline/lefthook/01-pre-push.md` |
| lefthook 의 post-checkout·post-merge·post-rewrite 훅을 쓰거나 고칠 때 | `docs/guideline/lefthook/02-post-checkout.md` |



<!-- Source: .ruler/mise/99-reference.md -->

# mise 참조 지침

아래 작업을 할 때는 **시작하기 전에** 그 파일을 읽는다. 이 규칙들은 상시 지침에 없다.

| 언제 | 읽을 파일 |
| --- | --- |
| 클론이나 워크트리를 새로 만들었을 때, 또는 런타임 버전을 바꿀 때 | `docs/guideline/mise/00-source.md` |
| 실제로 쓰이는 런타임 버전이 mise.toml 과 다를 때 | `docs/guideline/mise/01-path.md` |
| mise 로 pnpm 을 설치하거나, pnpm 버전이 어긋날 때 | `docs/guideline/mise/02-pnpm.md` |



<!-- Source: .ruler/oxc/01-formatting.md -->

# 포맷과 린트

## 포매터·린터가 강제하는 스타일은 손으로 맞추지 않는다 — 도구를 돌린다

코드를 쓴 뒤 포매터와 린터(`--fix`)를 돌린다. 들여쓰기·따옴표·import 순서·클래스 순서를 손으로 맞추지 않는다.

- **Why:** 도구가 강제하는 것을 손으로 바꾸면 다음 포맷에서 되돌려진다. 특히 정렬 옵션이 켜져 있으면 **순서를 임의로 바꿔도 포매터가 되돌린다** — 손으로 맞춘 순서는 커밋에 남지 않는다.
- **How to apply:**
  - 무엇이 자동인지는 `.oxfmtrc.json` 을 본다.
    - `sortImports` 가 있으면 import 는 그 `groups` 순서로 정렬된다. 손으로 정렬하지 않는다.
    - `sortTailwindcss` 가 있으면 `className` 뿐 아니라 `functions` 에 적힌 호출(`cx`·`cva` 등) 안의 클래스 문자열도 정렬 대상이다.
  - 커밋 전에 포맷과 린트를 한 번 돌려 두면 훅이 파일을 고쳐 다시 stage 하는 일이 줄어든다.



<!-- Source: .ruler/oxc/99-reference.md -->

# oxc 참조 지침

아래 작업을 할 때는 **시작하기 전에** 그 파일을 읽는다. 이 규칙들은 상시 지침에 없다.

| 언제 | 읽을 파일 |
| --- | --- |
| oxfmt·oxlint 를 스크립트나 훅에서 부르게 할 때 | `docs/guideline/oxc/00-version.md` |



<!-- Source: .ruler/project.md -->

# ERDD 에이전트 지침

이 파일은 **ERDD 저장소만의 규칙**을 담는다. 「상황마다 어느 문서를 보라」는 목차는 `.ruler/90-reference.md` 가 갖는다. 모든 프로젝트에 공통인 규칙(응답 언어, 메모리, git, 위임, 검증, 브라우저, Orca)은 `guideline` 서버에서 받은 스택(`.ruler/<스택>/`)이 갖는다. 규칙의 상세는 전부 `docs/guides/` 의 정본이 갖는다.

- 응답·커밋 메시지·문서는 **한국어**로 쓴다. 예외는 사용자 공개 문서(루트 `README.md`, `docs/manual/`,
  `packages/*/README.md`)다 — 영어가 원본이고 한국어(`README.ko.md`, `docs/manual/ko/`)는 번역본이다.
  `CHANGELOG.md`·`CONTRIBUTING.md` 는 영어로만 둔다. 규칙은 `public-docs` 스택 「영어가 원본이고, 번역본은
  원본과 파일 이름·구조·섹션 순서가 같다」 가 갖는다.
- 임시 파일은 저장소 밖(세션 스크래치 디렉터리)에 만든다. 저장소 안에 흘리지 않는다.

---

## 문서를 새로 만들 때 — 갈래를 먼저 정한다

**`docs/` 바로 아래에는 문서를 만들지 않는다.** 네 갈래 중 하나를 골라 그 안에 만든다.
고르는 질문은 하나다 — **「이 문서는 언젠가 지우는가?」**

| 갈래 | 무엇이 들어가나 | 수명 |
|---|---|---|
| **`docs/guides/`** | **규칙·가이드·정본.** 「이럴 때는 이렇게 한다」와 「어기면 무엇이 조용히 깨지는가」 | **계속 산다.** 규칙이 바뀌면 옛 규칙을 지우고 새 규칙만 남긴다 |
| **`docs/ops/`** | **끝나면 지우는 것.** 열려 있는 제품 결정·반영 절차·체크리스트·과도기 참고 자료 | **일이 끝나면 지운다.** 그때 살아남을 규칙이 있으면 `guides/` 로 올리고 나머지는 걷는다 |
| **`docs/manual/`** | **제품 사용자용 매뉴얼** 네 편(설치·운영, 사용자 가이드, CLI, 로컬 모드)을 언어 폴더(`en/` 원본, `ko/` 번역본)마다 둔다 | 산다. **개발자용이 아니다** — 기능을 바꾸면 여기도 함께 고친다 |
| **`docs/superpowers/`** | **이력.** `specs/`(설계 문서)·`plans/`(사이클 중 작업 문서) | `specs/` 는 남는다. 다만 **이력이라 연대기 금지의 예외**이고 **지금 참인 규칙의 근거로 인용하지 마라** |

- ⚠️ **`ops/` 문서를 규칙의 정본으로 삼지 마라.** 지워질 문서를 코드 주석이 가리키면 그 인용이 조용히
  죽는다. 코드가 가리켜야 하는 것은 **`guides/` 의 절 제목**이다.
- ⚠️ **갈래가 애매하면 `ops/` 로 시작한다.** 규칙으로 굳으면 그때 `guides/` 로 올린다 —
  반대 방향(정본이었다가 지워지는 것)이 훨씬 비싸다.
- **계획서(`plans/`)는 사이클이 끝나 main 에 병합되면 지운다.** 결정의 근거는 `specs/` 가, 결과는
  코드와 `git log` 가 들고 있어 계획서만 남으면 순수 부채다.

---

## 에이전트 기본

### 게시본과 origin/main 이 갈리면 릴리스할지 묻는다 — 자동으로 릴리스하지 않는다

게시물에 들어가는 변경이 `origin/main` 에 올라가 공개 npm 의 최신 게시본과 차이가 생기면, 버전을 올리거나
태그를 밀기 전에 사용자에게 릴리스할지 묻는다.

- **Why:** 기능 여럿을 모아 한 번에 낼지는 사용자가 정한다. 에이전트가 스스로 내면 모으려던 것이 쪼개져
  나가고, 공개 레지스트리에 올린 버전은 되돌리기 어렵다.
- **How to apply:** 무엇이 게시물 차이인지, 판정 명령, 물을 때 보여 줄 것은
  [docs/guides/release.md](docs/guides/release.md) 「릴리스할지는 사용자에게 묻는다」를 따른다.

---

## Git 작업 규칙 (ERDD 한정)

최상위 체크아웃에서 브랜치를 갈아타지 않는 것, 작업 트리를 쓸어 담지 않는 것은 `base` 스택의 `01-git.md` 가 갖는다. 아래는 ERDD 에서 더하는 것이다.

- **최상위의 기준 상태는 진행 중인 주 트랙 브랜치 하나를 물고 있는 것이다**(`main` 이 아니어도 된다). main 머지 후 최상위를 `main` 으로 되돌리는 것은 정상 절차다.
- **경로 지정 커밋을 쓴다** — index 를 거치지 않고 지정한 경로만 커밋한다.
  ```bash
  git commit -m "..." -- <경로1> <경로2>
  ```
  **새로 만든(untracked) 파일은 「pathspec 이 일치하지 않는다」로 실패한다** —
  `git add <경로> && git commit -m "..." -- <경로>` 로 한 명령에 붙인다.
  ⚠️ **추적에서 빼기(`git rm --cached`)는 경로 지정 커밋으로 하지 마라.** 작업 트리에 파일이 남아 있으면
  경로 지정 커밋은 그 파일을 다시 실어 삭제가 빠진다. `git rm --cached <경로>` 뒤
  `git diff --cached --name-status` 로 삭제 하나만 stage 된 것을 보고 경로 없이 `git commit` 한다.
- **`add` 와 `commit` 사이에 틈을 두지 마라.** index 는 저장소 전체가 공유하는 단일 자원이라, 스테이징해 두고 다른 일을 하면 다른 작업의 `add -A`/`commit -a` 에 내 staged 파일이 딸려 들어간다.
- `.idea/*` 와 루트 `.env` 는 커밋하지 않는다(워킹트리에 항상 `.idea` 노이즈가 있다).
- 커밋 메시지는 한국어로 쓰고, 말미에 트레일러 2줄을 붙인다.
  ```
  Co-Authored-By: Claude <노출용 이름> <noreply@anthropic.com>
  Claude-Session: <세션 URL>
  ```

## 워크트리 작업 (ERDD 한정)

**코드 변경 작업은 항상 워크트리에서 한다. 병렬 작업이든 단일 작업이든 예외 없다.**

- **Orca 가 running 이면 `orca worktree create --name <작업명> --base-branch main --json` 으로 만든다** —
  `.ruler/base/orca/05-switch.md` 「Orca 가 살아 있으면 워크트리도 Orca 로 만든다」. 아래 `git worktree add` 는
  Orca 가 없을 때의 경로다.
- **위치는 `.worktrees/<브랜치-슬러그>/`, 기준 브랜치는 로컬 `main` 을 명시한다.**
  ```bash
  git worktree add -b feat/<작업명> .worktrees/feat-<작업명> main
  ```
  생략하면 진행 중인 주 트랙 위에 얹히고, `origin/main` 을 쓰면 뒤처진 옛 커밋을 잡는다.
- **워커 띄우기·제출 확인·정리·병렬 트랙의 절차는 전부
  [docs/guides/worktree-workflow.md](docs/guides/worktree-workflow.md) 에 있다.**
  포트·격리 DB 할당표는 [docs/guides/setup.md](docs/guides/setup.md).
- ⚠️ **브리프 주입의 성공 응답은 「전송」까지만 보증한다.** 제출은 `terminal read` 로 눈으로 확인한다 —
  `Ctx Used: 0.0%` 면 무조건 미제출이다. **긴 한국어 브리프는 파일 경유가 기본이다.**
- ⚠️ **워커에게 보내는 문자열을 셸이 한 번도 해석하지 않게 해라.** zsh 는 큰따옴표 안에서도 백틱을
  실행하고, 따옴표 없는 heredoc 은 `$`·백틱·글롭·`!` 를 전부 해석한다 — **오류 없이 조용히 짧아진다.**

---

## 문서 작성 규약

정본은 [docs/guides/doc-conventions.md](docs/guides/doc-conventions.md) 다. 요지 둘만 여기 남긴다.

- **문서에 연대기를 적지 마라.** 날짜·커밋 해시·「전에는 이랬다」·「어느 사이클이 고쳤다」는 git 이
  갖는다. 문서에는 **지금 참인 규칙**과 **어기면 무엇이 조용히 깨지는가**만 적는다.
  예외는 `docs/superpowers/` 뿐이다.
- **`파일:줄번호` 로 인용하지 마라.** 한 줄만 바뀌어도 조용히 거짓이 된다. **파일 이름과 절 제목·
  함수명·테스트 이름**으로 가리켜라. 같은 규칙을 두 문서에 적지 마라 — 사본에는 정본을 가리키는
  한 줄만 남기고 **금지와 증상은 정본이 갖는다.**



<!-- Source: .ruler/public-docs/99-reference.md -->

# public-docs 참조 지침

아래 작업을 할 때는 **시작하기 전에** 그 파일을 읽는다. 이 규칙들은 상시 지침에 없다.

| 언제 | 읽을 파일 |
| --- | --- |
| README 를 새로 쓰거나 섹션을 더하거나 고칠 때 | `docs/guideline/public-docs/00-readme.md` |
| README 나 사용자 문서에 스크린샷·GIF·다이어그램을 넣거나 바꿀 때 | `docs/guideline/public-docs/01-images.md` |
| 사용자 문서(docs/manual/)를 만들거나 README 에서 내용을 나눠 옮길 때 | `docs/guideline/public-docs/02-manual.md` |
| 번역 문서를 만들거나, 영어 원본 문서를 고치거나, 문서 언어를 추가할 때 | `docs/guideline/public-docs/03-i18n.md` |
| README 나 사용자 문서의 문장·코드 블록·링크를 쓰거나 번역할 때 | `docs/guideline/public-docs/04-style.md` |
| README 에 후원 섹션을 넣거나 .github/FUNDING.yml 을 만들 때 | `docs/guideline/public-docs/05-support.md` |
| 새 저장소의 README.md 나 README.<lang>.md 를 처음 만들 때 | `docs/guideline/public-docs/06-readme-template.md` |
| 릴리스하거나 저장소를 공개하기 전, README·사용자 문서를 크게 고친 뒤 | `docs/guideline/public-docs/07-release-check.md` |



<!-- Source: .ruler/public-docs/override.md -->

# public-docs 바꿈 (ERDD)

## README 가 길어지면 사용자 문서는 `docs/manual/` 아래 언어 폴더로 나눈다

바꾸는 절: `public-docs/02-manual.md` 「README 가 길어지면 사용자 문서는 `docs/manual/` 아래 언어 폴더로 나눈다」

언어 폴더(`docs/manual/en/` 원본, `docs/manual/ko/` 번역본)·`docs/manual/README.md`(언어 선택 + 목차)·`docs/manual/glossary.md`·`docs/manual/images/` 는 원본 절대로 둔다. 다르게 하는 것은 언어 폴더 **안**이다 — 원본 절 파일 트리의 `getting-started.md`·`how-to/`·`configuration.md`·`reference.md`·`troubleshooting.md` 대신, 언어 폴더마다 아래 네 편을 이 파일 이름 그대로 둔다.

| 파일 | 다루는 것 |
| --- | --- |
| `local-guide.md` | 로컬 모드 — 서버 없이 쓰는 길을 처음부터 끝까지 |
| `user-guide.md` | 브라우저 에디터의 기능별 레퍼런스 |
| `cli-guide.md` | `erdd` 명령 레퍼런스·파일 포맷·충돌 처리·CI |
| `install.md` | ERDD 서버 설치·운영 |

네 편을 더하거나 나누거나 이름을 바꾸지 않는다. 바꿔야 하면 사용자에게 확인한 뒤 이 절을 고친다. 기능을 바꿀 때 네 편 중 무엇을 함께 고치는지는 `.ruler/90-reference.md` 「제품 동작·화면 문구를 바꿨을 때 — 매뉴얼을 함께 고친다」 가 갖는다.

- **Why:** 네 편은 서로를 상대 링크로 수십 번 가리키고, `packages/cli/scripts/bundle-docs.mjs` 가 이 네 이름을 언어 폴더마다 찾아 npm 패키지에 동봉한다. 이름을 바꾸거나 나누면 문서끼리의 링크, 패키지 README 의 동봉 문서 링크, 동봉 검사가 함께 깨진다.
- **How to apply:** 새 내용은 네 편 중 목적이 맞는 문서의 절로 넣는다. 원본 절의 나머지(README 는 입구이고 매뉴얼은 상세 안내, 목표별 안내 폴더 이름은 `how-to/`, README 의 Documentation 섹션은 `docs/manual/<lang>/` 문서만 링크)는 따른다.

## 문서마다 목적이 하나이고, 위에 요약을, 아래에 다음 문서를 둔다

바꾸는 절: `public-docs/02-manual.md` 「문서마다 목적이 하나이고, 위에 요약을, 아래에 다음 문서를 둔다」

원본 절의 다섯 문서(`getting-started`·`how-to/<topic>`·`configuration`·`reference`·`troubleshooting`)로 나누지 않는다. 네 편의 목적은 「README 가 길어지면 사용자 문서는 `docs/manual/` 아래 언어 폴더로 나눈다」 의 표가 정한다. 한 편 안에 처음 해 보기·레퍼런스·문제 해결이 함께 들어가도 된다 — 그때는 절 제목으로 목적을 가른다.

각 문서 맨 위의 한 문장 요약과 대상 독자, 맨 아래의 다음에 읽을 문서 링크는 원본 절대로 둔다.

- **Why:** 사용자가 지금의 네 편을 유지하기로 정했다. 다섯 문서로 재편하면 「README 가 길어지면 사용자 문서는 `docs/manual/` 아래 언어 폴더로 나눈다」 의 바꿈이 지키는 링크와 동봉 구조가 깨진다.
- **How to apply:** 새 내용을 쓸 때는 다섯 문서 중 하나를 고르는 대신 네 편 중 하나와 그 안의 절을 고른다.

## 코드·링크·강조는 정한 문법으로 쓴다

바꾸는 절: `public-docs/04-style.md` 「코드·링크·강조는 정한 문법으로 쓴다」

원본 절의 세 항목을 이 프로젝트의 사용자 문서에 맞게 좁힌다. 나머지(코드 블록 언어 지정, 코드 안 주석은 번역본에서도 영어, 인라인 코드, 링크, GitHub 알림 문법)는 원본 절대로 둔다.

- **강조:** 화면 문구를 굵게 인용하는 레퍼런스 문서(`user-guide.md`·`cli-guide.md` 등)에서는 UI 이름의 굵게(`04-style.md` 「한 문장에 한 내용, 같은 대상에는 같은 이름을 쓴다」 의 **Save** 표기)를 단락당 굵게 1회 상한에 세지 않는다. 단락 첫머리에서 그 단락의 갈래를 밝히는 라벨 굵게(`**무엇** —`, `**어떻게 — 멤버 추가** —`, `**원인:**`)와 라틴 문자로 된 화면 문구·키 이름(`ASC`, `Enter`)도 세지 않는다. 그 밖의 강조 굵게는 원본대로 한 단락에 한 번 이하다.
- **코드 블록:** `$` 프롬프트로 명령을 표시한 실물 전사 블록은 명령과 출력을 한 블록에 둔다. README 의 설치·빠른 시작처럼 독자가 복사해 그대로 실행하는 단계 블록은 원본대로 프롬프트 기호 없이 명령만 담는다.
- **목록 안의 경고:** GitHub 은 목록 항목 안의 알림(`> [!WARNING]`)을 그리지 않는다. 목록 항목 안의 경고는 `⚠️ **첫 문장.**` 으로 쓰고, 목록과 떨어져도 되는 경고만 목록 밖의 `> [!WARNING]` 으로 옮긴다.

- **Why:** 화면 레퍼런스는 단락마다 버튼·메뉴 이름이 여럿 나온다. UI 이름 굵게를 상한에 세면 UI 이름 표기와 강조 둘 중 하나를 버려야 한다. 전사 블록은 CLI 가 실제로 낸 출력을 그대로 인용한 것이라(`.ruler/90-reference.md` 「제품 동작·화면 문구를 바꿨을 때 — 매뉴얼을 함께 고친다」), 나누면 어느 출력이 어느 명령의 것인지가 흐려지고 영어 원본과 번역본의 블록 대응도 갈린다.
- **How to apply:** 대가는 전사 블록을 통째로 복사하면 `$` 와 출력 줄까지 실행된다는 것이다. 그 몫은 `$` 표기가 대신한다 — 전사 블록의 명령 줄에는 반드시 `$` 를 붙여 출력 줄과 가른다. `$` 가 없는 블록은 전사 블록이 아니므로 원본대로 명령과 출력을 나눈다.



<!-- Source: .ruler/ruler/00-sources.md -->

# ruler 소스와 생성물

## 지침 소스는 `.guideline/`·프로젝트 `.ruler/*.md`·`ruler.project.toml` 이고, 에이전트가 읽는 파일은 생성물이다

| 구분 | 파일 |
| --- | --- |
| 받은 사본(커밋, 직접 고치지 않음) | `.guideline/`(`rules/<스택 경로>/`, `skills/`, `agents/`, `mcp/`) |
| 프로젝트 소스(수정 대상) | `.ruler/*.md`(예: `.ruler/50-project.md`), 바꿈 `.guideline/overrides/<스택 경로>/` |
| 설정(수정 대상) | `.ruler/ruler.project.toml` |
| `guideline apply` 의 생성물(gitignore) | `.ruler/<스택 경로>/`, `.ruler/guideline.md`, `.ruler/skills/`, `.ruler/agents/`, `.ruler/ruler.toml`, `docs/guideline/` |
| ruler 의 생성물(gitignore) | `AGENTS.md`(Claude Code 도 이것을 읽는다), 에이전트별 설정·스킬 경로(`.codex/config.toml`, `.claude/`, `.agents/`, `.mcp.json` 등), 이들의 `.bak` |

생성물에 지침을 써 넣지 않는다. 지침을 고치려면 소스를 고치고 `guideline apply` 를 돌린다(ruler 까지 돈다).

`.guideline/` 의 사본은 지침 서버에서 받은 것이다. 직접 고치지 않는다 — 고칠 것은 `guideline propose` 로 올리고(에이전트는 `guideline-export` 스킬), 이 프로젝트에만 다르게 할 것은 바꿈에 쓴다. 직접 고친 사본은 다음 `guideline update` 에서 건너뛰어지거나 원본과 조용히 갈라진다.

- **Why:** 생성물은 다음 apply 에서 통째로 덮어써진다. `.ruler/<스택>/` 이나 `ruler.toml` 을 고치면 apply 한 번에 사라지고, 생성물이 소스로 다시 읽히는 설정이면 apply 마다 자기 자신을 덧붙여 중복 헤더로 오염된다.
- **How to apply:** 어떤 파일이 생성물인지 헷갈리면 `.gitignore` 의 두 블록을 본다. 블록 안에 있으면 생성물이다. ruler 설정(에이전트, `output_path`, `nested`, 프로젝트가 직접 쓰는 MCP 서버)은 `.ruler/ruler.project.toml` 에 쓴다.

## Claude Code 도 `AGENTS.md` 를 읽게 하고 저장소에 `CLAUDE.md` 를 두지 않는다

`.ruler/ruler.project.toml` 의 `[agents.claude]` 에 `output_path = "AGENTS.md"` 를 두어 생성물을 `AGENTS.md` 한 벌로 만든다(세팅은 `docs/guideline/ruler/SETUP.md`). 저장소 안에 `CLAUDE.md`·`.claude/CLAUDE.md`·`CLAUDE.local.md` 를 만들지 않는다. `/init` 등이 만들었으면 지운다.

- **Why:** Claude Code 는 작업 디렉터리나 그 위에 이 세 파일 중 하나라도 있으면 `AGENTS.md` 를 읽지 않고 그 파일만 읽는다. 하나만 남아도 ruler 지침 전체가 경고 없이 빠진다. `~/.claude/CLAUDE.md` 는 이 판정에 들지 않아 함께 읽힌다.
- **How to apply:** 개인 지침은 `CLAUDE.local.md` 대신 `~/.claude/CLAUDE.md` 에 쓴다. 지침이 안 먹는 것 같으면 `/memory` 목록에 `AGENTS.md` 경로가 있는지, `claude --version` 이 v2.1.281 이상인지 본다.

## `guideline-manage` 와 ruler 는 devDependency 로 고정하고 설치본으로 부른다

`pnpx @intellectronica/ruler apply` 가 아니라 `pnpm exec guideline apply` 로 부른다(또는 그것을 감싼 패키지 스크립트). `prepare` 는 `guideline apply` 를 부른다.

- **Why:** `pnpx` 는 `pnpm dlx` 의 별칭이라 `node_modules` 를 무시하고 부를 때마다 레지스트리의 **최신본**을 받는다. 사람과 시점마다 다른 ruler 가 생성물을 만들게 된다. 설치본으로 부르면 lockfile 이 버전의 단일 원천이 되고, 설치가 안 됐으면 조용히 다른 버전을 쓰는 대신 실패한다. `prepare` 가 `ruler apply` 만 부르면 클론과 새 워크트리에서 `.ruler/<스택>/`·`ruler.toml` 이 없는 채로 ruler 가 돌아, 공용 지침이 빠진 `AGENTS.md` 와 모든 에이전트 몫의 파일이 생긴다.
- **How to apply:** `package.json` 의 `devDependencies` 에 `guideline-manage` 와 `@intellectronica/ruler` 를 넣고 `"prepare": "guideline apply"` 로 둔다. `package.json` 이 없는 저장소는 셋업 단계(Orca 면 `orca.yaml` 의 `scripts.setup`)에서 `guideline apply` 를 부른다.

## `guideline apply` 는 저절로 돌지 않는다 — 소스를 고친 턴과 새 체크아웃 직후에 직접 돌린다

`prepare` 스크립트에 걸어 둔 apply 는 **install 할 때만** 돈다. 소스를 고쳤다고 돌지 않는다. 새로 클론했거나 새 워크트리를 만든 직후에는 생성물이 하나도 없다.

- **Why:** 생성물은 gitignore 되어 `git status` 에 뜨지 않는다. 안 돌려도 경고가 없고 리뷰에도 안 걸리므로, 다른 에이전트와 다음 세션이 낡은 지침을 최신인 줄 알고 주입받는다. 원칙과 나머지 근거는 `base` 스택 「생성물을 직접 편집하지 않는다」 절.
- **How to apply:** git 루트에서 apply 를 돌린 뒤 `git status` 를 본다. 생성물은 ignore 되므로 **추적 파일 변경이 없어야 정상**이다(생성물 경로가 새로 생겼으면 `.gitignore` 블록만 바뀐다). 소스 변경만 커밋한다. `ruler apply` 만 따로 돌리지 않는다 — 조합 없이 돌면 위 Why 의 고장이 난다.
  ```bash
  pnpm exec guideline apply
  git status
  ```

## `.gitignore` 의 도구 블록은 손으로 고치지 않는다

생성물은 커밋하지 않고, `.gitignore` 의 `# START guideline generated files` … `# END guideline generated files` 블록과 `# START Ruler Generated Files` … `# END Ruler Generated Files` 블록이 가린다. 두 블록은 apply 가 갱신한다.

- **Why:** apply 가 블록 안을 다시 쓰므로 손으로 넣은 줄은 다음 apply 에서 사라진다.
- **How to apply:** 새 생성물 경로를 가려야 하면 소스나 `ruler.project.toml` 을 고치고 apply 를 돌려 블록이 스스로 바뀌게 한다. 생성물이 아닌 파일을 가려야 하면 블록 **바깥**에 적는다. 나만 쓰는 파일은 `.gitignore` 대신 `"$(git rev-parse --git-common-dir)/info/exclude"` 에 쓴다.



<!-- Source: .ruler/ruler/99-reference.md -->

# ruler 참조 지침

아래 작업을 할 때는 **시작하기 전에** 그 파일을 읽는다. 이 규칙들은 상시 지침에 없다.

| 언제 | 읽을 파일 |
| --- | --- |
| 하위 디렉터리의 ruler 지침을 만들거나 옮기거나 지울 때 | `docs/guideline/ruler/01-nested.md` |
| 에이전트 지침이나 참조 문서를 새로 쓰거나 옮길 때 | `docs/guideline/ruler/02-documents.md` |



<!-- Source: .ruler/ruler/override.md -->

# ruler 바꿈 (ERDD)

## `AGENTS.md` 만은 생성물이지만 커밋한다

바꾸는 절: `ruler/00-sources.md` 「지침 소스는 `.guideline/`·프로젝트 `.ruler/*.md`·`ruler.project.toml` 이고, 에이전트가 읽는 파일은 생성물이다」

| 구분 | 파일 |
| --- | --- |
| 받은 사본(커밋, 직접 고치지 않음) | `.guideline/`(`rules/<스택 경로>/`, `skills/`, `agents/`, `mcp/`) |
| 프로젝트 소스(수정 대상) | `.ruler/*.md`(예: `.ruler/project.md`), 바꿈 `.guideline/overrides/<스택 경로>/` |
| 설정(수정 대상) | `.ruler/ruler.project.toml` |
| `guideline apply` 의 생성물(gitignore) | `.ruler/<스택 경로>/`, `.ruler/guideline.md`, `.ruler/skills/`, `.ruler/agents/`, `.ruler/ruler.toml`, `docs/guideline/` |
| ruler 의 생성물 | `AGENTS.md`(**커밋한다**. Claude Code 도 이것을 읽는다), 에이전트별 설정·스킬 경로(`.codex/config.toml`, `.claude/`, `.agents/`, `.mcp.json` 등. gitignore), 이들의 `.bak` |

생성물에 지침을 써 넣지 않는다. 지침을 고치려면 소스를 고치고 `guideline apply` 를 돌린다(ruler 까지 돈다).

**생성물 중 `AGENTS.md` 하나만 git 에 추적한다.** `.gitignore` 의 Ruler 블록에 `/AGENTS.md` 가 있어도 이미 추적 중인 파일이라 ignore 가 듣지 않는다. 나머지 생성물은 커밋하지 않고, 루트 `package.json` 의 `prepare`(`guideline apply`)가 `pnpm install` 때 만든다.

`.guideline/` 의 사본은 지침 서버에서 받은 것이다. 직접 고치지 않는다 — 고칠 것은 `guideline propose` 로 올리고(에이전트는 `guideline-export` 스킬), 이 프로젝트에만 다르게 할 것은 바꿈에 쓴다.

- **Why:** 생성물은 다음 apply 에서 통째로 덮어써진다. `AGENTS.md` 를 추적하는 것은 `pnpm install` 전의 새 클론·새 워크트리에서도 에이전트가 지침을 받게 하려는 것이다 — 그 시점에는 `prepare` 가 아직 돌지 않았다.
- **How to apply:**
  - 어떤 파일이 생성물인지 헷갈리면 `.gitignore` 의 두 블록을 본다. 블록 안에 있으면 생성물이다.
  - `AGENTS.md` 를 손으로 고치지 않는다. 추적 파일이라 손으로 고친 것도 커밋에 실리고, 다음 apply 가 조용히 되돌린다.
  - 새 생성물 경로가 추적되고 있으면(`git ls-files` 에 나오면) `git rm --cached` 로 뺀다. `AGENTS.md` 만 예외다.

## `guideline apply` 는 저절로 돌지 않는다 — 소스를 고친 턴과 새 체크아웃 직후에 직접 돌리고 바뀐 `AGENTS.md` 를 함께 커밋한다

바꾸는 절: `ruler/00-sources.md` 「`guideline apply` 는 저절로 돌지 않는다 — 소스를 고친 턴과 새 체크아웃 직후에 직접 돌린다」

`prepare` 스크립트에 걸어 둔 apply 는 **install 할 때만** 돈다. 소스를 고쳤다고 돌지 않는다.

- **Why:** `AGENTS.md` 밖의 생성물은 gitignore 되어 `git status` 에 뜨지 않는다. 안 돌려도 경고가 없고 리뷰에도 안 걸리므로, 다른 에이전트와 다음 세션이 낡은 지침을 최신인 줄 알고 주입받는다. 원칙과 나머지 근거는 `base` 스택 「생성물을 직접 편집하지 않는다」 절.
- **How to apply:** git 루트에서 apply 를 돌린 뒤 `git status` 를 본다. **바뀌는 추적 파일은 `AGENTS.md` 뿐이어야 정상이다**(생성물 경로가 새로 생겼으면 `.gitignore` 블록도 바뀐다). 소스 변경과 바뀐 `AGENTS.md` 를 같은 커밋에 싣는다. 그 밖의 추적 파일이 바뀌었으면 생성물이 추적되고 있는 것이다 — 위 절대로 추적에서 뺀다. `ruler apply` 만 따로 돌리지 않는다.
  ```bash
  pnpm exec guideline apply
  git status
  ```



<!-- Source: .ruler/web/99-reference.md -->

# web 참조 지침

아래 작업을 할 때는 **시작하기 전에** 그 파일을 읽는다. 이 규칙들은 상시 지침에 없다.

| 언제 | 읽을 파일 |
| --- | --- |
| 웹 서비스를 새로 공개하거나, 라우트·API·CLI·인증 방식을 바꿀 때 | `docs/guideline/web/00-llms-txt.md` |
