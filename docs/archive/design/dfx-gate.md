# DFX-01 设计：软件 DFX 审查与门禁

状态：已完成（2026-12-17，主 Agent 验收通过）

## 问题

现有固定门禁要求设计、UML、新 Agent 评审、新 Agent 实现、新 Agent 代码检视和主 Agent 验证，但没有规定设计必须回答哪些质量属性问题。生命周期锁、失败清理、超时、状态恢复和测试已有实现与证据，但分散在源码、测试、验证记录和已知限制中；没有一份按 DFX 维度关联证据与缺口的当前状态评估，也没有可复用的设计模板约束后续步骤。

这会让功能验收容易覆盖“正常路径”，而把可测试性、可诊断性、兼容性和可恢复性留作隐性判断。审计也不能把“已有工程实践”或“有测试”当作“已全面覆盖”。

## 本步目标

1. 新建 `docs/design/template.md`，供后续步骤设计直接使用。模板必须包含问题、目标、非目标、数据/行为、UML、DFX 设计、实现边界、可执行的验收标准、风险与剩余缺口、评审记录。
2. 模板的 DFX 设计必须要求：
   - 说明受影响维度，并逐项给出当前证据或“不涉及”的具体原因；
   - 至少一张故障模式表，包含故障模式、触发条件、用户/Agent 可见表现、检测方式、恢复或隔离方式、验证证据或缺口；
   - 覆盖可测试性、可靠性/可恢复性、可观测性/可诊断性、兼容性、可维护性、安全与可运维性；
   - 区分已验证、部分验证、未验证和不适用，不把未实测项目写成已覆盖；
   - 把未解决的缺口写为候选，注明证据、影响、进入条件与完成证据；候选不是本步承诺。
3. 新建 `docs/archive/07-dfx-audit-full.md`，按统一状态词对当前实现做证据型审计。每项必须包含现有控制、证据位置、判断、缺口和后续候选；证据来自项目内的当前源码、测试、文档和已记录的实测，不引用外部参考实现作为本插件已具备的能力。
4. 新建设计模板时写明设计评审、代码检视和主 Agent 验收各自检查什么。新门禁从后续步骤开始适用；已经完成的 Step 01/02 设计不改写，不追溯修改其评审记录。
5. 在 `docs/archive/plans/agent-windows-workspace.md` 和 `README.md` 的相关入口链接 DFX 计划和审计；`docs/03-architecture.md` 只补一段质量门禁入口。文档只陈述当前事实，不写本机用户名、真实 UUID、IP、token、会话 ID 或私有绝对路径。

## 非目标

- 不修改 `plugin/`、`host/`、`worker/`、`tests/`、工具描述、schema、action、配置、UI 或状态格式。
- 不实现故障注入、CI、真实沙盒冒烟脚本、诊断包、日志轮转、保留策略、脱敏策略、运行时兼容矩阵或模块拆分。
- 不把候选写成已批准工作；不在本轮改变 Step 03–05 的未触发状态。
- 不重新进行 Step 01/02 的实现或评审，不把单次真实验收扩写成长期覆盖承诺。
- 本审计不是安全审计、性能基准或正式 DFMEA；它只记录当前软件质量属性和可核对的证据。

## 产物与职责

| 产物 | 内容 | 负责 |
|---|---|---|
| `docs/design/template.md` | 可复用的步骤设计骨架和 DFX 检查问题 | 新 Agent 实现 |
| `docs/archive/07-dfx-audit-full.md` | 软件 DFX 当前状态、故障模式、证据与缺口、后续候选 | 新 Agent 实现 |
| `docs/archive/plans/dfx-gate.md` | DFX 目标、范围、门禁、步骤和入口 | 主 Agent 维护 |
| `docs/archive/design/dfx-gate.md` | 本设计及 UML | 主 Agent 维护 |
| `docs/archive/design/dfx-01-baseline.sha256` | 实现前受保护文件的 SHA-256 基线（23 个路径） | 主 Agent 冻结，不修改 |
| `docs/archive/plans/agent-windows-workspace.md` | 原范围与 DFX 计划入口 | 新 Agent 小改 |
| `README.md` | 开发入口链接模板和当前审计 | 新 Agent 小改 |
| `docs/03-architecture.md` | 质量门禁入口及证据范围 | 新 Agent 小改 |

