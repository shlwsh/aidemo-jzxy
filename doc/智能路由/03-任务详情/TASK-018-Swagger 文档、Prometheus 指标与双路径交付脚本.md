# ═══════════════════════════════════════════════
# TASK-018: Swagger 文档、Prometheus 指标与双路径交付脚本
# ═══════════════════════════════════════════════

## 📋 基本信息
- **Task ID**      : TASK-018
- **所属模块**     : Epic-5 增强与兼容 > Feature-5.2 可观测与交付
- **关联需求**     : 需求文档 §5.2
- **优先级**       : P2 (次要功能)
- **预估工时**     : 4 小时
- **前置依赖**     : TASK-017
- **后续被依赖**   : 无

## 📝 任务描述
集成 Swagger UI (/swagger-ui/)、Prometheus 指标 (/metrics)、探活端点 (/health /ready /live)，提供纯 TS 多阶段 Dockerfile、docker-compose.yml 与 deploy.sh/service.sh 双路径部署脚本。

## 🛠️ 技术要求
- **框架/语言**   : Fastify Swagger / Docker / Bash
- **代码位置**    : Dockerfile, deploy/docker-compose.yml, scripts/deploy.sh, scripts/service.sh
- **编码规范**    : 严格遵循 `TS编码规范.md`（strict 模式、零 any）、`后端编码规范.md`（Drizzle ORM、统一异常）、`前端编码规范.md`（Vue 3 组合式 API）

## 📐 实现步骤
1. 注册 @fastify/swagger 与 @fastify/swagger-ui 暴露 /swagger-ui/ 与 /api-docs/openapi.json
2. 暴露 /health /ready /live 与 Prometheus 格式 /metrics（请求计数、路由阶段分布、延迟分位）
3. 编写 Node 22/24 纯 TS 多阶段 Dockerfile、docker-compose.yml、deploy.sh（保留 5 份备份）与 service.sh

## 📁 涉及文件
- **修改**: Dockerfile
- **新建**: deploy/docker-compose.yml
- **新建**: scripts/deploy.sh
- **新建**: scripts/service.sh

## ✅ 验收标准 (Definition of Done)
- [ ] /health /ready /live /metrics /swagger-ui/ 全部返回 200
- [ ] deploy.sh 与 service.sh 具备可执行权限与语法检查通过
- [ ] Dockerfile 多阶段构建产物精简
