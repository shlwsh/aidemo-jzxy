# ═══════════════════════════════════════════════
# TASK-001: 数据库表结构设计与迁移脚本
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-001
- **所属模块**     : Epic-1 基础设施 > Feature-1.1 数据库表
- **关联需求**     : 需求文档 §4
- **优先级**       : P0 (核心功能)
- **预估工时**     : 4 小时
- **前置依赖**     : 无
- **后续被依赖**   : TASK-003, TASK-006, TASK-010, TASK-011, TASK-012

## 📝 任务描述
在本地 PostgreSQL (aidemo_smart_route) 中创建智能路由所需的全部业务表、枚举、CHECK 约束、索引与初始演示种子数据，并通过 Drizzle ORM Schema 映射。

## 🛠️ 技术要求
- **框架/语言**   : PostgreSQL 17 / Drizzle ORM / TypeScript
- **代码位置**    : packages/gateway-server/migrations/001_init_smart_route.sql, packages/gateway-server/src/db/schema.ts
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 创建 rule_action 枚举与 routing_models/routing_rules/capability_dimensions/model_capabilities/routing_weights/smart_route_config/routing_feature_flags/routing_classifier_config/routing_audit_logs 表
2. 添加 is_del 假删除字段、权重 0..100 与总和=100 约束、复合索引
3. 编写 Drizzle ORM Schema 映射并初始化 6 模型 + 6 规则 + 能力矩阵 + 全局权重种子数据

## 📁 涉及文件
- **新建**: packages/gateway-server/migrations/001_init_smart_route.sql
- **新建**: packages/gateway-server/src/db/schema.ts
- **新建**: packages/gateway-server/src/db/client.ts

## ✅ 验收标准 (Definition of Done)
- [ ] SQL 迁移在 PostgreSQL 17 幂等执行通过
- [ ] 权重非法总和或非法 mode 被 CHECK 约束拒绝
- [ ] Drizzle ORM 可无拼接 SQL 读写全部 9 张表
