# DOC-01 设计：文档归档与当前入口清理

状态：已完成（2026-12-18，主 Agent 验收通过）
日期：2026-12-18

## 问题

清理前不计本步新增记录，有 16 个 Markdown 文件、约 267 KiB（`docs/` 内 15 个加根 README）。历史步骤、已完成审计、当前架构和设计模板处于同一层级，且 `docs/07-dfx-audit.md` 约 69 KiB，把 DFX-01 基线审计与 DFX-02 的补丁式更新叠在一起。新读者需要分辨哪些是当前事实，旧验证又容易被误当成当前结论。README 仍把旧脚本阶段直接验证过的 UIA `invoke` 和没有直接实测记录的 `setValue` 一并写成当前可用能力，与 DFX 当前审计不一致。归档位置和交叉引用也只能依赖原目录。

本步处理布局、重复和历史状态，不删掉证据，也不改产品结论。

## 目标

1. 新增 `docs/README.md` 文档索引：列出当前文档和归档内容，说明归档中的验证只对应其日期与环境。
2. 保留四个活跃主题文档：`docs/03-architecture.md`、当前 DFX 摘要 `docs/07-dfx-audit.md`、`docs/08-dfx-real-sandbox.md` 和 `docs/design/template.md`；根 README 仍是使用入口。
3. 把旧调研、旧验证、已完成步骤的设计/计划/基线移入 `docs/archive/`；原内容不改，只更新移动后必须变化的相对链接。完整的 DFX-01/02 逐项审计移到 `docs/archive/07-dfx-audit-full.md`。
4. 在原路径 `docs/07-dfx-audit.md` 写一份当前状态摘要，硬上限为 UTF-8 编码 **≤ 20,000 字节且 ≤ 160 行**：按六个维度写当前结论和范围；逐项保留完整审计中所有“部分验证／未验证／不适用”的限制（T-07、R-02、R-03、R-06、R-08、R-09、S-09、K-03、K-04b、K-05、K-06、K-07、K-08；部分验证的 F-01、F-02、F-03、F-04、F-05、F-06、F-08、F-09、F-11）；列出全部候选 C-01a、C-01b、C-02a、C-02b、C-03–C-08 及状态，并写明 C-01、C-02 整体未完成；不把阶段日志、评审往返或已过期状态带回摘要。
5. 修正 README 中旧脚本阶段的能力陈述：旧验证记录 §6.3 直接展示了 UIA `invoke`，§6.5 的 `invoke/setValue` 只是建议用语，`setValue` 没有直接实测记录；当前插件的一次 C-02a 实测覆盖 `getAccessibilityTree`、`getScreenshot` 和窗口消息 `click`/`mouseMove`，并确认宿主光标/前台不变。`invoke`、`setValue`、`app.activate` 和系统输入仍未在当前插件中验证。
6. 所有 Markdown 链接，以及正文或行内代码中的 `docs/...` 路径引用（含 `:行号` 形式的定位）都可在新布局中解析；现有有效引用不丢失，不能把历史记录对旧完整审计的引用错误地指向新的当前摘要；仅改文档。

## 非目标

- 不改 `plugin/`、`host/`、`worker/`、`tests/`、`spikes/` 或运行时/测试行为。
- 不删减归档中的原验证事实、结论和限制；不给已归档的未验证项补写通过。
- 不重写产品代码、DFX 结论或候选范围；不把 C-01b、C-02b、C-03–C-08 标为完成。
- 不新增面向用户的功能文档或网站；不更新外部 DSH 仓库。

## 数据、状态与所有权

本步只改变文档路径和导航。无产品数据格式或运行时字段变化。

### 目标布局

