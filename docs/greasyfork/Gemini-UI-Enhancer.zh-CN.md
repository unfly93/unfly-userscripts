# Gemini 界面优化：对话刻度尺、用量监控与代码折叠（v1.7.10-gb）

面向原版 Google Gemini 网页（`https://gemini.google.com/*`）的一体化界面增强脚本，聚焦长对话导航、效率整理与阅读体验优化。

## 核心功能

- **侧栏本地文件夹与宽度调节**：支持在侧栏创建本地文件夹、拖拽或按钮归档对话、按文件夹过滤视图，以及 JSON 导入/导出备份；支持拖拽调整侧栏宽度。
- **左右自适应对话刻度尺**：
  - 自动贴合聊天正文边缘（支持左侧/右侧切换），窄屏自动启用留白防遮挡，宽屏自动贴合正文栏。
  - 内置**会话内搜索**、**一键加载历史轮次**（支持分批或加载全部）以及 **导出 Markdown (`.md`) / 纯文本 (`.txt`)**。
- **宽屏与 UI 设置面板**：
  - 支持多档宽屏宽度（含 `1160px` / `Full` 宽屏预设）与正文/代码块自动换行。
  - 支持**代码块自动折叠**、**长提问折叠**、**工具确认卡自动折叠**、**快捷清空输入框**与 **L3 长对话精简**（仅保留最近 N 轮完整渲染）。
  - 支持 **`Ctrl+Enter` 发送**（兼顾 IME 输入法组合态）、**防自动滚底守卫**（流式输出时保持当前阅读位置）。
- **GraphQL 用量直连监控**：在侧栏底部展示用量与重置时间，优先通过直连 GraphQL 获取，失败时支持后台页兜底同步（带多标签锁保护）。
- **Gemini Bridge 扩展兼容**：自动避让并排除 Gemini Bridge 覆盖层、`GB_FILES_V1` 文件卡片代码块及已接管确认卡，避免冲突或误折叠。

## 油猴菜单命令

- 立即同步用量 / 重新探测用量 RPC
- 打开界面设置面板（宽屏、折叠、换行等）
- 导出对话为 Markdown (`.md`) / 纯文本 (`.txt`)
- 切换对话刻度尺位置（左 / 右）
- 切换右上角按钮显示
- 清除用量缓存 / 重置侧栏宽度
- 在 `/usage` 页额外提供「检查用量 DOM」调试入口

## 安装与使用前提

- 适用站点：`https://gemini.google.com/*`
- 推荐管理器：Tampermonkey / Violentmonkey（需支持 `GM_xmlhttpRequest`、`GM_getValue`、`GM_setValue`、`GM_addValueChangeListener`、`GM_openInTab`）。
- 若同时使用 Gemini Bridge 扩展，建议升级到包含新版宽屏与高输入框修复的版本，体验最佳。

## 权限与隐私说明

| 权限 | 用途 |
| :--- | :--- |
| `unsafeWindow` | 读取页面运行时环境变量以辅助 GraphQL 用量请求与滚动守卫 |
| `GM_addStyle` | 注入界面布局与深浅色主题样式 |
| `GM_getValue` / `GM_setValue` / `GM_addValueChangeListener` | 本地保存文件夹、界面设置、用量缓存及多标签同步锁 |
| `GM_registerMenuCommand` | 注册扩展图标下的快捷菜单命令 |
| `GM_openInTab` / `window.close` | 用量直连不可用时打开后台 `/usage` 页读取并自动关闭 |
| `GM_xmlhttpRequest` + `@connect google.com` / `googleusercontent.com` | 仅向 Google 官方域发起用量查询请求 |

**隐私声明**：所有文件夹分类、界面设置与缓存数据均保存在浏览器本地（油猴存储），不会上传到任何第三方服务器。

## 更新日志

### v1.7.10-gb
- 修复右侧对话刻度尺与输入栏重叠问题（`data-gfix-dial-gutter` 右留白 `36px → 46px`、左留白 `34px → 40px`，并增加 24px 滞回带避免临界抖动）。
- 同步放宽 `gfix-has-gb` 存在时的宽屏输入框上限（`960px → 1160px`），与新版 Gemini Bridge 宽屏支持对齐。
- 修复 `isGbFilesCodeBlock` 未识别 CodeMirror / 包装 `div` 中的 `GB_FILES_V1` 块的问题。
- 修复 `syncL3TurnFolding` 可能折叠含活跃 Bridge 确认卡的轮次的问题。
- 修复 `pointerDownOnScroller` 与 `folderPointerDown` 在 `blur` / `pointercancel` / `contextmenu` / `dragend` 下可能卡死的问题。
- 为 `loadConversationHistory` 增加 `try/finally` 与中途切路由清理；改进 Markdown 导出行内代码反引号与链接转义。
- 为 `LOCK_KEY` 增加 22s 过期阈值与归属校验，避免多标签互清同步锁。
- 优化 `runAllUIPatches` 根 CSS 变量写入守卫，后台隐藏标签页跳过 `350ms` / `1200ms` 无意义扫描；补齐浅色主题用量标签文字颜色。
- 瘦身重复/失效 CSS 规则（`[data-gfix-fab-toast="1"]`、`#gfix-float-collapse`、`#gfix-done-toast.is-persistent`、`#gfix-usage-bar.gfix-compact`）。
- 修复 `patchConfirmationCardsCollapse` 在同一回复多张确认卡或 `data-gb-hijacked="clicking"` 瞬态下的整轮误折叠问题。
- 统一 `addChatToFolder` / `toggleChatInFolder` / `navigateToFolderChat` 走 `normalizeChatUrlPath` 路径规范化并保留当前 `/u/N/` 账号前缀。
- `@license` 更新为 `GPL-3.0-or-later`。

## 源码与反馈

- 源码仓库：https://github.com/unfly93/unfly-userscripts
- 问题反馈：https://github.com/unfly93/unfly-userscripts/issues
- 开源协议：`GPL-3.0-or-later`
