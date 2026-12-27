# 아이콘

파비콘과 앱 아이콘은 mintage-stamp 서버(`mintage.json` 의 `server`)가 저장소의 로고로 만든 것이다. 받은 그림은 손으로 고치지 않는다.
웹 서버와 `erdd serve` 가 같은 그림을 쓴다.

| 원본 | 만드는 것 | 쓰는 곳 |
| --- | --- | --- |
| `apps/web/public/favicon.svg`(작은 크기 전용 마크) | `apps/web/brand/favicon/` | 브라우저 탭. `favicon.ico` 와 `favicon-96x96.png` 만 낸다 |
| `apps/web/brand/app-icon-square.svg`(모서리를 깎지 않은 것) | `apps/web/public/apple-touch-icon.png` | iOS 홈 화면 |
| `docs/manual/images/erdd-icon.svg` | `apps/web/public/app-icon-192.png`, `app-icon-512.png` | `apps/web/public/app.webmanifest` |

## 다시 만들기

원본을 고쳤으면 다시 받아 원본, 받은 그림, `mintage-lock.json` 을 함께 커밋한다. 토큰은 셸의 `MINTAGE_TOKEN` 이나 `mintage login` 으로
준다.

```bash
pnpm exec mintage sync     # 바뀐 원본을 올리고 다시 받는다
pnpm exec mintage status   # 종료 코드가 0 이면 최신이다
```

- **빌드, 훅, CI 는 이 서버를 부르지 않는다.** 커밋된 그림만 쓴다. `sync` 를 `build`, `prepare`, 훅, `Dockerfile`, CI 에 넣지 않는다 —
  서버가 멈추면 이 저장소의 배포도 멈춘다.
- **`apps/web/brand/favicon/` 의 나머지는 내지 않는다.** 묶음은 원본을 하나만 받아, 그 안의 `apple-touch-icon.png` 와
  `web-app-manifest-*.png` 도 작은 크기 전용 마크다. `site.webmanifest` 의 이름은 `MyWebSite` 다. 낼 것은
  `apps/web/vite.config.ts` 의 `FAVICONS` 에 적는다.
- ⚠️ **아이콘의 이름이 어긋나도 404 가 나지 않는다.** 서버와 `erdd serve` 는 없는 경로에 `index.html` 을 준다. `index-html.test.ts` 가
  파일이 있는지 본다.
- 템플릿의 정본은 `apps/web/brand/icon-template.json` 이다. 고쳤으면
  `pnpm exec mintage template put icon apps/web/brand/icon-template.json` 으로 올린다. 웹 편집기에서 고치지 않는다.
- 프로필은 서버에 있다. `pnpm exec mintage config get --out temp/mintage-config.json` 으로 받아 고치고 `config set` 으로 올린다.