| 当前文件 | 目标 |
|---|---|
| `README.md` | 留在根目录：使用入口、更新后的限制与文档索引链接 |
| `docs/README.md` | 新增：当前/归档文档索引 |
| `docs/03-architecture.md` | 保留当前架构，只更新链接和过时导览 |
| `docs/07-dfx-audit.md` | 重写为当前 DFX 状态摘要 |
| `docs/08-dfx-real-sandbox.md` | 保留当前实测记录，只更新链接 |
| `docs/design/template.md` | 保留当前设计模板 |
| `docs/01-windows-sandbox.md`、`02-dsh-cua-and-mcp.md`、`04-open-questions.md`、`05-host-environment.md`、`06-local-verification.md` | `docs/archive/` 同名文件 |
| `docs/evidence/osk-sandbox.png` | `docs/archive/evidence/osk-sandbox.png` |
| `docs/design/step-01-workspace.md`、`step-02-entry-discovery.md`、`dfx-gate.md`、`dfx-02-evidence.md`、`dfx-01-baseline.sha256`、`dfx-02-baseline.sha256` | `docs/archive/design/` 同名 |
| `docs/plans/agent-windows-workspace.md`、`dfx-gate.md` | `docs/archive/plans/` 同名 |
| 旧 `docs/07-dfx-audit.md` 全文 | `docs/archive/07-dfx-audit-full.md` |
| 本步设计、计划和基线 | 保留在 `docs/design/`、`docs/plans/`（最新步骤记录）；索引里单列 |

`docs/design/docs-cleanup-baseline.sha256` 记录 22 条不修改的代码/测试/脚本哈希，文件摘要为 `961BDE0D196DFE6393906D9FFA7954599063C2261BF7FF1A30E7AA2733D3970D`。该文件本身不在允许修改范围内。

`docs/design/docs-cleanup-protected-trees.json` 额外登记所有非允许路径的顶层目录树摘要：`.gitignore`、`host`、`plugin`、`references`、`runtime`、`spikes`、`tests`、`worker`，包含每个目录的文件数、字节数和树摘要；其自身摘要为 `0011A2A237236D6A85A2D8DB951BD7EEE8406969FC352CF734240B2B899FED7E`。JSON 的算法说明、exampleLine 与 exampleLineUtf8Hex 给出可独立复算的路径大小写、排序和字节格式。这样既能复算 22 条源码哈希，也能发现目录内新增、删除或文件集合变化。

## 行为、时序与不变式

- 实施前先记录源文件哈希和完整的旧→新路径映射，并在仓库外系统临时目录的受控子目录备份将被移动或重写的全部文档（根 README 与 `docs/**`），记录备份位置但不在文档中写本机路径。先复制到归档目标并验证副本与原字节一致，再替换活跃路径；出现误改/漏移时从该备份恢复。非文档文件不在文档备份集合内，无法从哈希清单还原；如受保护基线不符，只能阻断验收并从未改动的原始可靠副本恢复。备份验收后由主 Agent 删除。
- 移动后保留文件字节，除 Markdown 相对链接和 `docs/...:行号` 路径引用必须改写的路径片段外不编辑正文。允许的归档差异只能是这些路径片段；其余字节必须一致。
- 相对链接和路径引用按原目标解析后再映射到新路径：历史记录中原来的 `docs/07-dfx-audit.md` 完整审计指向 `docs/archive/07-dfx-audit-full.md`；活跃 README/03/08 的“当前 DFX 状态”指向新 `docs/07-dfx-audit.md`，链接文字相应调整；当前摘要再链接到完整审计。不能仅换 URL 而保留“逐项证据见 07”等错误描述。
- 重写后的 `docs/07-dfx-audit.md` 只总结当前结论；历史细节通过链接进入归档，不在当前摘要重复大表。
- 全文档检查覆盖根 README 和所有 `docs/**/*.md`：Markdown 相对链接和正文/行内代码里的 `docs/...` 路径（去掉 `:N` 或 `:N-M` 后缀后）都必须存在；带行号的引用还须在文件行数范围内。归档里的引用也须可达。文件内锚点不要求额外验证。
- 归档文件保留各自原来的“历史/日期”状态；不新增“当前可用”措辞。

### UML：清理与验证流程

