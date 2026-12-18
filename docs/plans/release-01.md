# REL-01 公开发布：目标与步骤

状态：已完成（2026-12-18，主 Agent 验收通过）
日期：2026-12-18

## 目标

在公开推送前再次检查并固定脱敏边界，整理可发布的 `@yinhaox/dsh-cua-sandbox` 包，创建公开 GitHub 仓库和 CI，在 GitHub Actions 通过 npm 发布，最终切换到仅 OIDC 的 Trusted Publishing。

## 范围

- 扫描公开候选文件，排除运行数据、第三方本地克隆和本地凭据；保留现有验证证据的日期与结论。
- 更新 npm 包名、许可、repository、README、打包清单、`cordis.patch.yml`、客户端模块注册 id 和当前文档的包名；不改插件行为、测试或脚本。
- 新增 CI 与发布工作流；先用账号认证完成首次发布，再把最终发布路径切换为 GitHub OIDC 并验证。
- 发布后把本机 `web` profile 的旧 `@local` 链接迁移到新包名，保证本机仍可加载。
- 设计、评审、实现、检视和验收记录留在本计划及 [REL-01 设计](../design/release-01.md)。

## 门禁

沿用 `docs/design/template.md` 和 DFX 计划：**主 Agent 设计 + UML → 新 Agent 设计评审 → 新 Agent 实现 → 新 Agent 代码检视 → 主 Agent 验证与外部发布**。

受保护文件基线：[`docs/design/release-01-baseline.sha256`](../design/release-01-baseline.sha256)，共 40 条；基线文件 SHA-256 为 `FCF5B2F424B3C1F0E038AED313EF1DC1F635DA406D8211F22F02E389DA96FA4B`。它只豁免本设计列出的包名/文档文字、README、参考索引、文档导航、工作流、许可和新记录路径。

## 步骤

| 步骤 | 目标 | 状态 |
|---|---|---|
| REL-01 | 脱敏复查、公开身份与许可、GitHub 仓库、CI、npm 引导发布与 OIDC 验证、本机 profile 迁移 | 已完成（主 Agent 验收通过） |

## 验收结果

## 脱敏复查摘要

- 设计前：用临时 Node 扫描脚本对 49 个候选文本文件按当前环境用户名/机器名/域名/用户目录、代码绝对路径、UUID、邮箱、常见 token/私钥前缀、shell 历史等模式核对；环境标识 0、UUID 0、邮箱 0、token 0、私有路径 0；IPv4 仅 loopback/通配和 2 处 WindowsSandbox 版本号误报。截图读图确认为屏幕键盘，PNG chunk 仅有 IHDR/sRGB/gAMA/pHYs/IDAT/IEND。
- 最终：对 `git ls-files` 的 57 个候选文件（56 文本 + 1 PNG）重扫；环境标识/UUID/私有用户目录/本地代码绝对路径/token/私钥/日志命中 0；邮箱只出现公开 `yinhaox@users.noreply.github.com`；IPv4 仍仅上述 loopback、通配与版本号误报；无运行日志、`.env`、`.tgz`、node_modules、runtime、references/repos 或 gitlink。
- Git 元数据：仓库级 `user.name=yinhaox`、`user.email=yinhaox@users.noreply.github.com`、`core.autocrlf=false`；初始与发布 commit 的 author/committer 和 annotated tagger 已核对为公开身份；远端 `https://github.com/yinhaox/dsh-cua-sandbox.git` 无凭据。

## 验收结果

