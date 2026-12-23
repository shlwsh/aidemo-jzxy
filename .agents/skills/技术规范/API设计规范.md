# API规范

## 1. 总则

### 1.1 设计原则

| 原则               | 说明                                                       |
| ------------------ | ---------------------------------------------------------- |
| 一致性             | 所有 API 遵循统一的风格和约定                              |
| 可预测性           | 开发者能根据约定推断未知 API 的行为                        |
| RESTful 语义       | 正确使用 HTTP 方法和状态码                                 |
| 向后兼容           | API 变更不应破坏现有客户端                                 |
| 最小暴露           | 只暴露客户端需要的数据，避免过度返回                       |
| 安全优先           | 所有接口默认需要认证，公开接口显式标注                     |

### 1.2 API 风格

| 属性           | 选择                                                       |
| -------------- | ---------------------------------------------------------- |
| 架构风格       | RESTful                          |
| 数据格式       | JSON（`Content-Type: application/json`）                   |
| 字符编码       | UTF-8                                                      |
| 时间格式       | ISO 8601（`2024-01-15T08:30:00.000Z`）                     |
| 时区           | 存储/传输使用 UTC，展示层转换本地时区                      |
| 金额           | [最小单位整数（分）/ 字符串定点小数]                       |

---

## 2. URL 设计

### 2.1 基础结构

```
https://{host}/api/{version}/{product}[/{sub_product}][/{module}][/{action}]
```

| 组成部分       | 规则                             | 示例                           |
| -------------- | -------------------------------- | ------------------------------ |
| 协议           | 强制 HTTPS                       | `https://`                     |
| 基础路径       | 统一前缀 `/api`                  | `/api/...`                     |
| 版本号         | 路径版本控制                     | `/api/v1/...`                  |
| 产品名         | 统一约定`agent_framework`        | `/api/v1/agent_framework`        |
| 子产品名       | 统一约定`admin`                  | `/api/v1/agent_framework/admin`        |
| 功能模块       | 具体的功能模块                    | `/api/v1/agent_framework/admin/roles/` |
| 动作           | 具体的接口动作                   | `/api/v1/agent_framework/admin/roles/add_roles` |

### 2.2 命名规则

```
✅ 正确示例
POST    /api/v1/agent_framework/admin/roles/add_roles

❌ 错误示例
POST    /api/v1/getUsers           ← 动词（URL 中不用动词）
POST    /api/v1/user               ← 单数（资源名用复数）
POST    /api/v1/userProfiles       ← camelCase（应 snake_case）
POST    /api/v1/user-profiles      ← kebab-case（应 snake_case）
```

| 规则                     | 说明                                                 |
| ------------------------ | ---------------------------------------------------- |
| 名词复数                 | 资源名一律使用复数：`/users` 而非 `/user`            |
| snake_case               | 多单词使用 snake_case：`/order_items`                |
| 不含动词                 | HTTP 方法已表达动作，URL 不需要动词                  |
| 嵌套不超过 2 层          | `/users/{id}/orders` ✅ `/users/{id}/orders/{id}/items` ⚠️ |
| 非 CRUD 操作             | 使用动作子路径：`POST /api/v1/orders/{id}/cancel`    |
| 查询参数 camelCase       | `?pageSize=10&sortBy=createdAt`                      |

### 2.3 非 CRUD 操作约定

<!-- 当无法用标准 CRUD 映射时的处理方式 -->

```
# 状态变更类
POST   /api/v1/agent_framework/orders/cancel          取消订单
POST   /api/v1/agent_framework/orders/{id}/confirm         确认订单
POST   /api/v1/agent_framework/users/{id}/activate         激活用户
POST   /api/v1/agent_framework/users/{id}/deactivate       停用用户

# 批量操作
POST   /api/v1/agent_framework/users/batch-delete           批量删除
POST   /api/v1/agent_framework/orders/batch-export          批量导出

# 查询类（复杂查询）
POST   /api/v1/agent_framework/users/search                 复杂搜索（请求体传参）
```

---

## 3. HTTP 方法语义

### 3.1 方法定义

>所有API接口统一使用 **POST** 方法，不允许使用GET/PUT/DELETE等

---

## 4. 请求规范

### 4.1 请求头

| Header              | 必填 | 说明                                         | 示例                          |
| -------------------- | ---- | -------------------------------------------- | ----------------------------- |
| `Content-Type`       | ✅   | 请求体格式                                   | `application/json`            |
| `Accept`             | 推荐 | 期望的响应格式                               | `application/json`            |
| `Authorization`      | 条件 | 认证令牌（除公开接口外）                     | `Bearer eyJhbGci...`         |
| `X-Request-Id`       | 推荐 | 请求追踪 ID（客户端生成或服务端自动生成）    | `req_a1b2c3d4`               |
| `Accept-Language`    | 可选 | 语言偏好                                     | `zh-CN`                       |
| `X-Client-Version`   | 可选 | 客户端版本号                                 | `1.2.0`                       |

