---
name: 性能测试与修复
description: 基于 Artillery 的性能测试执行、瓶颈分析、自动修复与回归验证的完整闭环。支持模块级和项目级两种测试模式。
parameters:
  - name: test_level
    type: string
    description: 测试级别：module(模块级) / project(项目级)，执行时会询问用户选择
    required: true
  - name: module_name
    type: string
    description: 模块名称（模块级测试时必填，用于确定报告输出路径和获取模块文档）
    required: false
  - name: frontend_path
    type: string
    description: 前端项目绝对路径
    required: true
  - name: backend_path
    type: string
    description: 后端项目绝对路径（用于修复阶段）
    required: true
  - name: scenario
    type: string
    description: 测试场景文件（可选；默认运行所有场景）
    required: false
triggers:
  - pattern: "性能测试"
    action: invoke_skill
    parameters:
      test_level: "project"
  - pattern: "性能测试-(.+)"
    action: invoke_skill
    parameters:
      test_level: "module"
      module_name: "$1"
deps:
  - /step/00-约定与输入.md
  - /step/01-环境检测.md
  - /step/02-配置检查.md
  - /step/03-执行测试.md
  - /step/04-分析瓶颈.md
  - /step/05-生成报告.md
  - /step/06-定位代码.md
  - /step/07-产出修复方案.md
  - /step/08-实施修复.md
  - /step/09-验证修复.md
---

## 目标

执行 API 性能测试，自动分析瓶颈并实施修复，最终通过回归验证形成性能优化闭环。

**核心流程**：测试执行 → 瓶颈分析 → 代码定位 → 修复实施 → 回归验证

**支持模式**：
- **模块级**：针对特定模块进行性能测试和修复，报告输出到模块目录
- **项目级**：针对整个项目进行性能测试和修复，报告输出到项目级目录

## 执行总则

- 所有沟通与产出文档使用中文
- **模式选择**：执行前必须询问用户选择「模块级」或「项目级」
- **模块级要求**：选择模块级时必须提供模块名称，并从 `/doc/{module_name}/` 读取相关文档
- **强制报告规则**：每次测试必须产出以下两份报告（强制）：
  1. **《性能测试报告》**（HTML + JSON）- Step 05 强制产出
  2. **《修复内容报告》**（Markdown）- Step 07 强制产出
- **强制修复闭环**：发现瓶颈必须产出修复方案并验证
- **最小化改动**：优先采用最小代码改动解决性能问题
- **独立环境**：性能测试在独立测试环境执行，禁止压测生产环境
- **禁止自动停止**：必须完成所有步骤（Step 00-09）后才可停止，不得在中间任何步骤暂停或终止。即使遇到问题也必须继续执行后续步骤，直到完成完整的性能测试闭环

## 执行流程概览

| 步骤 | 名称 | 说明 |
|------|------|------|
| Step 00 | 约定与输入 | 询问用户选择测试级别，收集参数 |
| Step 01 | 环境检测 | 验证项目路径、Artillery 安装、环境变量 |
| Step 02 | 配置检查 | 验证性能测试场景配置 |
| Step 03 | 执行测试 | 运行负载/压力/稳定性测试 |
| Step 04 | 分析瓶颈 | 解析结果，识别瓶颈类型 |
| Step 05 | 生成报告 | **强制产出《性能测试报告》** |
| Step 06 | 定位代码 | 根据慢 API 定位到具体代码 |
| Step 07 | 产出修复方案 | **强制产出《修复内容报告》** |
| Step 08 | 实施修复 | 执行代码修改 |
| Step 09 | 验证修复 | 重新执行性能测试，对比指标 |

## 性能达标标准

| 指标 | 目标值 |
|------|--------|
| P95 响应时间 | < 1000ms |
| 错误率 | < 1% |
| CPU 使用率 | < 80% |
| 内存使用率 | < 90% |

**达标判断**：
- 性能达标 → 流程结束
- 性能未达标 → 继续下一轮 分析→修复→验证 循环
