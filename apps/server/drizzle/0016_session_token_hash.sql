-- 세션 ID 를 쿠키 값의 SHA-256(hex)으로 바꾼다. 쿠키는 그대로라 로그인이 유지된다.
-- 옛 값은 base64url 43자, 새 값은 hex 64자다. 서버도 뜰 때 같은 일을 한다(apps/server/src/auth/session.ts).
UPDATE "sessions" SET "id" = encode(sha256(convert_to("id", 'UTF8')), 'hex') WHERE length("id") <> 64;
