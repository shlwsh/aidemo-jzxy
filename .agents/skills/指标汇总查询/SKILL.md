---
name: 指标汇总查询
description: |
  调用医院指标汇总计算接口（indicator_gather_index/calc/by_example），按天/月/年等时间维度查询指定指标的统计数据。
  当用户提到"查询指标"、"指标汇总"、"指标计算"、"按天统计"、"获取指标数据"、"indicator_gather_index"等关键词时自动触发。
parameters:
  - name: indicatorId
    type: string
    description: 指标ID（同时用于 indicatorCaliberCode 与 indicatorGatherIndexId）
    required: true
  - name: startDateKey
    type: string
    description: 开始日期，格式 YYYY-MM-DD
    required: true
  - name: endDateKey
    type: string
    description: 结束日期，格式 YYYY-MM-DD
    required: true
  - name: calcDim
    type: string
    description: 统计时间维度：day / month / year，默认 day
    required: false
  - name: hospitalSoids
    type: array
    description: 医院权限列表，默认 [-1]（全部）
    required: false
  - name: useCache
    type: boolean
    description: 是否使用缓存，默认 false
    required: false
deps:
  - references/api文档.md
---

# 指标汇总查询

## 接口地址

```
POST http://172.16.9.115:16008/api/v2/portal/indicator_gather_index/calc/by_example
Content-Type: application/json
```

## 快速调用模板

### PowerShell（推荐，支持中文字段名）

在 PowerShell 中必须使用以下方式调用，否则响应中的中文字段名会乱码：

```powershell
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$body = '{"calcDim":"{{calcDim}}","dimXName":"时间","startDateKey":"{{startDateKey}}","endDateKey":"{{endDateKey}}","hospitalSoids":[-1],"indicatorCaliberCode":"{{indicatorId}}","indicatorGatherIndexId":"{{indicatorId}}","statisticDims":["时间"],"statisticPeriod":"{{calcDim}}","useCache":false}'
$bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
$resp = Invoke-WebRequest -Uri 'http://172.16.9.115:16008/api/v2/portal/indicator_gather_index/calc/by_example' `
    -Method Post -ContentType 'application/json; charset=utf-8' -Body $bytes -UseBasicParsing
[System.Text.Encoding]::UTF8.GetString($resp.Content)
```

> **关键点**：
> - `[Console]::OutputEncoding = UTF8` — 控制台输出编码设为 UTF-8
> - 请求体先转为 `UTF8 字节数组` 再发送，避免 PowerShell 默认用系统编码序列化请求体
> - `GetString($resp.Content)` 将响应字节按 UTF-8 解码，确保中文字段名正常显示

### curl（跨平台备用）

```bash
curl --location 'http://172.16.9.115:16008/api/v2/portal/indicator_gather_index/calc/by_example' \
--header 'Content-Type: application/json' \
--data '{"calcDim":"{{calcDim}}","dimXName":"时间","startDateKey":"{{startDateKey}}","endDateKey":"{{endDateKey}}","hospitalSoids":[-1],"indicatorCaliberCode":"{{indicatorId}}","indicatorGatherIndexId":"{{indicatorId}}","statisticDims":["时间"],"statisticPeriod":"{{calcDim}}","useCache":false}'
```

> 填充 `{{...}}` 占位符后直接执行，无需修改其他字段。

## 工作流

1. **收集参数**：从用户输入中提取 `indicatorId`、日期范围、时间维度；缺失则询问用户
2. **构造请求**：按「快速调用模板」填充参数
3. **执行请求**：调用接口，打印完整响应
4. **解析结果**：提取关键数据字段，以表格或列表形式输出给用户
5. **异常处理**：若响应非 200 或 `code` 非成功，说明错误原因并提示用户检查参数

## 执行总则

- 所有说明与结果使用中文
- `indicatorCaliberCode` 与 `indicatorGatherIndexId` 始终保持相同值
- `dimXName` 与 `statisticDims[0]` 始终为 `时间`
- `statisticPeriod` 与 `calcDim` 始终保持相同值
- 默认 `hospitalSoids: [-1]`（全部医院），如用户指定医院则替换
- 禁止修改生产数据；本 skill 仅执行只读查询

## 参考资源

- `references/api文档.md` — 完整字段说明、枚举值、响应示例
