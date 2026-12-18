# REL-01 设计：公开脱敏、GitHub 建仓与 npm CI 发布

状态：已完成（2026-12-18，主 Agent 验收通过）
日期：2026-12-18

## 问题

本项目目前只有本地目录，没有 Git 仓库，也从未公开发布。`plugin/package.json` 仍是 `@local/dsh-cua-sandbox`、`private: true`，`plugin/cordis.patch.yml` 也引用这个本地占位名；包内没有 README、LICENSE、repository 或 npm 发布元数据。根 README 只描述当前机器的 web profile，没有面向新用户的 npm 安装入口。

直接建仓和发布存在五个具体风险：

- 当前 `runtime/`（约 813 MB）、`spikes/bridge-smoke/node_modules/` 与 `references/repos/` 是生成物或第三方浅克隆；后三者含嵌套 `.git`。在临时 Git 索引里试运行 `git add --dry-run -A`，会得到 3 个 embedded repository 警告，而不是可用的第三方源码。
- 当前机器上 npm 配置里的 token 被 registry 以 401 拒绝；npm Trusted Publishing 只能为**已经存在**的包配置（npm 官方文档；npm/documentation#1926），因此全新包的首发不能只靠尚未配置的 OIDC。[官方约束](https://docs.npmjs.com/trusted-publishers/)与[首次发布缺口](https://github.com/npm/documentation/issues/1926)都要求在首发前另做一次带账号认证的引导。不能把未配置 OIDC 的失败当成可忽略。
- 当前 `web` profile 以 `link:` 安装 `@local/dsh-cua-sandbox`。仅修改包名会让下次 profile 重载找不到 `cordis.patch.yml` 引用的模块，必须同步迁移本机安装。
- 公开前的扫描不能只看当前活跃文档：归档、测试、脚本、截图和将新增的 CI 文件都要纳入，且要排除本地密钥、真实用户/机器标识、私有绝对路径和运行日志。
- 当前不是 Git 仓库，Git 全局和系统 `user.email` 未配置；直接 `git commit` 会用自动生成的本机 ident，把非公开身份写进 commit。必须在仓库级显式设置公开 GitHub noreply 作者/提交者，并核对提交与标签对象；远端 URL 也不得带凭据。

当前公开账号的既有约定可作为依据：GitHub `yinhaox` 已有公开仓库 `yinhaox/dsh-search-screen`，npm 上有公开的 MIT 包 `@yinhaox/dsh-search-screen@0.4.0`，使用 GitHub Actions 的 OIDC `Publish` 工作流和 `publish` 标签流程。本步沿用这一账号、MIT 许可、公共仓库和 Trusted Publishing 约定。GitHub 上 `yinhaox/dsh-cua-sandbox` 当前不存在；npm 上 `@yinhaox/dsh-cua-sandbox` 与 `dsh-cua-sandbox` 当前都返回 404。选用带账号作用域的 `@yinhaox/dsh-cua-sandbox`，避免占用未归属的无作用域名。

## 目标

1. 对将在公开仓库中跟踪的文本文件和截图做一次可复核的脱敏检查，并在提交前重扫最终候选文件。未发现真实用户名、机器名、用户目录绝对路径、UUID、私人邮箱、token、认证头、嵌套会话 ID 或运行日志；只允许占位符、测试用 loopback/通配地址、合法性语、公开包版本号、校验摘要和公开 GitHub noreply 身份。
2. 将包整理为可公开发布的 `@yinhaox/dsh-cua-sandbox@0.5.0`：移除 `private`，采用 MIT 许可，补齐作者、repository、homepage、bugs、keywords、Node/DSH engines 与 `publishConfig.access=public`；Node 引擎与当前 DSH 一致（`^24.22.3 || >=26.13.1`），DSH 引擎保留 `>=0.3.0-rc.3`。在 `plugin/` 内提供 npm 能打包的 README 与 LICENSE，让 `plugin/cordis.patch.yml` 指向公开包名，并仅将 `plugin/client.js:9` 的浏览器模块注册 id 改成同一包名；当前状态文档 `docs/03-architecture.md:3` 与 `docs/07-dfx-audit.md:4` 的当前包名同步更新。`docs/07-dfx-audit.md` 中与新 CI 直接冲突的当前状态陈述（第 6、12、16 行及 C-08 的范围/入口）只改为“Windows CI 已配置、跑现有测试/语法/打包，实际 GitHub 运行与 typecheck/lint 仍未验证”，不改变验证计数或历史结论；`docs/03-architecture.md:3` 不得在 profile 迁移前声称新包已安装。首版可用于 `npm pack` 和从 npm 安装。
3. 只把项目自有、可再分发且脱敏的文件推到 GitHub：保留 docs、plugin、host、worker、tests、spikes 源文件、根 README、`references/INDEX.md`；不提交 `runtime/`、`node_modules/`、`references/repos/`、日志、运行状态、`.env`、临时打包文件或任何嵌套 Git 仓库。在 `.gitignore` 中加入对应规则，并用临时 Git 索引确认最终跟踪清单。
4. 在公开仓库 `https://github.com/yinhaox/dsh-cua-sandbox` 添加两条 GitHub Actions 工作流，两者都在 `windows-latest` 上使用 Node 24，因为插件目标是 Windows 且现有测试包含 Windows 分支：`ci.yml` 在 main 推送和 PR 上运行不变的 36 个单元测试、语法检查、`npm pack --dry-run` 与包身份检查（`plugin/package.json` 的 name、`cordis.patch.yml` 的 name、`client.js` 的模块注册 id 必须一致）；`publish.yml` 只在版本标签 `v<package version>` 上发布，先重复这些测试/身份检查、校验 tag 与 `plugin/package.json` 版本完全一致，并验证该提交是 `origin/main` 的祖先。在仓库建立 active tag ruleset，对 `refs/tags/v*` 禁止 update 与 deletion。最终发布的 trust 关系只允许本仓库的 `publish.yml` 使用 `npm publish`（`--allow-publish`），仓库不保留长期 npm token。
5. 通过 GitHub-hosted runner 实际把首版发到 npm，并验证最终 OIDC 直发路径。由于 npm 不允许给不存在的包预配 Trusted Publisher，采用一次性的引导发布：先用账号认证创建 0.5.0（首选 `npm stage publish`，由维护者在 npm 网站完成 2FA 批准；npm 会为尚不存在的包先公开 `0.0.0-stage` 占位版本，而暂存的 0.5.0 内容在批准前不公开。若该路径不可用且账号允许则用一次性 token `npm publish`），包存在后配置 Trusted Publisher（显式 `--allow-publish`）并核对，随后同时删除 GitHub 的临时 `NPM_TOKEN`、用 `npm logout`（或对应 npm 控制台）吊销这份临时凭据；记录 logout 成功，并用此前会话 token 直接探测 registry 返回 401（另外本地 `npm whoami` 亦为 401）。再把版本推进到 0.5.1 并用仅 OIDC 的最终工作流发布。新 trust 配置须在创建后两天内首次成功发布，否则过期后重建。0.5.0 若通过 stage 首发，可能没有 provenance；0.5.1 的 OIDC 发布必须带 provenance。若账号认证无法完成，停止在“仓库和 CI 已推送、npm 未发布”，不把仓库配置说成已发布。
6. 发布后把当前 `web` profile 的旧 `@local/dsh-cua-sandbox` 本地链接迁移到 `@yinhaox/dsh-cua-sandbox` 的同一源码目录，保证本机下次重载仍能加载插件；如果迁移失败，按设计记录实际状态并恢复可工作的安装，不把本步标为完成。迁移先用 `plugin_manager` 移除旧 bundle，再以绝对目录作为 `link:` 目标安装新包名，避免两个同 id 的 bundle 冲突。
7. 从 npm registry 对 `@yinhaox/dsh-cua-sandbox@0.5.1` 做隔离安装冒烟：使用全新系统临时目录作 `DSH_HOME`，由 DSH CLI 创建临时 profile 并安装已发布版本，确认实际安装元数据、bundle patch 组合到 `cua-sandbox` 条目、包 exports 能加载，且启动/加载不报插件错误；不启动 Windows Sandbox，完成后删除临时 `DSH_HOME`。不能用对源码目录的 link 安装代替该验证。
8. 留下设计评审、实现、代码检视和主 Agent 验收记录；记录 npm 版本、GitHub Actions run、tag、跟踪清单、获准权限、临时凭据吊销与隔离安装结果，不记录 token、验证码或私有路径。