审计证据范围包括当前实现目录 `plugin/`（含其 docs、locale、cordis patch 和 icon）、`host/`、`worker/`、`tests/`，以及 `README.md`、`docs/03-architecture.md`、`docs/archive/06-local-verification.md`、`docs/archive/plans/agent-windows-workspace.md` 和被审计条目直接引用的其他项目文档。运行链路的实际脚本、guest 配置、插件详情和界面文案均在此范围内。`references/` 中的参考实现、`spikes/`、生成运行时和本地状态不属于本插件当前已实现能力的证据；只有在明确说明用途时才能作为外部背景，不能替代对本项目文件或实测的引用。

实现前由主 Agent 对不得修改的项目自有文件生成 `docs/archive/design/dfx-01-baseline.sha256`。清单覆盖 `plugin/`、`host/`、`worker/`、`tests/` 下全部文件，以及 `.gitignore`、除明确允许修改的文档之外的现有 `docs/` 文件。`references/`、`spikes/`、`runtime/` 是参考实现或生成物，不属于本插件的自有证据，也不在本次变更范围。

DFX-01 允许新增或修改的文档仅为 `docs/design/template.md`、`docs/archive/07-dfx-audit-full.md`、`docs/archive/design/dfx-gate.md`、`docs/archive/plans/dfx-gate.md`、`docs/archive/plans/agent-windows-workspace.md`、`README.md` 和 `docs/03-architecture.md`。基线文件本身在实现开始前冻结，不属于允许修改的路径。

### 基线冻结摘要

- `docs/archive/design/dfx-01-baseline.sha256` 共 23 条记录；其 SHA-256 冻结为 `DFB11D8EB82452F724CEB42E2866D677D75E1CC7DE7B19B7E2065973894DBD02`。
- 验收复算该文件摘要必须等于上述值；随后对清单中每个路径复算 SHA-256。清单文件自身不在清单中，因此其摘要单独记录并核对。
- 自有文件集合必须等于“清单路径 + 上述七个文档 + 基线文件本身”；不允许出现未列出的新文件或清单以外的遗漏。这样，产品/测试与未授权文档的未改动由清单直接证明，新增授权文档的存在性和内容由后续设计与链接检查核对。

## 审计词汇与判断规则

状态作用于**每条具体判断**，不是给整个维度盖一个标签；一个维度可以同时有“已验证”和“未验证”的条目。判断必须写明声明覆盖的范围，并引用具体测试名称、函数、段落或文档章节；不能以文件存在代替行为证据。

| 状态 | 含义 |
|---|---|
| `已验证` | 该条声明覆盖的范围内有直接证据。静态性质可由当前源码直接证明；运行时行为必须由自动化测试或已记录实测直接证明，并写明范围。 |
| `部分验证` | 该条声明只有部分范围有直接的测试或实测证据，未覆盖的环境、路径或边界已经写明；仅代码存在、推断或相邻路径测试不属于此项。 |
| `未验证` | 当前没有足够直接证据；只有实现、设计推断、相邻路径测试或文档自述时使用。 |
| `不适用` | 本条声明不适用于该能力，必须说明原因。 |

每个维度的审计至少包含：结论（可含不同状态的条目）、现有控制、证据、缺口、后续候选。每条后续候选至少包含：编号、受影响维度、证据或风险、建议范围、进入条件、完成证据、优先级档位及理由、状态。后续候选统一标为“未开始”。

## 三类门禁检查点

模板必须写出下列检查点，并将它们对应的字段放入设计记录：