### 4.2 请求参数位置

| 参数类型         | 位置           | 示例                                               |
| ---------------- | -------------- | -------------------------------------------------- |
| 资源标识         | Path           | `/users/{id}`                                      |
| 创建/更新数据    | Request Body   | `{ "name": "John", "email": "john@example.com" }` |
| 认证信息         | Header         | `Authorization: Bearer xxx`                        |
| 幂等键           | Header         | `Idempotency-Key: key_abc123`                      |

### 4.3 分页参数

```json
    {
        "pageNo": 0,
        "pageSize": 10,
        "pageType": "A"
    }
```

| 参数         | 类型     | 默认值       | 说明                               | 限制               |
| ------------ | -------- | ------------ | ---------------------------------- | ------------------ |
| `pageNo`     | number   | `1`          | 当前页码（从 1 开始）               | ≥ 1                |
| `pageSize`   | number   | `10`         | 每页条数                           | 1 ~ 100            |
| `pageType`   | string   | `P`          | 分页类型 P分页，A不分页             | 不传、传null或传入非法值，默认：P |


### 4.5 请求体规范

```jsonc
// ✅ 字段命名使用 camelCase
{
  "userName": "john_doe",
  "email": "john@example.com",
  "phoneNumber": "+8613800138000",
  "dateOfBirth": "1990-05-15",
  "address": {
    "province": "浙江省",
    "city": "杭州市",
    "detail": "西湖区xxx路xxx号"
  },
  "tags": ["vip", "premium"]
}

// ❌ 不允许
{
  "user_name": "john",    // snake_case
  "UserName": "john",     // PascalCase
  "DATE": "2024-01-01"    // UPPER_CASE
}
```

---

## 5. 接口响应格式规范（全局统一）

### 5.1 通用字段说明
| 字段名       | 类型    | 说明                                          |
|--------------|---------|-----------------------------------------------|
| code         | number  | 状态码：200（成功）、500（服务器异常）、400（参数错误） |
| success      | boolean | 成功标识：true（成功）、false（失败）          |
| errorDetail  | string  | 错误明细：失败时为具体异常信息，成功时为null   |
| data         | any     | 业务数据：成功时返回数据，失败时为null         |
| timestamp    | string  | 响应时间：格式 `YYYY-MM-DD HH:mm:ss.SSSZ`      |

### 5.2 具体响应格式
#### 5.2.1 成功响应（非分页）
```json
{
  "code": 200,
  "success": true,
  "error_detail": null,
  "data": {
    "id": 1,
    "user_name": "张三",
    "is_del": 0
  },
  "timestamp": "2026-02-03 10:30:00.000Z"
}
```

#### 5.2.2 分页响应
```json
{
  "code": 200,
  "success": true,
  "error_detail": null,
  "data": {
    "list": [
      {"id": 1, "user_name": "张三", "is_del": 0},
      {"id": 2, "user_name": "李四", "is_del": 0}
    ],
    "total": 100,  // 总条数
    "pageNo": 1,     // 当前页码
    "pageSize": 10 // 页大小
  },
  "timestamp": "2026-02-03 10:30:00.000Z"
}
```

#### 5.2.3 失败响应
```json
{
  "code": 400,
  "success": false,
  "error_detail": "参数错误：userName不能为空",
  "data": null,
  "timestamp": "2026-02-03 10:30:00.000Z"
}
```
---

## 6. HTTP 状态码

### 6.1 状态码使用规范

#### 成功（2xx）

| 状态码 | 含义         | 使用场景                                       |
| ------ | ------------ | ---------------------------------------------- |
| `200`  | OK           | GET 成功、PUT/PATCH 更新成功                   |
| `201`  | Created      | POST 创建资源成功                              |
| `204`  | No Content   | DELETE 成功、无需返回数据的操作                |

#### 客户端错误（4xx）

| 状态码 | 含义              | 使用场景                                     |
| ------ | ----------------- | -------------------------------------------- |
| `400`  | Bad Request       | 请求参数校验失败、格式错误                   |
| `401`  | Unauthorized      | 未认证（未登录、Token 过期/无效）            |
| `403`  | Forbidden         | 已认证但无权限                               |
| `404`  | Not Found         | 资源不存在                                   |
| `405`  | Method Not Allowed| HTTP 方法不被允许                            |
| `409`  | Conflict          | 资源冲突（如唯一约束冲突、并发冲突）         |
| `413`  | Payload Too Large | 请求体过大                                   |
| `422`  | Unprocessable     | 语法正确但语义错误（业务规则校验失败）       |
| `429`  | Too Many Requests | 请求限流                                     |

#### 服务端错误（5xx）

| 状态码 | 含义                  | 使用场景                                   |
| ------ | --------------------- | ------------------------------------------ |
| `500`  | Internal Server Error | 未预期的服务端错误                         |
| `502`  | Bad Gateway           | 上游服务不可用                             |
| `503`  | Service Unavailable   | 服务暂时不可用（维护/过载）                |
| `504`  | Gateway Timeout       | 上游服务超时                               |