## 非目标

- 不改 `plugin/index.js`、`plugin/sandbox.js`、locale、`host/`、`worker/`、`tests/`、`spikes/` 的产品逻辑、测试或脚本内容；`plugin/client.js` 只允许把 `window.__ModuleLoader__.load` 的 `id` 改成公开包名，不改变任何界面行为。**不借发布修复 DFX 候选或新增能力。**
- 不改已归档文档的事实、结论或验证日期；如果扫描发现真正的个人标识或秘密，必须停止并报告主 Agent，不能自行改写历史事实。
- 不把第三方参考仓库或 vendor 源码提交到新仓库；`references/INDEX.md` 保留其 URL、版本、commit 与用途。
- 不新建 DSH 仓库、不修改 DSH 检出目录（不在本仓库内），不作版本发布承诺以外的 npm 制品。
- 不承诺所有 Windows/Node/DSH 组合兼容，不运行会启动真实 Windows Sandbox 的 DFX-02 实测；CI 只跑现有单元测试、语法和打包检查。
- 不要求删除已有 `@yinhaox/dsh-search-screen` 仓库、包或它的 settings。
- 不承诺管理员或账号所有者不能主动删除规则集/重新创建标签；本步保证当前规则集和发布 job 的检查共同约束正常发布方，并在验收中核对它们确实生效。

## 数据与行为

### 数据、状态与所有权

| 数据/字段 | 产生者与持有者 | 持久位置或传输 | 生命周期 | 失败语义 |
|---|---|---|---|---|
| 公开文件集合 | 主 Agent/实现 Agent 的仓库工作树 | Git 提交、GitHub 仓库 | 每次提交；本步只推 main 与 `v0.5.0`、`v0.5.1` 标签 | 发现被忽略的私密文件或嵌套 `.git` 前不 push |
| Git 提交与标签身份 | 主 Agent 的仓库级 `.git/config` | commit 的 author/committer 与 annotated tag 的 tagger | 每次 commit/tag 永久存在 | 不用系统/全局空邮箱回退；只用公开 `yinhaox <yinhaox@users.noreply.github.com>`；发现其他 ident 即停并修正未公开提交 |
| 发布标签规则集 | GitHub 仓库规则集（主 Agent 创建） | `refs/tags/v*` 的 update/deletion 禁止规则 | 仓库生命周期，active；管理员可删除规则集 | 无法建立或未激活则不发布，并记录阻塞 |
| 包名、版本与元数据 | `plugin/package.json`、`plugin/cordis.patch.yml` | Git、npm registry 元数据、DSH profile 依赖 | 0.5.0 引导发布后变 0.5.1；已发布版本不可回滚复用 | 元数据不匹配则 npm/tag 校验失败，不发布 |
| npm 临时 `NPM_TOKEN` | 维护者登录 npm 后 GitHub 仓库 secret 保存 | GitHub Actions 加密 secret → `NODE_AUTH_TOKEN` 环境变量 | 只用于一次引导发布；Trusted Publisher 核查后同时删除 secret、`npm logout` 吊销本地会话 token 并确认 logout 成功、用原 token 直接访问 whoami 返回 401 | 不写入日志或仓库；注销/吊销未确认不标完成；失败按实际状态记录 |
| OIDC 身份 | GitHub Actions runner 签发 | 仅在 `publish.yml` 发布 job 的 `id-token: write` 短期令牌 | 毫秒级短期；npm 侧绑定 repo、workflow filename、`--allow-publish`；新连接须两天内首次成功发布 | 配置不匹配则 npm 拒绝；检查 trust 记录（含直发权限）后重建 trust，不重试后假装成功；过期则重建并安排 0.5.1 |
| 首版包与 0.5.1 包 | GitHub Actions 的 `npm publish`/`npm stage publish` | npm registry 的公共 tarball、版本与 provenance 元数据 | 已发布版本不可覆盖；标签不可移动 | 上传/验证失败保持公开状态未知时先查 registry；不盲目重发 |
| 本机 DSH profile bundle | `plugin_manager` 通过 profile 清单与 pnpm 写 | 运行环境 `web` 的 profile 包清单与链接，不在仓库中 | 迁移前为 `@local/dsh-cua-sandbox` link；迁移后为新包名 link | 新安装不成功时恢复可用安装；不把 profile 绝对路径写入仓库 |
| 隔离安装冒烟 profile | 主 Agent 通过 DSH CLI 在系统临时 `DSH_HOME` 创建 | 临时目录中 `profiles/<temp-name>` 与依赖 | 验收后删除，不留仓库；证据只写命令结果 | 安装或加载失败不删证据文字，记录失败；不影响当前 profile |
| 脱敏与验收证据 | 主 Agent、评审 Agent | 设计/计划记录、GitHub Actions run URL、npm registry 元数据 | 持久；只写非秘密结果 | 无直接证据的检查保持未验证 |

