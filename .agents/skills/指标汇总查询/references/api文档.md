# 指标汇总计算接口文档

## 基本信息

| 项目 | 值 |
|------|-----|
| 接口地址 | `http://172.16.9.115:16008/api/v2/portal/indicator_gather_index/calc/by_example` |
| 请求方式 | POST |
| Content-Type | application/json |

---

## 请求参数说明

| 参数名 | 类型 | 必填 | 含义 | 示例 |
|--------|------|------|------|------|
| calcDim | string | 是 | 统计时间维度 | `day` |
| dimXName | string | 是 | 分析维度，固定传 `时间` | `时间` |
| startDateKey | string | 是 | 开始日期，格式 `YYYY-MM-DD` | `2026-01-01` |
| endDateKey | string | 是 | 结束日期，格式 `YYYY-MM-DD` | `2026-01-31` |
| hospitalSoids | array | 是 | 医院权限列表；`[-1]` 表示全部 | `[-1]` |
| indicatorCaliberCode | string | 是 | 指标ID | `HSI03012564_1` |
| indicatorGatherIndexId | string | 是 | 指标ID（与 indicatorCaliberCode 保持一致） | `HSI03012564_1` |
| statisticDims | array | 是 | 统计维度，固定传 `["时间"]` | `["时间"]` |
| statisticPeriod | string | 是 | 统计周期维度，与 calcDim 保持一致 | `day` |
| useCache | boolean | 是 | 是否使用缓存，调试时传 `false` | `false` |

### calcDim / statisticPeriod 枚举值

| 值 | 含义 |
|----|------|
| `day` | 按天统计 |
| `month` | 按月统计 |
| `year` | 按年统计 |

---

## 完整请求示例

```json
{
  "calcDim": "day",
  "dimXName": "时间",
  "startDateKey": "2026-01-01",
  "endDateKey": "2026-01-31",
  "hospitalSoids": [-1],
  "indicatorCaliberCode": "HSI03012564_1",
  "indicatorGatherIndexId": "HSI03012564_1",
  "statisticDims": ["时间"],
  "statisticPeriod": "day",
  "useCache": false
}
```

### PowerShell（推荐，中文字段名正确显示）

```powershell
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$body = '{"calcDim":"day","dimXName":"时间","startDateKey":"2026-01-01","endDateKey":"2026-01-31","hospitalSoids":[-1],"indicatorCaliberCode":"HSI03012564_1","indicatorGatherIndexId":"HSI03012564_1","statisticDims":["时间"],"statisticPeriod":"day","useCache":false}'
$bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
$resp = Invoke-WebRequest -Uri 'http://172.16.9.115:16008/api/v2/portal/indicator_gather_index/calc/by_example' `
    -Method Post -ContentType 'application/json; charset=utf-8' -Body $bytes -UseBasicParsing
[System.Text.Encoding]::UTF8.GetString($resp.Content)
```

### curl（跨平台）

```bash
curl --location 'http://172.16.9.115:16008/api/v2/portal/indicator_gather_index/calc/by_example' \
--header 'Content-Type: application/json' \
--data '{"calcDim":"day","dimXName":"时间","startDateKey":"2026-01-01","endDateKey":"2026-01-31","hospitalSoids":[-1],"indicatorCaliberCode":"HSI03012564_1","indicatorGatherIndexId":"HSI03012564_1","statisticDims":["时间"],"statisticPeriod":"day","useCache":false}'
```

---

## 常见错误排查

| 现象 | 可能原因 | 处理方式 |
|------|----------|----------|
| HTTP 非 200 | 服务未启动或地址错误 | 确认 `172.16.9.115:16008` 可达 |
| 返回空数据 | 日期范围内无数据 | 扩大日期范围或核对指标ID |
| 参数校验失败 | calcDim 与 statisticPeriod 不一致 | 保持两者相同值 |
| 缓存脏数据 | useCache 为 true 时返回旧数据 | 设置 `useCache: false` |
