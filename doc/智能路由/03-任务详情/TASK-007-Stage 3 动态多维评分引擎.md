# ═══════════════════════════════════════════════
# TASK-007: Stage 3 动态多维评分引擎
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-007
- **所属模块**     : Epic-2 智能路由引擎 > Feature-2.5 动态评分
- **关联需求**     : 需求文档 §3.3
- **优先级**       : P0 (核心功能)
- **预估工时**     : 6 小时
- **前置依赖**     : TASK-006
- **后续被依赖**   : TASK-009

## 📝 任务描述
实现五维动态评分（速度、成本、质量、偏好、窗口惩罚），支持用户>团队>全局权重覆盖与 deterministic / weighted_roulette 两种选型模式。

## 🛠️ 技术要求
- **框架/语言**   : TypeScript
- **代码位置**    : packages/gateway-server/src/engine/stage3.ts
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 按 user > team > global 优先级解析生效权重配置
2. 计算候选模型在五维上的归一化得分（0~100）及加权总分
3. 实现 deterministic（最高分）与 weighted_roulette（Softmax 概率采样）选型

## 📁 涉及文件
- **新建**: packages/gateway-server/src/engine/stage3.ts

## ✅ 验收标准 (Definition of Done)
- [ ] 权重解析遵循 user > team > global 层级
- [ ] deterministic 多次执行结果稳定一致
- [ ] weighted_roulette 概率分布随高分显著倾斜且耗时 < 3ms
