# ═══════════════════════════════════════════════
# TASK-008: 三层 Fallback 容灾引擎
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-008
- **所属模块**     : Epic-2 智能路由引擎 > Feature-2.6 三层容灾
- **关联需求**     : 需求文档 §3.4
- **优先级**       : P0 (核心功能)
- **预估工时**     : 6 小时
- **前置依赖**     : TASK-002
- **后续被依赖**   : TASK-009, TASK-012

## 📝 任务描述
实现模型级（Tier 1）→ 供应商级（Tier 2）→ 全局保底（Tier 3）三层容灾降级机制，并提供故障模拟演练能力。

## 🛠️ 技术要求
- **框架/语言**   : TypeScript
- **代码位置**    : packages/gateway-server/src/engine/fallback.ts
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. Tier 1 按 modelFallbacks 映射寻找首个健康备选模型
2. Tier 2 按 providerPriority 切换至其他健康供应商的最高质量可用模型
3. Tier 3 回退到全局保底模型 globalDefaultModel 并记录完整降级链

## 📁 涉及文件
- **新建**: packages/gateway-server/src/engine/fallback.ts

## ✅ 验收标准 (Definition of Done)
- [ ] 模拟主模型故障触发 Tier 1 降级
- [ ] 模拟同供应商全部故障触发 Tier 2 跨供应商降级
- [ ] 模拟极端无候选场景触发 Tier 3 全局保底
