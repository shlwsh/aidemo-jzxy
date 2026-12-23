# 任务拆分后自动创建 TFS 需求

在任务拆分完成并生成所有 `TASK-*.md` 之后，必须执行以下后置动作。

## 执行命令

```powershell
powershell -ExecutionPolicy Bypass -File scripts/create_tfs_demands_from_tasks.ps1 `
  -WorkflowStatePath doc/{需求名称}/01-需求文档/workflow_state.json
```

## 规则摘要

- 每个任务创建 1 条 TFS `需求`
- 标题直接使用任务标题
- 按标题 + 工作项类型 + 区域路径 + 迭代路径 + `智能体研发部` tag 查重
- 已存在则跳过
- 创建或跳过结果回写到：
  - 每个 `TASK-*.md`
  - 任务汇总文件
  - `workflow_state.json`

## 详细说明

完整字段映射与执行说明见：

- `scripts/README-tfs-demand-sync.md`
- `scripts/tfs-demand-config.json`
