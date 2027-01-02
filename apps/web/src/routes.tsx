import { useEffect, type ReactNode } from 'react'
import { createBrowserRouter, type RouteObject } from 'react-router'
import { Button, Result } from '@develma/ui'
import { LoginPage } from '@/pages/login'
import { AdminPage } from '@/pages/admin'
import { HomePage } from '@/pages/home'
import { InviteAcceptPage } from '@/pages/invite-accept'
import { OrgDetailPage } from '@/pages/org-detail'
import { OldResetPage, RecoverPage } from '@/pages/recover'
import { SetupPage } from '@/pages/setup'
import { ProjectPage } from '@/pages/project'
import { ProjectSettingsPage } from '@/pages/project-settings'
import { SettingsPage } from '@/pages/settings'
import { RequireAuth, useIsLocal } from '@/components/require-auth'
import { AppShell } from '@/components/app-shell'
import { UserMenu } from '@/components/user-menu'
import { BrandWordmark } from '@/components/brand-mark'
import { assignLocation, reloadPage } from '@/lib/browser-nav'

/**
 * `AppShell`에 `isLocal`을 prop 으로 내린다. `useIsLocal`은 `MeContext`(=RequireAuth 안)를
 * 요구하는데 `AppShell` 자신은 단독으로도 렌더돼(`app-shell.test.tsx`) 그 안에서 직접 부를 수
 * 없다 — RequireAuth의 자식인 이 자리에서 계산해 넘긴다.
 *
 * `userMenu`도 로컬이면 아예 넘기지 않는다 — 로컬 계정은 `auth.logout`(로컬 라우터에 없어
 * 조용히 실패)·`/settings`(로컬 모드에서는 에디터로 돌려보내는 화면)로 데려가는 죽은
 * 메뉴일 뿐이다. `/p/:projectId/settings`가 로컬 모드에서 실제로 닿는 비-`bare`
 * 라우트라 이 자리가 아니면 새는 구멍이다.
 */
function ShellForCurrentUser({ children }: { children: ReactNode }) {
  const isLocal = useIsLocal()
  return (
    <AppShell userMenu={isLocal ? undefined : <UserMenu />} isLocal={isLocal}>
      {children}
    </AppShell>
  )
}

/** bare: true면 AppShell 없이 RequireAuth만 적용한다(에디터처럼 자체 전체화면 레이아웃을 쓰는 라우트용). */
function Protected({
  children,
  adminOnly,
  bare,
  serverOnly,
}: {
  children: ReactNode
  adminOnly?: boolean
  bare?: boolean
  /** 로컬 모드의 서버가 갖지 않은 주소를 부르는 화면. 로컬 모드에서는 에디터로 돌려보낸다. */
  serverOnly?: boolean
}) {
  if (bare) return <RequireAuth adminOnly={adminOnly}>{children}</RequireAuth>
  return (
    <RequireAuth adminOnly={adminOnly}>
      <ShellForCurrentUser>
        {serverOnly ? <ServerOnly>{children}</ServerOnly> : children}
      </ShellForCurrentUser>
    </RequireAuth>
  )
}

/**
 * 로컬 모드에는 홈·조직·프로젝트 목록이 없다 — 유일한 프로젝트로 바로 보낸다.
 *
 * ⚠️ 서버 쪽 `/` 리다이렉트(Task 8)만으로는 부족하다. 그것은 브라우저가 주소창으로 들어올
 * 때만 걸린다 — `AppShell`의 브랜드 링크(`<Link to="/">`)는 react-router 가 클라이언트에서
 * 처리해 서버에 닿지 않으므로, 이 라우트 분기가 없으면 로컬 모드에서 홈 화면이 뜬다.
 *
 * ⚠️ **대상을 클라이언트가 계산하지 않는다.** 로컬 서버가 실제로 여는 프로젝트는
 * `config.projectId ?? LOCAL_PROJECT_ID`(`packages/cli/src/local/server.ts` 의 `startLocalServer`)인데, 연결형 설정(`.erdd/config.yaml`에
 * `projectId`가 있는 디렉터리)에서는 그 값이 상수와 다르다. 웹은 그 값을 알 방법이 없다
 * (`auth.me`는 `mode`만 싣는다) — 그래서 `/p/<id>`를 직접 계산하는 대신 **전체 이동으로 `/`를
 * 다시 요청한다.** 서버의 `/` 302(같은 함수의 `app.get('/')`)가 실제 값으로 보내 준다. 루프가 아니다 —
 * 이 이동은 새 HTTP 요청이라 다음에 로드되는 화면은 `/p/<id>`이지 `/`가 아니다.
 */