`docs/design/release-01-baseline.sha256` 冻结 40 个相对路径的 SHA-256；文件自身摘要为 `FCF5B2F424B3C1F0E038AED313EF1DC1F635DA406D8211F22F02E389DA96FA4B`。它覆盖除允许修改的九个现有文件和本步新增文件以外的现有非运行时文件：插件运行文件、host、worker、tests、spikes 源文件、`docs/08-dfx-real-sandbox.md`、既有 design/plans、archive 与截图；不含已被允许仅改当前包名的 `plugin/client.js`、`docs/03-architecture.md`、`docs/07-dfx-audit.md`。旧的 `docs-cleanup-baseline.sha256` 和 trees 只代表 DOC-01 当天的 22 文件/7 树状态；REL-01 正当修改包名后会自然不再匹配它们，不去改旧记录，也不把旧记录当作当前状态的否证。

### 行为、时序与不变式

- 前置条件：用户已批准公开建仓和 npm 发布；GitHub `gh` 登录有 `repo`、`workflow` 权限；npm 账号登录必须由维护者在需要时完成（本机当前认证为 401，不把失效 token 当凭据）。
- 先完成设计评审，才修改仓库；先完成代码检视，才有任何 GitHub 外部写入或 npm 发布。
- Git 初始化时只在仓库级设置 `user.name=yinhaox`、`user.email=yinhaox@users.noreply.github.com`、`core.autocrlf=false`（保留源文件字节用于基线哈希）。推送前检查 `git log --format=fuller` 的 author/committer、`git cat-file -p v0.5.0` 与 `v0.5.1` 的 annotated tagger、`git remote get-url origin` 无凭据，并核对提交树与已审文件一致；不采用系统或全局身份。标签用 annotated tag 创建，因此 tag 对象也带公开身份。
- 初始提交不含 `runtime/`、`spikes/bridge-smoke/node_modules/`、`references/repos/`、任何 `*.log`/运行状态/`.env`/`.tgz`。验证用临时 Git 索引或最终 `git ls-files`，不创建嵌套仓库记录。
- 最终 `main` 的跟踪集合是脱敏的文本/图片/配置；README 中的例子用 `<user>`、`<runId>`、`<guest-ip>` 等占位符。不得出现真实机器名、用户目录、真实本地代码绝对路径、npm token、GitHub token、UUID 或会话 ID；归档只保留通用系统路径、占位符、相对仓库路径和已经脱敏的截图。允许保留公开 OS 路径、测试 loopback、非身份性的旧临时 PID/HWND/光标坐标和校验摘要。实现后对最终候选文件（含新 README/CI/许可）重扫并核对命中；公开 GitHub noreply 邮箱只可出现为包元数据/公开作者身份。
- 版本与标签不变式：首个 tag `v0.5.0` 对应 `plugin/package.json` 的 `0.5.0`，最终 tag `v0.5.1` 对应 `0.5.1`；`publish.yml` 仅由 `v*` 标签推送触发，不开放分支或手动 dispatch 发布，并在发布前检查 tag 与包版本一致。仓库 active tag ruleset 对 `refs/tags/v*` 禁止 update 与 deletion；发布 workflow checkout 完整历史并用 `git merge-base --is-ancestor $GITHUB_SHA origin/main` 验证该提交在 main 历史中，`if` 限定仓库不是 fork。npm 发布只能从 GitHub-hosted runner 的 `publish.yml` 对已审 main 历史中标签运行。发布 job 使用仓库锁定的 `npm@11.21.3`（满足 npm stage/OIDC 要求且是当前验证版本），并记录实际 CLI 版本。
- 权限最小化：`ci.yml` 只有 `contents: read`；最终 `publish.yml` job 只有 `contents: read` 与 `id-token: write`。临时 `NPM_TOKEN` 仅注入引导步骤；信任配置验证后同时 `gh secret delete NPM_TOKEN`、用 `npm logout` 吊销同一本地会话 token（或对应 token 在 npm 侧撤销），并检查 `gh secret list` 不含 secret、`npm logout` 输出成功、用此前会话 token 直接探测 `https://registry.npmjs.org/-/whoami` 返回 401（同时本地 `npm whoami` 也 401）、最终工作流文本不含 `secrets.NPM_TOKEN` 或 `NODE_AUTH_TOKEN`。不在命令行日志中打印 token。
- 首发只能通过账号已有权限；不能伪造或绕过 npm 认证。若使用 stage：`npm stage publish --access public` 由 CI 提交，维护者在 npm 完成 2FA 批准。批准后可查询到 0.5.0；配置 trust 时必须显式选中/请求 `--allow-publish`（新连接还自动允许 stage publish），用 `npm trust list`/设置页核对 repo、workflow filename 和允许动作，并确保 `plugin/package.json` 的 `repository.url` 精确指向 `https://github.com/yinhaox/dsh-cua-sandbox.git`。Trusted Publisher 首次成功发布须在创建后 48 小时内完成；本步在同日完成 `v0.5.1`，如果超时则删除过期连接、重建并重新验证。若 stage 不可用，记录原因后用临时 token 直发 0.5.0，仍要完成 trust 切换、凭据吊销与 OIDC 的 0.5.1 验证。
- 隔离安装冒烟：在系统临时目录新建 `DSH_HOME`，由 DSH CLI 在全新临时 profile 中安装 registry 的 `@yinhaox/dsh-cua-sandbox@0.5.1`（不使用当前 profile，也不以源码 link 代替 tarball）；核对实际 `node_modules` 版本和 `package.json` 的 `dsh.bundle.patch`，运行 `dsh --profile <temp> --dump-config` 确认组合结果包含 `id: cua-sandbox` 与公开模块名；用 Node 导入安装的 Host 入口（`index.js`）并以最小假 Host 调用 `apply` 不报错。`client.js` 是立即访问 `window.__ModuleLoader__` 的浏览器注册脚本、没有 ESM exports，不能直接用 Node import；用假的 `window.__ModuleLoader__` 在 Node `vm` 中执行它，捕获并断言注册 id 等于公开包名、factory 是函数。若可以启动临时 DSH Web，则另外确认没有 `loaded without registering` 的插件错误并如实记录该层；否则只声明静态/VM 与 Host 入口验证层。之后删除临时 `DSH_HOME`。
- 失败处理：任何一步失败先读 npm registry / GitHub Actions 状态判断是否已生效；不确定的结果不重试发布。确定未入队后修正原因再重试；已发布版本不重发。任何工作流失败都先查看失败日志，不把“已推送工作流”说成“已发布”。
- 完成前置：GitHub CI 在 main 和发布标签上实际成功；tag ruleset active 且规则/范围正确；npm registry 可查询到版本；OIDC 发布有 provenance；Trusted Publisher 含 `allow-publish` 且 0.5.1 在 48 小时有效期内发布；临时 secret 删除、npm 会话 token 已吊销且 `npm whoami` 401；隔离 npm 安装与加载冒烟通过；本地 profile 迁移成功；新设计/计划状态与已执行证据一致。

