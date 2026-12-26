# SaltNet 成绩同步扩展

在国际服 maimai DX NET 页面上读取自己的成绩，交给 SaltNet。只在点击按钮后读取，逐页进行，任何一页失败就整次放弃。扩展不需要额外权限，不读取账号密码，数据直接从 NET 页面传到 SaltNet 页面。

## 构建

```bash
pnpm build:extension
```

产物在 `extension/dist`，发送到 salt.realtvop.top。本地测试用 `pnpm build:extension --local`，发送到 `http://localhost:5173`；其他地址用环境变量 `SALTNET_ORIGIN` 指定。

## 安装

- Chrome / Edge：打开 `chrome://extensions`，开启开发者模式，点「加载已解压的扩展程序」，选择 `extension/dist`。
- Firefox 128 以上：打开 `about:debugging#/runtime/this-firefox`，点「临时载入附加组件」，选择 `extension/dist/manifest.json`。尚未实测。

## 使用

登录 NET 后点右下角的「同步到 SaltNet」，读完再点「发送到 SaltNet」，在 SaltNet 里确认导入。

不能装扩展时用书签脚本：在 SaltNet 的「从 NET 导入成绩」里点「复制书签脚本」，存为书签的网址，登录 NET 后点这个书签。书签从 SaltNet 网站加载 `/net-sync.js`，它和扩展用同一份代码。传不过去时可以「复制数据」，再到 SaltNet 粘贴。
