# ═══════════════════════════════════════════════
# TASK-003: Stage 1 硬规则引擎核心实现
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-003
- **所属模块**     : Epic-2 智能路由引擎 > Feature-2.1 Stage 1 硬规则
- **关联需求**     : 需求文档 §3.1
- **优先级**       : P0 (核心功能)
- **预估工时**     : 6 小时
- **前置依赖**     : TASK-001, TASK-002
- **后续被依赖**   : TASK-004, TASK-009

## 📝 任务描述
实现 JSONB 条件树 AST 编译器（支持 AND/OR/NOT 最多 3 层嵌套、正则预编译、team/user/header/token/sensitivity/cost/time_window/geo/keyword 匹配）与优先级首条命中引擎。

## 🛠️ 技术要求
- **框架/语言**   : TypeScript / Vitest
- **代码位置**    : packages/gateway-server/src/engine/stage1.ts
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 实现 compileRule() 与 compileCondition()，缓存阶段预编译正则并限制嵌套深度 ≤ 3
2. 实现 evaluateStage1() 按优先级升序匹配、校验全局/团队/用户作用域、首条命中即终止
3. 支持 route / reject / fallback / cache_only 四种动作并返回耗时与命中详情

## 📁 涉及文件
- **新建**: packages/gateway-server/src/engine/stage1.ts
- **新建**: packages/gateway-server/tests/stage1.test.ts

## ✅ 验收标准 (Definition of Done)
- [ ] 31 条以上单测用例覆盖全部条件与三层嵌套，通过率 100%
- [ ] 单次评估延迟 < 1ms
- [ ] 非法正则与超深嵌套安全降级不崩溃