- **设计评审**：核对范围与非目标、受影响 DFX 维度和“不适用”理由；逐条检查故障模式的触发、可见表现、检测、恢复/隔离与回滚、验证证据是否完整且没有空列；检查验收标准可执行、受保护范围和基线明确、剩余缺口没有被隐藏。结论只能为 `APPROVE` 或 `CHANGES NEEDED`；阻断项写明文件位置和修改要求，修订后写关闭证据。
- **代码检视**：核对实现是否与已批准设计一致、是否只改允许的路径、保护目录是否仍匹配基线；检查引用的证据是否存在、实际执行的命令是否支持结论、未验证项是否仍为未验证；检查模板、审计和文档入口是否一致。结论只能为 `PASS` 或 `CHANGES NEEDED`；阻断项写明位置和修改要求，修订后写关闭证据。
- **主 Agent 验收**：独立复跑自动化测试与语法检查，按基线核对保护文件，检查新增/修改文档的链接与敏感信息，核对审计每项有证据和状态、候选没有进入开发；在设计评审记录和计划验收结果中写明实际执行的检查、结果与最终结论。只有这些检查通过后才标记完成。

## 预期审计内容

实现者必须根据当前文件复核下列事实，并补上精确证据位置；若发现不同事实，以文件和可执行结果为准并在检视中说明。

- **可测试性**：`npm test --prefix plugin` 当前为 24 个测试全部通过；测试覆盖锁互斥、恢复竞争、失败清理、超时子进程、损坏状态、workspace 发布、MCP 代际和生命周期交错等。真实沙盒和首次无提示会话验收有记录。项目没有 CI 配置；真实沙盒验收依赖本机环境，真实环境的故障注入、重复重连和长时间空转未进入自动测试。
- **可靠性/可恢复性**：命名管道锁、所有权、单调 `stateRevision`、幂等 start、锁内 recover、卸载等待、超时和失败清理已有实现与对应测试。真实两个 DSH Host 的并发生命周期实测、长时间空闲和多次失败重连仍未验证。
- **可观测性/可诊断性**：持久状态包含 `status`、`phase`、`error` 和 `cleanupError`；清理未确认时 `cleanupError` 写入状态，并拼入 `error`。`SandboxController.inspect()` 返回 `status`、`stateStatus`、`lastError`、`stateError`、`wsbError` 和 `operation.action/phase/startedAt` 等，不含独立的顶层 `phase`、`error`、`cleanupError` 或 `mcp`。Host 的 `getStatus()` 在 `inspect()` 后另加 `mcp`，其中可含 `mcp.lastError`。UI 分别显示操作 phase、`lastError`、`wsbError` 与 MCP 错误，没有独立显示 `cleanupError` 或 `stateError`。运行目录保留 worker/supergateway 日志，重连入口和清理入口存在；`safeErrorText` 只截断错误并替换 Bearer 字面量。日志保留/轮转和整体 PII 清理未见策略，不能宣称完整脱敏。
- **可维护性**：Host、SandboxController 和 Client 分文件，配置数值有范围校验，运行时清单带 `schemaVersion` 和版本匹配，文档给出当前状态及限制。项目没有类型检查、lint 或 CI 配置；`plugin/sandbox.js` 和 `plugin/client.js` 是较大的单文件模块。
- **兼容性**：README 和插件详情列出 Windows 沙盒前提、配置默认值、限制与已知未验证项；Node/DSH/supergateway 的具体版本由 `docs/03-architecture.md`、验证记录、运行时清单和准备脚本记载。`network: firewall`、部分前台输入和真实 390px/深色主题仍为未验证。没有跨环境兼容矩阵或自动化环境探测结论。
- **安全与可运维性**：路径校验、只映射受管目录、owner 限制、token 不进入 `current.json`/模型摘要、错误文本截断均有实现或测试。整个 run `out` 目录对 guest 可写，workspace 不是更小权限边界；日志可能包含路径和应用标题，外部分享前需要人工检查。默认配置和 `clean` 行为有文档，无诊断包。

