# ═══════════════════════════════════════════════
# TASK-012: 评分权重、Fallback、开关与分类器接口
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-012
- **所属模块**     : Epic-3 配置管理 API > Feature-3.3 权重与容灾 API
- **关联需求**     : 需求文档 §5.2
- **优先级**       : P1 (重要功能)
- **预估工时**     : 6 小时
- **前置依赖**     : TASK-001, TASK-004, TASK-008
- **后续被依赖**   : TASK-013, TASK-016

## 📝 任务描述
实现评分权重（全局/团队/用户）查询保存重置、三层 Fallback 配置与故障演练测试、特性开关与分类器配置接口。

## 🛠️ 技术要求
- **框架/语言**   : Fastify / Zod / Drizzle ORM
- **代码位置**    : packages/gateway-server/src/routes/weights.ts, fallback.ts, system.ts
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 实现 GET/PUT /api/smart-route/weights 与 POST /api/smart-route/weights/reset（严格校验五维总和=100）
2. 实现 GET/PUT /api/smart-route/fallback 与 POST /api/smart-route/fallback/test
3. 实现 /api/smart-route/feature-flag 与 /api/smart-route/classifier-config GET/PUT 接口

## 📁 涉及文件
- **新建**: packages/gateway-server/src/services/weights.service.ts
- **新建**: packages/gateway-server/src/routes/weights.ts
- **新建**: packages/gateway-server/src/routes/fallback.ts
- **新建**: packages/gateway-server/src/routes/system.ts

## ✅ 验收标准 (Definition of Done)
- [ ] 权重总和非 100 时返回 400 明确错误
- [ ] Fallback 测试接口返回逐层降级轨迹
- [ ] 开关与分类器更新后即时热生效
