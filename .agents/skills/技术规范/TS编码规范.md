# TypeScript 规范

## 类型使用

```typescript
// ✅ 优先使用 interface 定义对象结构
interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: Date;
}

// ✅ 使用 type 定义联合类型、交叉类型、工具类型
type UserRole = 'admin' | 'user' | 'guest';
type CreateUserInput = Omit<User, 'id' | 'createdAt'>;
type UserWithOrders = User & { orders: Order[] };

// ❌ 禁止使用 any（特殊情况需注释说明）
// ❌ 避免使用 @ts-ignore（使用 @ts-expect-error 替代并说明原因）

// ✅ 函数必须声明参数和返回值类型
function calculateTotal(items: OrderItem[]): number {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

// ✅ 使用泛型增强复用性
function findById<T extends { id: string }>(items: T[], id: string): T | undefined {
  return items.find(item => item.id === id);
}
```

## 类型规范要点

| 规则                       | 说明                                               |
| -------------------------- | -------------------------------------------------- |
| 禁止 `any`                | 使用 `unknown` 替代，必要时用类型守卫缩小范围      |
| 优先 `interface`          | 对象结构用 `interface`，组合类型用 `type`           |
| 必须声明返回类型           | 公共函数/方法必须显式声明返回类型                   |
| 使用严格模式               | `tsconfig.json` 中启用 `strict: true`              |
| 枚举使用 `const enum`     | 或使用 `as const` 对象替代                          |
| 禁止非空断言滥用           | `!` 操作符需注释说明确定不为空的理由                |
| 使用 `readonly`           | 不应被修改的属性声明为 `readonly`                   |

## `tsconfig.json` 关键配置

```jsonc
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "forceConsistentCasingInFileNames": true,
    "exactOptionalPropertyTypes": false  // 按团队实际决定
  }
}
```
--- 