## 后续候选的排序规则

审计给出按风险降低效果排序的候选，逐项写明优先级档位及风险理由，但不启动它们：

1. 先处理能让当前可靠性/可测试性缺口可重复验证或暴露的候选，例如可本地重复的故障注入与受控真实沙盒冒烟流程。
2. 再处理阻碍排障或可能累积风险的候选，例如诊断信息、日志保留/脱敏语义。
3. 最后处理跨环境或多版本验证、模块可维护性和静态门禁的候选。

候选必须说明进入条件；不能只写“补测试/补日志”。没有新增证据或用户批准时不把候选升级为 DFX-02。

## UML

### 时序图（DFX 门禁）

```mermaid
sequenceDiagram
    actor Lead as 主 Agent
    participant Design as DFX-01 设计
    participant DR as 新设计评审 Agent
    participant Dev as 新开发 Agent
    participant CR as 新代码检视 Agent
    participant Evidence as 文件与命令证据

    Lead->>Design: 问题、目标、DFX 维度、UML、验收标准
    Lead->>DR: 提交设计评审
    alt 存在阻断项
        DR-->>Lead: CHANGES NEEDED
        Lead->>Design: 修订设计
        Lead->>DR: 再次评审
    end
    DR-->>Lead: APPROVE
    Lead->>Dev: 按批准设计实现文档
    Dev->>Evidence: 读取源码/测试/验证记录
    Dev-->>Lead: 交付模板、审计和文档入口
    Lead->>CR: 提交代码/文档检视
    alt 存在阻断项
        CR-->>Lead: CHANGES NEEDED
        Lead->>Dev: 按检视结论修订
        Lead->>CR: 再次检视
    end
    CR-->>Lead: PASS
    Lead->>Evidence: 复跑测试、检查哈希/链接/敏感信息/结论
    Lead->>Lead: 确认 DFX-01 完成
```

### 类型关系图（DFX 工具链）

```mermaid
classDiagram
    class DesignTemplate {
      +问题与目标
      +UML
      +DFX 设计
      +故障模式表
      +验收标准
      +评审记录
    }
    class DfxAudit {
      +审计日期与基线
      +维度结论
      +证据
      +缺口
      +后续候选
    }
    class DfxDimension {
      +name
      +control
      +gap
    }
    class DfxClaim {
      +statement
      +scope
      +status
      +evidence
    }
    class FollowUpCandidate {
      +id
      +dimension
      +risk
      +scope
      +entryCondition
      +exitEvidence
      +priorityTier
      +priorityReason
      +status
    }
    class DfxGatePlan {
      +目标
      +范围
      +门禁
      +步骤状态
    }
    DfxGatePlan ..> DesignTemplate : requires
    DfxAudit "1" *-- "*" DfxDimension : records
    DfxDimension "1" *-- "*" DfxClaim : contains
    DfxAudit "1" o-- "*" FollowUpCandidate : proposes
    DfxClaim ..> FollowUpCandidate : motivates
    DfxGatePlan ..> DfxAudit : links
```

## 实现边界

- 新 Agent 只新增 `docs/design/template.md`、`docs/archive/07-dfx-audit-full.md`，并更新本文列出的文档入口及状态；不编辑产品源码或测试，也不编辑 `plugin/docs/DETAIL.md` 和 locale。
- 审计必须引用当前事实；已有“未验证”项保留原表述，不能因本次文档工作将其改成通过。
- 本步不运行 Windows Sandbox，避免为纯文档审计引入外部状态。
- 开发完成后在计划中记录实现/检视状态；主 Agent 独立复验后再标记完成。
- 新增或改动的文档仅限列出的七个路径；`docs/archive/design/dfx-01-baseline.sha256` 在实现前冻结，不列入允许修改路径。验收以冻结摘要、清单逐项哈希和自有文件集合核对为准。

## 验收标准

