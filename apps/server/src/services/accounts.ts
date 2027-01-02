/** 이메일을 저장·조회 전반에서 일관되게 비교할 수 있도록 정규화한다. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}
