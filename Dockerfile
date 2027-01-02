FROM node:24-slim
RUN corepack enable
WORKDIR /app
# .pnpmfile.cjs 가 없으면 lockfile 의 해시와 달라 설치가 멈춘다.
COPY .pnpmfile.cjs pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @erdd/web build
# 서버 명령. exec 라 SIGTERM 이 서버에 바로 닿는다.
RUN printf '#!/bin/sh\ncd /app/apps/server && exec node --import tsx src/main.ts "$@"\n' > /usr/local/bin/erdd-server \
  && chmod +x /usr/local/bin/erdd-server
ENV NODE_ENV=production
EXPOSE 3000
# 서버는 디스크에 쓰지 않는다. 파일은 root 의 것이라 실행 중인 서버가 자기 코드를 고치지 못한다.
USER node
CMD ["erdd-server"]
