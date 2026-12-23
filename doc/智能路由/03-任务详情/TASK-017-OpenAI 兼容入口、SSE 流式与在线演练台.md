# ═══════════════════════════════════════════════
# TASK-017: OpenAI 兼容入口、SSE 流式与在线演练台
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-017
- **所属模块**     : Epic-5 增强与兼容 > Feature-5.1 网关调用与演练
- **关联需求**     : 需求文档 §5.2
- **优先级**       : P2 (次要功能)
- **预估工时**     : 4 小时
- **前置依赖**     : TASK-009, TASK-013
- **后续被依赖**   : TASK-018

## 📝 任务描述
实现 POST /v1/chat/completions（阻塞与 SSE 流式）、POST /api/smart-route/simulate 与前端 PlaygroundView.vue 在线路由演练及审计日志查看。

## 🛠️ 技术要求
- **框架/语言**   : Fastify / Vue 3 / TypeScript
- **代码位置**    : packages/gateway-server/src/routes/completions.ts, dashboard/src/views/routing/PlaygroundView.vue
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 实现 OpenAI 兼容 /v1/chat/completions，支持 stream: true 的 SSE 逐块输出与 X-Smart-Route-* 响应头
2. 实现 /api/smart-route/simulate 与 /api/smart-route/audit-logs 接口
3. 实现前端路由演练台，可视化展示三阶段决策轨迹与审计日志

## 📁 涉及文件
- **新建**: packages/gateway-server/src/routes/completions.ts
- **新建**: dashboard/src/views/routing/PlaygroundView.vue

## ✅ 验收标准 (Definition of Done)
- [ ] POST /v1/chat/completions 阻塞与 SSE 流式均返回完整审计头
- [ ] 前端演练台可实时模拟 VIP/敏感/长文本/代码等请求
- [ ] 审计日志列表按时间倒序可查