## UML

```mermaid
sequenceDiagram
    actor Lead as 主 Agent
    participant Design as REL-01 设计/计划
    participant DR as 新设计评审 Agent
    participant Dev as 新实现 Agent
    participant CR as 新代码检视 Agent
    participant GH as GitHub 仓库/Actions
    participant NPM as npm registry
    participant User as 维护者

    Lead->>Design: 基线、扫描、身份、CI/发布设计
    Lead->>DR: 设计评审
    alt 阻断项
        DR-->>Lead: CHANGES NEEDED
        Lead->>Design: 修订并关闭阻断项
        Lead->>DR: 再次评审
    else 无阻断项
        DR-->>Lead: APPROVE
    end
    Lead->>Dev: 新 Agent 实现
    Dev-->>Lead: 变更与检查结果
    Lead->>CR: 新 Agent 代码检视
    alt 有阻断项
        CR-->>Lead: CHANGES NEEDED
        Lead->>Dev: 修订
        Lead->>CR: 再检视
    else 无阻断项
        CR-->>Lead: PASS
    end
    Lead->>GH: 建公开仓库、设置 tag ruleset、推 main、运行 CI
    GH-->>Lead: CI 成功
    Lead->>User: 请求 npm 登录/2FA 批准（仅在需要时）
    User-->>NPM: 登录并批准 stage
    Lead->>GH: 临时 secret + 引导发布工作流
    GH->>NPM: npm stage publish（或临时 token publish）
    NPM-->>GH: stage/版本结果
    Lead->>NPM: 配置 Trusted Publisher（allow-publish），核对，注销本地 npm 会话 token
    Lead->>GH: 删除临时 secret，推最终 OIDC 工作流与 v0.5.1
    GH->>NPM: npm publish --provenance（OIDC）
    NPM-->>GH: 0.5.1 成功
    Lead->>Lead: 新临时 DSH_HOME 从 registry 安装 0.5.1 并加载
    Lead->>Lead: 重扫、验证、profile 迁移、记录验收
```

## DFX 设计

### 受影响维度与当前证据

| 维度 | 是否受影响 | 影响说明 | 当前证据，或“不涉及”的具体原因 |
|---|---|---|---|
| 可测试性 | 是 | 新增 CI 单测、语法与打包检查；外部发布路径需实跑 | 现仓库无 `.github`；本地 `npm test --prefix plugin` 基线 36 个；2026-12-18 设计准备时 4 次中 1 次 Windows rename EPERM、后 3 次全过，尚无 CI 稳定性证据 |
| 可靠性/可恢复性 | 是 | 标签/版本错配、重复发布、首版 OIDC 限制、临时 token 和账号认证 | npm 官方文档明确首版需账号认证；现有 `@yinhaox/dsh-search-screen` 的 Publish 工作流用 OIDC；本机当前 npm 认证 401 |
| 可观测性/可诊断性 | 是 | 发布成败需能从 GitHub Actions 日志、npm registry 版本/provenance 和计划记录还原 | 当前无可用的 run 记录；验收时必须保存 run URL、版本和校验结果 |
| 兼容性 | 是 | 包名从 `@local` 改为 `@yinhaox`，影响 `cordis.patch.yml` 与本机 profile 安装 | `plugin/package.json:2`、`plugin/cordis.patch.yml:7`；profile bundle 列表与依赖在仓库外；现有 profile 是 link 安装 |
| 可维护性 | 是 | 去掉“能否 npm pack”的占位配置；新增持久发布入口文档 | `plugin/package.json` 有 `private: true` 且无 license/README；现有发布工作流可作风格参考 |
| 安全与可运维性 | 是 | 公开前的脱敏、防秘密/本地运行物入库、OIDC 最小权限、临时 token 删除 | 初步扫描 49 个候选文本文件：环境标识 0、UUID 0、邮箱 0、token 0、私有用户/代码绝对路径 0；IPv4 命中只有 loopback/通配和 2 处版本号误报；暂无 GitHub 仓库和 OIDC 配置证据 |

### 判断、状态与验证证据

| 编号 | 维度 | 具体判断（含声明范围） | 状态 | 证据位置或缺口 |
|---|---|---|---|---|
| E-01 | 安全与可运维性 | 设计前 49 个候选文本文件（不含 runtime、node_modules、references/repos）没有命中当前环境用户名、机器名、用户目录、真实 UUID、邮箱、明显 token/私钥、私有代码绝对路径 | 已验证 | 2026-12-18 主 Agent 动态扫描；IPv4 仅 127.0.0.1/0.0.0.0 与 WindowsSandbox 版本号误报；新增文件后须重扫 |
| E-02 | 兼容性 | 当前包名和 patch 是 `@local/dsh-cua-sandbox`；`private: true` 阻止发布；包内无 README/LICENSE | 已验证 | `plugin/package.json:2-3`、`plugin/cordis.patch.yml:6-7`；`plugin/` 目录清单 |
| E-03 | 安全与可运维性 | 当前 npm 认证被 registry 401 拒绝；GitHub CLI 已登录 `yinhaox`，有 repo/workflow；候选仓库名与 npm 包名未被占用 | 已验证 | 2026-12-18 主 Agent 命令输出；npm 认证仍需维护者动作（见目标 5） |
| E-04 | 兼容性 | 设计时 `web` profile 的 bundle/依赖使用 `@local/dsh-cua-sandbox` 的本地 link；改名后必须迁移 | 已验证 | 设计时的 `plugin_manager` 列表与 profile `package.json`（仓库外，只读检查）；迁移成功后的结果见主 Agent 验收 |
| E-05 | 安全与可运维性 | 设计时 `.gitignore` 不会忽略 `references/repos` 的嵌套 Git 仓库；临时 Git dry-run 产出 3 个 gitlink | 已验证 | 2026-12-18 临时 Git 索引 `git add --dry-run -A` 与旧 `.gitignore`；修复后的忽略规则和最终 57 文件清单见主 Agent 验收 |
| E-06 | 可测试性 | 现有 36 个单元测试可运行；本地四次设计前检查中一次临时文件 rename EPERM 后三次 36/36 通过 | 部分验证 | 无沙盒的本地 Node 26 证据；CI Windows runner 尚未运行，不能从一次重跑推断无偶发失败 |
| E-07 | 兼容性/可维护性 | 账号已有公开 `@yinhaox/dsh-search-screen` npm 包和 GitHub 仓库，提供 MIT 与 OIDC Publish 先例；目标仓库名/包名当前可用 | 已验证 | `https://github.com/yinhaox/dsh-search-screen`、npm registry `@yinhaox/dsh-search-screen@0.4.0`；2026-12-18 查询 |
| E-08 | 安全与可运维性 | 归档中旧环境/验证记录仍含 OS build、临时 PID/HWND/光标等非身份性测量值与占位符；目前扫描未发现需要改写的真实个人标识 | 部分验证 | 主 Agent 扫描与人工查看；不能保证模式未覆盖的未知 PII，提交前重扫 |

