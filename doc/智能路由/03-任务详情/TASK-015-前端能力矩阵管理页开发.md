# ═══════════════════════════════════════════════
# TASK-015: 前端能力矩阵管理页开发
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-015
- **所属模块**     : Epic-4 前端配置页面 > Feature-4.3 能力矩阵页
- **关联需求**     : 需求文档 §6
- **优先级**       : P1 (重要功能)
- **预估工时**     : 6 小时
- **前置依赖**     : TASK-013
- **后续被依赖**   : 无

## 📝 任务描述
对照原型 02 实现 MatrixView.vue、MatrixCell.vue 与 MatrixImportModal.vue，支持 0~10 色标单元格点击即改、添加自定义维度、批量导入导出、刷新缓存与过滤阈值保存。

## 🛠️ 技术要求
- **框架/语言**   : Vue 3 Composition API / TypeScript
- **代码位置**    : dashboard/src/views/routing/MatrixView.vue, dashboard/src/components/routing/MatrixCell.vue, MatrixImportModal.vue
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 实现色标评分单元格（8~10 绿 / 5~7 黄 / 1~4 红 / 0 灰）与点击内联编辑
2. 实现 + 添加能力维度、批量导入 JSON 弹窗、一键导出与刷新缓存按钮
3. 实现质量分进度条、上下文窗口展示与底部过滤阈值配置保存

## 📁 涉及文件
- **新建**: dashboard/src/views/routing/MatrixView.vue
- **新建**: dashboard/src/components/routing/MatrixCell.vue
- **新建**: dashboard/src/components/routing/MatrixImportModal.vue

## ✅ 验收标准 (Definition of Done)
- [ ] 单元格修改 0~10 分即时落库并变色
- [ ] 自定义维度与批量导入功能可用
- [ ] 阈值修改保存后刷新页面持久化保持
