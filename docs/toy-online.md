# 在 B 站 TOY 中联机

## 1. 确认账号权限

在 [TOY 发布平台](https://www.bilibili.com/toy/publish/sdk) 点右上角头像，进入「创作者设置」，查看自建后端、调用自有 API 的权限。未开通时先申请。按 [B 站开发者 FAQ](https://www.bilibili.com/opus/1241171666570051585) 的说明，多人房间由游戏服务器管理。

本次客户端的目标服务器是 `mygo-123-57-149-254.sslip.io`。如果平台要求申报连接目标，请填写实际使用的域名，并确认 HTTPS 请求及 WSS 实时连接都能通过。

| 用途 | 目标 |
| --- | --- |
| 开房、加入、选人、准备、离开 | `https://mygo-123-57-149-254.sslip.io/api/` 下的 JSON POST |
| 实时输入和战斗状态 | `wss://mygo-123-57-149-254.sslip.io/ws` |

只有进入联机并发起创建或加入操作才会连接游戏服务器。TOY 使用六位房间码，不读取 B 站账号信息。房间凭证只保留在当前页面内存中。临时断线会重试，刷新或关闭后无法用本地存档恢复原席位。

## 2. 确认游戏实际运行的来源

在「上传发布」选择一个 TOY ZIP，先打开预览，不用提交发布。电脑浏览器按 F12，切到「网络」，在游戏里点「联机对战 → 创建房间」，找到 `createroom` 请求或其预检，查看「请求标头」中的 `Origin`。若平台阻止了请求，可在开发者工具的框架列表中查看加载游戏 `index.html` 的框架地址。

公开 TOY 的桌面内嵌页可见来源为 `https://www.bilibilitoy.com`。以下示例使用这个值。请按你自己的预览和正式页面核对，尤其是 App 端。游戏框架、发布管理页和目标游戏服务器可能有三个不同的域名。不要复制带房间码或凭证的请求内容。

## 3. 更新已有的 Linux 服务器

适用于已按本项目三服务布局安装的 Linux 服务器。需要 JDK 21 或更高版本、systemd 和现有的 HTTPS/WSS 反向代理。先确认 `/etc/mygo-fighter/base.env`、`/etc/mygo-fighter/edge.env` 及 `mygo-edge`、`mygo-lobby`、`mygo-rooms@` 服务均已安装。单进程旧版或全新服务器需先按仓库部署文档安装。**更新会重启服务并中断进行中的房间，请在无对战时执行。**

只把 `MyGO-Fighter-TOY-server-update.tar.gz` 传到服务器。进入上传目录，在一个新的工作目录解包、校验并备份配置。

```bash
mkdir toy-upgrade && cd toy-upgrade
tar -xzf ../MyGO-Fighter-TOY-server-update.tar.gz
cd mygo-toy
sha256sum -c SHA256SUMS
sudo cp -a /etc/mygo-fighter/edge.env /etc/mygo-fighter/edge.env.before-toy
sudoedit /etc/mygo-fighter/edge.env
```

校验有任何失败就停止。已有同名备份时，先另选备份名，回退时使用相同名字。保留原配置，在文件末尾添加下列一行，已有同名变量就修改原行。

```ini
TOY_ORIGINS=https://www.bilibilitoy.com
```

只填核实过的 HTTPS 来源，多个值用英文逗号分隔，不加路径。不要填星号、`null`、房间码或服务器密钥。留空时服务器只支持原有的同源网页联机。允许的来源按域名生效，同域其他作品也可能发起请求。每个玩家仍需用独立房间凭证完成鉴权。

保存后在 `mygo-toy` 目录执行更新。脚本检查各服务的健康状态，启动失败时尝试恢复上一版本。

```bash
sudo bash activate.sh release.tgz "toy-$(date +%Y%m%d%H%M%S)"
```

保留反向代理对 `/api/*` 的 POST 和 OPTIONS，以及 `/ws` 的 WebSocket 升级。保留原始 Host 和 Origin 请求头。由 edge 统一添加跨域响应头。无需向公网开放内部端口。

## 4. 验证并发布

下列探测只读健康状态和预检权限，不会创建房间。替换为实际核实的来源。

```bash
base=https://mygo-123-57-149-254.sslip.io
origin=https://www.bilibilitoy.com
curl -fsS "$base/api/health"
curl -si -X OPTIONS "$base/api/createroom" \
  -H "Origin: $origin" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: content-type"
```

健康接口应返回 `"ok":true`，预检应返回 `204` 和与请求来源相同的 `Access-Control-Allow-Origin`。预检 404 时检查服务器是否已换版及反向代理转发。403 时核对来源。能开房却一直重连时，检查平台是否允许 WSS 及代理的 `/ws` 升级，浏览器网络面板应看到 WebSocket 连接成功。

TOY 只上传一个 ZIP。完整版用 `MyGO-Fighter-TOY-full.zip`，无奥义版用 `MyGO-Fighter-TOY-lite.zip`。两者共用相同的战斗协议。先用两台设备打开同一预览或可见的测试版本。

1. 房主点「联机对战 → 创建房间」，选择 1v1，把六位房间码发给朋友。
2. 朋友点「联机对战」，填码后点「加入房间」。双方各选一人，点「准备开战」。
3. 确认双方都进入战斗，移动和攻击同步。再试车轮战的替补或三人混战，最后提交发布。

## 回退

如果新版已经成功启用而需要撤回，在本次解包目录执行下列命令。若更新未完成且已自动恢复旧版，只恢复配置并重启 edge，避免再次回退。

```bash
sudo cp -a /etc/mygo-fighter/edge.env.before-toy /etc/mygo-fighter/edge.env
sudo bash rollback.sh
```

## 从仓库重新构建

安装项目依赖和 Python 3.10 以上版本。在仓库根目录执行 `npm run build:toy` 生成前端 ZIP，再执行 `npm run package:toy-server` 生成服务器更新包。产物都在 `output/bilibili-toy/`。如需更换联机服务器，在构建 TOY 前设置 `VITE_PUBLIC_GAME_URL` 为新的 HTTPS 根地址，同时更新平台申报和上面的验证地址。
