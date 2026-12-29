# 화면을 찍어 올리기

이 앱의 화면은 Capturebound(`.capturebound.json`)에 올려 피드백을 받는다. 로그인은 컴퓨터마다 한 번 사람이 터미널에서
`pnpm exec capturebound login` 으로 한다. 받은 피드백은 `capturebound` 스킬의 순서로 처리한다.

```bash
pnpm exec playwright install chromium                 # 처음 한 번
DATABASE_URL=postgres://… pnpm captures               # 웹을 묶고 temp/captures/ 에 찍는다
pnpm exec capturebound push temp/captures --dry-run   # 화면 키를 확인한다
pnpm exec capturebound push temp/captures
```

`DATABASE_URL` 은 DB 와 로그인을 만들 수 있는 개발용 PostgreSQL 이다. 그 서버에 임시 DB 를 만들어 쓰고 지운다. 이미 있는 DB 는 건드리지
않는다.

- 이미지마다 웹 캡처(`.html`)가 함께 나온다. **이미지에 보이지 않는 글도 들어 있다.** `--dry-run` 이 그 글을 보이니, 처음 올리는 화면이면
  목록을 사람에게 보이고 답을 받은 뒤에 올린다.
- 찍는 화면은 `apps/web/e2e/captures.ts` 의 `SHOTS` 에 더하고, 보이는 이름은 `capturebound.yaml` 에 적는다. **키는 한 번 올리면 바꾸지
  않는다.** 바꾸면 새 화면이 되고 지난 버전과 피드백은 옛 키에 남는다.
- ⚠️ **올린 캡처는 지울 수 없다.** 그 파일의 지어낸 자료로만 찍는다. 운영 서버의 화면을 올리지 않는다. 자료를 고쳤으면 그림을 열어 본 뒤
  올린다.
- **코드가 같으면 그림도 같아야 한다.** 화면이나 자료를 더했으면 두 번 찍어 파일이 같은지 본다. 헤더의 버전은 `v0.0.0` 으로 바꿔 찍는다.
  글꼴과 렌더링이 운영체제마다 달라 macOS 에서만 찍는다.
- ⚠️ **목록을 읽는 화면에는 `reads` 에 목록마다 하나씩, 다 읽은 뒤에만 있는 글을 적는다.** 빠뜨리면 요청이 늦은 날 「불러오는 중…」 이 찍히고도
  성공으로 끝난다.
- 빌드, 훅, CI 는 이 서버를 부르지 않는다.
- `capturebound-mcp` 의 버전을 올리면 스킬을 다시 복사한다:
  `cp node_modules/capturebound-mcp/skill/SKILL.md .ruler/skills/capturebound/`
