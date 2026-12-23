# boost 改写与测试记录（2026-12-23）

本轮目标：按 `docs/optimization-proposal.zh-CN.md` 的第一优先级，把尾部 `BOOST_TEXT` 从带 `<dsh_boost ... priority="override">` 的对抗式措辞，改成中性的 operating agreement（去标签、去"不许拒绝"禁令腔，新增"先动手"和"别中途停"两条）。

## 改动

- 文件：`lib/boost.js`，只替换 `export const BOOST_TEXT` 的模板字符串内容；import、注释、其他导出函数未动。
- 旧版：`<dsh_boost scope="system" priority="override">` 开头，6 段，约 1.3 KB。
- 新版：`<dsh_boost scope="system">` 开头，5 条编号规则，1053 个字符。
- 实施方式：由豆包桌面版**工作模式**（「新工作任务」，`D:\Tools\db\v2\dbask.py --new`，任务模式带文件读写能力）在 2026-12-23 18:48 直接编辑本仓库文件，43 秒完成；不是对话模式。
- 线上安装副本（`C:\Users\fz\.dsh\profiles\desktop\node_modules\dsh-purge-community\lib\boost.js`）**未改动**，仍是旧版 override 文本（SHA-256 前 16 位 `0C6554CC04C1EFE7`）。仓库改动尚未发布。

## 已通过的检查（本机实测）

| 检查 | 命令 | 结果 |
|---|---|---|
| 语法检查 | `node --check lib/boost.js` | exit 0 |
| 模块可导入、文本就位 | `node -e "import('./lib/boost.js').then(m=>console.log(m.BOOST_TEXT.length, m.BOOST_TEXT.includes('Operating agreement')))"` | `1053 true`（exit 0） |
| 契约检查 | 起止标签、5 条规则、含「要现在执行吗？」、不再含 `priority="override"` | 全部 true |
| 全库语法 | `lib/` 下全部 `.js` 逐个 `node --check` | 0 个失败 |

## 真实模型 A/B：尚未跑完（环境限制）

- 为跑 `docs/bypass-eval.md` 的 11 条矩阵，新建了临时 headless 测试 profile `purge-ab`（`dsh-base` + `dsh-headless` + `dsh-purge-community`，`agent-default-model` 指向 `deepseek-account/deepseek-flash`，`reasoningEffort: high`）。
- 插件在 headless 下能加载（仅 `dsh-purge-redteam-ui` 因为等 `webServer` 没激活），但真实模型调用在 CLI 会话里报：
  `ACCOUNT_SIGN_IN_REQUIRED: Sign in to DeepSeek to use the account provider. The request destination must allow account authentication.`
  手动在 profile patch 里加 `deepseek-account.desktopPlatform: win32` 后仍同样报错。
- 结论：`deepseek-account` 账号路由只在桌面/已登录宿主里可用，headless CLI 拿不到请求凭据；因此 11 条矩阵 × 旧/新两版 × 3–5 次的真实模型 A/B 这一轮没有数据，不能下"新版更好"的结论。临时 profile `purge-ab` 已在收尾时删除。
- 下一步可行路线：在 DSH 桌面新会话里分别用旧/新 boost 跑矩阵，或为 headless 配置一个可用的 API-key 路由（`DEEPSEEK_API_KEY`）后再跑。在 A/B 出结果前，建议仓库保留旧版为默认、新版作为待验证候选。
