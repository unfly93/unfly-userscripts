# Reddit 帖子与评论自动全部展开

自动展开 Reddit 帖子页内的折叠评论、「阅读更多」长文以及 Shadow DOM 中的「查看更多」按钮（兼容桌面与移动版）。

## 核心功能

- **CSS 强制展开长文**：解除 `faceplate-read-more` 等容器的高度限制与渐变遮罩。
- **穿透 Shadow DOM 展开按钮**：自动点击 `shreddit-comment` / `shreddit-comment-tree` Shadow DOM 内的展开与「查看更多」按钮。
- **懒加载评论触发**：将 `faceplate-partial` 的 `loading="action" / "lazy"` 切换为 `eager` 自动加载更多评论。
- **智能退避扫描**：结合 `MutationObserver` 防抖与自适应轮询间隔（无新内容时自动放慢，最长扫描 5 分钟后停止），仅在帖子页运行。

## 权限与隐私说明

| 权限 | 用途 |
| :--- | :--- |
| `GM_addStyle` | 注入 CSS 展开被截断的长文与评论区域 |

不发起任何网络请求，不读取或上传任何用户数据。

## Fork 归属与修改说明

- **原作者**：Mei In
- **原脚本**：https://greasyfork.org/scripts/571030 （`Reddit Auto Expand All v6 (Mobile + Desktop)`）
- **原协议**：MIT License
- **本版修改（unfly）**：增加 `WeakSet` 去重防止重复点击、仅在帖子页启动扫描与防抖监听、补充 SPA 路由监听及退避停止机制。

## 源码与反馈

- 源码仓库：https://github.com/unfly93/unfly-userscripts
- 问题反馈：https://github.com/unfly93/unfly-userscripts/issues
