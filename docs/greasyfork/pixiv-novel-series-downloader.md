# Pixiv 系列小说一键打包下载（TXT）

在 Pixiv 系列小说页面一键并发抓取全部可访问章节并导出为干净排版的 UTF-8 `.txt` 文件。

## 核心功能

- **一键三种排序模式**：支持**正序**、**倒序**和**自动排序**（按标题数字/第N章/Ep.N 排序，序章/番外/特典置顶）。
- **并发与重试**：默认 3 并发 + 150ms 间隔，自动处理 `429` 限流退避重试，单章失败时占位继续不中断整体导出。
- **文本清理**：自动清理 `[newpage]`、`[chapter:...]`、`[[rb:...]]`、`[[jumpuri:...]]` 等 Pixiv 标记。
- **实时日志与进度**：右下角提供进度计数与可点击关闭的日志框。

## 使用前提与限制

- 仅在 `https://www.pixiv.net/novel/series/*` 页面生效。
- 仅导出当前登录账号有权限访问的章节（`available === true`）。

## 权限与隐私说明

| 权限 | 用途 |
| :--- | :--- |
| `GM_xmlhttpRequest` + `@connect pixiv.net` | 调用 Pixiv 官方系列信息与章节 API |
| `GM_download` | 将合并后的 UTF-8 TXT 保存到本地 |

无任何第三方服务器上传，全部数据仅在本地浏览器处理。

## Fork 归属与修改说明

- **原作者**：DreamNya
- **原脚本**：https://greasyfork.org/scripts/448366 （`Pixiv系列小说自动爬虫`）
- **原协议**：MIT License
- **本版修改（unfly）**：全量改为 API 抓取、新增并发限速与 429 重试、增加自动编号排序与 Pixiv 标记清理、优化进度日志 UI。

## 源码与反馈

- 源码仓库：https://github.com/unfly93/unfly-userscripts
- 问题反馈：https://github.com/unfly93/unfly-userscripts/issues
