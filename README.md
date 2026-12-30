# unfly-userscripts

个人维护的 Tampermonkey / Violentmonkey 油猴脚本集合，包含原创脚本与合规 Fork 维护脚本。所有脚本均在 Greasy Fork 公开发布。

> **English Summary**: A collection of original and forked browser userscripts maintained by [unfly](https://greasyfork.org/zh-CN/users/100108-unfly). Each script carries its own SPDX `@license` header and retains upstream attributions where applicable.

## 脚本总览表

| 脚本名称 | 仓库文件 | 类型 / 上游来源 | 当前版本 | 协议 | Greasy Fork | 简介 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Gemini UI Enhancer** | [`Gemini-UI-Enhancer.user.js`](./Gemini-UI-Enhancer.user.js) | 原创（`unfly`） | `1.7.10-gb` | `GPL-3.0-or-later` | [#612632](https://greasyfork.org/zh-CN/scripts/612632) | 侧栏本地文件夹、自适应对话刻度尺（搜索/加载历史/导出 MD & TXT）、宽屏与自动换行、代码及确认卡自动折叠、防自动滚底、GraphQL 用量直连监控、Gemini Bridge 兼容 |
| **One-click download of Pixiv series novels** | [`pixiv-novel-series-downloader.user.js`](./pixiv-novel-series-downloader.user.js) | Fork · [DreamNya (#448366)](https://greasyfork.org/scripts/448366) | `1.5` | `MIT` | [#594737](https://greasyfork.org/zh-CN/scripts/594737) | 并发抓取 Pixiv 系列小说全部可访问章节并导出为 UTF-8 TXT，支持正序/倒序/按编号自动排序 |
| **Reddit Chinese Translation Detector** | [`reddit-translation-detector.user.js`](./reddit-translation-detector.user.js) | Fork · [Stray Birds (#543406)](https://greasyfork.org/scripts/543406) | `1.7` | `MIT` | [#594736](https://greasyfork.org/zh-CN/scripts/594736) | 自动检测 Reddit 帖子是否存在官方简体中文翻译 (`tl=zh-hans`) 并跳转，支持 SPA 路由监听与会话缓存 |
| **Reddit Auto Expand All** | [`reddit-auto-expand.user.js`](./reddit-auto-expand.user.js) | Fork · [Mei In (#571030)](https://greasyfork.org/scripts/571030) | `6.4` | `MIT` | [#611969](https://greasyfork.org/zh-CN/scripts/611969) | 自动展开 Reddit 帖子折叠评论、「阅读更多」长文及 Shadow DOM 内展开按钮（桌面/移动双端） |
| **JJWXC Free Novel TXT Downloader (Lite, No VIP)** / 晋江免费小说 TXT 下载器 | [`jjwxc-free-novel-txt-downloader.user.js`](./jjwxc-free-novel-txt-downloader.user.js) | Fork · [humanalergy (#596163)](https://greasyfork.org/scripts/596163)（已获作者同意） | `1.3.2` | `MIT` | [#613423](https://greasyfork.org/zh-CN/scripts/613423) | 轻量导出晋江免费/公众章节为干净排版的 UTF-8 TXT（可选作者有话说，不支持 VIP 章节） |

## 文档与 Greasy Fork 附加信息

`docs/greasyfork/` 目录下存放了各脚本可直接粘贴到 Greasy Fork 后台的说明文档与主页简介：

- Gemini UI Enhancer：[中文文档](./docs/greasyfork/Gemini-UI-Enhancer.zh-CN.md) · [English](./docs/greasyfork/Gemini-UI-Enhancer.en.md)
- Pixiv 系列小说下载：[docs/greasyfork/pixiv-novel-series-downloader.md](./docs/greasyfork/pixiv-novel-series-downloader.md)
- Reddit 官方中文翻译检测：[docs/greasyfork/reddit-translation-detector.md](./docs/greasyfork/reddit-translation-detector.md)
- Reddit 自动展开：[docs/greasyfork/reddit-auto-expand.md](./docs/greasyfork/reddit-auto-expand.md)
- 晋江免费小说 TXT 下载器：[docs/greasyfork/jjwxc-free-novel-txt-downloader.md](./docs/greasyfork/jjwxc-free-novel-txt-downloader.md)
- Greasy Fork 主页简介：[docs/greasyfork/PROFILE.md](./docs/greasyfork/PROFILE.md)

## 开源协议与版权说明

本仓库为**多协议脚本集合**，不使用单一根协议覆盖所有文件；详见根目录 [`LICENSE`](./LICENSE) 与 [`LICENSES/`](./LICENSES/)：

- `Gemini-UI-Enhancer.user.js`：**`GPL-3.0-or-later`**（参见 [`LICENSES/GPL-3.0-or-later.txt`](./LICENSES/GPL-3.0-or-later.txt)）。
- 其余 4 个 Fork 脚本：**`MIT`**（参见 [`LICENSES/MIT.txt`](./LICENSES/MIT.txt)），均保留原作者版权声明与上游链接，并注明 `Modified by unfly`。其中晋江免费小说下载器上游未声明协议，已获原作者 `humanalergy` 同意按 MIT 发布。

## 问题反馈

如遇页面改版或兼容性问题，请前往 [Issues](https://github.com/unfly93/unfly-userscripts/issues) 提交，建议附上浏览器版本、脚本管理器版本、脚本版本号及复现步骤。
