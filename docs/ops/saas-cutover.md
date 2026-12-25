# 0.10.0 을 운영에 올리기

끝나면 지운다. 배경은 `docs/superpowers/specs/2026-12-25-saas-readiness-design.md` 「올리고 되돌리기」.

## 바꿀 것

없다. Komodo 의 Environment(`POSTGRES_PASSWORD`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`), override 파일, 프록시를 그대로 둔다.

- 새 서비스 `backup`, `grant` 와 새 볼륨 `backups` 가 생긴다. `backup`, `migrate`, `grant` 는 끝난 것으로 보이는 것이 정상이다.
- 이미지를 만든 뒤 서비스가 내려가 있는 시간은 20초쯤이다(시험한 컴퓨터에서). `db` 도 한 번 다시 뜬다.

## 올린 뒤 로그에서 볼 것

| 서비스 | 줄 | 아니면 |
| --- | --- | --- |
| `backup` | `떠 두었습니다: /backups/before-0.10.0.dump (…바이트)` | 배포가 거기서 멈춘다. DB 는 그대로다 |
| `migrate` | `DB 모드: roles` | `single` 이면 멈추고 알린다. 한번 정해지면 바뀌지 않는다 |
| `migrate` | `erdd: 1건 적용`, `조직이 어긋난 행: 없음` | 어긋난 행이 있으면 테이블과 수를 적어 둔다. 0.11.0 전에 고친다 |
| `grant` | `권한을 주었습니다: erdd_app` | `app` 이 뜨지 않는다 |
| `app` | `ERDD server listening on :3000`, 그 뒤로 `예상하지 못한 오류` 가 없음 | 되돌린다 |

`/ready` 가 200 인지 보고, 로그인이 유지되는지, 오래된 프로젝트를 고칠 수 있는지, 다른 브라우저에 바로 보이는지, 공개한 CLI 의
`erdd pull` 이 되는지 본다.

`password authentication failed` 로 `backup` 에서 멈추면 `POSTGRES_PASSWORD` 가 DB 의 비밀번호와 글자까지 같은지 본다. 앞 버전은 이
값을 주소에 끼워 `%40` 을 `@` 로 읽었고, 새 버전은 적힌 그대로 쓴다.

## 되돌리기

`main` 을 되돌리는 커밋을 넣고 다시 배포한다. **DB 는 그대로 둔다** — 그 뒤에 쓴 것도 남고 로그인도 유지된다. 고친 뒤 다시 올려도 된다.
