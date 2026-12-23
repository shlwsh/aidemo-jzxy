# ═══════════════════════════════════════════════
# TASK-004: Stage 1 规则缓存与热更新
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-004
- **所属模块**     : Epic-2 智能路由引擎 > Feature-2.2 缓存与热更新
- **关联需求**     : 需求文档 §3.5
- **优先级**       : P0 (核心功能)
- **预估工时**     : 4 小时
- **前置依赖**     : TASK-003
- **后续被依赖**   : TASK-009, TASK-010, TASK-011, TASK-012

## 📝 任务描述
实现不可变快照缓存 SmartRouteCache，支持启动加载、CRUD 变更即时刷新、30 秒定时轮询热更新与手动刷新。

## 🛠️ 技术要求
- **框架/语言**   : TypeScript / Drizzle ORM
- **代码位置**    : packages/gateway-server/src/engine/cache.ts
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 从 PostgreSQL 批量加载活跃规则（预编译）、模型、能力矩阵、权重、Fallback、特性开关、分类器配置
2. 提供 getSnapshot() 零锁读取、reload() 原子替换、startAutoRefresh(30000) / stopAutoRefresh()
3. 记录缓存版本号、加载耗时与刷新时间戳

## 📁 涉及文件
- **新建**: packages/gateway-server/src/engine/cache.ts

## ✅ 验收标准 (Definition of Done)
- [ ] 配置变更后 reload 立即反映到下一次路由决策
- [ ] 30s 定时轮询正常触发且异常不破坏旧快照
- [ ] 并发读取热路径延迟 < 0.1ms
