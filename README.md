<img alt="screenshot" src="https://github.com/user-attachments/assets/f7823159-87af-4630-8f27-bd0a0affc8f2" />

# SaltNet

<img src="https://deploy-badge.vercel.app/?url=http%3A%2F%2Fsalt.realtvop.top&logo=vercel&name=vercel" alt="Website Deploy"></img>
[![Better Stack Badge](https://uptime.betterstack.com/status-badges/v1/monitor/20f6g.svg)](https://status.realtvop.top/)
![mdui2](https://img.shields.io/badge/MDUI-2-blue)
[![wakatime](https://wakatime.com/badge/github/realtvop/SaltNet.svg)](https://wakatime.com/badge/github/realtvop/SaltNet)

[salt.realtvop.top](https://salt.realtvop.top)

开发中的 **舞萌DX** 查分网站

用户群: [QQ: 638052667](https://qm.qq.com/q/mwhqbv7FpQ)

International & Japanese ver. may be supported later.

## ✨ 功能特色

- **PWA** 支持 (iPhone都可以直接装)
- 全曲目列表
- 查询朋友分数
- 获取成绩并更新到水鱼
- 通过自托管 SaltNet Sync 服务同步本浏览器的全部用户数据与完整成绩历史

## 曲目高级搜索

搜索默认限定在当前分类和难度内。要跨难度查找，在「难度 → ALL」的难度下拉框中选「全部」。直接输入曲名、别名、拼音或 ID 仍使用普通搜索。

- `level:14+ -is:fc` 找还没 FC 的 14+，包括未玩谱面。只看打过的可加 `is:played`。
- `ds:14..14.5 acc:>=99 acc:<100` 找定数在 14.0 到 14.5 之间、距离 SSS 不足或等于 1% 的谱面。
- `artist:"A B" diff:mas OR 潘多拉 diff:remas` 合并两组结果。大写 `OR` 分组，组内条件同时满足，字段前加 `-` 排除。含空格的值用双引号。
- `plate:舞極 is:missing` 只看该牌子未完成的课题。每组最多指定一个牌子。
- `is:b50 acc:<100.5` 找 B50 里还没鸟加的谱面。`target:100 gain:>=5 sort:gain` 按打到 100% 时的 B50 总分增量降序排列，默认目标为 100.5%。排序和目标作用于整个查询。

曲目信息支持 `title`、`alias`、`artist`、`designer`、`genre`、`version`、`type`（SD/DX）、`diff`、`fav`（本地收藏夹名）和 `plate`。
数字字段 `id`、`level`、`ds`、`bpm`、`acc`、`rating`、`plays`、`dxscore`、`gain` 支持比较、闭区间和 `sort:` 降序。未知数值不按零计算。
`is:` 支持 new、old、played、unplayed、b35、b15、b50、missing，以及评级、连击和同步的最低要求（如 sss、fc、fdx+）。成绩筛选需要玩家成绩明细。

## 自托管同步服务

[SaltNet Sync 部署指南](sync-worker/README.md) 提供 Cloudflare Workers + D1 一键部署和本地部署命令。在「设置 → 云端同步」创建或绑定账户。首次绑定会覆盖一侧数据，请先导出备份。

## 🥖 图标来源

SaltNet 的图标由 青葉もち / 青叶团子 ([X](https://x.com/AlicitruSalt) [Pixiv](https://www.pixiv.net/users/123349)) 绘制并授权使用，特此致以诚挚谢意。

## 🛠️ 技术栈

### 前端框架

- [Vue 3](https://vuejs.org/): 现代化的前端框架
- [Vue Router](https://router.vuejs.org/): 路由管理
- [Pinia](https://pinia.vuejs.org/): 状态管理
- [TypeScript](https://www.typescriptlang.org/): 提供全程类型安全的开发体验

### 样式和 UI

- [MDUI 2](https://mdui.org/): Material Design 风格的 UI 框架

### 开发工具

- [Vite](https://vitejs.dev/): 快速构建工具和开发服务器，支持PWA
- [Prettier](https://prettier.io/): 代码格式化
- [PNPM](https://pnpm.io/): 包管理器

### 落雪 OAuth

配置 `VITE_LXNS_OAUTH_CLIENT_ID`，并在落雪开发者面板为该应用勾选“无回调地址”
（即登记 `urn:ietf:wg:oauth:2.0:oob`）。授权页在新标签页打开，用户把落雪显示的授权码粘贴回 SaltNet 完成绑定。
本地 `.env.local` 会覆盖生产模式的本地构建配置；发布前请确认没有把本地的 client ID 打包进去。

授权进度保留 15 分钟，过期后需要重新授权。期间关闭了对话框或应用，可在用户绑定对话框的落雪页面
选择“继续落雪授权”，粘贴授权码。

### maishift

国际服用户可以从 [maishift](https://maimai.shiftpsh.com/) 的公开个人主页更新成绩，由网页直接请求，不经过后端。
在 maishift 的 Settings › Developer 注册应用并申请 API key，构建时设置 `VITE_MAISHIFT_API_KEY`；没有设置时不显示入口。
key 会随网页公开，只用来识别应用和计算请求额度；不要提交到仓库，额度被盗用时在 maishift 撤销后换新的。

## 🤝 贡献

欢迎贡献！请随时提交 [Issue](https://github.com/realtvop/SaltNet/issues) 和 [Pull Request](https://github.com/realtvop/SaltNet/pulls)。

本项目欢迎在 AI 的帮助下编写的代码，但在提交 AI 编写的代码前请仔细检查代码质量和可读性，在提交时请注明 AI 的使用情况，包括使用的工具和所用模型。

## [TODO](todo.md)

## ⭐ 星标历史

<a href="https://www.star-history.com/#realtvop/saltnet&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=realtvop/saltnet&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=realtvop/saltnet&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=realtvop/saltnet&type=Date" />
 </picture>
</a>

## 📜 许可证

本开源项目遵循 [AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.en.html) 许可证。

## 🙏 致谢

- [luoling8192/dxrating](https://github.com/luoling8192/dxrating) - DX Rating 显示框
- [水鱼查分器](https://www.diving-fish.com/maimaidx/prober/) - 曲目数据
- [落雪查分器](https://maimai.lxns.net/) - 曲目别名
- [maishift](https://maimai.shiftpsh.com/) - 国际服成绩（非官方，与 SEGA 无关）
