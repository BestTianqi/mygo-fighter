# 在 B 站 TOY 中联机

## 1. 确认账号权限

在 [TOY 发布平台](https://www.bilibili.com/toy/publish/sdk) 点右上角头像，进入「创作者设置 → 能力权限」。按 [B 站开发者 FAQ](https://www.bilibili.com/opus/1241171666570051585) 的说明，自建后端和调用自有 API 需要先开通权限。先确认将使用哪台主机，再点「外部服务访问」右侧的「申请」。两版都含音频，也请检查「音视频上传」是否已开通。

**外部服务访问申请参考文案**

> MyGO!!!!! FIGHTER 是一款浏览器格斗游戏。玩家主动创建或加入房间后，客户端通过 HTTPS 向自建服务器发送房间码、选人、规则和准备状态，通过 WSS 发送临时房间凭证、对战操作并接收同步结果。游戏不读取 B 站账号资料，不提供聊天、自由发帖、用户文件上传或第三方登录。单机对战无需连接该服务器。

**音视频上传申请参考文案**

> 游戏包内含技能语音和音效，完整版还含大招及终结演出视频。游戏根据战斗事件在本地播放，玩家可关闭声音。游戏不调用麦克风或摄像头，也不提供玩家上传音视频的功能。

素材权属和授权情况请按实际情况填写。若审核表询问文字输入，说明玩家只能输入六位房间码加入对局。两版均小于 50 MB，包体以发布页显示的账号额度为准。

本次客户端的目标服务器是 `mygo-123-57-149-254.sslip.io`。如果平台要求申报连接目标，请填写实际使用的域名，并确认 HTTPS 请求及 WSS 实时连接都能通过。

| 用途 | 目标 |
| --- | --- |
| 开房、加入、选人、准备、离开 | `https://mygo-123-57-149-254.sslip.io/api/` 下的 JSON POST |
| 实时输入和战斗状态 | `wss://mygo-123-57-149-254.sslip.io/ws` |

只有进入联机并发起创建或加入操作才会连接游戏服务器。TOY 使用六位房间码，不读取 B 站账号信息。房间凭证只保留在当前页面内存中。临时断线会重试，刷新或关闭后无法用本地存档恢复原席位。

## 2. 确认游戏实际运行的来源

在「上传发布」选择一个 TOY ZIP，先打开预览，不用提交发布。电脑浏览器按 F12，切到「网络」，在游戏里点「联机对战 → 创建房间」，找到 `createroom` 请求或其预检，查看「请求标头」中的 `Origin`。若平台阻止了请求，可在开发者工具的框架列表中查看加载游戏 `index.html` 的框架地址。

公开 TOY 的桌面内嵌页可见来源为 `https://www.bilibilitoy.com`。以下示例使用这个值。请按你自己的预览和正式页面核对，尤其是 App 端。游戏框架、发布管理页和目标游戏服务器可能有三个不同的域名。不要复制带房间码或凭证的请求内容。

## 3. 选择一台联机主机

现成的两个 ZIP 指向上表中的公网服务器。继续用这个地址，直接看下面的「更新已有的 Linux 服务器」。若要让自己的电脑运行房间服务，按本节操作。**TOY 在每位玩家的设备上运行，填入 `localhost` 会指向玩家自己的设备。** 需要一个你能控制、玩家也能访问的固定 HTTPS/WSS 入口，并把它反向代理到这台电脑。

### 用自己的电脑运行后端

若开着旧版局域网服务，先等现有对局结束再关闭旧服务。按 [项目环境安装说明](../README.md) 配好依赖后，Windows 用户使用上述默认来源时可双击仓库根目录的 [start-toy.cmd](../start-toy.cmd)。若实际来源不同，在仓库根目录打开 PowerShell，改好第一行再执行。

```powershell
$env:TOY_ORIGINS = "https://www.bilibilitoy.com"
npm run toy:host
```

等待显示「TOY 后端已就绪」，保留这个窗口。脚本仅在本机监听，默认使用 `127.0.0.1:8080`，不会打开公网端口。它先检查服务健康状态、开房接口跨域预检及 WebSocket 路由。启动后可在另一个窗口运行 `npm run toy:check` 重测。若使用了自定义 `PORT` 或 `TOY_ORIGINS`，检查窗口也要设置相同的值。

在同机反向代理中，让你的公网域名将 `/api/*` 和 `/ws` 转发到 `127.0.0.1:8080`。保留原始 Origin、Host 和 WebSocket 升级请求，不添加重复的 CORS 响应头。以 [Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) 为例，以下示例只公开游戏 API 与套接字。将 `game.example.com` 替换成你自己的真实域名。

```caddyfile
game.example.com {
    @game path /api/* /ws
    handle @game {
        reverse_proxy 127.0.0.1:8080
    }
    handle {
        respond 404
    }
}
```

确保公网入口有有效的 [HTTPS 证书](https://caddyserver.com/docs/automatic-https)。仅当同机代理能可靠地重写 `X-Forwarded-For` 时，才在启动前设置 `$env:TRUST_LOCAL_PROXY = "true"`，让服务器按玩家来源分别限流。默认关闭时，代理后的玩家共享本机请求额度。如果校园网不允许公网连接这台电脑，仅配置本机代理无法解决，可以改用下面的公网主机方案。不要暴露内部服务端口 8079 和 8091。

在第二个 PowerShell 窗口核对目标并构建。安装 Python 3.10 以上版本，将示例地址换成刚配置好的公网域名。

```powershell
$env:VITE_PUBLIC_GAME_URL = "https://game.example.com"
npm run toy:check -- "$env:VITE_PUBLIC_GAME_URL"
if ($LASTEXITCODE -eq 0) { npm run build:toy }
```

检查构建日志里的域名，上传新生成的 ZIP，并同步修改权限申请中的服务器地址。请从另一网络再测试。脚本不会创建房间，也无法代替平台授权或验证 WSS 实际升级，最后仍要按第 4 节开房测试。

### 更新已有的 Linux 服务器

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

在本机仓库根目录运行 `npm run toy:check -- https://mygo-123-57-149-254.sslip.io` 检查默认公网服务器。如果用了自己的域名，换成相应的 HTTPS 根地址。若需要手动检查，可执行下面的命令。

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
