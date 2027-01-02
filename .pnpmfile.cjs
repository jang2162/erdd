// Better Auth(`@sillplate/auth` 가 쓴다)는 선택적 peer 가 많다. pnpm 은 그 가운데 이 저장소의 개발 의존성에 있는 것(vitest, drizzle-kit,
// react-dom)을 찾아 서버의 운영 의존성으로 넣는다. 여기 적은 둘만 쓴다.
// lockfile 에 이 파일의 해시가 들어간다. `Dockerfile` 이 먼저 복사하지 않으면 `--frozen-lockfile` 설치가 멈춘다.
const USED = ['@opentelemetry/api', 'kysely']

module.exports = {
  hooks: {
    readPackage(pkg) {
      // 계약 시험(`setup-contract`)만 쓴다. 컨테이너를 띄우는 쪽은 꾸러미 쉰 개와 설치 스크립트를 끌고 온다.
      if (pkg.name === '@sillplate/testing') delete pkg.dependencies['@testcontainers/postgresql']
      if (pkg.name !== 'better-auth' && !pkg.name?.startsWith('@better-auth/')) return pkg
      for (const name of Object.keys(pkg.peerDependenciesMeta ?? {})) {
        if (USED.includes(name)) continue
        delete pkg.peerDependencies[name]
        delete pkg.peerDependenciesMeta[name]
      }
      return pkg
    },
  },
}
