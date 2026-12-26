# SaltNet NET Relay

替玩家登录国际服 maimai DX NET 并读取成绩页的 Vercel 函数，让不能装扩展的设备（主要是手机）也能更新成绩。只支持 SEGA ID 和密码，不支持用 Twitter、Facebook、LINE 登录的账号。

一次请求就是一次完整的登录和读取。SEGA ID、密码和登录 Cookie 只在处理这次请求时留在内存里，不保存、不写日志，出错信息也不含它们。页面原样传给网页端解析。

不能部署到 Cloudflare Workers：NET 会断开带 `CF-Worker` 请求头的连接，而 Cloudflare 给 Worker 发出的每个请求都加这个头。Vercel 要用 Node 函数，不要用 Edge。

## 部署

第一次先在本目录运行 `vercel link`，新建一个独立项目。之后每次部署：

```bash
pnpm --filter saltnet-net-relay run deploy
```

它在本地打包出一个函数文件，只上传这个文件，固定在东京机房（`build.ts`）。

- **频率限制必须设置**，否则别人能用它反复试密码：在 Vercel 项目的 Firewall 里加一条规则，路径 `/v1/scores`，按 IP 每分钟 5 次，超出时拒绝。
- 环境变量 `ALLOWED_ORIGINS`：允许调用的 SaltNet 网址，用逗号分隔。默认值在 `src/node.ts`。

部署后在构建 SaltNet 时设置 `VITE_NET_RELAY_URL` 为这个项目的网址。没有设置时，网页端不显示登录表单，用户编辑里也没有 SEGA ID。

## 本地开发

```bash
pnpm --filter saltnet-net-relay dev
```

服务在 `http://localhost:8788`，改代码后要重新运行。在 SaltNet 根目录的 `.env.local` 加上 `VITE_NET_RELAY_URL=http://localhost:8788`。这会连接真实的 NET。测试 `pnpm test:net-relay` 用虚构的网站，不联网。

## 接口

`POST /v1/scores`，请求体 `{"sid": "...", "password": "..."}`。登录前的失败返回 `{"error": "可直接展示的说明"}`。成功后逐页返回 NET 页面，格式和读取代码在 `shared/core/integrations/net/relay.ts`。
