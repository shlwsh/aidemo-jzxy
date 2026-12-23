# ═══════════════════════════════════════════════
# TASK-010: 路由规则 CRUD 与排序接口
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-010
- **所属模块**     : Epic-3 配置管理 API > Feature-3.1 规则管理 API
- **关联需求**     : 需求文档 §5.2
- **优先级**       : P0 (核心功能)
- **预估工时**     : 6 小时
- **前置依赖**     : TASK-001, TASK-004
- **后续被依赖**   : TASK-013, TASK-014

## 📝 任务描述
实现路由规则列表、创建、更新、假删除、拖拽排序与启停切换接口，全部通过 Drizzle ORM 执行并即时触发缓存热更新。

## 🛠️ 技术要求
- **框架/语言**   : Fastify / Zod / Drizzle ORM
- **代码位置**    : packages/gateway-server/src/routes/rules.ts, packages/gateway-server/src/services/rules.service.ts
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 实现 GET/POST /api/v1/routing/rules、PUT/DELETE /api/v1/routing/rules/:id
2. 实现 POST /api/v1/routing/rules/reorder 事务批量重排优先级与 POST /api/v1/routing/rules/:id/toggle
3. 校验活跃规则数量上限 100 条、条件树合法性与假删除 is_del=1

## 📁 涉及文件
- **新建**: packages/gateway-server/src/services/rules.service.ts
- **新建**: packages/gateway-server/src/routes/rules.ts

## ✅ 验收标准 (Definition of Done)
- [ ] CRUD/排序/启停全链路在真实 PG 验证通过
- [ ] 删除采用 is_del=1 假删除
- [ ] 变更后内存缓存即时刷新生效
