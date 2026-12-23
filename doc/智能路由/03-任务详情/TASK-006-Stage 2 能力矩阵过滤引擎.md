# ═══════════════════════════════════════════════
# TASK-006: Stage 2 能力矩阵过滤引擎
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-006
- **所属模块**     : Epic-2 智能路由引擎 > Feature-2.4 能力过滤
- **关联需求**     : 需求文档 §3.2
- **优先级**       : P0 (核心功能)
- **预估工时**     : 6 小时
- **前置依赖**     : TASK-001, TASK-002
- **后续被依赖**   : TASK-007, TASK-009

## 📝 任务描述
基于 10 维及自定义能力矩阵过滤健康模型池，应用全局过滤阈值与上下文窗口占用率告警，并将候选模型收窄至最多 5 个。

## 🛠️ 技术要求
- **框架/语言**   : TypeScript
- **代码位置**    : packages/gateway-server/src/engine/stage2.ts
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 按任务必需能力维度校验 score >= globalCapabilityThreshold（默认 7）
2. 过滤 estimatedTokens > contextWindow 的模型并计算窗口占用率警告标记
3. 按综合能力匹配分降序截取 Top 5 候选模型并记录被淘汰原因

## 📁 涉及文件
- **新建**: packages/gateway-server/src/engine/stage2.ts

## ✅ 验收标准 (Definition of Done)
- [ ] 候选模型数量严格 ≤ 5
- [ ] 能力分低于阈值或超上下文窗口的模型被正确过滤
- [ ] 过滤耗时 < 5ms
