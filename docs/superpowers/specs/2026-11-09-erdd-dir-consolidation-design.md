# 프로젝트 파일을 `.erdd/` 하나로 모은다 — 설계

## 의도

CLI 로 구성한 프로젝트의 루트에 ERDD 소유물이 넷(`erdd.config.yaml`, `erdd/`, `.erdd/`, 사람이 둔 `erdd-lib/`)이나
흩어져 있다. 이것을 `.erdd/` 하나로 모아 루트를 깨끗하게 하고, `.gitignore` 도 새 구조에 맞춘다.

## 목표 · 비목표

- **목표:** 아래 구조로 옮긴다. 경로 상수만 바꿔 지금의 규칙(모델 = 폴더 하나, 감시 대상, 사전 파일 위치 규칙)을 그대로 살린다.
- **비목표:** 옛 구조의 호환·자동 마이그레이션·옛 경로 감지. 옛 구조를 쓰는 프로젝트는 하나뿐이고 사용자가 따로 옮긴다.
- **반목표:** 커밋해야 할 파일이 git 에서 조용히 빠지는 것. `.gitignore` 는 `.erdd/local/` 만 가린다.

## 구조

```
.erdd/
├─ config.yaml     ← 커밋 (옛 erdd.config.yaml)
├─ model/          ← 커밋 (옛 erdd/ 그대로: tables/·사전 다섯·origins.yaml·layout.yaml·changes/·snapshots/)
├─ lib/            ← 커밋 (사전 배포 파일 *.erdd-lib.yaml 을 두는 권장 자리, 옛 erdd-lib/)
└─ local/          ← gitignore (옛 .erdd/ 의 base.json·sync.json·credentials.json·draft.json)
```

## 접근

- **A. 평평하게** (`.erdd/tables/…`) — 경로가 가장 짧다. 그러나 모델 파일이 설정·상태와 한 폴더에 섞여,
  `erdd serve` 의 재귀 감시가 서버 자신이 쓰는 `local/draft.json` 에 반응하고, 「사전 파일은 모델 폴더 밖」 규칙에
  `lib/` 예외가 생긴다.
- **B. 모델을 한 폴더로** (`.erdd/model/tables/…`) — **사용자가 골랐다.** 경로가 한 단계 깊지만 모델 경계가 그대로라
  상수 교체로 끝난다.

## 바뀌는 것

- core `TREE_ROOT` → `.erdd/model`. 여기서 파생되는 `ORIGINS_FILE`·`TOP_LEVEL_FILES`·테이블 경로, CLI 의
  `LAYOUT_FILE`·`CHANGES_DIR`·스냅샷 경로는 `TREE_ROOT` 에서 만든다(문자열 `'erdd/…'` 을 따로 두지 않는다).
- CLI `CONFIG_FILE` → `.erdd/config.yaml`, `STATE_DIR` → `.erdd/local`.
- `ensureGitignore` 는 `.erdd/local/` 한 줄을 넣는다.
- `erdd serve` 의 감시: `.erdd/model/`(재귀) + `.erdd/config.yaml`.
- `dict pull --file` 경로 규칙: 프로젝트 안, `.erdd/model/` 밖에 더해 **`.erdd/local/` 밖**(gitignore 라 다른 체크아웃에 없다).
- 옛 `.erdd/snapshots.json` 을 옮기는 `snapshot-migrate.ts` 는 지운다(옛 구조를 고려하지 않는다).
- 사용자에게 보이는 문구·도움말의 경로, 동봉 스킬(`packages/cli/skill/SKILL.md`), `packages/cli/README.md`, 루트 README,
  매뉴얼 네 편(en 원본 → ko 번역본), `docs/guides/` 의 경로 언급, `CHANGELOG.md`.

## 빌더에게 맡기는 것 (내 판단으로 정한 것)

- 폴더 이름 `model`·`lib`·`local` — 제안했고 사용자가 이의를 달지 않았다.
- `library export` 의 `--out` 기본값은 그대로 둔다(지정 없으면 stdout). `lib/` 는 문서로 안내하는 권장 자리다.
- 버전 올림·게시는 이 작업에 넣지 않는다 — 릴리스 여부는 따로 묻는다. 다만 core 가 바뀌므로 다음 릴리스의
  `@erdd/core` 는 minor(0.6.0 이상)여야 한다 — cli 0.7.0 은 core 를 `^0.5.1` 로 받는다.
- 옛 경로 감지는 하지 않되 **하나만 예외로 둔다:** `.gitignore` 에 `.erdd` 전체를 가리는 줄(`.erdd`·`.erdd/`·
  `/.erdd`·`/.erdd/`·`.erdd/*`·`.erdd/**`·`**/.erdd`·`**/.erdd/`, 끝 공백만 무시)이 있으면 **`readConfig` 를 지나는
  모든 명령과 `init`** 이 프로세스당 한 번 stderr 로 경고한다(줄은 고치지 않는다). 그 줄이 남으면 커밋할 파일이
  조용히 빠지는데(반목표), 옛 프로젝트를 손으로 옮기는 사용자는 `init` 을 다시 돌리지 않으므로 경고를 `init` 에만
  두면 그 사용자가 볼 길이 없다. `erdd serve` 가 config 변경으로 다시 읽을 때는 되풀이하지 않는다.
