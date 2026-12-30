# 晋江免费小说 TXT 下载器 (轻量版·不支持VIP)

轻量抓取晋江文学城作品目录中的**免费/公众章节**，导出为干净排版的 UTF-8 `.txt` 文件。

## 核心功能

- **仅导出免费/公众章节**：自动跳过标注 `[VIP]`、`[锁]` 或带 VIP/锁图标的章节，**不支持 VIP 章节**。
- **干净排版导出**：自动按 `GB18030` 正确解码中文页面，提取 `#paragraph_comment_content` 正文并清理推广水印与按钮噪声。
- **可选「作者有话说」**：面板提供开关，可按需附带章节末尾的作者有话说。
- **限速与失败占位**：每章请求间留有 `1200ms+` 随机延迟与最多 2 次重试；遇到异常或字体加密章节会标注说明而不中断导出。

## 使用前提与限制

- 仅适用于晋江小说目录页（`www.jjwxc.net/onebook.php?novelid=*` / `my.jjwxc.net/onebook.php?novelid=*`）。
- **不支持 VIP 章节**，亦不处理任何付费内容或字体解密。

## 权限与隐私说明

| 权限 | 用途 |
| :--- | :--- |
| `GM_xmlhttpRequest` + `@connect www.jjwxc.net` / `my.jjwxc.net` | 读取晋江官方免费章节 HTML 页面并按 GB18030 解码 |

全部处理均在本地浏览器完成，不向任何第三方服务器上传数据。

## Fork 归属与修改说明

- **原作者**：humanalergy
- **原脚本**：https://greasyfork.org/scripts/596163 （`晋江免费小说 EPUB 下载器 (修复版)`）
- **协议说明**：上游未声明协议；**已获原作者同意按 MIT License 发布**。
- **本版修改（unfly）**：改为零外部依赖的轻量 UTF-8 TXT 导出（移除 JSZip/FileSaver）、完善 `GB18030` 解码与正文/作话提取去噪、增加限速重试与失败占位报告。

## 源码与反馈

- 源码仓库：https://github.com/unfly93/unfly-userscripts
- 问题反馈：https://github.com/unfly93/unfly-userscripts/issues
