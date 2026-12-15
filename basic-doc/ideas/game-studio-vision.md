# Ludus 作为 Studio 平台 —— 愿景与路线图

> 状态：**构想性思考**，不是已经承诺的计划。写于 2026-04-23，基于对
> [htdt/godogen](https://github.com/htdt/godogen) 的研究（已存档在 `archive/godogen/`）。
> 目的：记录从 godogen 学到的东西、Ludus 在结构上的差异、以及通向"Ludus 作为多租户
> 游戏工作室平台"的优先级路线。

---

## 第 1 部分：godogen 是什么

一个 Claude Code skill bundle，把一句自然语言 prompt 变成完整的 Godot 4 游戏。用户
敲 `/godogen make me a tower defense with pixel art`，一个完整项目就出来了：场景、
脚本、生成的美术资源、截图、演示视频。

**值得研究的核心设计模式**：

1. **模块化 skill，按需加载**。14 个原子 markdown 文件放在 `claude/skills/godogen/`
   下（visual-target、decomposer、scaffold、asset-planner、asset-gen、rembg、
   task-execution、quirks、scene-generation、test-harness、capture、visual-qa、
   visual-target、android-build）。每个 ≤ 5KB，单一职责。agent 每个 pipeline 阶段
   只读它需要的那一个。
2. **Visual QA 跑在 forked context 里**。`visual-qa` 在独立子 agent 里跑，用 Gemini
   Flash vision。返回 pass / warning / fail 的 verdict。**从不看生成器的代码** ——
   所以它没法 rationalize 自己的输出。"别相信代码，在截图上验证。"
3. **先有 reference image 再做规划**。pipeline 第一步就生成 `reference.png` ——
   一个视觉目标，后续所有阶段都跟它对比。在写一行代码之前，尺度、色板、镜头、
   构图都已经锚定好了。
4. **Risk task 隔离**。decomposer 识别容易翻车的 feature（程序化生成、精灵动画、
   自定义 shader、载具物理），在做主 build 之前每个都在最小测试场景里先搞定。
   每个都有专门的 Verify 条件。
5. **Context 卫生文件**。`PLAN.md`（任务状态）、`STRUCTURE.md`（架构）、
   `MEMORY.md`（发现/坑）、`ASSETS.md`（资源清单）。pipeline 任何时候可以通过
   重读这些文件恢复。扛得住 context 压缩。
6. **AI 资源生成流水线**。Gemini（reference/角色，$0.05–0.15）、Grok（贴图、
   $0.02）、Tripo3D（image → 3D model）、rembg（背景移除）。预算跟踪集成进
   ASSETS.md。
7. **implement → screenshot → verify → VQA 循环**。没有固定迭代上限 —— 当"我一直
   在重复做同一类 fix 但没有收敛"的时候停下。

---

## 第 2 部分：Ludus 在结构上的不同

| 维度 | godogen | Ludus |
|---|---|---|
| 时长 | 一次性 pipeline（分钟–小时） | 长期运行、多 cycle（天–月） |
| agent 模型 | 单 agent + skill 切换 context | 6 个专门 agent（orchestrator/coder/tester/reviewer/integrator/curator） |
| 知识库 | 扁平 markdown 文件 | Mongo Rooms+Specs DB，有 qualityScore、归档、分析 |
| 人工环节 | 端到端自治 | Plan-QA、plan-approval、next-cycle 人类审核点 |
| 版本控制 | 单 repo commit 流 | Task 分支 + PR + integrator merge |
| 租户模型 | 每次调用一个（每轮新 repo） | 单一 target，通过 `PROJECT_REPO_LOCAL_PATH` 环境变量绑定 |
| 引擎范围 | 只支持 Godot | 引擎无关（读 `.ludus/project.yaml`） |

**要点**：Ludus 是为*单项目的持续进化*设计的；godogen 是为*一次性从零生成*设计的。
pipeline 形状是相反的。但是 godogen 的战术手段（skill 模块化、visual QA、
reference-image 锚定）和这个形状是正交的 —— 它们同样适配 Ludus。

---

## 第 3 部分：Ludus 做游戏缺什么

### 关键 —— 不补就做不出视觉上完整的游戏

- **Visual QA**。Tester 角色只跑单元/集成测试。没人看像素。动画不同步、尺度错误、
  UI 错位、几何穿模、品红色的 missing-texture 面 —— 当前 pipeline 一律看不见。
  这是从 godogen 学到的第一洞察：**能编译的代码仍然可能看起来完全坏了**。
- **Reference-image-first 规划**。Orchestrator 纯从文本 goal + spec 约束做规划。
  没有视觉目标。"实现突变系统" 比 "让游戏看起来像这个 reference 图" 欠缺太多
  约束。

### 高 —— 持续摩擦

- **Skill 模块化**。`agents/*.md` 是单体的（每个 54–66 行，但把角色方法论、
  引擎特定知识、项目约定混在一起）。一个做 Godot C# 的 coder 看到的 prompt 跟
  一个做 TypeScript web app 的 coder 一样。godogen 的模式：role = "Coder"，
  skills = "godot-api、godot-quirks、scene-generation" 只在相关时加载。
- **美术资源生成**。零流水线。用户手动做所有美术。对工作室平台来说这是致命伤 ——
  多数用户没法自己做美术。

### 中 —— 锦上添花

- **Risk-task 隔离模式**。Orchestrator 可以把任务标成"风险型"（动画、shader、
  程序化生成），coder 先在最小测试场景里做。
- **Per-cycle 草稿本**。Ludus 有 rooms/specs（跨 cycle 知识）但没有 per-cycle 的
  PLAN.md/MEMORY.md 等价物让 agent 在 cycle 中途写下任务之间共享的状态。

---

## 第 4 部分：Skill 模块化方案 —— 你点名的最大 gap

### Ludus 当前状态

- `ludus/skills/` 目录已存在：`commit-sync/`、`dev/`、`plan-milestones/`、
  `prompt-gen/`、`random-contexts/`、`room/`、`room-init/`、`room-status/`、
  `timeline-init/`，外加一个 `WORKFLOW.md`。
- 这些是**面向人类的** Claude Code skill，用户在外层对话里用 `Skill(skill="name")`
  调用。**不是** Ludus agent 在容器里跑任务时系统性加载的。
- `agents/coder.md`、`agents/tester.md` 等把角色需要的一切塞在单个文件里。没有
  按需加载机制。

### godogen 值得借鉴的模式

每个 skill：
- 单一职责，≤ 5KB markdown
- agent 到某个阶段时懒加载，通过 `Skill(skill="name")`
- 能 fork 到独立 context 跑（贵的领域查询 —— Godot API、visual QA —— 不污染主
  agent 的 context window）

### Ludus 应用方法

1. **把单体 agent prompt 拆成 core + skills**：
   - `agents/coder.md` → `agents/coder-core.md`（角色方法论：TDD、commit 纪律、
     反馈格式）+ 可注入的 skill pack：
     - `skills/engine-godot-csharp/`（PascalCase API、partial class、EventHandler
       后缀、`GD.Load()` 在没 import 时返回 null 等）
     - `skills/engine-godot-scene-builder/`（SceneBuilderBase 模式、build 顺序
       依赖、SetScript 会 dispose wrapper、Quit(0) 要求）
     - `skills/engine-unity-csharp/`（未来）
     - `skills/web-nextjs-app-router/`（未来）
2. **Context Builder 选 skill 的方式跟选 room spec 一样**：
   - 按 `task.type`、`agent.role`、`project.engine`（从 `.ludus/project.yaml`）
   - 按 `qualityScore` 排序（跟 spec 同一套 reinforcement loop）
   - 和 spec 共享 token 预算（已有 ~8000 tokens）
3. **Skill 优先级链**：
   - `<project>/.ludus/skills/`（项目特定，最高优先级）
   - `ludus/skills/`（全局，被 studio 认证的）
   - `ludus/skills/default/`（内置兜底）
4. **贵操作走 fork context**：
   - Visual QA → 子 agent + Gemini vision，只返 verdict
   - Godot API 查询 → 子 agent 读完整 API doc，只返精准答案
   - 这些不会在主 coder agent 的 context 里跑 —— 省 token + 避免查询跟当前工作
     无关时的 context 污染

### 实现草图

Mongo 里新 `Skill` 模型，跟 `Spec` 平行：

```ts
export interface Skill {
  _id: string;          // e.g. "engine-godot-csharp-quirks"
  name: string;
  description: string;  // 一行描述，用于 context 注入判定
  scope: 'project' | 'studio' | 'default';
  applicableRoles: AgentRole[];   // ['coder', 'tester'] 等
  applicableEngines: string[];    // ['godot', 'unity', '*']
  applicableTaskTypes: TaskType[]; // ['feature', 'bug'] 等
  body: string;          // 实际的 markdown prompt 内容
  forkContext: boolean;  // 为 true 时，spawn 子 agent 跑这个 skill
  qualityScore: number;
  // ... provenance、tags，跟 Spec 类似
}
```

启动时从 `<repo>/skills/*/SKILL.md` seed（godogen 风格），跟 `seedRooms()` 一起
upsert。

`context-builder.ts` 新增 `selectSkills(role, task, engine)` 函数，跟
`selectRoomSpecs` 平行。输出作为 agent prompt 里独立的一段注入。

---

## 第 5 部分：多租户平台愿景 —— studio 范围

### 形状

```
┌─────────────────────────────────────────────┐
│  Ludus 控制面（单实例）                      │
│  - Dashboard：列出所有用户项目               │
│  - Project switcher（按用户 .ludus/）        │
│  - 共享 skill 注册表（认证过的 skill）       │
│  - 共享 spec 库（跨项目积累）                │
└──────────────┬──────────────────────────────┘
               ↓ 按项目
   ┌──────────────┬──────────────┬──────────┐
   │ user-a/      │ user-b/      │ user-c/  │
   │  game-1/     │  game-1/     │  game-1/ │
   │  .ludus/     │  game-2/     │ .ludus/  │
   │   rooms/     │  .ludus/     │  rooms/  │
   │   skills/    │   rooms/     │  skills/ │
   └──────────────┴──────────────┴──────────┘
```

### 要补的 gap

- **单项目绑定**。`apps/server/src/config.ts` 读 `PROJECT_REPO_LOCAL_PATH` 作为
  单一环境变量。需要变成一个 registry，支持多项目 + 每个 Dashboard session 一个
  "当前" 指针。
- **共享 Mongo namespace**。当前所有 cycle/task/spec 在同一个 DB。需要每个
  document 加 `projectId` 字段，或者每个项目独立 DB。
- **容器 label**。所有 agent 容器用 `ludus=agent` label。需要
  `ludus-project=<id>`，这样一个用户的容器不影响另一个的 cost 跟踪或 orphan
  recovery。
- **认证 + 隔离**。目前没有认证。多租户需要按用户认证 + 按租户资源配额。
- **Skill 市场**。用户应该能发布 skill 给其他租户安装（像扩展）。需要 registry、
  版本固定、沙箱。

### 分阶段推进

**Phase 1 —— 单租户、多项目**（现实 1–2 个月）：
- 把 `PROJECT_REPO_LOCAL_PATH` 环境变量换成 Mongo 里的 `ProjectModel` registry
- Dashboard：项目切换器（顶部导航）、项目列表、"当前活跃项目" cookie
- 所有 Mongo 查询按 `projectId` 过滤
- 同一个 Mongo、同一个 Docker 网络、每个项目同时跑一个 cycle
- 价值：你自己能同时推 Zombie Farm + 另一个 side project，不用开两个 Ludus 实例

**Phase 2 —— 资源隔离**（现实 3–4 个月）：
- 每个项目独立 Mongo DB（或者严格 collection 分区）
- 容器 label 带 projectId；orphan recovery 按项目
- 按项目成本预算 + 支出告警
- 按项目 agent 池（A 项目跑飞的 cycle 不能饿死 B 项目）
- 价值：能给 3–5 个信任的用户开 beta

**Phase 3 —— 公开平台**（现实 6+ 个月）：
- OAuth 登录（大概率 GitHub）
- 按用户按需 spawn Ludus 实例（K8s？）
- 共享 skill 市场（A 租户的 godot-skill pack 可被 B 租户安装）
- 按租户限流、审计日志、计费
- 价值：真正的产品

---

## 第 6 部分：接下来推荐的 3 步

按**每周工作量产出的价值**排序。

### 1. Skill registry 重构 —— 约 2 周

**为什么第一个做**：你说 skill 模块化是最大 gap。它还是基础设施 —— visual QA 和
资源生成流水线都应该以 skill 形式接入，所以先建 skill 系统一劳永逸。

**范围**：
- Mongo 里新增 `SkillModel`（见第 4 部分草图）
- 启动时从 `<repo>/skills/*/SKILL.md` seed，跟 `seedRooms()` 一起（新 `seedSkills()`）
- `context-builder.ts`：新增 `selectSkills(role, task, engine)`，往 agent prompt
  注入一段 skill 内容
- pilot：把 [agents/coder.md](agents/coder.md) 拆成 `coder-core.md` + 3 个 godot
  子 skill（csharp-quirks、scene-builder、api-lookup）。验证 cycle 输出质量不退化。

**涉及文件**：`packages/shared/src/types.ts`、`apps/server/src/models/skill.ts`（新）、
`apps/server/src/lib/seed-skills.ts`（新）、
[apps/server/src/services/launcher/context-builder.ts:305](apps/server/src/services/launcher/context-builder.ts#L305)、
`apps/server/src/routes/skills.ts`（新）。

### 2. Visual QA phase —— 约 1 周

**为什么第二个做**：视觉精细度单点 ROI 最高。没有这个，Ludus 可以无限期交付
"能编译但很丑" 的游戏。

**范围**：
- 在 phase 状态机里，`'review'` 和 `'integrate'` 之间插入 `'visual-qa'` phase
- 新 agent role `'visual-qa'`（或实现为 tester 的一个 skill，不一定要新角色）
- Integrator merge 之前预构建时截图：`godot --headless --write-movie` 或者按引擎
  的对应 hook
- forked Gemini Flash 调用（或 Claude vision）返 pass/warning/fail
- verdict 把关 integrate：fail → 打回 coder 带 VQA 反馈
- 配置：`VISUAL_QA_BACKEND=gemini|claude|both`、`GEMINI_API_KEY` 环境变量

**涉及文件**：
[apps/server/src/services/job-queue.ts:543](apps/server/src/services/job-queue.ts#L543)（phase 状态机）、
`agents/visual-qa.md`（新）、`apps/server/src/services/visual-qa.ts`（新）、
`apps/server/src/config.ts`。

### 3. Reference-image-first 规划 —— 约 3 天

**为什么第三个做**：快速胜利。改动很小，对任何有清晰视觉目标的 cycle 质量提升很大。

**范围**：
- `CycleModel` 新增 `referenceImageUrl: string | null`
- Cycle 创建 UI（Dashboard `/cycles` 页）接受可选的图片上传
- 图片存到 `<project>/.ludus/references/cycle-{id}.png`
- Orchestrator prompt 新增一段："如果 `referenceImage` 存在，规划前先读它。把
  视觉目标写进 plan 的 `decisions` 字段。所有 task 必须为匹配这个目标服务。"
- Context Builder 把 reference 图路径注入 orchestrator context

**涉及文件**：`apps/server/src/models/cycle.ts`、
`apps/dashboard/src/app/cycles/page.tsx`、[agents/orchestrator.md](agents/orchestrator.md)、
[apps/server/src/services/launcher/context-builder.ts:625](apps/server/src/services/launcher/context-builder.ts#L625)。

---

## 第 7 部分：刻意不做的事

- **不要搞一句话生成游戏**。Ludus 的价值是*迭代*进化。godogen 的一次性模式是另一
  个产品。两个都做就稀释了焦点。
- **不要绑死在 Godot**。Skill 模块化（第 4 部分）必须支持引擎无关的选择。哪天有
  一个 Bevy 或 Unity 用户想试 Ludus，架构应该欢迎他，不需要推倒重来。
- **不要整个抄 godogen 的资源流水线**。Gemini/Grok/Tripo3D 是特定的付费 API，有
  可用性风险。单独排一次未来评估，让资源 skill 能换（本地 Stable Diffusion、
  DALL-E 等）。
- **不要跳过人工环节**。godogen 端到端自治。Ludus 有 plan-qa、plan-approval、
  next-cycle 审核点。对 studio 平台这些审核点*更*重要（用户信任），不是*更*少。
  留住。
- **不要没出 Phase 1 就先做多租户**。单租户多项目那一步，用 20% 的复杂度能拿到
  80% 的价值。别为了 Phase 3 的梦想跳过它。

---

## 相关文档

- 架构：[basic-doc/techdesign/01-architecture.md](../techdesign/01-architecture.md)
- Milestone 路线图：[basic-doc/harness-system-improve-milestones.md](../harness-system-improve-milestones.md)
- 解耦计划：[basic-doc/plan-harness-decoupling.md](../plan-harness-decoupling.md)
- godogen 源码：[archive/godogen/](../../archive/godogen/)
