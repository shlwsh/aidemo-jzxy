# ═══════════════════════════════════════════════
# TASK-009: 路由上下文构建与主流程串联
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-009
- **所属模块**     : Epic-2 智能路由引擎 > Feature-2.7 路由主流程
- **关联需求**     : 需求文档 §3
- **优先级**       : P0 (核心功能)
- **预估工时**     : 6 小时
- **前置依赖**     : TASK-004, TASK-007, TASK-008
- **后续被依赖**   : TASK-017

## 📝 任务描述
构建统一 RoutingContext，串联特性开关、Stage 1、Stage 2、Stage 3 与三层 Fallback，输出决策轨迹、审计响应头并异步写入审计日志。

## 🛠️ 技术要求
- **框架/语言**   : TypeScript
- **代码位置**    : packages/gateway-server/src/engine/pipeline.ts
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 解析请求头、消息 Token 估算、特性开关灰度判断与显式 model 透传逻辑
2. 串联 Stage 1 → Stage 2 → Stage 3 → Fallback 完整决策管线并统计各阶段耗时
3. 生成 X-Smart-Route-* 与 X-Trace-Id 响应头并持久化 routing_audit_logs

## 📁 涉及文件
- **新建**: packages/gateway-server/src/engine/pipeline.ts

## ✅ 验收标准 (Definition of Done)
- [ ] 全流程附加延迟 < 10ms
- [ ] 显式指定非 auto 模型时可按开关策略透传或校验健康度
- [ ] 每次决策均生成完整 X-Smart-Route-* 审计响应头