```mermaid
sequenceDiagram
    actor Lead as 主 Agent
    participant D as DOC-01 设计
    participant CR as 新设计评审 Agent
    participant Dev as 新实现 Agent
    participant CodeRev as 新代码检视 Agent
    participant Check as 文档链接与路径检查

    Lead->>D: 问题、目标、旧→新路径映射、验收标准
    Lead->>CR: 提交设计评审
    alt 有待关闭的阻断项
        CR-->>Lead: CHANGES NEEDED
        Lead->>D: 修订设计
        Lead->>CR: 再次评审
    else 无阻断项
        CR-->>Lead: APPROVE
    end
    Lead->>Dev: 实现归档、当前摘要、索引与 README 修订
    Dev->>Check: 检查全量 Markdown 链接、路径与行号引用
    Check-->>Dev: 断链和越界定位清单
    Dev-->>Lead: 交付归档、当前文档与检查结果
    Lead->>CodeRev: 检视内容、证据与链接
    alt 有阻断项
        CodeRev-->>Lead: CHANGES NEEDED
        Lead->>Dev: 修订
        Lead->>CodeRev: 再检视
    else 无阻断项
        CodeRev-->>Lead: PASS
    end
    Lead->>Check: 复跑全量链接/路径引用
    Lead->>Lead: 复算基线与敏感模式检查
    Lead->>Lead: 确认 DOC-01
```

### UML：文档关系

```mermaid
classDiagram
    class CurrentDoc {
      +README.md
      +docs/README.md
      +docs/03-architecture.md
      +docs/07-dfx-audit.md
      +docs/08-dfx-real-sandbox.md
      +docs/design/template.md
    }
    class ArchiveDoc {
      +docs/archive/**
      +历史日期与环境
      +不承诺当前能力
    }
    class DocIndex {
      +当前入口
      +归档入口
      +阅读范围
    }
    DocIndex --> CurrentDoc : lists active documents
    DocIndex --> ArchiveDoc : labels historical records
    CurrentDoc ..> ArchiveDoc : evidence links
```

## DFX 设计

### 受影响维度与当前证据

| 维度 | 是否受影响 | 影响说明 | 当前证据或原因 |
|---|---|---|---|
| 可测试性 | 是 | 全量 Markdown 相对链接检查与文档计数检查可重复 | 清理前 74 个相对链接可解析；16 个 Markdown 文件 |
| 可靠性/可恢复性 | 否 | 不改运行时路径或状态；移动保留原文件内容 | 仅文档和路径 |
| 可观测性/可诊断性 | 否 | 不改日志或状态输出 | 仅文档与导航 |
| 兼容性 | 是 | 当前入口/归档路径和旧相对链接变化 | 全仓库 Markdown 链接检查 |
| 可维护性 | 是 | 主要目标：减少活跃文档中的重复与过期状态 | 当前 69 KB 审计、33 KB 验证历史混在活跃目录 |
| 安全与可运维性 | 是 | 归档与 README 必须继续脱敏，不能因移动复制敏感值 | 清理前的正文扫描未作为本步通过证据；验收时按 A-07 扫描 |

### 判断、状态与验证证据

状态词只作用于每条判断；下表已按主 Agent 验收结果更新。

| 编号 | 具体判断（含声明范围） | 状态 | 证据位置或缺口 |
|---|---|---|---|
| E-01 | 清理前（不含本步设计/计划）16 个 Markdown、267.2 KiB，74 个相对 Markdown 链接可解析 | 已验证 | 主 Agent 清理前盘点 |
| E-02 | 完整审计 69 KiB，混合 DFX-01 原结论和 DFX-02 后续摘要；其中仍有部分验证/未验证范围 | 已验证 | 清理前原 07 审计（现 `docs/archive/07-dfx-audit-full.md`）及各表状态 |
| E-03 | README 第 92 行把旧脚本阶段直接记录的 `invoke` 和未直接实测的 `setValue` 都写成当前可用 | 已验证 | `README.md:92`；旧验证 §6.3/§6.5；当前摘要 K-04b |
| E-04 | 当前摘要未超 20,000 字节且保留完整审计的全部部分验证/未验证范围、不适用 K-08 及原因、全部候选状态和 C-01/C-02 整体未完成 | 已验证 | `docs/07-dfx-audit.md`：10,803 字节、70 行；22 个非已验证状态及 K-08、全部 C 状态经对照 |
| E-05 | 移动后的 Markdown 链接和 `docs/...:行号` 路径引用全部可达，历史引用指向完整审计 | 已验证 | 20 个 Markdown；119 个本地链接 0 断链；路径引用仅设计映射表 4 个旧路径元数据例外，41 个行号引用在范围内 |
| E-06 | 清理前后 `.gitignore`、`host`、`plugin`、`references`、`runtime`、`spikes`、`tests`、`worker` 的路径集合与内容未变 | 已验证 | 22 条文件哈希、`.gitignore` 与 7 棵树的文件数/字节数/树摘要全部匹配 |
| E-07 | 新增/修改文档不含真实用户名、UUID、IP、token、会话或私有路径 | 已验证 | 24 个根 README/docs 文本扫描；只有允许的占位符、校验摘要、`127.0.0.1`、`0.0.0.0` 通配说明 |
| E-08 | 不改 `plugin/`、`host/`、`worker/`、`tests/`、`spikes/` 或运行时文件 | 已验证 | 两份冻结基线未变；22 条文件哈希与 7 树摘要复算一致 |

