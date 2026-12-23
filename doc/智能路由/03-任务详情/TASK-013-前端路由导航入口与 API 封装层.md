# ═══════════════════════════════════════════════
# TASK-013: 前端路由导航入口与 API 封装层
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-013
- **所属模块**     : Epic-4 前端配置页面 > Feature-4.1 前端基础框架
- **关联需求**     : 需求文档 §6
- **优先级**       : P1 (重要功能)
- **预估工时**     : 4 小时
- **前置依赖**     : TASK-010, TASK-011, TASK-012
- **后续被依赖**   : TASK-014, TASK-015, TASK-016, TASK-017

## 📝 任务描述
初始化 Vue 3 + TypeScript + Vite + Pinia 控制台工程，配置 /gatewayApi Vite 代理、统一 Axios 拦截器、顶栏/子导航与全部路由 API 封装。

## 🛠️ 技术要求
- **框架/语言**   : Vue 3 / TypeScript / Vite 6 / Pinia / Axios
- **代码位置**    : dashboard/src/
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 配置 dashboard/vite.config.ts 将 /gatewayApi、/v1、/health、/metrics 代理至 127.0.0.1:8080
2. 封装 dashboard/src/api/http.ts 与 dashboard/src/api/routing/{rules,matrix,weights,fallback,system}.ts
3. 搭建 AI 网关控制台顶栏、智能路由二级导航与 Vue Router 路由配置

## 📁 涉及文件
- **新建**: dashboard/package.json
- **新建**: dashboard/vite.config.ts
- **新建**: dashboard/src/api/routing/index.ts
- **新建**: dashboard/src/types/routing.ts

## ✅ 验收标准 (Definition of Done)
- [ ] vue-tsc --noEmit 零错误
- [ ] Vite 代理连通 8080 网关且携带 X-Resource-Key
- [ ] Axios 拦截器统一解包 ApiResponse 与处理错误提示
