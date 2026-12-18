# 文档清理：目标与步骤

状态：已完成（2026-12-18）

## 目标

整理积累的 DFX 和实现记录：当前入口只保留当前事实，历史证据完整归档，链接继续可解析。清理不改变产品行为、测试或脚本。

## 范围

- 新增文档索引 `docs/README.md`，区分当前文档与归档记录。
- 把旧调研、旧验证、已完成步骤的设计/计划/基线移入 `docs/archive/`；原文件内容保留，除链接路径外不改写历史事实。
- 将 69 KB 的 `docs/07-dfx-audit.md` 全文移入归档，并在原路径写一份简短的当前 DFX 状态；保留外部链接和候选状态。
- 修正 README 中与当前审计不一致的旧能力措辞，更新所有移动后的链接。
- 只改 `README.md`、`docs/` 下的 Markdown 与归档文件。不改 `plugin/`、`host/`、`worker/`、`tests/`、`spikes/`。

## 门禁

沿用 `docs/design/template.md` 和 DFX 计划：**主 Agent 设计 + UML → 新 Agent 设计评审 → 新 Agent 实现 → 新 Agent 代码检视 → 主 Agent 验证**。

## 步骤

| 步骤 | 目标 | 状态 |
|---|---|---|
| DOC-01 | 归档历史记录、建立文档索引、压缩当前 DFX 状态、修复链接与过时陈述 | 已完成（主 Agent 验收通过） |

## 验收结果

- 设计评审：`docs01-design-reviewer` 多轮评审后 APPROVE；实现 `docs01-developer`；代码检视 `docs01-code-reviewer` PASS。
- 主 Agent 验证（2026-12-18）：15 个历史文件移入 `docs/archive/`；新增 `docs/README.md`；当前 `docs/07-dfx-audit.md` 为 10,803 字节、70 行；20 个 Markdown 的 119 个本地链接全部可达；22 条基线哈希与 7 棵树摘要一致；敏感扫描无新增命中。仅改文档，产品代码/测试/脚本未改。
- 结论：DOC-01 完成。归档保留原验证事实；C-01b、C-02b、C-03–C-08 仍未开始。