function HomeOrEditor() {
  const isLocal = useIsLocal()
  useEffect(() => {
    if (isLocal) assignLocation('/')
  }, [isLocal])
  if (isLocal) return null
  return <HomePage />
}

function ServerOnly({ children }: { children: ReactNode }) {
  return useIsLocal() ? <HomeOrEditor /> : children
}

function NotFoundPage() {
  return (
    <div className="bg-dotgrid flex min-h-dvh items-center justify-center p-4">
      <Result
        variant="outlined"
        status="404"
        icon={<BrandWordmark />}
        title={<h1>페이지를 찾을 수 없습니다</h1>}
        action={<Button href="/" label="홈으로 이동" />}
      />
    </div>
  )
}

/**
 * 화면을 그리다 난 오류. 이것이 없으면 react-router 가 영문 기본 화면에 코드 위치를 그대로 보인다.
 * 원인은 react-router 가 콘솔에 남긴다 — 화면에는 적지 않는다.
 *
 * 「다시 시도」는 전체를 다시 불러온다. 같은 상태로 다시 그리면 같은 오류가 난다.
 */
function ErrorPage() {
  return (
    <div className="bg-dotgrid flex min-h-dvh items-center justify-center p-4">
      <Result
        variant="outlined"
        status="500"
        icon={<BrandWordmark />}
        title={<h1>화면을 표시하지 못했습니다</h1>}
        action={
          <>
            <Button label="다시 시도" onClick={reloadPage} />
            <Button color="neutral" href="/" label="홈으로 이동" />
          </>
        }
      >
        문제가 계속되면 관리자에게 알리세요.
      </Result>
    </div>
  )
}

const pages: RouteObject[] = [
  { path: '/login', element: <LoginPage /> },
  // 아래 넷은 **비보호다**. 새 서버에는 계정이 없고, 초대받은 사람에게도 아직 없고, 비밀번호를 잊은 사람은
  // 로그인할 수 없다 — Protected로 감싸면 그 링크가 영원히 열리지 않는다.
  // 유효한 일회용 키가 유일한 자격이고, 그 판정은 서버가 한다(auth-links.md 「비보호 라우트는 …」).
  { path: '/invite/:token', element: <InviteAcceptPage /> },
  { path: '/recover', element: <RecoverPage /> },
  { path: '/setup', element: <SetupPage /> },
  { path: '/reset/:token', element: <OldResetPage /> },
  {
    path: '/',
    element: (
      <Protected>
        <HomeOrEditor />
      </Protected>
    ),
  },
  {
    path: '/org/:orgId',
    element: (
      <Protected serverOnly>
        <OrgDetailPage />
      </Protected>
    ),
  },
  {
    path: '/admin',
    element: (
      <Protected adminOnly serverOnly>
        <AdminPage />
      </Protected>
    ),
  },
  {
    path: '/settings',
    element: (
      <Protected serverOnly>
        <SettingsPage />
      </Protected>
    ),
  },
  {
    path: '/p/:projectId',
    element: (
      <Protected bare>
        <ProjectPage />
      </Protected>
    ),
  },
  {
    path: '/p/:projectId/settings',
    element: (
      <Protected>
        <ProjectSettingsPage />
      </Protected>
    ),
  },
  { path: '*', element: <NotFoundPage /> },
]

/**
 * 라우트 표. **`router`가 아니라 이 배열을 export 하는 것이 의도다** — 테스트가 실제 표를
 * 그대로 렌더해 어느 경로가 `Protected` 밖에 있는지 검증한다(`routes.test.tsx`).
 * 페이지 컴포넌트를 스텁에 직접 꽂아 보면 여기서 `Protected`로 감싸도 통과해 버린다.
 */
export const routes: RouteObject[] = pages.map((page) => ({
  ...page,
  errorElement: <ErrorPage />,
}))
export const router = createBrowserRouter(routes)
