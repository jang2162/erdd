# 프로젝트 파일을 `.erdd/` 하나로 모은다 — 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** CLI 프로젝트의 `erdd.config.yaml`·`erdd/`·`.erdd/`·`erdd-lib/` 를 `.erdd/{config.yaml, model/, lib/, local/}` 로 옮긴다.

**Architecture:** 경로는 상수 셋에서만 나온다 — core `TREE_ROOT`, CLI `CONFIG_FILE`·`STATE_DIR`. 모델 하위 경로(`layout.yaml`·`changes/`·`snapshots/`)는 `TREE_ROOT` 에서 조립해 문자열 `'erdd/…'` 을 따로 두지 않는다. 옛 구조 호환은 없다.

**Tech Stack:** TypeScript, vitest, pnpm workspace (`packages/core`, `packages/cli`).

**Spec:** `docs/superpowers/specs/2026-11-09-erdd-dir-consolidation-design.md`

## Global Constraints

- 경로 값: `TREE_ROOT = '.erdd/model'`, `CONFIG_FILE = '.erdd/config.yaml'`, `STATE_DIR = '.erdd/local'`. 사전 배포 파일 권장 자리는 `.erdd/lib/`.
- `ensureGitignore` 가 넣는 줄은 정확히 `.erdd/local/`.
- 옛 경로 감지·자동 이전·폴백 읽기를 넣지 않는다(스펙 비목표). 예외는 Task 1 의 `.gitignore` 경고 하나.
- 버전 올림·태그·게시는 하지 않는다. ⚠️ 다만 core 가 바뀌므로 **다음 릴리스 때 `@erdd/core` 는 0.6.0 이상(minor)** 이어야 한다 — cli 0.7.0 은 `^0.5.1` 로 core 를 받으므로 0.5.x 패치로 내면 옛 cli 가 새 경로를 쓰기 시작한다. CHANGELOG 에 breaking 으로 적는다.
- `.env` 를 로드해 `pnpm verify` 를 돌리지 않는다(개발 DB 삭제). 이 작업은 core·cli 테스트만 필요하다.
- `pnpm -s -r typecheck` 는 출력 없이 종료코드만 1 일 수 있다 — 종료코드를 본다. 테스트는 실행 개수를 보고에 적는다.
- 문서 규약: `docs/guides/doc-conventions.md`(연대기 금지, `파일:줄번호` 금지). 매뉴얼은 en 원본을 먼저, 같은 커밋 묶음에서 ko 번역본.

## Review Focus

1. **옛 `init` 이 남긴 `.gitignore` 의 `.erdd/` 줄** — 그대로 두면 `config.yaml`·`model/` 이 조용히 커밋에서 빠진다. `ensureGitignore` 가 그 줄을 보면 stderr 로 경고해야 한다(Task 1 테스트).
2. **빈 디렉터리에서 `init --local`** — `.erdd/` 가 없을 때 `config.yaml` 쓰기가 ENOENT 로 죽지 않아야 한다(Task 1 테스트).
3. **`erdd serve` 저장 중 자기 감시** — 서버가 `.erdd/local/draft.json` 을 쓸 때 감시가 「외부 변경」으로 반응하면 안 된다. 감시는 `.erdd/model/`(재귀)과 `.erdd/config.yaml` 만 본다(Task 1 테스트).
4. **`dict pull --file .erdd/local/x.erdd-lib.yaml`** — gitignore 폴더라 다른 체크아웃에 없다. 거절해야 한다. `.erdd/lib/x.erdd-lib.yaml` 은 받아야 한다(Task 1 테스트).
5. **문서에 남은 옛 경로** — 매뉴얼·스킬·README 에 `erdd.config.yaml`·`erdd/`·`erdd-lib/` 가 남으면 사용자가 옛 자리에 파일을 만든다. Task 3 끝의 grep 이 0 이어야 한다.

---

### Task 1: 경로 상수를 바꾸고 CLI 동작을 새 구조에 맞춘다

core 와 cli 를 한 태스크로 묶는다 — `TREE_ROOT` 만 바꾸면 cli 테스트가 전부 깨져 중간 상태를 검증할 수 없다.

