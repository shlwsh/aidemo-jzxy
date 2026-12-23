# API 调用验证规范

## 强制要求

**每个测试用例必须包含 API 调用验证**，确保前端与后端的集成正确性。

## 验证方式

```typescript
// 方式1: 等待特定 API 响应（推荐 - 验证响应状态）
const apiResponse = page.waitForResponse(res => 
  res.url().includes('/api/v1/xxx') && res.status() === 200
)
// 触发操作...
const res = await apiResponse
expect(res.status()).toBe(200)

// 方式2: 同时验证请求和响应
const [req, res] = await Promise.all([
  page.waitForRequest(req => req.url().includes('/api/v1/xxx')),
  page.waitForResponse(res => res.status() === 200)
])
// 触发操作...
expect(req.method()).toBe('POST')
expect(res.status()).toBe(200)

// 方式3: 监听并记录所有 API 调用
const apiResponses: { url: string; status: number }[] = []
page.on('response', response => {
  if (response.url().includes('/api/v1/xxx')) {
    apiResponses.push({ url: response.url(), status: response.status() })
  }
})
// 触发操作...
expect(apiResponses.length).toBeGreaterThan(0)
expect(apiResponses.every(r => r.status === 200)).toBe(true)
```

## 测试用例模板

```typescript
test('XXX-功能名称 - 操作描述', async ({ page }) => {
  // 1. 监听相关 API 响应
  const apiResponse = page.waitForResponse(res => 
    res.url().includes('/api/v1/module/action') && res.status() === 200
  )
  
  // 2. 执行 UI 操作
  await page.click('button.submit')
  
  // 3. 验证 API 响应成功
  const res = await apiResponse
  expect(res.status()).toBe(200)
  
  // 4. 验证 UI 响应
  await expect(page.locator('.success-message')).toBeVisible()
})
```

## 必须验证的 API 类型

| 操作类型 | API 端点示例 | 验证内容 |
|---------|-------------|---------|
| 页面加载 | `/api/v1/xxx/list`, `/api/v1/xxx/tree` | 请求方法、响应状态 |
| 查询筛选 | `/api/v1/xxx/query` | 请求参数、响应数据结构 |
| 新增操作 | `/api/v1/xxx/create` | 请求体、响应结果 |
| 编辑操作 | `/api/v1/xxx/update` | 请求体、响应结果 |
| 删除操作 | `/api/v1/xxx/delete` | 请求参数、响应结果 |
| 导出操作 | `/api/v1/xxx/export` | 请求参数、响应类型 |

## 检查清单

- [ ] 每个涉及数据加载的用例验证了对应的 API 请求
- [ ] 每个 CRUD 操作验证了对应的 API 调用
- [ ] API 请求方法（GET/POST/PUT/DELETE）正确
- [ ] 请求参数或请求体符合预期
- [ ] **响应状态码必须验证（强制要求）**
- [ ] 响应数据结构符合预期

## API 边界验证

### 必须测试的场景

1. **正常场景（Happy Path）** - 操作成功
2. **异常场景** - 错误参数、权限不足、资源不存在等
3. **边界条件** - 空数据、超长输入、特殊字符等
4. **并发场景** - 如适用

### 边界测试用例模板

```typescript
test.describe('XXX-功能 - API边界验证', () => {
  test('正常场景 - 操作成功', async ({ page }) => {
    const res = await page.waitForResponse(r => r.status() === 200)
    expect(res.status()).toBe(200)
  })

  test('异常场景 - 参数错误', async ({ page }) => {
    const res = await page.waitForResponse(r => r.status() === 400)
    expect(res.status()).toBe(400)
  })

  test('边界条件 - 空数据处理', async ({ page }) => {
    // 验证空数据时 UI 显示正确
    await expect(page.locator('.empty-state')).toBeVisible()
  })
})
```
