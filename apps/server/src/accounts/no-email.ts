/**
 * 이메일이 없는 계정(첫 관리자, `admin create`)의 `users.email`. 그 열은 비울 수 없고, 비우게 고치면 되돌린 앞 버전이 읽지 못한다.
 *
 * **사용자 이름으로 짓는다.** 앞 버전은 이메일로만 로그인하므로, 되돌렸을 때 그 사람이 칠 수 있는 값이어야 한다.
 */
const NO_EMAIL = '@noemail.invalid'

export const noEmail = (username: string): string => username + NO_EMAIL
export const realEmail = (email: string): string | null => (email.endsWith(NO_EMAIL) ? null : email)

/** 화면과 API 에 그 계정으로 내보낼 것. 이메일이 없으면 사용자 이름이다. */
export const accountLabel = (email: string): string =>
  email.endsWith(NO_EMAIL) ? email.slice(0, -NO_EMAIL.length) : email
