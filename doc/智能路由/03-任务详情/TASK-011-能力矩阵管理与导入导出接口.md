# ═══════════════════════════════════════════════
# TASK-011: 能力矩阵管理与导入导出接口
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-011
- **所属模块**     : Epic-3 配置管理 API > Feature-3.2 能力矩阵 API
- **关联需求**     : 需求文档 §5.2
- **优先级**       : P1 (重要功能)
- **预估工时**     : 6 小时
- **前置依赖**     : TASK-001, TASK-004
- **后续被依赖**   : TASK-013, TASK-015

## 📝 任务描述
实现能力矩阵查询、单元格评分更新、自定义能力维度增删、批量导入导出、过滤阈值配置与手动刷新缓存接口。

## 🛠️ 技术要求
- **框架/语言**   : Fastify / Zod / Drizzle ORM
- **代码位置**    : packages/gateway-server/src/routes/matrix.ts, packages/gateway-server/src/services/matrix.service.ts
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 实现 GET /api/smart-route/matrix、PUT /api/smart-route/matrix/cell（校验 0~10 分）
2. 实现 POST/DELETE /api/smart-route/matrix/dimensions、POST /api/smart-route/matrix/import、GET /api/smart-route/matrix/export
3. 实现 GET/PUT /api/smart-route/matrix/threshold 与 POST /api/smart-route/matrix/refresh

## 📁 涉及文件
- **新建**: packages/gateway-server/src/services/matrix.service.ts
- **新建**: packages/gateway-server/src/routes/matrix.ts

## ✅ 验收标准 (Definition of Done)
- [ ] 评分超出 0~10 返回 400 校验错误
- [ ] 批量导入事务写入并刷新缓存
- [ ] 内置维度禁止删除，自定义维度可正常增删
