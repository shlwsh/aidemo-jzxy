# Stage 1: Builder (Node.js 22 + pnpm 全栈 TypeScript 构建)
FROM node:22-slim AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@9.0.0 --activate

COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/gateway-server/package.json ./packages/gateway-server/
COPY dashboard/package.json ./dashboard/

RUN pnpm install --no-frozen-lockfile

COPY packages ./packages
COPY dashboard ./dashboard

RUN pnpm --filter @aidemo/shared build \
 && pnpm --filter @aidemo/gateway-server build \
 && pnpm --filter @aidemo/dashboard build

# Stage 2: Runner (精简运行镜像)
FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=12241
ENV HOST=0.0.0.0

RUN corepack enable && corepack prepare pnpm@9.0.0 --activate

COPY --from=builder /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/gateway-server/package.json ./packages/gateway-server/
COPY --from=builder /app/packages/gateway-server/node_modules ./packages/gateway-server/node_modules
COPY --from=builder /app/packages/gateway-server/dist ./packages/gateway-server/dist
COPY --from=builder /app/packages/gateway-server/migrations ./packages/gateway-server/migrations
COPY --from=builder /app/dashboard/dist ./dashboard/dist

EXPOSE 12241

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:12241/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "packages/gateway-server/dist/index.js"]
