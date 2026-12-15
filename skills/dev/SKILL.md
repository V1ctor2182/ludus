---
name: dev
description: >
  一句话触发 milestone 级开发。自动 pull context → 开发 → commit-sync。
  用户说 "做 user-auth m1"、"开发 payment-flow 的 checkout 逻辑"、"下一个"、
  "dev user-auth/m3" 时触发。这是日常开发的主入口 skill。
---

# Dev — Milestone 级开发（context pull → 实现 → commit-sync）

## 触发词

- "做 {room} m{N}"、"开发 {room} 的 {milestone 名}"
- "dev {room-id}/{milestone-id}"
- "下一个" / "继续" （在上一个 milestone 完成后）
- "实现 {功能描述}" （AI 推断 room + milestone）

## 前置条件

- meta/ 目录已初始化，Room 和 milestones 已定义
- Provider 架构已完成

## 执行步骤

### Phase 0: Repo 状态预检查

1. 运行 `git status`。如果有**非本 milestone 相关**的未提交改动（上次遗留 debug、别 room 修改等），
   问用户三选一：(a) 先 commit-sync 掉 / (b) git stash / (c) ignore（commit 时只 stage 本 milestone 文件）。
   改动就是本 milestone 续做则直接进 Phase 1。

### Phase 1: 定位 Milestone

2. 解析 Room + Milestone：
   - 显式："做 news-data m1" → room=02-news-data, milestone=m1
   - "下一个" → 读当前 Room progress.yaml 找下一个 `status: pending`
   - 语义推断："实现 Z-score 计算" → 匹配 milestone name

3. 读 Room progress.yaml，确认 milestone 为 `pending` / `in_progress`。
   `completed` → 提示用户 "已完成，重做还是跳下一个？"

4. 检查前置 milestone 已完成；未完成则警告。

### Phase 2: Context Pull（内置 prompt-gen 逻辑）

5. 按下表拉 milestone-scoped 上下文：

| 类别 | 内容 |
|------|------|
| 必拉 | Room intent spec、milestone 相关 constraint/contract、已完成 milestone 产出摘要、父 Room + 全局 constraints |
| 选拉 | Tech Design 相关段、兄弟 Room contract specs（跨 Room 依赖）、已有代码接口签名（本 milestone 实现 interface 时） |
| 不拉 | 未来 milestone 详细设计、不相关 Room specs |

6. 组装 milestone-scoped prompt（内部用，不展示）。

### Phase 2.5: 多方案规划 + 双重 Review（编码前必经）

7. **生成实施方案**：

   **快速路径**（主会话直接生成 1 个方案，不启 sub-agent）——同时满足：
   - 有可参考的同类已完成 milestone（模式明确）← 主导条件
   - 无 `complexity_flags`

   `estimated_lines` 不再是硬门槛——模式明确即使 280 行也走快速路径。

   **完整路径**（启 planning sub-agent，产出 Plan A + Plan B）——有 `complexity_flags`、无先例模式、或开发者显式要求。

   **Plan 模板（两路径共用）**：
   ```
   Plan {名称}:
     思路: {1-2 句}（完整路径必填，快速路径可省）
     步骤: numbered sub-tasks，每步含内容 / 预估行数 / 测试点
     Corner cases（必覆盖以下类别，缺项要说明为什么不适用）:
       - 空输入: tickers=[], factor_names=[], empty DataFrame
       - 类型边界: datetime.date vs Timestamp, scalar vs Series
       - 资源缺失: setter 未注入, 文件不存在, 字段不存在
       - 名字冲突 / 重复 / shadow
       - 错误传播: 下游 raise 时的处理方式
     优缺点: {至少各 1 条}
   ```

   有 `complexity_flags` 时，在方案里重点分析该类复杂度。
   有 `open_questions` 时，必须在方案里列出并标记需开发者决定。

8. **AI 自身 Review**（仅完整路径）：对 Plan A/B 做对比 review，给出推荐并说明：
   - 哪个更适合当前代码量/复杂度
   - corner cases 两套方案处理差异
   - 需锁定的不可逆设计决策
   - 是否合并/调整步骤

9. **展示方案 + Review + 等待确认**：

   ```
   📋 Milestone 实施方案: {room} {milestone}
   Plan A: {名称} [步骤 + corner cases + 优缺点]
   Plan B: {名称} [同上]  # 仅完整路径

   🔍 AI Review: 推荐 Plan {X}，理由: ...
   ⚠️ Open Questions:
     - Q1: {问题}
     - Q2: {问题}
   选择方案？(A/B/调整/回答问题)
   ```

   开发者可：选 A/B、要求调整、回答 OQ、要 sub-agent 深入分析、
   或对 OQ 说"你给建议" → AI 给 tradeoff 但**不替开发者拍板**。

   **Open Questions 全部锁定、方案确认后才进 Phase 3。未锁定不许"先写着看"**。

### Phase 3: 实现

