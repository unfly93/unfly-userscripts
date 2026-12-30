# Reddit 官方中文翻译自动检测与跳转

浏览 Reddit 帖子页时，自动检测是否存在官方简体中文翻译（`tl=zh-hans`），若存在则自动跳转。

## 核心功能

- **官方翻译检测**：优先读取 `shreddit-post` 的 `is-post-translated` / `translation-language` 属性，并辅以严格标题比对兜底。
- **自动跳过中文原帖**：原帖标题已包含中文时直接跳过检测，避免多余请求。
- **SPA 路由与会话缓存**：监听 `pushState` / `replaceState` / `popstate` / `navigatesuccess`，用 `sessionStorage` 缓存已检测帖子避免重复请求。
- **轻量状态提示**：右下角自动淡入淡出状态胶囊（检测中 / 已翻译 / 无中文版本 / 失败或超时）。

## 权限与隐私说明

| 权限 | 用途 |
| :--- | :--- |
| `GM_xmlhttpRequest` + `@connect www.reddit.com` | 向当前帖子带 `?tl=zh-hans` 的官方页面发起只读 HEAD/GET 检测 |

检测状态仅缓存在当前标签页的 `sessionStorage`，无任何第三方数据上传。

## Fork 归属与修改说明

- **原作者**：Stray Birds
- **原脚本**：https://greasyfork.org/scripts/543406 （`Reddit Chinese Translation Detector`）
- **原协议**：MIT License
- **本版修改（unfly）**：优化 `shreddit-post` 官方属性判断、增强 SPA 路由监听与请求中断（`abort`）、增加会话级防重缓存及更克制的提示 UI。

## 源码与反馈

- 源码仓库：https://github.com/unfly93/unfly-userscripts
- 问题反馈：https://github.com/unfly93/unfly-userscripts/issues
