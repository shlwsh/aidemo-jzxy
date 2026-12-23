---
name: skills索引创建
description: 将 .Codex/skills 目录下的所有 skills 按 skills_system 规范格式写入 AGENTS.md 文件中。触发条件：用户输入"生成skills索引"、"更新AGENTS"、"创建skills索引"。
triggers:
  - 生成skills索引
  - 更新AGENTS
  - 创建skills索引
  - 注册skills
  - 更新skills注册
---

# Skills 索引创建

## 目的

将 `.Codex/skills` 目录下的所有 SKILL.md 文件按照 `<skills_system>` XML 规范格式注册到项目根目录的 `AGENTS.md` 文件中。

## 何时使用此技能

当用户表达以下意图时自动激活：
- 「生成skills索引」
- 「更新AGENTS」
- 「创建skills索引」
- 「注册skills」
- 「更新skills注册」
- 「把 skills 写入 AGENTS.md」

## 执行流程

### Step 1：扫描 skills 目录

1. 扫描 `.Codex/skills/` 目录
2. 查找所有 SKILL.md 文件
3. 提取每个 skill 的以下信息：
   - name: 技能名称（从 frontmatter 获取）
   - description: 技能描述（从 frontmatter 获取）
   - triggers：触发器
   - path: 技能文件路径

### Step 2：读取 SKILL.md 文件

对于每个找到的 SKILL.md 文件，读取其 YAML frontmatter：

```yaml
---
name: 技能名称
description: 技能描述
triggers:
  - 触发关键词
parameters:
  - 参数定义
deps:
  - 依赖文件
---
```

### Step 3：生成 AGENTS.md

按照以下格式生成 AGENTS.md 文件：

```xml
<skills_system priority="1">

## Available Skills

<!-- SKILLS_TABLE_START -->
<usage>
当用户请求执行任务时，请检查以下可用技能是否能更有效地帮助完成该任务。技能提供专业能力和领域知识。

如何使用技能：
- 去.Codex\skills目录下找对应的技能文件
- 技能内容将加载详细说明如何完成任务的指令
- 输出中提供的基础目录用于解析绑定的资源

使用说明：
- 只能使用下面 <available_skills> 中列出的技能
- 不要调用已经加载到上下文中的技能
- 每次技能调用都是无状态的
</usage>

<available_skills>

<skill>
<name>{skill-name}</name>
<description>{description}</description>
<location>project</location>
<triggers>
  - pattern: "开发-(.+)"
    action: invoke_skill
    parameters:
      module_name: "$1"
</triggers>
</skill>

<!-- 继续其他 skills -->

</available_skills>
<!-- SKILLS_TABLE_END -->

</skills_system>
```

### Step 4：写入文件

将生成的 XML 内容写入项目根目录的 `AGENTS.md` 文件。

## 输出文件

- **路径**: `AGENTS.md`（项目根目录）
- **格式**: XML (skills_system 规范)

## 注意事项

1. 只扫描 `.Codex/skills/` 目录下的 SKILL.md 文件
2. 从 YAML frontmatter 中提取 name 和 description 字段
3. 提取的内容不要更改，直接使用即可
4. 如果 AGENTS.md 已存在，先读取内容再更新
5. 不要自己制造内容，如果没有对应的技能信息，就不要提取了

## 示例

假设有以下 skills 结构：

```
.Codex/skills/
├── 需求开发/
│   └── SKILL.md
├── 需求设计/
│   ├── SKILL.md
│   └── 原型设计/
│       └── SKILL.md
└── 项目初载/
    └── SKILL.md
```
