# ═══════════════════════════════════════════════
# TASK-002: 智能路由模块骨架与类型定义
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-002
- **所属模块**     : Epic-1 基础设施 > Feature-1.2 共享类型与引擎骨架
- **关联需求**     : 需求文档 §2
- **优先级**       : P0 (核心功能)
- **预估工时**     : 4 小时
- **前置依赖**     : 无
- **后续被依赖**   : TASK-003, TASK-005, TASK-006, TASK-008

## 📝 任务描述
搭建 pnpm TypeScript Monorepo 骨架，在 packages/shared 定义前后端共用的严格 TS 接口、Zod 校验 Schema、统一响应格式与路由审计头常量。

## 🛠️ 技术要求
- **框架/语言**   : TypeScript 5.7 (strict: true) / pnpm / Zod
- **代码位置**    : packages/shared/src/
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 配置根 pnpm-workspace.yaml 与 tsconfig.base.json (strict, noUncheckedIndexedAccess)
2. 定义 RoutingRule、ConditionNode、ModelCapability、RoutingWeight、FallbackPolicy、RoutingDecision、AuditHeaders 类型与 Zod Schema
3. 封装 BusinessException 与统一 ApiResponse 构造器

## 📁 涉及文件
- **新建**: package.json
- **新建**: pnpm-workspace.yaml
- **新建**: tsconfig.base.json
- **新建**: packages/shared/src/index.ts

## ✅ 验收标准 (Definition of Done)
- [ ] pnpm build 零错误且零 any
- [ ] Zod Schema 校验权重和=100、条件嵌套深度≤3
- [ ] 前后端均通过 @aidemo/shared 引用类型
