import { ReasonError, type Reason } from '../errors.js'
import { INVITE_PREFIX, RESET_PREFIX, generateToken, hashToken } from '../auth/token.js'

export type TokenKind = 'invitation' | 'reset'

const PREFIX: Record<TokenKind, string> = {
  invitation: INVITE_PREFIX,
  reset: RESET_PREFIX,
}

/** 만료: 초대는 사람이 며칠 뒤 열어도 되게 넉넉히, 재설정은 짧게. */
const TTL_MS: Record<TokenKind, number> = {
  invitation: 7 * 24 * 60 * 60 * 1000,
  reset: 24 * 60 * 60 * 1000,
}

/** 평문은 호출자가 한 번 쓰고 버린다 — DB에는 hash만 저장한다. */
export function issueToken(kind: TokenKind): { plain: string; hash: string } {
  const plain = generateToken(PREFIX[kind])
  return { plain, hash: hashToken(plain) }
}

export function tokenExpiry(kind: TokenKind): Date {
  return new Date(Date.now() + TTL_MS[kind])
}

/**
 * 일회용 링크가 **죽었다**(= 다시 제출해도 결과가 같다)는 것을 응답에 실어 보내는 오류.
 * 링크 화면이 폼을 지우는 판정의 유일한 근거다(auth-links.md 「링크 화면의 오류 판정」).
 *
 * **오류 코드만으로는 이것을 알 수 없다.** `BAD_REQUEST`는 zod 입력 검증 실패도 쓰는 코드이고,
 * 그것은 링크가 아니라 입력이 틀렸다는 뜻이다 — 실측: `auth.resetPassword`에
 * 7자 비밀번호를 보내면 `BAD_REQUEST` + zod issue JSON 배열 문자열이 오는데, **같은 토큰으로
 * 곧바로 다시 보내면 200이다.** 토큰은 살아 있었다. `invitation.accept`도 같다.
 * 코드만 보고 종료성을 판정하면 살아 있는 링크가 죽은 것으로 표시되고 폼·입력이 통째로
 * 사라지며, 사용자에게는 zod JSON이 사유로 노출된다.
 *
 * 그래서 종료성은 **서버가 명시한다.** 이 오류로 던진 것만 `data.linkDead: true`를 달고 나가고
 * (`trpc.ts`의 errorFormatter), 나머지는 전부 비종료성으로 떨어진다. 표식을 종료성 쪽에 다는
 * 것이 의도다 — 새 미들웨어가 새 `BAD_REQUEST`를 내든 zod 메시지 형식이 바뀌든 기본값이 안전한
 * 쪽(비종료성)이고, 오분류의 대가는 한쪽으로만 크기 때문이다.
 */
export class LinkDeadError extends ReasonError {
  /**
   * **이 링크를 다시 발급받을 수 있는가.** 화면의 다음 행동이 여기서 갈린다 —
   * `true`면 "관리자에게 문의해 새 링크를 받으세요", `false`면 로그인을 가리킨다.
   * 응답에는 `data.linkReissuable`로 나간다.
   *
   * **기본값이 `true`인 것이 의도다.** 표식은 "다시 받을 수 없다"는 **더 센 주장** 쪽에만
   * 명시적으로 단다 — 새 사유가 추가되면 자동으로 약한 주장("관리자에게 문의")으로 떨어지고,
   * 그것은 늘 참인 안내다(관리자는 적어도 사람이다). 반대로 기본값을 `false`로 두면 새 사유가
   * 조용히 "새 링크를 받을 수 없습니다"라고 단정하게 되는데, 그것이 거짓이면 사용자는 실제로
   * 가능한 회복 경로를 포기한다. 오분류의 대가가 한쪽으로만 크다는 위 원칙 그대로다.
   *
   * 코드로는 갈릴 수 없다 — 소비된 초대(`BAD_REQUEST`)와 만료된 초대(`BAD_REQUEST`)가 같은
   * 코드로 오고 message만 다르다(실측). message 문자열로 갈래를 판정하는 것은
   * `linkDead`에서 이미 버린 길이다(문구가 바뀌면 조용히 오분류된다).
   */
  readonly reissuable: boolean

  constructor(opts: {
    code: 'BAD_REQUEST' | 'CONFLICT'
    message: string
    /** 생략하면 `true` — 안전한 쪽. 위 필드 주석 참조. */
    reissuable?: boolean
    reason?: Reason
  }) {
    super(opts)
    this.reissuable = opts.reissuable ?? true
  }
}

/**
 * 만료·1회용 판정을 한 곳에 모은다. 초대와 재설정이 각자 판정하면 한쪽만 고쳐질 수 있고,
 * 그 순간 죽은 링크가 살아난다.
 *
 * 순서가 중요하다 — 사용됨을 먼저 본다. 사용된 뒤 만료까지 된 토큰은 "이미 사용"이 더 정확한 안내다.
 *
 * **재발급 가능 여부는 종류에 따라 갈리므로 `kind`를 받는다.**
 * - **초대가 사용됨 ⇒ 재발급 불가.** `accept`는 계정 생성과 `usedAt` 설정이 한 트랜잭션이라,
 *   `usedAt`이 있으면 그 이메일의 계정이 **반드시 만들어졌다**. 그러면 새 초대는 존재할 수 없다 —
 *   `admin.users.invite`와 `invitation.create`가 둘 다 409로 거절한다(실측).
 * - **재설정이 사용됨 ⇒ 재발급 가능.** 계정이 있으니 관리자가 `admin.users.resetLink`로 새 링크를
 *   낼 수 있다(실측: 200).
 * - **기한이 지남 ⇒ 종류를 불문하고 재발급 가능.** 초대의 경우 계정이 아직 없을 수 있고, 없으면
 *   관리자가 새 초대를 만들 수 있다(실측: 취소된 초대의 이메일로 재발급 200). 취소도 이 갈래다 —
 *   서버가 `expiresAt`을 당기는 것이라 만료로 온다.
 */
export function assertLive(row: { expiresAt: Date; usedAt: Date | null }, kind: TokenKind): void {
  if (row.usedAt !== null) {
    throw new LinkDeadError({
      code: 'BAD_REQUEST',
      message: '이미 사용한 링크입니다',
      reason: 'link_used',
      reissuable: kind !== 'invitation',
    })
  }
  if (row.expiresAt.getTime() <= Date.now()) {
    throw new LinkDeadError({
      code: 'BAD_REQUEST',
      message: '만료되었거나 유효하지 않은 링크입니다',
      reason: 'link_expired',
    })
  }
}
