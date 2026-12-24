# AI Gateway 智能路由与大模型管理平台（Rust + TypeScript 全栈）

基于 **Rust (Axum 0.8 + Tokio + Reqwest) + TypeScript (Fastify 5 + Drizzle ORM) + PostgreSQL 17 + Vue 3 (Vite 6 + Pinia) + Bun** 构建的统一 AI 能力网关，支持**真实大模型全生命周期管理、三阶段智能路由自动切换、多模态图片视觉解析、SSE 实时流式透传与三层容灾降级**。

---

## 核心特性

- **Rust 大模型管理与上游代理引擎（`crates/llm-gateway`，`:12242`）**：
  - 完整模型 CRUD、API Key 脱敏展示、`.env` 启动自动同步；
  - 双 HTTP 连接池（局域网模型自动 `no_proxy` 直连，云端模型正常代理）；
  - 线程安全滑动窗口 **RPM 限流**、三态**熔断器**（`closed` / `open` / `half_open`）与后台定时健康巡检；
  - 真实 OpenAI 兼容会话转发、**多模态 `image_url` 图片解析**、SSE 流式透传、模型主备端点容灾（Atlas → Ollama）及跨模型 Fallback 重试。
- **三阶段智能路由决策引擎（`packages/gateway-server`，`:12241`）**：
  - **Stage 1 硬规则引擎（< 1ms）**：JSONB 条件树 + 优先级首条命中（安全拦截、内网隐私本地路由、超长上下文、预算降级、JSON 强制路由）；
  - **Stage 2 任务分类与能力矩阵过滤（< 5ms）**：自动识别 `vision` / `coding` / `reasoning` / `chinese_optimization` / `long_doc` / `chat` 等能力标签；
  - **Stage 3 五维动态评分（< 3ms）**：速度 / 成本 / 质量 / 偏好 / 窗口惩罚综合打分（支持 `deterministic` 与 `weighted_roulette`）；
  - **三层 Fallback 容灾**：模型级 → 供应商级 → 全局兜底，全链路附加 `X-Smart-Route-*` 与 `X-Rust-*` 审计响应头。
- **Vue 3 智能控制台（`dashboard`，`:12240`）**：
  - **智能对话入口（`/chat`）**：支持 `auto` 三模型自动切换、手动指定模型、图片上传/剪贴板粘贴/一键测试图、SSE 流式输出、可折叠思考过程、路由决策溯源条与故障演练；
  - **大模型管理（`/models`）**：模型新增/编辑/启停/删除、密钥脱敏、实时单模型/全量探活、`.env` 一键同步、熔断状态监控；
  - **智能路由配置（`/routing/*`）**：路由规则管理、能力矩阵管理、评分权重与容灾策略、在线演练与审计日志。
- **统一 `.env` 配置与 Bun 自动化运维**：
  - 数据库、端口、大模型密钥、探活/熔断参数与 Git 推送配置统一收口于根目录 `.env`；
  - 一键启动（自动清理占用端口）、二进制全量备份（按 PG 版本分目录并保留最近 3 份）、一键恢复与自动提交推送。

---

## 当前接入的 3 个真实模型与默认智能路由策略

| 模型标识 | 供应商 | 接入方式 | 默认路由命中场景 |
| :--- | :--- | :--- | :--- |
| `qwen4-35b-a3b-mtp` | `atlas_qwen4`（Atlas LAN + Ollama 备端点） | 局域网免代理直连（支持视觉） | **图片/多模态解析（`vision`）**、内网隐私（`x-data-privacy=local`）、超 64K 长文档 |
| `deepseek-flash` | `deepseek_official`（DeepSeek 官方） | OpenAI 兼容 HTTPS | **代码开发（`coding`）**、**逻辑推理（`reasoning`）**、JSON 结构化（`x-require-json=true`） |
| `Qwen/Qwen3.8-27B` | `siliconflow`（SiliconFlow） | OpenAI 兼容 HTTPS | **中文通用对话/文案（`chinese_optimization` / `chat`）**、预算超限降级、全局兜底 |

---

## 项目结构