**Files:**
- Modify: `packages/core/src/file-format.ts` (`TREE_ROOT`)
- Modify: `packages/cli/src/config.ts` (`CONFIG_FILE`, `STATE_DIR`, `ensureGitignore`, config 쓰기의 `mkdir`)
- Modify: `packages/cli/src/local/store.ts` (`LAYOUT_FILE`, 오류 경로 `'erdd/'`), `local/changes.ts` (`CHANGES_DIR`), `local/snapshots.ts` (`SNAPSHOTS_DIR`), `local/watch.ts` (감시 대상), `local/server.ts` (경고 문구)
- Modify: `packages/cli/src/commands/dict-file.ts` (`subscriptionPath`)
- Modify: 사용자 문구에 옛 경로가 박힌 곳 — `main.ts` 도움말, `plan.ts`, `commands/export.ts`, `commands/import.ts`, `dict-file.ts`. 문구는 `${CONFIG_FILE}`·`${TREE_ROOT}/`·`${STATE_DIR}/` 를 끼워 만든다
- Modify: 옛 경로 리터럴을 쓰는 테스트(core·cli 의 `*.test.ts` 약 27개 파일) — 가능하면 리터럴 대신 상수를 import 한다
- Test: `packages/cli/src/config.test.ts`, `packages/cli/src/commands/dict-file.test.ts`, `packages/cli/src/local/watch.test.ts`, `packages/cli/src/commands/init.test.ts`

**Interfaces:**
- Produces: `TREE_ROOT = '.erdd/model'`(core export 그대로), `CONFIG_FILE = '.erdd/config.yaml'`, `STATE_DIR = '.erdd/local'`, `LAYOUT_FILE = \`${TREE_ROOT}/layout.yaml\``, `CHANGES_DIR = \`${TREE_ROOT}/changes\``, `SNAPSHOTS_DIR = \`${TREE_ROOT}/snapshots\``. 이름과 export 위치는 지금 그대로다.

- [ ] **Step 1: 실패하는 테스트를 쓴다**

`config.test.ts`:
- `ensureGitignore adds .erdd/local/ once` — 빈 `.gitignore` 에 두 번 호출 → 내용이 정확히 `.erdd/local/\n`.
- `ensureGitignore warns when a line ignores the whole .erdd directory` — `.gitignore` 가 `node_modules/\n.erdd/\n` 일 때 stderr 에 `.erdd/` 와 `.erdd/local/` 를 모두 담은 경고 한 줄이 나가고, 기존 줄은 지우지 않고 `.erdd/local/` 만 덧붙는다. 같은 판정을 `.erdd`·`/.erdd`·`/.erdd/` 에도 표 테스트로.
- `writeConfig creates .erdd/ when it does not exist` — 빈 임시 디렉터리에서 config 쓰기 → `.erdd/config.yaml` 존재.

`dict-file.test.ts` (`subscriptionPath`):
- `.erdd/lib/std.erdd-lib.yaml` → 그대로 반환.
- `.erdd/model/std.erdd-lib.yaml`·`.erdd/model` → `USAGE`.
- `.erdd/local/std.erdd-lib.yaml`·`.erdd/local` → `USAGE`, 문구에 `.erdd/local/` 과 「다른 체크아웃」이 들어간다.

`watch.test.ts`:
- `.erdd/model/tables/A.yaml` 쓰기 → 콜백 호출.
- `.erdd/config.yaml` 쓰기 → 콜백 호출.
- `.erdd/local/draft.json` 쓰기 → 콜백 **미호출**(정해진 대기 시간 뒤 확인 — 기존 watch 테스트의 대기 방식을 따른다).

`init.test.ts`:
- `init --local in an empty directory writes .erdd/config.yaml and .gitignore` — 루트에 `erdd.config.yaml` 이 **없고**, `.gitignore` 에 `.erdd/local/` 이 있다.

- [ ] **Step 2: 새 테스트가 실패하는지 본다**

Run: `pnpm -C packages/cli exec vitest run src/config.test.ts src/commands/dict-file.test.ts src/local/watch.test.ts src/commands/init.test.ts`
Expected: 새로 쓴 테스트들이 FAIL(경로 불일치·경고 없음).