---

## 7. 版本管理

### 7.1 版本策略

| 属性             | 约定                                             |
| ---------------- | ------------------------------------------------ |
| 版本方式         | URL 路径版本（`/api/v1/`）                       |
| 当前版本         | `v1`                                             |
| 版本兼容         | 同一大版本内保持向后兼容                         |
| 废弃通知         | 至少提前 **[X]** 个月通知                        |
| 并行维护         | 最多同时维护 **[X]** 个版本                      |

### 7.2 兼容性变更（非破坏性）

以下变更被视为 **向后兼容**，不需要升级版本：

- ✅ 新增可选请求参数
- ✅ 新增响应字段
- ✅ 新增 API 端点
- ✅ 新增枚举值（客户端应能容忍未知枚举值）

### 7.3 破坏性变更

以下变更被视为 **破坏性变更**，需要新版本：

- ❌ 移除或重命名已有字段
- ❌ 更改字段类型
- ❌ 移除 API 端点
- ❌ 更改必填/选填规则
- ❌ 更改认证方式
- ❌ 更改错误码含义

### 7.4 废弃标记

```jsonc
/**
 * @deprecated 自 v1.5.0 起废弃，请迁移至 /api/v2/users
 * @sunset 2025-06-01
 * @successor /api/v2/users
 */
```

---

## 9. 通用功能约定

### 9.1 关联资源展开（Expand / Include）

```
# 展开关联资源，减少请求次数
POST /api/v1/orders/ord_123
{
    "id": "ord_123",
    "expand": "user,items"
}


# 响应
{
  "code": 0,
  "data": {
    "id": "ord_123",
    "status": "PAID",
    "user": {                    // 展开的用户对象
      "id": "usr_456",
      "name": "John Doe"
    },
    "items": [                   // 展开的订单项
      { "id": "item_1", "productName": "商品A", "quantity": 2 }
    ]
  }
}
```

### 9.2 批量操作

```jsonc
// POST /api/v1/users/batch

// 批量创建
{
  "action": "create",
  "items": [
    { "name": "User A", "email": "a@example.com" },
    { "name": "User B", "email": "b@example.com" }
  ]
}

// 批量删除
{
  "action": "delete",
  "ids": ["usr_a1", "usr_b2", "usr_c3"]
}

// 批量操作响应（部分成功场景）
{
  "code": 0,
  "data": {
    "total": 3,
    "succeeded": 2,
    "failed": 1,
    "results": [
      { "id": "usr_a1", "success": true },
      { "id": "usr_b2", "success": true },
      { "id": "usr_c3", "success": false, "error": { "code": 10004, "message": "用户不存在" } }
    ]
  }
}
```

### 9.3 限流

```jsonc
// 限流信息通过响应头返回
// X-RateLimit-Limit: 100          总配额
// X-RateLimit-Remaining: 95       剩余配额
// X-RateLimit-Reset: 1705312200   重置时间（Unix 时间戳）

// 超出限流
// HTTP 429 Too Many Requests
{
  "code": 10006,
  "message": "请求过于频繁，请稍后重试",
  "error": {
    "type": "RATE_LIMITED",
    "detail": "每分钟最多 100 次请求",
    "retryAfter": 30
  }
}
```

| 维度             | 默认限制                   | 可配置 |
| ---------------- | -------------------------- | ------ |
| 全局（按 IP）    | [如：100 次/分钟]          | 是     |
| 用户级别         | [如：1000 次/小时]         | 是     |
| 接口级别         | [如：登录 5 次/分钟]       | 是     |

---

## 10. 文件上传与下载

### 10.1 文件上传

```
# 单文件上传
POST /api/v1/files/upload
Content-Type: multipart/form-data

# 响应
{
  "code": 0,
  "data": {
    "fileId": "file_abc123",
    "fileName": "document.pdf",
    "fileSize": 1048576,
    "mimeType": "application/pdf",
    "url": "https://cdn.example.com/files/document.pdf"
  }
}

# 获取上传预签名 URL（大文件直传 OSS）
POST /api/v1/files/presigned-url
{
  "fileName": "large-video.mp4",
  "mimeType": "video/mp4",
  "fileSize": 104857600
}
```

### 10.2 文件约束

| 约束项           | 限制                                             |
| ---------------- | ------------------------------------------------ |
| 单文件大小       | [如：普通上传 10MB，预签名直传 1GB]              |
| 文件类型白名单   | [如：图片 jpg/png/webp，文档 pdf/docx]           |
| 文件名处理       | 服务端重命名，保留原始文件名记录                 |
| 病毒扫描         | [是 / 否]                                        |

---


## 11. 修订记录

| 版本   | 日期       | 修改人   | 修改内容                 |
| ------ | ---------- | -------- | ------------------------ |
| v0.1   | 2026-02-25 | 贾文亮   | 初稿创建                 |

---