# DFX 审查与门禁：目标与步骤

状态：DFX-01、DFX-02 已完成（2026-12-18）

## 目标

为 `@local/dsh-cua-sandbox` 建立可复用的软件 DFX 审查和门禁，得到一份证据驱动的当前状态评估，并列出后续可独立评审的加固候选。该工作不新增或修改产品功能。

软件 DFX 在本项目中按可测试性、可靠性/可恢复性、可观测性/可诊断性、兼容性、可维护性、安全与可运维性检查。设计必须说明本步影响哪些维度、故障如何被发现和恢复，以及证据是否与结论一致。

## 范围

- 新建设计模板，要求后续步骤设计包含 DFX 影响、故障模式、验证证据和剩余风险。
- 审计当前插件实现和已有验证记录，逐维度给出结论、证据、缺口和后续候选。
- 在现有计划与文档入口链接新门禁和审计，避免两份说明漂移。
- 只改文档；不改 `plugin/`、`host/`、`worker/`、`tests/` 的行为或内容。
- 不把审计候选直接实现为功能或 CI。候选进入开发前另立设计并按同一门禁推进。

## 固定门禁

每个步骤按以下顺序推进：**主 Agent 设计并绘制 UML → 新 Agent 设计评审 → 新 Agent 开发 → 新 Agent 代码检视 → 主 Agent 验证并确认**。

设计评审必须检查 DFX 维度是否按实际影响覆盖、故障模式是否有检测和恢复路径、证据是否支持结论。代码检视必须核对实现与已批准设计及验证证据。主 Agent 只在命令、文件和真实证据通过复验后确认完成。

## 步骤

| 步骤 | 目标 | 状态 |
|---|---|---|
| DFX-01 | 建立软件 DFX 门禁模板，完成当前实现的证据型审计，并给出后续候选 | 已完成（主 Agent 验收通过） |
| DFX-02 | 完成 C-01a（G-01–G-12 本地故障注入回归）与 C-02a（单 controller 真实 Windows Sandbox 冒烟与恢复演练）；C-01b、C-02b 保留未开始 | 已完成（主 Agent 验收通过） |

现有工作区步骤 03–05 仍为“未触发”。DFX-01 不更改这些步骤的状态，也不以质量门禁为理由新增模型工具、权限或运行时行为。

## 当前状态与入口

- 原工作计划：[agent-windows-workspace.md](agent-windows-workspace.md)
- DFX-01 设计：[../design/dfx-gate.md](../design/dfx-gate.md)
- DFX-02 设计：[../design/dfx-02-evidence.md](../design/dfx-02-evidence.md)
- DFX-01 保护文件基线：[../design/dfx-01-baseline.sha256](../design/dfx-01-baseline.sha256)
- DFX-02 保护文件基线：[../design/dfx-02-baseline.sha256](../design/dfx-02-baseline.sha256)
- 后续设计模板：[../../design/template.md](../../design/template.md)
- 当前 DFX 审计：[../07-dfx-audit-full.md](../07-dfx-audit-full.md)

## DFX-01 验收结果

- 设计评审：`dfx01-design-reviewer`，多轮评审后 APPROVE，无剩余阻断项。
- 实现：`dfx01-developer` 新增 [设计模板](../../design/template.md) 与 [DFX-01 当前实现审计](../07-dfx-audit-full.md)，并更新 [原工作计划](agent-windows-workspace.md)、[README](../../../README.md) 与 [架构文档](../../03-architecture.md) 的 DFX 入口。本轮仅改允许的七个文档；`plugin/`、`host/`、`worker/`、`tests/` 与冻结基线未改。
- 代码检视：`dfx01-code-reviewer`，多轮检视后 PASS；所有阻断项已按源码、测试和证据位置关闭。
- 主 Agent 验证（2026-12-17）：`npm test --prefix plugin` 24/24 通过；`node --check plugin\index.js`、`node --check plugin\sandbox.js`、`node --check plugin\client.js` 均通过；基线文件 SHA-256 为冻结值且 23 条逐项一致，自有文件集合 31 个与“基线 + 七个文档 + 基线文件”一致；37 个相对链接无断链；敏感模式扫描无命中；模板检查点、候选全部“未开始”及未验证声明均已核对。未启动 Windows Sandbox。
- 结论：DFX-01 完成。DFX-01 完成时 C-01–C-08 均为未开始候选；DFX-02 按证据优先进入 C-01、C-02。工作区步骤 03–05 仍为未触发。

## DFX-02 验收结果

- 设计评审：`dfx02-design-reviewer`，多轮评审后 APPROVE；实现 `dfx02-developer`，代码检视 `dfx02-code-reviewer` 多轮后 PASS。所有阻断项均已关闭。
- 实现：新增 12 个本地故障注入测试（总计 36 个测试，覆盖 G-01–G-12）、`spikes/bridge-smoke/dfx-smoke.mjs` 与 [真实冒烟记录](../../08-dfx-real-sandbox.md)；更新审计、README 与架构入口。只改允许路径，`plugin/`、`host/`、`worker/` 和 DFX-01 冻结文件未改。
- 主 Agent 验证（2026-12-18）：`npm test --prefix plugin` 36/36 通过；四个 JS 文件 `node --check` 通过；DFX-02 基线 32/32 匹配冻结摘要；`--self-test-cleanup` 7 个内存场景通过；真实正向 `--idle-ms 60000` 退出 0（S-01–S-10 全过，总耗时 281766 ms）；受控负向 `--fail-after file` 退出 1 且清理确认成功；运行前后 `wsb list --raw` 为空、无临时目录。第一次真机 S-04 失败及修正保留在记录中。
- 结论：C-01a、C-02a 完成。C-01b、C-02b 以及 C-03–C-08 均未开始，C-01/C-02 整体未完成；工作区步骤 03–05 仍为未触发。