### 故障模式与验证

| 编号 | 故障模式 | 触发条件 | 可见影响 | 检测 | 恢复 | 证据 |
|---|---|---|---|---|---|---|
| D-01 | 移动后 Markdown 链接或 `docs/...:行号` 路径引用失效 | 目标仍按旧路径解析，或行号超出移动后文件 | 读者无法定位证据/设计 | 全量 Markdown 链接、路径与行号检查 | 修正为该文档的新相对路径；恢复原备份后重做 | 已验证：119 个本地链接 0 断链；无越界行号 |
| D-02 | 归档文件被误认为当前能力 | 索引没有明确区分或当前摘要复制旧结论 | 读者把旧环境事实当当前保证 | 检查 docs/README、链接文字与当前摘要 | 归档只读历史；当前摘要链接到它并写清范围 | 已验证：索引与摘要明确分开并于当前导览更新 |
| D-03 | 归档丢失证据或改变事实 | 覆盖/删除而不是复制，或改写正文 | 追溯链断裂 | 源文件哈希、临时备份、目标副本哈希、差异仅为路径改写 | 从验收前备份恢复；除链接/路径外不编辑归档 | 已验证：15 个迁移文件均在归档，差异仅路径片段 |
| D-04 | 当前摘要仍带过期数字/状态或漏掉限制 | 直接截取旧 07 的段落 | 当前事实错误 | 对照归档审计逐项核对所有部分/未验证状态、候选和 36 项测试 | 只写当前验证摘要，旧文保留在归档 | 已验证：22 个限制项与全部候选状态一致 |
| D-05 | 清理越权修改代码/测试 | 误改或脚本波及 `spikes` | 产品行为或测试变化 | 22 条源码基线 + 全路径树摘要（含 `.gitignore` 与所有非允许顶层目录） | 哈希只用于检测；不符即阻断验收，从未改动的原始可靠副本恢复；文档备份不覆盖非文档文件 | 已验证：22 条哈希与 7 树摘要一致，文件计数/字节一致 |
| D-06 | 脱敏信息随文档移动扩散 | 新摘要/索引引入真实标识 | 泄露 | A-07 的敏感模式与白名单扫描 | 修正并重扫 | 已验证：仅既有白名单命中，无新增敏感值 |

### 剩余缺口与候选

DOC-01 不关闭、也不新增 DFX 功能候选；以下是当前 DFX 摘要必须保留的候选及其状态。C-01a、C-02a 已完成；其余仍为未开始。清理后如果发现其他事实过时，只登记，不扩到产品改动。