- [ ] **Step 3: 상수와 동작을 바꾼다**

- 위 Interfaces 의 값으로 상수를 바꾸고, 모델 하위 경로는 `TREE_ROOT` 에서 조립한다.
- `ensureGitignore`: 목표 줄 `${STATE_DIR}/` 가 없으면 덧붙인다. 트림한 줄이 `.erdd`·`.erdd/`·`/.erdd`·`/.erdd/` 중 하나면 `note()` 로 경고한다(줄을 고치거나 지우지 않는다). 함수 주석의 「기존 내용은 건드리지 않는다」는 유지.
- config 를 쓰는 자리는 `dirname(CONFIG_FILE)` 을 `mkdir({ recursive: true })` 한 뒤 쓴다.
- `subscriptionPath`: `TREE_ROOT` 거절에 더해 `STATE_DIR` 과 그 하위도 거절한다.
- `watch.ts`: `join(cwd, 'erdd')`·`'erdd/tables'`·`'erdd.config.yaml'` 을 `TREE_ROOT`·`${TREE_ROOT}/tables`·`CONFIG_FILE` 로. 루트 감시로 config 를 잡던 폴백은 이제 `.erdd/` 를 보게 되는데, 이때 `local/` 아래 이벤트는 걸러야 한다(Step 1 의 draft.json 테스트가 이것을 잡는다). 비재귀 폴백 경로를 쓰는 플랫폼 분기가 있으면 같은 규칙을 적용한다.
- 문구 속 옛 경로를 상수 보간으로 바꾼다. 주석 속 옛 경로도 새 경로로 고친다.

- [ ] **Step 4: 기존 테스트의 옛 경로를 고친다**

Run: `grep -rnE "'erdd/|\`erdd/|\"erdd/|erdd\.config\.yaml|'\.erdd'|\.erdd/(base|sync|credentials|draft|snapshots)" packages/core/src packages/cli/src`
Expected: 고친 뒤 출력 0줄(주석 포함). 리터럴은 가능하면 상수 import 로 바꾼다.

- [ ] **Step 5: 전부 통과하는지 본다**

Run: `pnpm -C packages/core test && pnpm -C packages/cli test && pnpm -C packages/core typecheck; echo core=$?; pnpm -C packages/cli typecheck; echo cli=$?; pnpm -C apps/web typecheck; echo web=$?`
Expected: 두 패키지 모두 실패 0, 실행 개수가 변경 전과 같거나 많다(변경 전 개수를 Step 1 전에 한 번 재 둔다). 종료코드 셋 다 0.

- [ ] **Step 6: 포맷·린트 후 커밋**

```bash
pnpm fmt && pnpm lint
git add <바꾼 파일들> && git commit -m "feat(cli)!: 프로젝트 파일을 .erdd/{config.yaml,model,local} 로 옮긴다" -- <바꾼 파일들>
```

---

### Task 2: 옛 스냅샷 이전 코드를 걷는다

**Files:**
- Delete: `packages/cli/src/local/snapshot-migrate.ts`, `packages/cli/src/local/snapshot-migrate.test.ts`
- Modify: `packages/cli/src/local/server.ts` (이전 호출과 그 주석 제거)

**Interfaces:**
- Consumes: Task 1 의 `SNAPSHOTS_DIR`.

- [ ] **Step 1: 호출처를 확인한다**

Run: `grep -rn "snapshot-migrate\|migrateSnapshots" packages apps --include='*.ts' | grep -v node_modules`
Expected: `server.ts` 와 자기 파일·테스트만 나온다. 다른 호출처가 있으면 멈추고 보고한다.

- [ ] **Step 2: 지우고 호출을 걷는다**

- [ ] **Step 3: 테스트·타입체크**

Run: `pnpm -C packages/cli test && pnpm -C packages/cli typecheck; echo $?`
Expected: 실패 0, 종료코드 0. 실행 개수는 Task 1 대비 snapshot-migrate 테스트 수만큼만 준다.

- [ ] **Step 4: 커밋**

