# ═══════════════════════════════════════════════
# TASK-016: 前端评分权重与容灾配置页开发
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-016
- **所属模块**     : Epic-4 前端配置页面 > Feature-4.4 评分权重与容灾页
- **关联需求**     : 需求文档 §6
- **优先级**       : P1 (重要功能)
- **预估工时**     : 4 小时
- **前置依赖**     : TASK-013
- **后续被依赖**   : 无

## 📝 任务描述
对照原型 03 实现 WeightsView.vue 与 WeightSliders.vue，支持全局/团队/用户三作用域切换、五维滑块总和=100 实时校验、选型模式切换、三层 Fallback 配置测试及开关/分类器配置。

## 🛠️ 技术要求
- **框架/语言**   : Vue 3 Composition API / TypeScript
- **代码位置**    : dashboard/src/views/routing/WeightsView.vue, dashboard/src/components/routing/WeightSliders.vue
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 实现全局/团队级/用户级 Tab 切换与五维联动滑块 + 实时总和校验条
2. 实现 deterministic 与 weighted_roulette 选型模式单选卡片及保存/重置
3. 集成三层 Fallback 策略配置、一键故障演练测试以及特性开关与分类器面板

## 📁 涉及文件
- **新建**: dashboard/src/views/routing/WeightsView.vue
- **新建**: dashboard/src/components/routing/WeightSliders.vue

## ✅ 验收标准 (Definition of Done)
- [ ] 总和非 100 时禁止保存并标红提示
- [ ] 保存与重置实时同步 PostgreSQL 与缓存
- [ ] Fallback 一键演练清晰展示 Tier 1/2/3 结果