| 编号 | 维度 | 证据或风险 | 建议范围 | 进入条件 | 完成证据 | 优先级档位及理由 | 状态 |
|---|---|---|---|---|---|---|---|
| C-01a | 可测试性、可靠性/可恢复性 | G-01–G-12 本地故障注入已通过 36/36 | 已实施的失败路径测试 | — | 测试与主 Agent 验收 | 第一档：可重复验证 | 已完成（DFX-02） |
| C-01b | 可测试性、可靠性/可恢复性 | 并行 `BUSY`、`closeConnectProcess` 超时、`mcpManager.list()` 抛错、PID 复用未覆盖 | 为剩余分支加本地注入，不改产品行为 | C-01a 完成并写清各分支语义 | 测试名、实际结果与未覆盖说明 | 第一档：可重复验证缺口 | 未开始 |
| C-02a | 可测试性、可靠性/可恢复性、兼容性 | 单 controller 真机 smoke 已完成 | S-01–S-13 的冒烟与清理 | — | docs/08 脱敏实测记录 | 第一档：真实环境信号 | 已完成（DFX-02） |
| C-02b | 可测试性、可靠性/可恢复性、兼容性 | >30 分钟空闲、真实两 DSH UI Host、manager 重连、Host 崩溃认领未验证 | 长时、双 Host 和中断恢复演练 | 明确需要、独立环境与安全方案 | 带日期/环境的逐项结果 | 第一档：C-02 剩余高风险 | 未开始 |
| C-03 | 可观测性/可诊断性 | `cleanupError`/`stateError` 不易区分，无诊断包 | 只读诊断字段/导出与脱敏 | 具体排障场景、敏感信息评估 | 字段来源表、UI/快照测试、脱敏样例 | 第二档：降低排障成本 | 未开始 |
| C-04 | 可观测性/可诊断性、安全与可运维性 | 无日志保留/轮转与整体 PII 策略 | 定义保留、轮转和脱敏策略并验证 | 明确累积或隐私风险、数据要求 | 策略、测试或实测与删除结果 | 第二档：尽早在累积前处理 | 未开始 |
| C-05 | 安全与可运维性 | guest 可写整个 `out` | 只写 workspace 或独立目录 | 更强隔离需求、安全评审 | share 参数/真实边界测试 | 第二档：需更小授权范围 | 未开始 |
| C-06 | 兼容性 | 无跨 Windows/Node/DSH/supergateway 矩阵 | 明确支持组合并逐项验证 | 部署需求或实际兼容故障 | 带日期/环境的矩阵，未测保持未验证 | 第三档：扩大覆盖 | 未开始 |
| C-07 | 可维护性 | 大单文件与内部替换测试成本 | 按稳定职责拆模块 | 频繁改动或检视困难证据 | 行为保持的重构与测试 | 第三档：长期维护 | 未开始 |
| C-08 | 可维护性、可测试性 | 无类型检查、lint、CI | JSDoc/typecheck、lint、CI 最小门禁 | 确定仓库/CI 归属与工具 | 配置、CI 运行记录、本地等价命令 | 第三档：防回归 | 未开始 |

## 实现边界

- 允许修改/新增：`README.md`、`docs/**`（包括归档移动）；不改任何代码、测试、脚本、运行时文件。
- `docs/design/docs-cleanup-baseline.sha256`（22 条源码哈希，文件摘要 `961BDE0D196DFE6393906D9FFA7954599063C2261BF7FF1A30E7AA2733D3970D`）、`docs/design/docs-cleanup-protected-trees.json`（文件摘要 `0011A2A237236D6A85A2D8DB951BD7EEE8406969FC352CF734240B2B899FED7E`）是冻结基线，不可修改；`docs/design/docs-cleanup.md` 与 `docs/plans/docs-cleanup.md` 由主 Agent 维护。
- 不改归档正文事实，只调整移动后的链接路径；不修改旧的证据时间、测试数字与实际结论（除非是明确的链接重写）。
- 实施时用仓库外临时备份保全待迁移/重写文档；归档复制并核对原字节后才改路径/链接，验收前保留备份。非文档文件不在文档备份范围，不符时阻断并从未改动原件恢复。
- 主 Agent 通过后才标记完成；评审/检视记录在设计和计划中。

## 可执行的验收标准

