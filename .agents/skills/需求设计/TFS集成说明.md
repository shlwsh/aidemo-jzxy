# 需求设计流程中的 TFS 需求集成

当任务拆分阶段完成后，追加执行 TFS 需求同步：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/create_tfs_demands_from_tasks.ps1 `
  -WorkflowStatePath doc/{需求名称}/01-需求文档/workflow_state.json
```

该步骤负责：

1. 读取工作流状态
2. 遍历任务详情文件
3. 在 TFS 中创建需求或按规则跳过
4. 回写任务文档、任务汇总文档和状态文件

具体规则见：

- `.agents/skills/需求设计/任务拆分/TFS需求同步说明.md`
- `scripts/README-tfs-demand-sync.md`
