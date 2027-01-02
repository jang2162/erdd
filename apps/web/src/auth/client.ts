import { createAuthClient } from '@sillplate/auth/react'

/**
 * 로그인, 첫 설정, 재설정, 보안 설정의 요청(`/api/auth/*`, `/api/config`).
 * ⚠️ **로컬 모드의 서버에는 이 주소가 없다.** 이 폴더를 가져오는 곳은 로그인 전의 화면과 「설정」 뿐이다.
 */
export const authClient = createAuthClient({
  messages: {
    invalid_credentials: '계정이나 비밀번호가 올바르지 않습니다.',
    recovery_key_invalid: '만료되었거나 이미 사용한 링크입니다. 관리자에게 새 링크를 요청하세요.',
  },
})