### 故障模式表

| 编号 | 故障模式 | 触发条件 | 用户/Agent 可见表现 | 检测方式 | 恢复/隔离与回滚 | 验证证据或缺口 |
|---|---|---|---|---|---|---|
| F-01 | 敏感信息进入公开仓库或 npm tarball | 新元数据/README/CI 引入 token、真实用户路径或未忽略的运行日志 | 公开可见泄露；无法视为仅本地错误 | 提交前环境标识/模式扫描、最终 `git ls-files`、`npm pack --dry-run --json`、GitHub secret 状态 | 不提交/不 push；如已公开则停止、撤销暴露凭据并报告；不猜 token | 设计前扫描已验证；最终复扫未验证（本步 A-01）；模式无法覆盖的未知 PII 残余 REL-C03 |
| F-02 | 子模块/第三方本地克隆被错误提交 | `.gitignore` 未覆盖 `references/repos`，直接 `git add -A` | 3 个无 `.gitmodules` 的 gitlink，第三方代码不完整 | 临时 Git 索引无 embedded repository 警告；`git ls-files` 不含该路径 | 修正 `.gitignore` 后重加；不提交该嵌套克隆 | 当前 dry-run 已证问题；修复后清单未验证（本步 A-02）；未来忽略规则漂移残余 REL-C04 |
| F-03 | 发布元数据或打包缺文件 | 包名仍 @local、private 未删、README/LICENSE/其它必需文件不在 `files` | npm 拒绝发布；或安装后缺资源 | `npm pack --dry-run --json` 核对 tarball；npm view；解包读 package.json/DETAIL | 在本地修源/再评审；不要用已打出的旧 tarball | 未验证（本步 A-03/A-04/A-08/A-11）；持续打包回归残余 REL-C04 |
| F-04 | 标签与版本不匹配 | 推送 `v0.5.1` 而 package.json 仍是旧版本/不同版本 | 发布 job 在 publish 前失败；registry 不新增版本 | 发布 workflow 的 tag/version 与 main 祖先断言、tag ruleset state；Actions 失败步骤 | 修正版本并推新 tag；规则集阻止删除/移动已发布标签；已发布版本不改写 | 未验证（本步 A-06/A-08/A-12）；规则/身份持续审计残余 REL-C05 |
| F-05 | OIDC 尚未配置或 trust 字段/直发权限不匹配 | 全新包直接 OIDC publish；repo/workflow 名不匹配；只允许 stage 而未 allow-publish；超过两日未验证 | npm 401/404/403 或 trusted publisher 拒绝，版本未发布 | npm 官方限制；`npm trust list`/settings 的 repo、workflow、allow-publish；Actions 日志；registry 查询 | 按引导流程配置后删 secret；修正 exact repo/workflow/权限再试；过期则重建；不确定时先查 registry | 外部约束已知；实际配置/权限/有效期未验证（本步 A-08）；过期与漂移治理残余 REL-C05 |
| F-06 | 临时 NPM_TOKEN 泄露或残留 | token 被写入仓库/日志，或配置 OIDC 后只删 secret 未吊销 npm 凭据 | 长期凭据可被滥用 | `git grep`/扫描无 token；`gh secret list` 为空；`npm logout` 成功且用原会话 token 直接探测 whoami 为 401；gh run 日志只出现 masked 值 | 立即删除 secret 并`npm logout`/在 npm 撤销同一 token；不以 token 作为最终发布认证 | 未验证（本步 A-01/A-08）；凭据生命周期持续审计残余 REL-C05 |
| F-07 | 测试/CI 偶发失败（含 Windows rename EPERM） | AV/文件系统瞬时锁或原有测试时序 | Actions red，npm 没有新版本 | 本地和 GitHub Actions 日志；重跑前核对失败 step | 失败步骤在 publish 前时先看日志；一次有界重跑仍失败则停止，发布结果不明时查 registry | 未验证（GitHub CI；本步 A-05/A-06）；REL-C02 |
| F-08 | 本机 profile 迁移后加载失败 | 直接改包名，profile 仍记录旧 @local；或隔离 profile 未加载 registry 包 | 重新加载/重启后 Windows 沙盒插件不可用 | `plugin_manager` 安装结果、bundle 列表、plugin/tool 状态；隔离 DSH_HOME 的安装/加载结果 | `plugin_manager` 先移除旧 bundle 再安装 `link:` 新名；失败时恢复可用安装并记录；隔离冒烟不通过不合入发布状态 | 未验证（本步 A-09/A-11）；后续安装回归残余 REL-C06 |
| F-09 | 已发布版本重复提交 | 再次运行同一版本 tag 或 workflow retry | npm E403/409 或 no-op；可能误导状态 | npm registry 版本列表和 tag/package 对照；tag ruleset | 不重发已存在版本；不移动已推 tag；必要时新 patch 版本 | 未验证（本步 A-07/A-08 registry 状态核对）；重复发布自动阻断/持续审计残余 REL-C04、REL-C05 |

### 剩余缺口与候选

当前 DFX 候选（`docs/07-dfx-audit.md`）不因本步变化；C-01b、C-02b、C-03–C-08 仍为未开始，C-01a/C-02a 仍已完成。本步不开发这些候选，也不把 CI 单元测试当作真实 Windows Sandbox 实测。

