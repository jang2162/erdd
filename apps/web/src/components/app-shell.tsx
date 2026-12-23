import type { ReactNode } from 'react'
import { AppHeader } from '@develma/ui'
import { AppVersion } from '@/components/app-version'
import { BrandWordmark } from '@/components/brand-mark'
import { PendingPromotionsBadge } from '@/components/pending-promotions-badge'

/**
 * 로그인 이후 화면의 공통 셸 — 상단바 + 콘텐츠. userMenu는 Task 2에서 주입.
 *
 * `isLocal`은 prop 으로 받는다 — `useIsLocal`은 `MeContext`(=RequireAuth 안)를 요구하는데
 * `AppShell` 자신은 단독으로도 렌더된다(`app-shell.test.tsx`). 계산은 `routes.tsx`의
 * `Protected`(RequireAuth 안)가 하고 여기로 내린다. **필수 prop 이다** — 옵셔널이면 호출부가
 * 빠뜨려도 타입 오류 없이 서버 동작(배지 폴링)으로 조용히 열린다.
 */
export function AppShell({
  children,
  userMenu,
  isLocal,
}: {
  children: ReactNode
  userMenu?: ReactNode
  isLocal: boolean
}) {
  return (
    <div className="min-h-dvh">
      <AppHeader
        // 줄은 화면 끝까지 가고, 안의 것은 본문(max-w-6xl)과 나란히 맞춘다. `Table` 의 머리칸이 z-10 이라 그보다
        // 위여야 한다 — 같으면 스크롤할 때 표 머리가 이 줄을 덮는다.
        className="sticky top-0 z-20 px-[max(1rem,calc((100%-72rem)/2+1rem))]"
        brand={<BrandWordmark />}
        brandHref="/"
        end={
          <>
            {/* 승격 배지는 promotion.pendingCount 를 60초마다 폴링한다 — 로컬 라우터에 없는 프로시저다. */}
            {!isLocal && <PendingPromotionsBadge />}
            {userMenu}
          </>
        }
      >
        <AppVersion />
      </AppHeader>
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  )
}
