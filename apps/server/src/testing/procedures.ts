import { appRouter } from '../router.js'

export type ProcedureType = 'query' | 'mutation' | 'subscription'

/**
 * 라우터에 실제로 등록된 프로시저 전부를 `[점 표기 경로, 종류]`로 준다.
 * tRPC 11의 `_def.procedures`는 점 표기 경로를 키로 갖는 평평한 레코드다.
 *
 * 문자열 상수를 손으로 적어 호출해 보는 방식은 **오타가 통과한다** — 없는 경로를 부르면
 * 404가 나고, "없어야 한다"는 단언은 그대로 만족된다. 표면을 열거해 전수 비교해야 추가·삭제·
 * 오타가 모두 깨진다.
 */
export function procedureEntries(): Array<[string, ProcedureType]> {
  const procedures = (
    appRouter as unknown as {
      _def: { procedures: Record<string, { _def: { type: ProcedureType } }> }
    }
  )._def.procedures
  return Object.entries(procedures).map(([path, p]) => [path, p._def.type])
}

/**
 * 세션 없이 부를 수 있는 프로시저 전부 — docs/guides/auth-links.md 「공개(세션 없이 닿는)
 * 프로시저는 열거된 목록과 정확히 같아야 한다」. 뒤의 둘이 초대 링크가 여는 것이고, `auth.login` 과 `auth.changePassword` 는
 * 새로고침하라는 안내만 한다. 로그인과 재설정은 `/api/auth/*` 에 있다.
 * **여기 없는 공개 프로시저는 규칙 위반이다.**
 */
export const PUBLIC_PATHS = [
  'health.ping',
  'logicalType.parse',
  'auth.login',
  'auth.changePassword',
  'auth.logout',
  'invitation.peek',
  'invitation.accept',
]
