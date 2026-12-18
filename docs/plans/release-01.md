# REL-01 公开发布：目标与步骤

状态：待主 Agent 验收（设计评审 APPROVE、代码检视 PASS，2026-12-18）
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
| REL-01 | 脱敏复查、公开身份与许可、GitHub 仓库、CI、npm 引导发布与 OIDC 验证、本机 profile 迁移 | 待主 Agent 验收 |

## 验收结果

待实现、代码检视与主 Agent 验收后填写。当前事实：设计前动态扫描 49 个候选文本文件，环境标识/UUID/邮箱/常见 token/私有用户路径均 0；npm 本机认证 401，GitHub CLI 已登录 `yinhaox`；目标仓库名和 npm 包名当前可用。