10. **Smoke-test real interfaces**（写详细测试前必做）——用 2 秒脚本验证假设：

    ```bash
    python -c "
    from stockbee.factor_data import Alpha158
    a = Alpha158()
    print(a.list_factor_names()[:20])
    print('KMID' in a, a.max_lookback('MA5'))
    "
    ```
    确认：导入路径、公开 API 实际返回类型/形状/名字、依赖对象能构造。

11. 按选定方案逐步实现：严格按 sub-task 顺序、遵循已有代码模式、只做本 milestone 范围、写方案中列出的测试（含 corner case）。

12. 运行测试：新测试全过 + 已有测试不 break。

### Phase 3.5: Post-Implementation Code Review（非 trivial milestone 必经）

13. **跳过条件**（任一满足即可跳过）：
    - milestone < 50 行纯 glue 代码
    - 纯重命名 / 搬运，无新逻辑
    - 开发者显式说 "跳过 review，赶时间"

14. 否则并行启动两个 reviewer：
    - **Reviewer A: Codex CLI**（codex:rescue 或 codex review）——独立视角、查真实 API、找类型不匹配 / 签名错用 / 契约违反
    - **Reviewer B: Plan sub-agent**——纯代码角度、无 plan bias、找 edge case / 空输入 / 并发 / 资源生命周期

    每个 reviewer 的 prompt 必含：
    - 新增/修改文件的绝对路径
    - 依赖模块的接口签名
    - 关键决策背景
    - 要求按 severity（CRITICAL/HIGH/MEDIUM/LOW）分级 + 具体行号 + 修复建议

15. **汇总 findings → 过滤 → 修复**：
    - CRITICAL + HIGH：必修，补测试验证
    - MEDIUM：默认修，除非开发者明说 defer
    - LOW：展示给开发者逐条决定 take/defer

    ```
    🔍 Code Review 汇总
      Codex: 2 CRITICAL / 1 HIGH / 3 MEDIUM
      Subagent: 0 CRITICAL / 2 HIGH / 4 MEDIUM / 3 LOW
      必修: ✴️ [C1] date vs Timestamp 类型 mismatch (line 145) → normalize helper
            ✴️ [C2] 空 ohlcv 未短路 crash Evaluator (line 148) → empty guard
            ⚠️ [H1] IC 前向收益截尾 (line 264) → 多取 shift 天
      LOW（要 defer？）: · [L1] list_factors schema 不统一 → TypedDict / ...
    修复并重跑测试？(y/n/选择性)
    ```

16. 修复后重跑全量测试，必须全绿才进 Phase 4。

### Phase 4: 调用 Commit-Sync skill（完整流程，不简化）

**重要**：本 Phase MUST 走完整 commit-sync 流程（见 claude-skills/commit-sync/SKILL.md
Phase 1-7），不能只 `git commit + 更新 progress.yaml`。缺失任何步骤都会让 room-status
统计失准 / 失去 change 历史可追溯性。

按顺序执行：

