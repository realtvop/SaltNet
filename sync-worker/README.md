# SaltNet Sync

SaltNet Sync 是 SaltNet 的自托管云端同步服务。部署后可用 `/health` 检查服务，再到 SaltNet 的「设置 → 云端同步」创建或绑定账户。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/realtvop/SaltNet/tree/sync-worker)

## 可以同步什么

一个同步账户对应一份完整的 SaltNet 浏览器数据，其中包括：

- 全部游戏用户及其排列顺序；
- 当前成绩、B50、Rating 历史和完整成绩历史；
- 收藏夹和 SaltNet 显示设置；
- Nearcade 设置；
- 水鱼、LXNS、Nearcade 等服务的登录凭据。

曲目资料、封面、应用资源和其他可以重新下载或生成的缓存不会同步。

## 一键部署

你需要一个 Cloudflare 账户，以及一个 GitHub 或 GitLab 账户。整个过程在网页中完成，不需要安装开发工具。

1. 点击上方 **Deploy to Cloudflare** 按钮。
2. 登录 Cloudflare，并按页面提示连接 GitHub 或 GitLab。
3. 在部署页面填写 `ACCESS_TOKEN`。建议使用密码管理器生成至少 32 位的随机字符串，并立即妥善保存；稍后在 SaltNet 中需要填写同一个值。
4. D1 数据库名称及构建、部署命令保持默认即可。
5. 确认部署。Cloudflare 会自动创建 Worker 和数据库、初始化数据表并发布服务。
6. 部署完成后，复制形如 `https://你的服务名.你的子域.workers.dev` 的 Worker 地址。

在 Worker 地址后加上 `/health` 并访问；如果看到 `"status":"ok"`，说明同步服务已经运行。

> Cloudflare 会在你的 GitHub 或 GitLab 账户中创建一份仓库副本，并为它配置后续自动部署。请不要把 `ACCESS_TOKEN` 写入仓库文件。

按钮使用 SaltNet 的 `sync-worker` 分支。主仓库的 GitHub Actions 在 `main` 的服务代码更新并通过验证后生成此分支。首次发布分支前，按钮暂不可用。已有的部署副本不会自动拉取上游更新。

## 从本地部署

1. 使用 Node.js 24 和 pnpm 10，在仓库根目录运行 `pnpm install`，进入 `sync-worker/`，运行 `pnpm exec wrangler login`。
2. 新建数据库可运行 `pnpm exec wrangler d1 create saltnet-sync`，不要自动修改配置。已有部署请沿用原数据库。记录 D1 UUID。
3. 在本目录创建 `.env.deploy`，只写一行 `ACCESS_TOKEN=你的随机令牌`（至少 32 位英文字母、数字、下划线或短横线）。更新时沿用原令牌。
4. 在仓库根目录运行 `pnpm sync:deploy`，或在 Worker 目录运行 `pnpm run deploy:guided`。确认账户和数据库后，脚本会迁移 D1、发布名为 `saltnet-sync` 的 Worker 并设置令牌。

本地开发使用 `.dev.vars`，从 `.dev.vars.example` 复制并替换令牌。运行 `pnpm db:migrate:local` 和 `pnpm dev`。仅验证打包可运行 `pnpm build`。

## 在 SaltNet 中启用同步

### 第一台设备

1. 打开 SaltNet 的 **设置 → 云端同步**。
2. 填写刚才复制的同步服务地址和 `ACCESS_TOKEN`。
3. 选择创建同步账户。
4. 保存 SaltNet 生成的同步账户 ID，格式类似 `AB12-CD34`。

首次创建会把当前浏览器中的全部用户数据上传到你自己的 Cloudflare 服务。

### 添加其他设备

1. 在新设备打开 **设置 → 云端同步**。
2. 填写相同的服务地址、`ACCESS_TOKEN` 和同步账户 ID。
3. 选择绑定后，根据需要选择：
    - **使用云端数据**：用已有云端数据替换这台设备的本地数据；
    - **使用本地数据**：用这台设备的数据替换云端数据。

完成首次绑定后，SaltNet 会自动同步能够安全合并的修改。只有两台设备修改了同一项内容且无法自动判断时，才会要求你集中选择保留哪一边。

## 什么时候同步

绑定后，启动或刷新 SaltNet、网络恢复、清除成绩历史时会请求同步。成绩更新成功并保存历史后立即请求同步。其他用户数据、收藏夹、显示设置或 Nearcade 数据有变化时，最后一次修改后等待 1.5 秒再同步。若仍有用户更新或历史写入，会等它们结束。存在未处理的冲突时会暂停自动同步。

页面没有定时轮询或实时推送。要在一直打开的设备上查看另一台设备的最新数据，请点「立即同步」或刷新页面。

## 安全提醒

- 多设备共用会轮换的第三方授权令牌可能导致授权失效，需要重新授权。
- 同步数据包含第三方服务凭据，没有端到端加密；Cloudflare 账户持有者能够读取数据库内容。
- `ACCESS_TOKEN` 可以访问该部署中的全部同步账户。不要发送给他人，也不要提交到公开仓库。
- 同步账户 ID 用于识别账户，不是密码；请与服务地址和 `ACCESS_TOKEN` 一起保存。
- 首次绑定新设备前，请仔细确认“使用云端数据”和“使用本地数据”的方向，避免覆盖需要保留的数据。
- 云端同步不能代替独立备份，重要数据仍建议定期使用 SaltNet 的导出功能保存。

## 遇到问题

- 无法连接：确认服务地址可以通过 `/health` 检查，并确认 `ACCESS_TOKEN` 与部署时完全一致。
- 部署失败：在 Cloudflare 的 Worker 构建记录中查看错误，然后重新运行部署。
- 一台设备更新 SaltNet 后，其他设备同步失败：新版会把云端数据改成更小的格式，旧版无法读取。把其他设备也更新到最新版即可，数据不会丢失。
- 数据方向选错：停止继续修改或同步，优先使用最近一次 SaltNet 导出备份恢复。

问题反馈请前往 [GitHub Issues](https://github.com/realtvop/SaltNet/issues)。
