# 文档索引

根 [README](../README.md) 是使用入口。当前实现与 DFX 状态以下列文档为准；[docs/archive/](archive/) 中的记录只对应其标注日期、环境和当时的脚本或插件路线，不能当作当前插件能力或当前验证结论。

## 当前文档

| 文档 | 内容 |
|---|---|
| [根 README](../README.md) | 安装与使用、已知限制、代码地图、开发与验证命令 |
| [03-architecture.md](03-architecture.md) | 当前插件架构、状态、生命周期、安全与测试 |
| [07-dfx-audit.md](07-dfx-audit.md) | 当前 DFX 结论、范围、仍保留的限制与候选状态；逐项原文在归档 |
| [08-dfx-real-sandbox.md](08-dfx-real-sandbox.md) | DFX-02 C-02a 单 controller 真实 Windows Sandbox 冒烟记录 |
| [design/template.md](design/template.md) | 后续步骤设计与 DFX 门禁模板 |

## 发布步骤记录（REL-01）

- [REL-01 设计：公开脱敏、GitHub 建仓与 npm CI 发布](design/release-01.md)
- [REL-01 计划](plans/release-01.md)
- [REL-01 受保护文件基线（40 条源码哈希）](design/release-01-baseline.sha256)

这些是本次公开发布的设计、计划与基线，不是当前能力证据；状态与评审记录以文件内记录为准。

## 本步记录（保留原位）

- [DOC-01 设计：文档归档与当前入口清理](design/docs-cleanup.md)
- [DOC-01 计划](plans/docs-cleanup.md)
- [清理基线（22 条源码哈希）](design/docs-cleanup-baseline.sha256)
- [受保护目录树摘要](design/docs-cleanup-protected-trees.json)

这些是本次文档清理的设计、计划与基线，不是当前能力证据。

## 归档记录

### 调研与环境

- [Windows Sandbox 资料摘要](archive/01-windows-sandbox.md)
- [DSH CUA 与 MCP 侧资料摘要](archive/02-dsh-cua-and-mcp.md)
- [未解问题 / 实测清单](archive/04-open-questions.md)
- [本机环境检查（2026-12-17）](archive/05-host-environment.md)
- [验证记录（宿主机本地桥接 + 真实 Windows Sandbox）](archive/06-local-verification.md)
- [屏幕键盘脱敏截图](archive/evidence/osk-sandbox.png)

### 已完成步骤、设计与计划

- [Step 01 设计：工作区与 guest 内 Node 能力的可发现性](archive/design/step-01-workspace.md)
- [Step 02 设计：启动前的混合能力可发现性](archive/design/step-02-entry-discovery.md)
- [DFX-01 设计：软件 DFX 审查与门禁](archive/design/dfx-gate.md)
- [DFX-02 设计：可重复故障注入与真实沙盒冒烟](archive/design/dfx-02-evidence.md)
- [DFX-01 保护文件基线](archive/design/dfx-01-baseline.sha256)
- [DFX-02 保护文件基线](archive/design/dfx-02-baseline.sha256)
- [原工作计划：Windows Sandbox 作为 Agent 工作环境](archive/plans/agent-windows-workspace.md)
- [DFX 审查与门禁计划](archive/plans/dfx-gate.md)
- [完整 DFX 审计（DFX-01 原文及 DFX-02 更新）](archive/07-dfx-audit-full.md)

## 旧路径怎么找

- `docs/` 顶层原 01、02、04、05、06 号文档：同名文件在 `docs/archive/`。
- 原 `docs/design/` 中已完成步骤与 DFX 的设计和基线：同名文件在 `docs/archive/design/`；当前模板与本步记录仍在 `docs/design/`。
- 原 `docs/plans/` 中 Step 与 DFX 计划：同名文件在 `docs/archive/plans/`；本步计划仍在 `docs/plans/`。
- 原 evidence 截图：`docs/archive/evidence/osk-sandbox.png`。
- 完整 DFX 审计原文已移到 `docs/archive/07-dfx-audit-full.md`；`docs/07-dfx-audit.md` 现在只放 [当前 DFX 状态摘要](07-dfx-audit.md)。

对话或外部记录中的旧链接请按这些规则查找对应归档；历史记录内容只代表其日期和环境。