- 新 Agent 设计评审 `release01-design-reviewer` 多轮后 APPROVE；代码检视 `release01-code-reviewer` 对临时 bootstrap diff 与最终修复后均 PASS；窄范围文档修订获设计评审追加 APPROVE。
- 新 Agent 实现 `release01-developer`：发布元数据/许可/README/工作流、client 注册 id 与当前文档修缮；原 40 条基线全部匹配。
- 主 Agent 本地：`npm test --prefix plugin` 36/36；四个 `node --check` 通过；`npm pack --dry-run --json` 在 0.5.0 和 0.5.1 均为预期 11 个文件（含 README/LICENSE，不含 tests/runtime）；最终本地链接检查通过。本地曾多次在 Windows 临时 rename 上遇到 REL-C02 的 EPERM，重试通过，未改产品代码。
- 公开仓库：`https://github.com/yinhaox/dsh-cua-sandbox`，visibility public，默认分支 main。CI run 50199455022（首次）、50297062911、50302384665 均 success；v0.5.0 和 v0.5.1 发布 run 的 tag/版本/main 祖先校验均成功。
- 标签规则：ruleset id 29865013，name `Protect release tags`，target tag，enforcement active，include `refs/tags/v*`，规则 update/deletion，bypass_actors 空、`current_user_can_bypass=never`。`v0.5.0` 指向 commit 77a0a2c，`v0.5.1` 指向 1387fa0；均为 annotated tag，tagger 为公开 noreply 身份。
- npm 首发：GitHub Actions run 50297068811（v0.5.0）以临时 `NPM_TOKEN` + `npm stage publish` 成功，维护者完成 2FA 批准后 `@yinhaox/dsh-cua-sandbox@0.5.0` 上架；0.5.0 无 provenance，符合设计。随后 `npm trust github @yinhaox/dsh-cua-sandbox --repo yinhaox/dsh-cua-sandbox --file publish.yml --allow-publish` 经维护者 2FA 重试退出 0。
- 凭据清理：`gh secret delete NPM_TOKEN` 后 `gh secret list` 为空；`npm logout` 退出 0，本地 `npm whoami` 失败，使用此前会话 token 直接 GET registry `/-/whoami` 返回 401，.npmrc 无 `_authToken`。最终 workflow 无 `NPM_TOKEN`/`NODE_AUTH_TOKEN`/`npm stage`。
- 最终发布：GitHub Actions run 50302391144（v0.5.1）以仅 OIDC 的 `npm publish --provenance --access public` 成功；registry `latest=0.5.1`。0.5.1 的 attestation 同时有 npm publish attestation 与 SLSA provenance v1；解析 DSSE payload 得 workflow.ref=`refs/tags/v0.5.1`、repository=`https://github.com/yinhaox/dsh-cua-sandbox`、path=`.github/workflows/publish.yml`。
- 隔离 npm 安装：全新临时 `DSH_HOME` 中用 DSH CLI 初始化 `rel01-smoke` 与全新 `web` profile，并从 registry 安装 `@yinhaox/dsh-cua-sandbox@0.5.1`。实际 node_modules 的 package.json 是 0.5.1、11 个文件；`dsh --profile rel01-smoke --dump-config` 含 `id: cua-sandbox` 和公开包名；Node 导入 Host 入口并以假 Host `apply` 成功注册工具；假 `window.__ModuleLoader__` 的 vm 捕获注册 id 为公开包名、factory 为函数。`web` 临时 profile 实际启动后端并监听；`/`、`/cua-sandbox/status` 返回 401，不存在控制路径 404，临时 DSH_HOME 产生 `cua-sandbox/identity.json`；未做真实浏览器渲染检查。临时后端已停止且端口关闭。
- 本机 profile：通过 `plugin_manager` 先移除旧 bundle，再安装本地目录（保存为 link）得到 `@yinhaox/dsh-cua-sandbox@0.5.1`，新 bundle apply；profile package.json 仅含新包名，node_modules 是指向源码 plugin 的 junction；调用 `windows_sandbox status` 正常返回 stopped，确认工具在新名称下已加载。
- 最终结论：REL-01 完成。已存在但未解决的 DFX 候选保持不变（C-01b/C-02b/C-03–C-08 未开始；C-08 仅由本步建立基础 CI，typecheck/lint/完整静态门禁仍未开始）。本步观察/登记的发布类剩余候选 REL-C01–C06 仍为未开始。
