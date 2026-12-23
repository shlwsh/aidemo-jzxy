# ═══════════════════════════════════════════════
# TASK-014: 前端路由规则管理页开发
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-014
- **所属模块**     : Epic-4 前端配置页面 > Feature-4.2 规则管理页
- **关联需求**     : 需求文档 §6
- **优先级**       : P1 (重要功能)
- **预估工时**     : 6 小时
- **前置依赖**     : TASK-013
- **后续被依赖**   : 无

## 📝 任务描述
对照原型 01 实现 RulesView.vue 与 RuleFormModal.vue，支持搜索、状态与范围筛选、拖拽优先级排序、条件构建、Switch 启停与二次确认删除。

## 🛠️ 技术要求
- **框架/语言**   : Vue 3 Composition API / TypeScript
- **代码位置**    : dashboard/src/views/routing/RulesView.vue, dashboard/src/components/routing/RuleFormModal.vue
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 实现顶部工具栏（名称搜索、全部/启用/停用、全局/团队级/用户级筛选）与 + 新建规则按钮
2. 实现拖拽行重排优先级（同步调用 /reorder）与 Switch 启停开关（调用 /toggle）
3. 实现 RuleFormModal 8 字段表单校验、结构化条件编辑器与删除二次确认弹窗

## 📁 涉及文件
- **新建**: dashboard/src/views/routing/RulesView.vue
- **新建**: dashboard/src/components/routing/RuleFormModal.vue

## ✅ 验收标准 (Definition of Done)
- [ ] 完整呈现 6 条种子规则与动作徽标
- [ ] 拖拽排序、新建、编辑、启停、删除均实时落库
- [ ] 表单校验拦截空名称或缺少目标模型