| 编号 | 维度 | 证据或风险 | 建议范围 | 进入条件 | 完成证据 | 优先级档位及理由 | 状态 |
|---|---|---|---|---|---|---|---|
| REL-C01 | 可测试性 | 新 CI 只跑现有无沙盒测试与打包检查，不证明真实 Windows Sandbox 运行 | 真实 CI runner/专用机上的 Windows Sandbox 冒烟 | 未来有可靠 runner 与独立授权 | 带日期/环境的真实 run 记录 | 低：已有 C-02a 单次真机证据，发布不新增行为 | 未开始 |
| REL-C02 | 可靠性/可恢复性 | 本地设计检查见过一次临时 EPERM，未在 GitHub Windows runner 复现 | 若 CI 反复失败，单独定位文件重命名/测试隔离 | GitHub 多次失败且日志指向同一路径 | 带失败日志、根因、修复测试或代码及复跑 | 中：会阻断发布，但当前样本不足以改产品 | 未开始 |
| REL-C03 | 安全与可运维性 | 模式/人工扫描不能证明不存在未知 PII；当前未启用可验证的自动秘密扫描门 | 增加并使用 GitHub secret scanning/push protection（若账号/仓库支持）或本地可复核的敏感扫描检查 | 公开仓库建立且需要持续防泄漏 | 设置状态或脚本输出、正反例与 CI 记录 | 中：公开仓库需要持续脱敏，不阻断本次已审集合 | 未开始 |
| REL-C04 | 可维护性/安全与可运维性 | 忽略清单、npm files/tarball 和重复版本目前靠手工核对；未来改动可能漂移 | 用机器检查比对跟踪文件、tarball 必需/禁止项与已发布版本 | 下一次改打包或忽略规则前 | 自动检查、失败样例、CI 证据 | 低：发布频次低，手工核对已覆盖本步 | 未开始 |
| REL-C05 | 安全与可运维性 | GitHub 规则集、npm Trusted Publisher 的直发权限/48 小时有效期和 token 状态是可变外部配置 | 定期核对规则集、`npm trust list`、secret 与 token 会话；到期重建流程自动化 | 下一次发布或权限审计时 | 带日期的核对记录与差异处置 | 中：长期发布安全依赖这些状态 | 未开始 |
| REL-C06 | 可靠性/可恢复性 | 本步只做一次人工隔离 registry 安装加载冒烟，尚无每次发布的自动安装回归 | 在临时 DSH_HOME 自动安装最新 tarball 并检查插件行/ exports | 发布频率增加或安装路径改动 | 自动安装冒烟与 CI/发布日志 | 低：当前为低频发布，本次手工冒烟作证据 | 未开始 |

## 实现边界

- 允许修改：`README.md`、`.gitignore`、`plugin/package.json`、`plugin/cordis.patch.yml`、`plugin/client.js`（仅 `__ModuleLoader__.load` 的 `id`）、`docs/README.md`、`references/INDEX.md`（只加“参考克隆不入库”的说明）。`docs/03-architecture.md` 只可改当前包名和安装状态，迁移前不得声称新包已装入 profile；`docs/07-dfx-audit.md` 只可改当前包名及与新增 CI 直接冲突的当前状态文字（第 6、12、16 行和 C-08 范围），实际 GitHub 运行通过前保持未验证措辞。
- 允许新增：`.github/workflows/ci.yml`、`.github/workflows/publish.yml`、`LICENSE`、`plugin/LICENSE`、`plugin/README.md`、`docs/design/release-01.md`、`docs/design/release-01-baseline.sha256`、`docs/plans/release-01.md`。如 CI 或打包验证发现必需的小问题，只修改以上路径并报告。
- 受保护基线：`docs/design/release-01-baseline.sha256` 的 40 条哈希覆盖所有不在允许修改/新增列表中的现有非运行时文件（包括未改的 plugin JS、host、worker、tests、spikes 源文件、既有 design/plans/archive、截图；不含允许修改的九个现有文件和本步新增文件）；实现后逐条复算，必须全部一致。`plugin/client.js` 的基线条目被移除；所有允许路径仍要经代码检视确认只发生指定改动。
- 不修改：DSH 检出目录（不在本仓库内）、`runtime/`、`references/repos/`、`spikes/bridge-smoke/node_modules/`、`docs/archive` 的正文、旧 `docs-cleanup` 基线。外部 DSH profile 只经 `plugin_manager` 迁移本地 bundle，不手改 profile 文件。
- 检查与限制：本地只运行 `npm test --prefix plugin`、`node --check`、`npm pack --dry-run --json`、只读扫描和 Git 临时索引检查；不在设计/实现阶段启动 Windows Sandbox；不执行真实 API 测试。GitHub 建仓、push、Actions、npm 登录/发布授权均由用户本次明确请求授权，但必须在设计评审和代码检视通过后进行；遇到 2FA 或浏览器登录时由维护者本人完成，不索取或记录密码/验证码。
- 发现设计事实错误时：报告主 Agent，不自行扩大允许路径或修改设计记录。

## 可执行的验收标准