**17. 变更分析 + Anchor tracking（commit-sync Phase 1-2）**
- `git status` + `git diff` 扫描本 milestone 的所有文件
- 对每个受影响 Room 的 specs/*.yaml，检查 anchors：
  - 文件重命名/移动 → 更新 `anchors.file`
  - 函数/类签名变了 → 更新 `anchors.symbols`
  - 逻辑修改（语义变更） → 标记 spec 为 `stale`
- 如果本 milestone 产出是纯新代码且现有 spec 未配 anchors，可跳过（大多数情况）。

**18. Draft → Active 检测（commit-sync Phase 3）**
- 若有 `state: draft` spec 的功能被本 milestone 实现 → 升级为 `active`。
- 目前 career-system 所有 spec 都是 active，实际跳过，但流程要走。

**19. 跨 Room 冲突检测（commit-sync Phase 4）**
- 若修改了 `type: contract` 的 spec anchor → 查找 depends_on 该 spec 的其他 Room。
- career-system 目前没有 contract spec 类型，但未来 API 接口化后必须跑。

**20. 创建 change spec（commit-sync Phase 6b，**关键步骤 MUST 做**）**
- 在本 Room 的 `specs/` 目录创建 `change-{YYYY-MM-DD}-{milestone-id}.yaml`：
  ```yaml
  spec_id: "change-2026-04-23-m1-xxx"
  type: change
  state: active
  intent:
    summary: "m1: {milestone 简短描述}"
    detail: |
      Files created: ...
      Files modified: ...
      Verification: ...
      Dependencies introduced: ...
  indexing:
    type: change
    priority: high
    layer: feature
    domain: "04-career-system"
    tags: [milestone, m1, ...]
  provenance:
    source_type: commit
    confidence: 1.0
    source_ref: "commit {hash}"
  relations:
    - "implements intent-{...}-001 (mN/total)"
    - "depends_on change-{previous-milestone}"
  anchors: []
  created_at: "{today}"
  updated_at: "{today}"
  ```

**21. 生成 commit + push（commit-sync Phase 6f-h）**
- Commit message 格式：`[room-id] mN: {短描述}`
- **只 stage 本 milestone 相关文件** — Phase 0 发现的无关 dirty state 不 stage
- 包含：代码文件 + 本次新建的 change spec + 更新过的 progress.yaml + spec.md（增量）
- commit + push

**22. 更新 progress.yaml（commit-sync Phase 6d 结构化格式，MUST 做）**
- 单个 milestone 部分：status → `completed`、记 `commit_hash`
- **Room 级 `commits:` 列表追加一条结构化记录**：
  ```yaml
  commits:
    - hash: "{git-hash}"
      date: "{today}"
      message: "{commit message 首行}"
      files_changed: {N}
      specs_affected:
        - "change-{date}-{id} (created)"
        - "{其他被动过的 spec-id} ({operation})"
      milestones_affected:
        - "{milestone-id} (→ completed)"
  ```
- 在文件末尾加 `completion: {N/total * 100}` 字段

**23. 更新 spec.md（commit-sync Phase 6c，增量更新）**
- 更新 Milestones 段该 milestone 行 → ✅ + 实际行数 / files 数
- 更新 Status 行的分子（N/total completed）
- **禁止整个 Room 的 spec 大重写**（除非是最后一个 milestone 时允许 rewrite 汇总）

**24. 最后一个 milestone 的额外工作（commit-sync Phase 6d/e）**
如果本 milestone 是 Room 的最后一个：
- `room.yaml` lifecycle: `planning` → `active`
- `_tree.yaml` 该 feature 节点 lifecycle 同步
- `spec.md` 允许全量 rewrite（汇总所有 milestone + 下游 feature 对接点）

**25. 向上传播（commit-sync Phase 6e，**关键步骤 MUST 做**）**
- 父 sub-epic 的 `progress.yaml` 重算 `completion = avg(子 feature completion)`
- 祖父 epic 的 `progress.yaml` 同样重算
- `00-project-room/progress.yaml` 同样（顶层）
- lifecycle 传播规则：
  - 第一个子 Room 开始 `active` / 有 completed milestone → 父 Room `planning → in_progress`
  - 所有子 Room `active` → 父 Room → `active`
- `_tree.yaml` 同步 lifecycle
- 更新每一级的 `status_note`

**26. Phase 7 验证（commit-sync Phase 7，MUST 做）**
逐项检查，不过立即修复 + `git add + git commit --amend`：

- **a. Anchor 完整性**：受影响 Room 的 specs/*.yaml 的 anchors 非空且指向的
  文件/符号存在
- **b. Change spec 完整性**：本 milestone 的 change-*.yaml 存在且 `source_ref`
  指向正确 commit hash
- **c. Progress 完整性**：`commits:` 列表包含本次 hash；`completion` 字段正确
- **d. 向上传播完整性**：父 Room / epic / project 的 completion 已更新；
  lifecycle 已传播
- **e. Stage 完整性**：`git status` 无遗漏的 META 文件未 staged

**27. 输出完成摘要**
```
✅ [room-id] mN-xxx completed
  commit:  {hash}
  scope:   {N} 行（预估 M）
  specs:   change-{date}-{id} created, {其他}
  progress: {room} N/total, {sub-epic} N%, {epic} N%
  verification: Phase 7 通过
下一个 milestone: ...
```

### Phase 5: 暂停等待

20. 展示完成摘要：
    ```
    ✅ [03-macro-data] m1-Parquet时间序列 completed
       commit: abc1234  files: 2 added, 0 modified  tests: 8 new / 141 all pass
       review: 2 CRITICAL + 1 HIGH fixed, 3 LOW deferred
       progress: 03-macro-data 20% (1/5)
    下一个 milestone: m2-FRED指标采集
    说 "下一个" 继续，或给其他指令。
    ```

21. **等用户决定，不自动续做**。

## 特殊情况

### "下一个" 逻辑

- 同一 Room 内：找下一个 `pending` milestone
- 当前 Room 全部完成：提示 "Room X 已全部完成，要做哪个 Room？"
- 无上下文（新对话）：提示 "要做哪个 Room 的哪个 milestone？"

### 一个 milestone 太大

方案预估 >200 行时：拆成多个 sub-task（每个可独立 commit）。
milestone 状态**只在全部 sub-task 完成后**才标记 `completed`。
sub-task 粒度在 Phase 2.5 就和开发者确认好。

## 和其他 skill 的关系

| Skill | 何时用 | 关系 |
|-------|-------|------|
| prompt-gen | 想看完整 Room prompt 但不开发 | dev 内置 milestone 级 prompt-gen |
| commit-sync | 手动修改代码后想提交 | dev 内置 commit-sync |
| room-status | 看项目全局进度 | dev 完成后可调 room-status 查看 |
| room | 创建/修改 Room 结构 | dev 之前先用 room 创建好 Room 和 milestones |
