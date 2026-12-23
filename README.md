# AI Gateway 智能路由系统（全栈 TypeScript 实现）

基于 **TypeScript + Fastify 5 + Drizzle ORM + PostgreSQL + Vue 3 + Vite 6 + Pinia** 实现的统一 AI 能力网关智能路由系统，完整复现并落地实践案例「从需求到上线的七拍流程」。

## 项目结构

```text
aidemo-jzxy/
├── doc/
│   ├── 项目知识库/                  # 第 1 拍：项目初载生成的架构与规范知识库
│   └── 智能路由/
│       ├── 01-需求文档/             # 第 2 拍：详细设计实现方案 + workflow_state.json
│       ├── 02-原型设计/             # 第 3 拍：3 套静态 HTML 原型（规则/矩阵/权重）
│       ├── 03-任务详情/             # 第 4 拍：18 个 TASK 详情 + 任务汇总 + 开发日志 + 质量报告
│       ├── 04-测试文档/             # 第 6 拍：18 份任务单元测试说明与测试报告
│       └── 05-集成测试/             # 第 6 拍：Playwright E2E HTML/JSON 集成测试报告
├── packages/
│   ├── shared/                      # 前后端共享 TS 严格类型、Zod Schema、统一异常与审计头
│   └── gateway-server/              # 纯 TS 网关服务（三阶段引擎 + 三层 Fallback + 20+ API）
├── dashboard/                       # Vue 3 + TS 控制台（规则/矩阵/权重与容灾/演练与审计）
├── tests/e2e/                       # Playwright 端到端集成测试
├── deploy/                          # Docker Compose + Prometheus 可观测编排
└── scripts/                         # deploy.sh / service.sh / bench.ts
```

## 快速启动

```bash
# 1. 安装依赖与编译
pnpm install
pnpm build

# 2. 执行 PostgreSQL 建表与种子数据迁移（默认 postgres:postgres@127.0.0.1:5432/aidemo_smart_route）
pnpm db:migrate

# 3. 启动后端网关 (:8080) 与前端控制台 (:5173)
pnpm dev:server
pnpm dev:dashboard
```

## 核心端点

- 前端控制台：`http://127.0.0.1:5173`
- Swagger OpenAPI 文档：`http://127.0.0.1:8080/swagger-ui/`
- 探活与监控：`/health`、`/ready`、`/live`、`/metrics`
- 智能路由 OpenAI 兼容入口：`POST /v1/chat/completions`（支持 `model: "auto"` 与 `stream: true`）
- 在线路由演练与审计：`POST /api/smart-route/simulate`、`GET /api/smart-route/audit-logs`

## 验证命令

```bash
pnpm typecheck    # 全仓 TypeScript + vue-tsc 类型检查
pnpm test         # Vitest 单元测试 + 真实 PostgreSQL 接口集成测试
pnpm test:e2e     # Playwright 浏览器 E2E 测试（生成 HTML/JSON 报告）
pnpm bench        # 路由引擎 5000 次性能基准压测（验证 < 10ms 目标）
```
