# 发布双版本

两个版本共用对战内核、招式、伤害、技能语音和出招时间。每个 ZIP 都能独立使用。

| 版本          | 大招                                                                   | 击杀结算                                                            |
| ------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------- |
| full 奥义版   | 22 段 1080p 出招和终结视频，凑企鹅和梦限大六人的出招保留原版视频和原声 | 16 人共 17 段终结视频，语音播完后退出。胜利图使用对应形态的人物近景 |
| lite 无奥义版 | 不含视频，长前摇保留舞台和施法进度提示                                 | 跳过奥义终结的画面和结算语音，保留普通胜负流程                      |

## Bilibili TOY

在仓库根目录用 Node.js 22.12 以上版本、npm 和 Python 3.10 以上版本运行以下命令。

```sh
npm ci
npm run build:toy
```

在发布平台「上传文件」处选择下方一个 ZIP。无需再次压缩，也无需上传源码。另在「上传封面」选择 [爱音与素世对峙封面](../assets/ui/toy-publishing/TOY-cover-1200x900.jpg)，在「Toy 图标」选择 [奶龙爱音图标](../assets/ui/toy-publishing/TOY-icon-512.png)。两张发布图独立存放，不会计入游戏 ZIP。

- `output/bilibili-toy/MyGO-Fighter-TOY-full.zip`
- `output/bilibili-toy/MyGO-Fighter-TOY-lite.zip`

入口是 ZIP 根目录的 `index.html`。TOY 使用相对资源路径。可直接在内嵌页打开「联机对战」和「联机教程」，通过六位房间码联机。进入本地玩法无需连接联机服务器。正式联机需要开通自有 API 权限并更新服务器，详见 [TOY 联机部署](toy-online.md)。手机和桌面窄预览窗使用同一套紧凑血条。建议在预览中依次测试选人、对战、放大招和换人。

构建会校验 ZIP 完整性、资源路径、入口文件不超过 1,000,000 字节，以及每个版本压缩和解压后的文件总量都不超过 50,000,000 字节。上传前请核对素材授权和 [B 站 Toy 开发者 FAQ](https://www.bilibili.com/opus/1241171666570051585)。构建不会自动发布。

## 本地项目和联机

```sh
npm run check
npm run build:editions
```

`output/editions/` 包含两个可解压的项目 ZIP，内有前后端源码、构建脚本、部署网页、战斗模拟和运行素材。每个项目按解压后文件字节之和检查 50 MB 限制。原始编辑素材、Git 历史、Node.js、JDK、sbt 和安装后下载的依赖不计入发布项目。旧版离线整合包和开发仓库的磁盘占用会更大。

- Windows 解压后打开 `Play.cmd`。其他平台在解压目录运行 `node scripts/play-local.mjs`。这只启动本机网页，无需安装 npm 依赖。
- 局域网房主使用 `start-lan.cmd` 或 `bash start-lan.sh`。位于 `output/editions/` 的项目包自动复用开发仓库 `output/toolchain/` 中的 JDK 21 和 sbt，不修改系统的 Java 版本。若把包移到其他目录，可设置 `MYGO_TOOLCHAIN` 指向现有工具目录，或安装 JDK 21 和 sbt。其他玩家只需浏览器。战斗协议已更新为 36，服务器和网页需同步更新。
- 项目包内 `frontend/dist` 保存唯一一份运行素材。重建前请保留这个目录。构建脚本按内容指纹还原字体和海报后再打包。更换项目包内素材时，在备份后修改。
- 在开发仓库运行 `npm run check:editions` 可以重复验证两版的资源哈希、角色形态、动作帧锚点、语音时长、换人时的播放器释放和包体。

## 更新素材

常规发布直接使用仓库中审核过的派生素材，无需本机原片。

1. 原始运行素材位于 `frontend/public`。修改图集后用 `python tools/optimize_web_assets.py` 重新排布和压缩，需安装 Pillow。动作帧保留原始宽高和足点，帧间保留透明间隔。
2. 电影片段的来源、截取时间和校验值在 `assets/optimized-web/cinema/manifest.json`。重新转码使用 `python tools/pack_cinematics.py --input <审核目录>`，需安装 imageio-ffmpeg。审核目录含 `manifest.json` 的 `clips` 映射及 `clean/` 中按旧视频文件名保存的匹配母片。`ready` 使用高清片段，`unmatched` 保留项目配音对应的原视频。阿拉蕾、律、由乃和野乃花的竖屏终结片段用同帧虚化画面填充两侧，藤都子和薇欧拉沿用原片字幕。游戏音频仍使用独立音轨。选人近景与结算图独立配置。使用 `python tools/export_finish_stills.py --masters <审核目录>/clean` 从审核母片导出爱音和灯的常态近景及素世的结算特写。
3. 使用 `python tools/export_selection_closeups.py <剧集父目录>` 补充选人特写。参数目录下应有 `mp4/` 和 `BanG Dream! Ave Mujica/`，其余镜头来自项目内视频、动图和修复后的野乃花特写。灯的常态预览与结算使用不同镜头。`assets/optimized-web/closeups/manifest.json` 记录了角色、形态、原始帧号与横向焦点。
4. 使用 `python tools/export_result_closeups.py <剧集父目录>` 导出其余形态的胜利近景，镜头与构图记录在 `assets/optimized-web/results/manifest.json`。两版都使用同一套静态胜利图。
5. 重新运行两个构建命令。大招的效果和判定只由共享内核控制，媒体分支不修改战斗状态。