```text
aidemo-jzxy/
├── .env / .env.example              # 统一环境配置入口（数据库 / 端口 / 三大模型 / 熔断 / Git）
├── Cargo.toml                       # Rust Workspace（crates/llm-gateway）
├── crates/
│   └── llm-gateway/                 # Rust 大模型管理、探活、限流熔断与真实上游代理网关 (:12242)
├── packages/
│   ├── shared/                      # 前后端共享 TS 严格类型、Zod Schema、统一异常与审计头
│   └── gateway-server/              # TS 智能路由主网关（三阶段引擎 + 三层 Fallback + 迁移脚本 :12241）
├── dashboard/                       # Vue 3 + Vite 6 控制台（智能对话 / 模型管理 / 智能路由 :12240）
├── database/
│   └── pg-17.10/                    # 按 PG 版本自动归档的二进制全量备份（仅保留最近 3 份）
├── scripts/
│   ├── start-all.ts                 # bun run all：自动检测并清理占用端口，一键启动全部服务
│   ├── db-backup.ts                 # bun run backup / restore：二进制全量备份与恢复最新备份
│   ├── mygit.ts                     # bun run mygit：自动暂存、提交并推送当前分支
│   ├── reset_live_smart_route.sql   # 清理演示数据并按 3 个实接模型重配智能路由
│   └── bench.ts / deploy.sh / service.sh
├── tests/e2e/                       # Playwright 端到端集成测试
├── deploy/                          # Docker Compose + Prometheus 可观测编排
└── doc/
    ├── 项目知识库/                  # 架构、技术栈、数据库结构与术语定义（与代码同步最新）
    └── 智能路由/                    # 需求设计、原型设计、任务详情、测试与集成报告
```

---

## 快速启动

### 1. 环境准备与配置
```bash
# 复制配置模板并填入数据库连接与大模型 API Key
cp .env.example .env

# 安装 JS/TS 依赖并编译全栈代码（TS + Rust）
pnpm install
pnpm build
cargo build -p llm-gateway

# 执行 PostgreSQL 建表与迁移（如需清除历史演示数据，可执行 reset_live_smart_route.sql）
pnpm db:migrate
```

### 2. 一键启动全部服务（推荐）
```bash
bun run all
```
`bun run all` 会自动加载根目录 `.env`，检查 PostgreSQL 连通性，**自动检测并清理被占用的 `12242` / `12241` / `12240` 端口**，按顺序拉起 Rust 网关、TS 主网关与前端控制台。

### 3. 访问入口（`12240–12245` 端口区间）
- **智能路由统一对话入口**：`http://127.0.0.1:12240/chat`
- **大模型接入与生命周期管理**：`http://127.0.0.1:12240/models`
- **智能路由配置（规则 / 矩阵 / 权重 / 演练）**：`http://127.0.0.1:12240/routing/rules`
- **TS 主网关 Swagger OpenAPI 文档**：`http://127.0.0.1:12241/swagger-ui/`
- **TS 主网关探活与监控**：`http://127.0.0.1:12241/health` · `/ready` · `/live` · `/metrics`
- **Rust 大模型网关探活**：`http://127.0.0.1:12242/health`

---

## 常用运维与验证命令

```bash
# 一键全量运维命令（Bun）
bun run all                 # 检测并清理占用端口后启动 Rust + TS + 前端全部服务
bun run backup              # 二进制全量备份 PostgreSQL 至 database/pg-<ver>/（仅留最近 3 份）
bun run restore             # 自动恢复最近的 .dump 备份并通知网关刷新缓存
bun run mygit [提交说明]     # 自动暂存、提交并推送当前分支至远端 Git 仓库

# 质量校验与测试命令
cargo test -p llm-gateway   # Rust 限流器、熔断器与密钥脱敏单元测试
pnpm typecheck              # 全仓 TypeScript + vue-tsc 严格类型检查
pnpm test                   # Vitest 单元测试 + PostgreSQL 接口集成测试
pnpm test:e2e               # Playwright 浏览器 E2E 集成测试
pnpm bench                  # 智能路由引擎 5000 次性能基准压测（< 10ms 目标）
```

## 核心 API 速览

- **统一 OpenAI 兼容对话（含图片视觉与流式 SSE）**：`POST /v1/chat/completions`（`model: "auto"`）
- **Rust 本地图片直连解析**：`POST /api/rust-llm/vision/analyze`
- **大模型生命周期管理（Rust 承载）**：
  - `GET /api/smart-route/models`、`POST /api/smart-route/models`、`PUT /api/smart-route/models/update`
  - `POST /api/smart-route/models/action/{toggle|health|probe|delete}`
  - `POST /api/smart-route/models/probe-all`、`POST /api/smart-route/models/sync-env`
- **智能路由配置与演练**：
  - `/api/v1/routing/rules*`、`/api/smart-route/matrix*`、`/api/smart-route/weights*`、`/api/smart-route/fallback*`
  - `POST /api/smart-route/simulate`、`GET /api/smart-route/audit-logs`