```bash
git rm packages/cli/src/local/snapshot-migrate.ts packages/cli/src/local/snapshot-migrate.test.ts
git commit -m "refactor(cli): 옛 .erdd/snapshots.json 이전 코드를 걷는다" -- packages/cli/src/local/snapshot-migrate.ts packages/cli/src/local/snapshot-migrate.test.ts packages/cli/src/local/server.ts
```

---

### Task 3: 문서와 동봉 스킬을 새 구조로 고친다

**Files:**
- Modify: `packages/cli/skill/SKILL.md`, `packages/cli/README.md`, `README.md`, `README.ko.md`
- Modify: `docs/manual/en/{cli-guide,local-guide,install,user-guide}.md` → 그다음 `docs/manual/ko/` 같은 네 편
- Modify: `docs/guides/{cli,changeset-format,data-layer,release,setup}.md` 의 경로 언급
- Modify: `CHANGELOG.md` (Unreleased 에 **Breaking**: 새 구조, 옛 구조 미지원, 옛 `.gitignore` 의 `.erdd/` 줄을 `.erdd/local/` 로 바꾸라는 안내)

- [ ] **Step 1: `cli-guide.md` 「5.1 Directory layout」 트리를 스펙의 구조로 다시 쓴다** — `config.yaml`·`model/`(옛 `erdd/` 하위 그대로)·`lib/`(사전 배포 파일 권장 자리)·`local/`(커밋 금지) 와 각 줄의 커밋 여부. 「What you commit is …」 문장은 `.erdd/` 중 `local/` 을 뺀 전부로.

- [ ] **Step 2: 나머지 옛 경로를 전부 바꾼다** — 실물 출력을 인용한 전사 블록은 Task 1 이후의 실제 출력으로 다시 떠서 넣는다(`erdd init --local` 등을 임시 디렉터리에서 돌려 확인). `dict pull --file` 경로 규칙 설명에 `.erdd/local/` 거절과 `.erdd/lib/` 권장을 더한다.

- [ ] **Step 3: 옛 경로가 남지 않았는지 센다**

Run: `grep -rnE "erdd\.config\.yaml|(^|[^.a-z/])erdd/|erdd-lib/|\.erdd/(base|sync|credentials|draft)\.json" docs/manual packages/cli/skill packages/cli/README.md README.md README.ko.md docs/guides CHANGELOG.md`
Expected: CHANGELOG 의 옛 릴리스 항목과 Unreleased 의 이전 안내만 남는다. 그 밖은 0줄. 표본 다섯 줄을 열어 새 경로가 맞는지 본다.

- [ ] **Step 4: 동봉 검사**

Run: `pnpm -C packages/cli exec node scripts/bundle-docs.mjs; echo $?`
Expected: 0(네 편 이름은 그대로라 통과해야 한다). 생성된 `packages/cli/docs/` 는 커밋하지 않는다.

- [ ] **Step 5: 포맷 후 커밋** — 경로 지정 커밋.

---

### Task 4: 실제 CLI 로 끝에서 끝까지 확인한다 (스모크)

**Files:** 없음(임시 디렉터리는 세션 스크래치에).

- [ ] **Step 1:** 빈 임시 git 저장소에서 `erdd init --local` → 루트에 `.erdd/` 와 `.gitignore` 만 생긴다.
- [ ] **Step 2:** `erdd serve` 를 워크트리 전용 포트로 띄우고(포트 할당은 `docs/guides/setup.md`), 테이블 하나를 만들고 저장 → `.erdd/model/tables/*.yaml`·`.erdd/model/layout.yaml` 생성, 저장 직후 「외부 변경」 표시가 뜨지 않는다.
- [ ] **Step 3:** `git status --porcelain` 에 `.erdd/config.yaml`·`.erdd/model/` 은 보이고, `git check-ignore .erdd/local/draft.json` 이 경로를 출력한다.
- [ ] **Step 4:** 보고에 각 단계의 실제 출력을 붙인다. 서버를 내리고 임시 디렉터리를 지운다.

---

## 사이클을 닫을 때

main 병합 뒤 이 계획서를 지운다(`.ruler/project.md` 「문서를 새로 만들 때 — 갈래를 먼저 정한다」).