1. 模板包含本设计要求的 DFX 检查问题、故障模式表、验证证据要求、限制/剩余缺口和评审记录，且明确写出三类门禁检查点的可验内容；故障模式表规定本步新增或改变行为及其依赖的故障路径，每一行必须填写可见表现、检测、恢复/隔离与回滚、证据或“未验证”，不能留空。
2. 审计按具体判断覆盖六个维度，每项使用四种状态词之一且写明声明范围；每维度有现有控制、证据位置、缺口和后续候选。审计至少覆盖本设计“预期审计内容”中的事实，并包含故障模式表及按规则排序、逐项说明优先级理由的候选清单。故障模式至少覆盖锁竞争/并发生命周期、启动或清理失败、超时/孤立进程、MCP 连接/重连/旧代际、状态损坏、guest 写入与日志。
3. 每条候选有编号、维度、证据/风险、建议范围、进入条件、完成证据、优先级档位及理由和“未开始”状态；不暗示已实现。
4. 计划、原计划、README、架构文档的链接相互一致；模板从 README 和计划可达；原 Step 01/02 的历史设计内容未被改写。
5. `docs/archive/design/dfx-01-baseline.sha256` 的摘要等于冻结值 `DFB11D8EB82452F724CEB42E2866D677D75E1CC7DE7B19B7E2065973894DBD02`；清单中每个非允许文件复算哈希一致；自有文件集合等于清单路径加七个允许文档与基线文件本身，实际新增或修改的文件全部且仅落在允许路径内。`npm test --prefix plugin` 仍为 24/24 通过；三个 JS 文件 `node --check` 通过。
6. 新增和修改的文档不存在无法解析的相对链接、本机用户名、真实 UUID、IP、token、会话 ID 或私有绝对路径；没有把单次验收写成长期保证。
7. 新 Agent 设计评审为 APPROVE，代码检视 PASS；两者的阻断项及关闭证据已记录。主 Agent 按三类检查点复跑并记录实际证据后才将 DFX-01 标为完成。

## 风险与取舍

- **流程负担**：模板字段较多；用短问卷和具体例子控制成本，不适用项必须给理由，允许简短回答但不能省略。
- **证据漂移**：源码和验证会变化；审计以日期和可定位证据为基线，后续功能变更必须按模板更新受影响条目，否则结论过期。
- **虚假安全感**：测试通过不等于真实 Windows Sandbox 全覆盖；模板和审计保留未验证项及环境限制。
- **没有自动门禁**：本步只建立文档门禁，不能阻止未来跳过模板。自动化文档检查或 CI 只能作为后续证据驱动的候选，不在本轮增加。
- **范围控制**：审计列出的缺口不直接变成功能承诺；候选需新设计、评审和主 Agent 确认。

## 评审记录

- 设计评审 Agent：`dfx01-design-reviewer`；结论：APPROVE，无剩余阻断项。
- 已关闭的阻断项：可观测性与兼容性事实校正、实现证据范围、逐条状态定义、受保护文件基线与冻结摘要、故障模式与三类门禁检查点的最低可验收内容、UML 与逐条判断/候选字段一致。
- 实现 Agent：`dfx01-developer`；新增 `docs/design/template.md`、`docs/archive/07-dfx-audit-full.md`，并更新原计划、README 与架构文档的 DFX 入口。
- 代码检视 Agent：`dfx01-code-reviewer`；多轮检视后结论 PASS，无剩余阻断项。已关闭的阻断项包括 S-05 证据表述、部分验证范围、F-04 取消结果、旧脚本证据外推、F-06/F-07/S-09/R-08 等状态范围、UI 字段分层；修订以当前源码、测试和证据位置为准。
- 主 Agent 验收：2026-12-17。`npm test --prefix plugin` 24/24 通过，三个 JS 文件 `node --check` 通过；基线摘要和 23 条记录复算一致；自有文件集合 31 个无增漏；七个变更文档的 37 个相对链接无断链，敏感模式扫描无命中；模板必需检查点与候选状态符合设计。未启动 Windows Sandbox。
