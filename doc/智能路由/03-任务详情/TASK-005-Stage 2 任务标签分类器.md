# ═══════════════════════════════════════════════
# TASK-005: Stage 2 任务标签分类器
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-005
- **所属模块**     : Epic-2 智能路由引擎 > Feature-2.3 任务分类
- **关联需求**     : 需求文档 §3.2
- **优先级**       : P1 (重要功能)
- **预估工时**     : 6 小时
- **前置依赖**     : TASK-002
- **后续被依赖**   : TASK-006, TASK-009

## 📝 任务描述
实现多信号任务标签分类器，根据消息内容、多模态块、tools、response_format、Token 估算与中文占比自动识别所需能力标签。

## 🛠️ 技术要求
- **框架/语言**   : TypeScript
- **代码位置**    : packages/gateway-server/src/engine/classifier.ts
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 检测 vision / audio 多模态内容与 function_calling / structured_output 结构参数
2. 基于可配置关键词和正则检测 coding / reasoning / math，基于阈值检测 long_doc 与 chinese_optimization
3. 支持从 routing_classifier_config 热更新分类阈值与关键词规则

## 📁 涉及文件
- **新建**: packages/gateway-server/src/engine/classifier.ts

## ✅ 验收标准 (Definition of Done)
- [ ] 多模态/工具/代码/推理/长文本/中文请求准确输出对应标签
- [ ] 空消息安全兜底为 chat 标签
- [ ] 分类耗时 < 1ms