| 编号 | 验收声明 | 检查 | 预期 |
|---|---|---|---|
| A-01 | 当前入口与目录分层生效 | 查看 `docs/README.md`、目录文件列表 | 活跃主题文档为 README、docs/README、03、07、08、template；本步设计/计划/基线及既有设计仅在 docs/design、docs/plans 单独列出；旧文件位于 archive |
| A-02 | 迁移不丢证据 | 旧→新映射、源哈希与仓库外备份、副本原字节核对、归档差异检查 | 所有被移文件存在；归档仅允许链接/路径片段改写，其余字节与备份一致 |
| A-03 | 当前 DFX 摘要准确、完整、有硬上限 | 量 UTF-8 字节数和行数；对照完整审计逐项检查状态与范围 | ≤20,000 字节且 ≤160 行；所有部分验证/未验证项范围与限制保留，不适用项 K-08 及原因保留；C-01a/C-02a completed，C-01b/C-02b/C-03–C-08 未开始，C-01/C-02 整体未完成；无旧阶段大表 |
| A-04 | README 当前能力陈述一致 | 对照旧记录与当前 C-02a 范围 | 旧记录直接证明 `invoke`；`setValue` 无直接记录；当前仅 `getAccessibilityTree`/`getScreenshot`/窗口消息 `click`/`mouseMove`/宿主隔离已验证，`invoke`/`setValue`/`app.activate`/系统输入仍未验证 |
| A-05 | 除明确的旧→新映射元数据外，Markdown 链接和路径引用可解析 | 遍历根 README 与 `docs/**/*.md`：Markdown 链接、正文/行内代码中 `docs/...[:N[-M]]`；只排除本设计“目标布局”表 old 列与标注为旧→新映射的旧路径 | 0 断链；带行号路径在文件行范围内；历史引用指向归档完整审计而非新摘要 |
| A-06 | 没有改变产品代码/测试/脚本 | 复算 `docs-cleanup-baseline.sha256` 文件摘要与 22 条哈希；按算法复算 `docs-cleanup-protected-trees.json` 摘要、每个目录文件数/字节数/树摘要（含 `.gitignore`）；核对文件集合 | 两个基线文件摘要未变；全部 22 条和 8 个受保护顶层项一致；docs/README 之外无未允许新增或删除 |
| A-07 | 文档敏感模式扫描无命中 | 扫描所有新增/修改文档：当前 `USERNAME`/`USERPROFILE`、UUID 正则、非 `127.0.0.1` 的 IPv4、长度≥16 的 Bearer 值（允许合成 `dfx02-invalid-token`）、明显 token 字段；核对命中 | 未发现真实用户名、UUID、IP、token、会话 ID、私有路径；占位符、公开版本号、校验摘要和既有 loopback 测试值 white-list |
| A-08 | 完整门禁留痕 | 检查计划及设计记录 | 设计评审 APPROVE、代码检视 PASS、主 Agent 验证结论齐全 |

## 风险与取舍

- 归档路径变更会让对话中旧的绝对链接失效；`docs/README.md` 和全仓库引用改为新路径，归档中保留原内容。若需保留旧路径别名，不另建重复正文。
- 将完整审计文件移入 archive 会增加文件总数但不增加新的证据；当前入口的体积和阅读成本主要下降。
- 链接自动重写必须只改路径，不能改代码段或正文解释；以链接检查与抽样 diff 复核。
- 不删除历史文件，避免丢失已验证环境限制；读者仍须以当前文档为首要入口。

## 评审记录

- 设计评审 Agent：`docs01-design-reviewer`；结论：APPROVE，无剩余阻断项。
- 已关闭的阻断项：逐条状态/候选表、当前摘要的硬上限与必须保留的状态、代码标记路径与历史审计引用、`invoke`/`setValue` 证据归因、完整受保护树摘要与恢复边界、备份范围、候选原始维度、不适用 K-08 保留；同时修正 UML 分支与树摘要算法。
- 实现 Agent：`docs01-developer`；按批准布局移动 15 个文件、新建 docs/README.md、重写当前 07 摘要（现 10,803 字节、70 行）、更新当前入口并改写归档内的链接/路径；未改代码/测试/脚本。
- 代码检视 Agent：`docs01-code-reviewer`；结论 PASS。复核确认移动完整、归档除路径外未改事实、当前摘要包含全部非已验证限制和候选状态、README UIA 归因准确、全部链接/路径可达、基线与树摘要一致。
- 主 Agent 验收（2026-12-18）：全量 Markdown 本地链接 119/119 可达（另有 2 个既有外链）；路径引用仅设计映射表 4 个旧路径元数据例外，41 个带行号引用均在范围内；`docs/07-dfx-audit.md` 10,803 字节、70 行；两份基线摘要与 22 条哈希、7 棵树与 `.gitignore` 摘要均匹配；24 个根 README/docs 文本敏感扫描无新增命中；`plugin/`、`host/`、`worker/`、`tests/`、`spikes/` 未改。