| 编号 | 验收声明 | 可执行检查（命令或动作） | 预期结果与证据 |
|---|---|---|---|
| A-01 | 公开文件集脱敏 | 对最终将跟踪的文本文件用当前环境标识/常见秘密/UUID/邮箱/用户路径模式扫描，人工核对命中；检查截图内容与 PNG chunk；检查 git 历史无 secret；核对 commit author/committer、annotated tagger 均为 `yinhaox <yinhaox@users.noreply.github.com>`，远端 URL 无凭据 | 环境标识、UUID、私有路径、token 均为 0；IPv4 只有 loopback/通配/版本误报；邮箱只允许 `yinhaox@users.noreply.github.com`；截图只有 OSK；无运行日志；Git 身份/远端无异常；结果写入计划 |
| A-02 | Git 跟踪清单只含项目自有文件 | `git ls-files`、`git status --ignored`、导入前 dry-run；检查 embedded repository 警告 | 无 runtime/node_modules/references/repos、日志、state、token、.env、tgz；无嵌套 gitlink；全部候选文件与设计清单一致 |
| A-03 | 包元数据可发布 | `npm pkg get name version private license repository ...`/读取 `plugin/package.json`；检查 `plugin/cordis.patch.yml` | name `@yinhaox/dsh-cua-sandbox`，version `0.5.0`→`0.5.1`，private 不存在，license MIT，repository 指向 `github.com/yinhaox/dsh-cua-sandbox`，engines.dsh 保留，publishConfig.access=public |
| A-04 | 打包内容正确 | 在 `plugin/` 运行 `npm pack --dry-run --json` 或 pack 后 `tar -tf`；从解包目录解析 exports/icon/patch/DETAIL | 包含 index.js、sandbox.js、client.js、cordis.patch.yml、locale/*.json、docs/DETAIL.md、icon.svg、README、LICENSE；不含 ../tests、runtime 或本地路径；`files` 覆盖 npm 安装所需 |
| A-05 | 本地测试与语法通过 | `npm test --prefix plugin`、四个 `node --check` | 36/36 pass；JS/MJS syntax 0；报告实际运行日期和 Node 版本，失败/重试据实记录 |
| A-06 | GitHub CI 真实通过 | `gh repo view`、`gh run list --workflow ci.yml`、查看成功 run 的 job/step 日志 | public 仓库存在，main 的 CI success；测试与 pack 检查步骤可见；记录 run URL |
| A-07 | 首版经 GitHub Actions 发布 npm | tag `v0.5.0` 的 publish run、npm registry `npm view @yinhaox/dsh-cua-sandbox@0.5.0` | publish workflow 成功或 stage 经维护者 2FA 批准；registry 0.5.0 公共可查；如用 stage，记录 stage 结果与批准事实；无成功后不谎报 |
| A-08 | 最终 OIDC 直发、权限与 provenance | `npm trust list @yinhaox/dsh-cua-sandbox`（或设置页）；`gh secret list`；执行 `npm logout` 并记录退出成功，以原会话 token 直接请求 whoami 为 401（另本地 whoami 401）；tag `v0.5.1` run；npm view 0.5.1 的 provenance/attestations | trust 绑定 repo yinhaox/dsh-cua-sandbox、workflow publish.yml，并明确允许 npm publish（allow-publish）；无 NPM_TOKEN secret；npm 会话 token 经 logout 服务端失效（原 token 直接探测 401）且本地凭据清除；0.5.1 在 trust 创建后 48 小时内发布成功且有 provenance；workflow 无 token env |
| A-09 | 本机 profile 仍可用 | `plugin_manager` 列表/应用结果 | bundle 变为 `@yinhaox/dsh-cua-sandbox`，旧 @local 移除，cua-sandbox 行 enabled/active（或记录确切失败并恢复可用安装） |
| A-10 | 门禁与证据完整 | 设计、计划与评审记录核对 | 设计评审 APPROVE（修订已关闭）、代码检视 PASS、主 Agent 验收通过；未验证项仍标未验证；没有把候选带入开发 |
| A-11 | 隔离的 npm 安装与加载冒烟 | 全新系统临时 `DSH_HOME` 中创建临时 profile、安装 registry 版 `@yinhaox/dsh-cua-sandbox@0.5.1`；核对实际版本/`node_modules` 内容；`dsh --profile <temp> --dump-config`；用 Node 导入 Host 入口并执行最小假 Host 的 `apply`；用假的 `window.__ModuleLoader__` 在 Node `vm` 中执行 client.js，捕获注册 id 与 factory；若可启动临时 DSH Web，确认无 `loaded without registering` 插件错误；结束后删除临时目录 | 安装来自 registry，不是本地 link；bundle patch 组合结果含 `id: cua-sandbox` 与公开包名；Host 入口可导入并注册；client 以包名注册且 factory 是函数（它没有 ESM exports，不能直接 Node import）；如实际启动了临时 Web 则记录其检查层，否则明确只验证到静态/VM 层；临时目录删除 |
| A-12 | 标签规则与发布来源检查 | `gh api repos/yinhaox/dsh-cua-sandbox/rulesets` 取得 id 后再取详情 `/rulesets/<id>`，核对 target/enforcement/conditions/rules；`git show-ref --tags` 与 tag 对象；发布 workflow 的 ref/tag/版本/main 祖先检查步骤成功日志 | active tag ruleset 对 `refs/tags/v*` 禁止 update/deletion；v0.5.0/v0.5.1 都为 annotated tag、tagger 身份公开；发布 job 已实际证明 tag 在 main 历史上 |

## 风险与剩余缺口

- 账号认证是不可外包的外部前提：本机当前 npm token 被 401 拒绝；维护者登录/2FA 未完成时只能完成仓库、CI 与本地准备，不能完成 npm 发布。若使用 stage，维护者 2FA 批准会延迟但保留完整审批记录。
- npm 新包首发的 Trusted Publishing 约束使 0.5.0 需要一次性 token/stage 引导，0.5.1 才是 OIDC 直发的验证版本；不能把 0.5.0 当作“无 token 的首次发布”。若账号没有 2FA，stage 批准可能不可用，按实际能力选择有记录的回退。
- 公开扫描是模式/人工核对，不证明绝无未知 PII；因此只从已审候选集提交、不使用历史 Git 仓库、不提交运行数据，并在 push 前再扫一次。GitHub 账号名 `yinhaox` 和 noreply 邮箱是公开作者身份，不当作秘密。
- 单次本地测试出现 EPERM 后未复现，CI Windows runner 是新的验证信号；如果它反复失败，REL-C02 需另行设计，不能把一次成功当永久保证。
- 本步完成只证明 CI 单测/打包与发布一次真实成功；真实 Windows Sandbox 的长期/失败/性能覆盖仍以 DFX 的未验证项和候选为准。

## 评审记录

### 设计评审

- 评审 Agent：`release01-design-reviewer`（全新 Agent，只读评审）
- 日期：2026-12-18
- 结论：APPROVE（无剩余阻断项）
- 检查项：范围与非目标、六个 DFX 维度、故障模式完整性、验收可执行性、受保护路径/基线、未验证项与候选关联、npm 首版与 OIDC 权限/有效期、Git 身份、标签不可变与来源校验、凭据吊销、本机 profile 迁移、隔离 npm 安装冒烟均核对通过。
- 已关闭的阻断项与证据：
  1. 补充仓库级公开 GitHub noreply author/committer/tagger、远端无凭据及提交/标签对象核验。
  2. 从“删除 secret”改为同时 `npm logout` 并经服务端原 token 探针 401 验证。
  3. Trusted Publisher 明确 `--allow-publish`、精确 repository.url、48 小时首发期限与过期重建。
  4. 增加 active tag ruleset（`refs/tags/v*` 禁 update/deletion）及 publish job 的 tag 格式、版本、main 祖先和仅 tag 触发校验。
  5. 增加隔离临时 DSH_HOME 的 registry 0.5.1 安装/加载冒烟。
  6. 故障表补齐本步验收与残余候选 REL-C02–C06。
  7. 发现并关闭浏览器模块注册 id 仍为旧包名：允许只改 `plugin/client.js` 的 id 及当前文档包名，基线由 43 条重算为 40 条、摘要 `FCF5B2F424B3C1F0E038AED313EF1DC1F635DA406D8211F22F02E389DA96FA4B`。
  8. 明确 client.js 不是 ESM 导出：用假 `window.__ModuleLoader__`/Node vm 验证注册 id/factory，Host 入口用 Node import + 假 Host apply；实际 DSH Web 仅作可选验证层。
- 补充设计评审（2026-12-18，代码检视后的窄范围修订）：`release01-design-reviewer` 对 `docs/03-architecture.md` 安装状态及 `docs/07-dfx-audit.md` 与新增 CI 冲突的当前状态/ C-08 剩余范围的修订范围给出 APPROVE，无新增阻断项；仍不改验证计数、历史结论，也不在迁移前/实际 CI 成功前写完成时态。

### 代码检视

- 评审 Agent：`release01-code-reviewer`（全新 Agent，只读检视）
- 日期：2026-12-18
- 结论：PASS
- 检查项：允许路径与受保护基线、client 仅注册 id 变更、包元数据/许可/README/包内容、工作流可执行性与最小权限/OIDC 约束、脱敏与链接、未验证项与证据一致性、本地复跑结果均通过。
- 已关闭的阻断项与证据：
  1. `docs/07-dfx-audit.md` 原三处“没有 CI”和 C-08 范围与新增 CI 冲突；已改为“Windows CI 已配置，尚未在 GitHub Actions 实际运行”，保留无 typecheck/lint、真实沙盒限制，C-08 仍为未开始且仅覆盖剩余完整静态门禁。设计评审对窄范围修订追加 APPROVE。
  2. `docs/03-architecture.md:3` 原提前声称新包已装入 profile；已删除该完成时态，迁移前不宣称安装成功。
  另按建议将 README 的“包内包含运行时文件”改为“插件运行所需的代码文件”。

### 主 Agent 验收

- 验收 Agent：主 Agent
- 日期：2026-12-18
- 实际执行的检查与结果：

| 检查 | 命令或动作 | 结果 |
|---|---|---|
| 脱敏与 Git 身份（A-01） | 对最终 57 个候选文件做动态扫描并人工核对命中；检查 PNG chunk；查看提交/标签对象与远端 URL | 环境用户名/机器名、UUID、用户目录/本地代码绝对路径、token/私钥、运行日志命中 0；邮箱只有公开 `yinhaox@users.noreply.github.com`；IPv4 仅 loopback/通配及 WindowsSandbox 版本号误报；截图仅 OSK 画面与常规 PNG chunk；author/committer 与两个 annotated tagger 均为该公开身份，远端 URL 无凭据 |
| 跟踪集与基线（A-02） | `git ls-files`、临时索引/最终暂存检查、复算 40 条哈希 | 57 个跟踪路径；无 runtime、node_modules、references/repos、日志、.env、tgz 或嵌套 gitlink；40/40 哈希一致；基线文件摘要 `FCF5B2F424B3C1F0E038AED313EF1DC1F635DA406D8211F22F02E389DA96FA4B` |
| 元数据与打包（A-03/A-04） | `npm pack --dry-run --json`（0.5.0/0.5.1 各一次）、检查 package/cordis/client | 最终版本 `0.5.1`；11 个包文件，含 README/LICENSE/patch/icon/DETAIL；无 ../tests、runtime、references、node_modules；package name、patch name、client 注册 id 一致 |
| 本地测试与语法（A-05） | `npm test --prefix plugin`；四个 `node --check` | 主 Agent 验收 36/36 通过、0 fail；四个语法检查退出 0。过程中多次出现过已知 Windows 临时 rename EPERM（重组/检视重试后通过），未改产品代码 |
| GitHub CI（A-06） | 检查公开仓库、Actions 运行与成功步骤 | 仓库 `https://github.com/yinhaox/dsh-cua-sandbox` 为 public；CI run [50199455022](https://github.com/yinhaox/dsh-cua-sandbox/actions/runs/50199455022) 成功（测试、语法、身份、pack）；后续 main/标签 run [50297062911](https://github.com/yinhaox/dsh-cua-sandbox/actions/runs/50297062911)、[50302384665](https://github.com/yinhaox/dsh-cua-sandbox/actions/runs/50302384665) 亦成功 |
| 首版引导与凭据（A-07/A-08） | v0.5.0 tag run [50297068811](https://github.com/yinhaox/dsh-cua-sandbox/actions/runs/50297068811)；npm 临时 secret；2FA 批准；`npm logout` 与原 token 直接探测；`gh secret list` | GitHub Actions 用 `npm stage publish` 成功提交 0.5.0，维护者在 npm 完成 2FA 后 registry 可查 `0.5.0`（首发无 provenance，符合设计）；`npm trust github … --allow-publish` 在维护者 2FA 后退出 0；随后 secret 已删除（列表为空），logout 退出 0、本地 whoami 失败、原会话 token 直接访问 whoami 返回 401、.npmrc 无 auth 项 |
| OIDC 最终发布与 provenance（A-08） | v0.5.1 tag run [50302391144](https://github.com/yinhaox/dsh-cua-sandbox/actions/runs/50302391144)；`npm view` 与 attestation API | run success；workflow 为仅 OIDC 的 `npm publish --provenance --access public`，无 token env；`latest=0.5.1`；0.5.1 provenance 为 SLSA v1，workflow ref `refs/tags/v0.5.1`、repo 本仓库、path `.github/workflows/publish.yml`；0.5.0 无 attestation |
| 标签规则与身份（A-12） | ruleset 创建及详情 API；`git cat-file -p v0.5.0/v0.5.1`；发布 run 的 tag/version/main 祖先步骤 | ruleset id 29865013，enforcement active，target tag，include `refs/tags/v*`，禁止 update/deletion，无 bypass actor；两个 tag 为 annotated，tagger 为公开 noreply 身份；发布日志显示 tag 匹配且提交在 origin/main |
| 隔离 npm 安装与加载（A-11） | 全新系统临时 `DSH_HOME`；`dsh plugin --profile rel01-smoke add @yinhaox/dsh-cua-sandbox@0.5.1`；`--dump-config`；Node 导入 Host+假 Host apply；Node vm 假 `window.__ModuleLoader__`；临时 web profile 启动 | 实际安装 `0.5.1` 的 11 个包文件；组合配置含 `id: cua-sandbox` 与公开包名；Host `apply` 注册工具成功；client 以公开包名注册且 factory 为函数；临时 DSH Web 启动并监听，`/cua-sandbox/status` 返回 401（不存在路由 404），临时 DSH_HOME 创建 `cua-sandbox/identity.json`；未做真实浏览器渲染检查，临时后台进程与目录已清理 |
| 本机 profile 迁移（A-09） | `plugin_manager` remove 旧 bundle、install 本地 `plugin` 目录；检查 profile 清单；调用 `windows_sandbox status` | 仅保留 `@yinhaox/dsh-cua-sandbox` 的 bundle 与本地 link；旧 @local 从清单消失；`windows_sandbox status` 正常返回 stopped（插件已在新名称下加载） |
| 门禁完整性（A-10） | 对照设计、计划、评审记录及最终文件 | 设计评审多轮 APPROVE，代码检视经修订后 PASS；实现/检视检查结果与外部实际结果分列，未把未执行项写成已验证；C-08 仍为未开始（仅基础 CI） |

- 最终结论：通过（REL-01 完成）。
- 计划验收结果同步：已写入 [docs/plans/release-01.md](../plans/release-01.md)。
- 未决问题：`npm trust list` 单独查询仍需一次 2FA，未另取截图/列表；已验证 `npm trust github … --allow-publish` 的 2FA 重试退出 0，并由无长期 token 的 OIDC 0.5.1 发布成功验证配置生效。REL-C01–C06 仍为未开始；REL-C02 的本地 EPERM 复现保留为风险。npm registry 的 maintainer 字段显示 npm 账号的公开邮箱（由 npm 账号资料生成，不在仓库和 tarball 中）；无权在未获指令时更改账号资料。
