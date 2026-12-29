// ==UserScript==
// @name         Gemini UI Enhancer: Turn Navigator, Usage Bar & Code Collapse
// @name:zh-CN   Gemini 界面优化：对话刻度尺、用量监控与代码折叠
// @namespace    https://greasyfork.org/users/100108
// @version      1.7.9-gb
// @description  Enhances Gemini web UI with local sidebar folders, resizable sidebar, adaptive turn dial (search/history/MD & TXT export), widescreen & auto-wrap settings, code/approval card auto-folding, anti-auto-scroll, GraphQL usage monitor, and Gemini Bridge compatibility.
// @description:zh-CN  优化 Gemini 网页界面：侧栏本地文件夹与宽度调节、左右自适应对话刻度尺（搜索/加载历史/导出MD与TXT）、宽屏与自动换行、代码及工具确认卡自动折叠、防自动滚底、GraphQL用量直连监控，并深度兼容 Gemini Bridge。
// @author       unfly
// @match        https://gemini.google.com/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        window.close
// @grant        GM_xmlhttpRequest
// @connect      googleusercontent.com
// @connect      google.com
// @license      MIT
// @homepage     https://greasyfork.org/zh-CN/scripts/612632-gemini-ui-enhancer-turn-navigator-usage-bar-code-collapse
// @supportURL   https://github.com/unfly93/unfly-userscripts/issues
// ==/UserScript==
(function () {
    'use strict';
    const PAGE_WIN = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const DEFAULT_GQL_SIG = '2/5lDNmBrHIZkSoin7wYb4bP/STTnKMgWgTsrorauoKeg=';
    const USAGE_GQL_VARS = {
        g1Request: { entrypoints: ['GEMINI_USAGE_SETTINGS_UPGRADE_BANNER'] },
        workspaceRequest: { recommendationsForSurfaceRequests: [] },
        includeUsageLimits: true,
    };
    // --- Gemini Bridge Compatibility Helpers ---
    const GB_IGNORE_SEL =
        '[data-gemini-bridge-host], [data-gb-inline-progress="1"], [data-gb-file-cards="1"], [data-gb-file-cards-hidden="1"], [data-gb-native-steps-hidden="1"], [data-gb-hijacked], .gb-path-reveal-btn, .gb-path-reveal-toast, .gb-file-cards, .gb-inline-progress';
    function isGeminiBridgeNode(node) {
        if (!node || node.nodeType !== 1) return false;
        return Boolean(node.matches?.(GB_IGNORE_SEL) || node.closest?.(GB_IGNORE_SEL));
    }
    function isGbFilesCodeBlock(node) {
        if (!node || node.nodeType !== 1) return false;
        if (node.getAttribute('data-gb-file-cards-hidden') === '1' || node.closest?.('[data-gb-file-cards-hidden="1"]')) {
            return true;
        }
        const tag = node.tagName.toLowerCase();
        if (tag !== 'pre' && !node.matches?.('[data-testid="code-block"], [data-test-id="code-block"], code-block')) {
            return false;
        }
        const codeNode = tag === 'pre' ? node.querySelector('code') || node : node.querySelector('pre code, pre');
        const txt = (codeNode?.textContent || '').trimStart();
        return txt.startsWith('GB_FILES_V1\n') || txt.startsWith('GB_FILES_V1\r\n') || txt === 'GB_FILES_V1';
    }
    let gbHostResizeObserver = null;
    let gbObservedHosts = new WeakSet();
    let gbLastHostHeights = new WeakMap();
    let gbLastClearanceVal = '';
    function syncGeminiBridgeCompat() {
        const topHost = document.querySelector('[data-gemini-bridge-host="top"]');
        const bottomHost = document.querySelector('[data-gemini-bridge-host="bottom"]');
        const hasGb = Boolean(topHost || bottomHost);
        const root = document.documentElement;
        if (root.classList.contains('gfix-has-gb') !== hasGb) {
            root.classList.toggle('gfix-has-gb', hasGb);
        }
        if (!hasGb) {
            if (root.style.getPropertyValue('--gfix-composer-pad-b')) {
                root.style.removeProperty('--gfix-composer-pad-b');
            }
            return;
        }
        if (typeof ResizeObserver === 'function') {
            if (!gbHostResizeObserver) {
                gbHostResizeObserver = new ResizeObserver((entries) => {
                    let changed = false;
                    for (const entry of entries) {
                        const target = entry.target;
                        const nextH = Math.round(entry.contentRect?.height || target.getBoundingClientRect().height || 0);
                        const prevH = gbLastHostHeights.get(target);
                        if (prevH === undefined || Math.abs(nextH - prevH) >= 2) {
                            gbLastHostHeights.set(target, nextH);
                            changed = true;
                        }
                    }
                    if (changed) scheduleUI();
                });
            }
            for (const host of [topHost, bottomHost]) {
                if (host && !gbObservedHosts.has(host)) {
                    gbObservedHosts.add(host);
                    gbLastHostHeights.set(host, Math.round(host.getBoundingClientRect().height || 0));
                    gbHostResizeObserver.observe(host);
                }
            }
        }
        if (root.classList.contains('gfix-in-chat') && bottomHost) {
            const br = bottomHost.getBoundingClientRect();
            const isBottomDocked = br.height >= 24 && br.height <= 96 && br.top > window.innerHeight * 0.55;
            const padPx = isBottomDocked ? `${Math.max(16, Math.ceil(br.height) + 14)}px` : '16px';
            if (root.style.getPropertyValue('--gfix-composer-pad-b') !== padPx) {
                root.style.setProperty('--gfix-composer-pad-b', padPx);
            }
        } else if (root.style.getPropertyValue('--gfix-composer-pad-b')) {
            root.style.removeProperty('--gfix-composer-pad-b');
        }
    }
    // --- I18n Detection & Dictionary ---
    function detectIsZh() {
        const uiProbe =
            document.querySelector('[data-test-id="new-chat-button"]')?.textContent ||
            document.querySelector('[data-test-id="settings-and-help-button"]')?.textContent ||
            document.querySelector('[data-chat-composer-dock]')?.textContent ||
            '';
        if (/发起新对话|新对话|问问\s*Gemini|设置和帮助|当前用量|每周限额|用量限额/.test(uiProbe)) return true;
        if (/New chat|Ask Gemini|Settings & help|Usage limits|Current usage|Weekly limit/i.test(uiProbe)) return false;
        try {
            const urlHl = String(new URLSearchParams(location.search).get('hl') || '').trim().toLowerCase();
            if (urlHl) return urlHl.startsWith('zh');
        } catch (_e) {}
        const htmlLang = String(document.documentElement?.lang || '').trim().toLowerCase();
        if (htmlLang) return htmlLang.startsWith('zh');
        const wiz = PAGE_WIN && PAGE_WIN.WIZ_global_data ? PAGE_WIN.WIZ_global_data : {};
        const wizLang = String(wiz.eptZe || wiz.hl || '').trim().toLowerCase();
        if (wizLang) return wizLang.startsWith('zh');
        try {
            const intlLoc = String(Intl.DateTimeFormat().resolvedOptions().locale || '').toLowerCase();
            if (intlLoc.startsWith('zh') || intlLoc.startsWith('en')) return intlLoc.startsWith('zh');
        } catch (_e) {}
        const navLang = String(navigator.language || (Array.isArray(navigator.languages) && navigator.languages[0]) || 'en').toLowerCase();
        return navLang.startsWith('zh');
    }
    function buildI18n(isZh) {
        return isZh
            ? {
                  inspectUsageDom: '诊断当前用量接口与页面数据',
                  generating: '生成中',
                  linesCount: (n) => `共 ${n} 行`,
                  moreCode: '更多代码',
                  morePrompt: '更多内容',
                  expandAll: (part) => `展开全部（${part}）`,
                  collapseCode: (max) => `收起代码（仅显示 ${max} 行）`,
                  collapseCodeShort: '折叠当前块',
                  expandPrompt: (part) => `展开问题（${part}）`,
                  collapsePrompt: (max) => `收起问题（仅显示 ${max} 行）`,
                  collapsePromptShort: '收起问题',
                  responseDone: '已经回答完毕',
                  responseGenerating: '正在生成中',
                  hideCodeShort: '关闭运行区',
                  copyToInputBtn: '复制到输入框',
                  copiedToInputDone: '已复制到输入框，可切换模型后重发',
                  copiedToInputWithFiles: (n) => `已复制到输入框（含 ${n} 个附件），可切换模型后重发`,
                  copiedToInputTextOnlyWarn: '已复制文字到输入框（刷新前的非图片附件需重新选择）',
                  copiedToInputPartialFiles: (ok, miss) => `已复制到输入框（含 ${ok} 个附件，另有 ${miss} 个刷新前文件需重选）`,
                  clearTextTitle: '清空输入框文字',
                  clearFilesTitle: '清空输入框附件（文件/图片）',
                  clearedTextDone: '已清空输入框文字',
                  clearedFilesDone: (n) => `已移除 ${n} 个附件`,
                  copyingToInput: '正在复制...',
                  clearAllTitle: '清空全部（文字 + 附件）',
                  clearedAllDone: '已清空文字与附件',
                  toggleStudio: '开启/关闭 Studio 边栏',
                  openConvMenu: '打开对话操作菜单',
                  moreFeatures: '更多功能',
                  navImages: '图片',
                  navLibrary: '库',
                  navScheduled: '已安排',
                  navCustomize: '自定义',
                  navStudents: '学生',
                  navNewNotebook: '新建笔记本',
                  navMoreOptions: '更多选项...',
                  prevTurn: '上一轮对话',
                  nextTurn: '下一轮对话',
                  toBottom: '滚到底部',
                  searchHistory: '搜索当前对话',
                  searchPlaceholder: '搜索当前已加载对话（空格分多词）...',
                  searchLoadMore10: '向上加载10轮',
                  searchLoadAll: '向上加载全部',
                  searchStopLoad: '停止加载',
                  dialLoad10: '10', dialLoadAll: '∞', dialStopLoad: '×',
                  searchLoading10: (n) => `正在向上加载 10 轮...（当前 ${n} 轮）`,
                  searchLoadingHistory: (n) => `正在向上加载全部...（已加载 ${n} 轮）`,
                  searchAllLoaded: (n) => `已加载全部 ${n} 轮历史对话`,
                  searchLoadedPartial: (n) => `当前已加载 ${n} 轮对话`,
                  searchHint: (n) => `默认搜索当前 ${n} 轮对话，需更早记录请点上方加载按钮`,
                  searchMatchCount: (n) => `${n} 条匹配`,
                  searchNoResult: '当前已加载对话无匹配，可点上方按钮向上加载更多历史',
                  searchRoleQ: '问',
                  searchRoleA: '答',
                  waitingOrNoText: '（等待回复或无文本内容）',
                  codeOrMedia: '（包含代码或媒体内容）',
                  imageOrAttachment: '（图片或附件消息）',
                  usageTitle: '用量',
                  modeDirect: '直连',
                  modeBgTab: '后台页',
                  guideNeedLearn: '直连接口暂未命中，点此重新探测更新',
                  refreshing: '刷新中',
                  syncingBg: '正在同步用量...',
                  noQuotaYet: '暂未获取到额度，点 ↻ 同步',
                  clickOpenSync: '请点 ↗ 同步',
                  timeoutRetry: '超时，点 ↻ 重试',
                  currentUsage: '当前用量',
                  weeklyLimit: '每周限额',
                  resetPrefix: '重置时间：',
                  menuSyncNow: '立即同步完整用量',
                  menuRelearnRpc: '重新探测直连用量接口',
                  menuToggleDialSide: '切换对话刻度尺位置（左 / 右）',
                  dialMovedLeft: '对话刻度尺已切换至左侧',
                  dialMovedRight: '对话刻度尺已切换至右侧',
                  menuToggleTopRight: '临时显示/隐藏原右上角按钮',
                  menuClearCache: '清除用量缓存与接口签名',
                  clearedClickSync: '已清除，点 ↻ 同步',
                  menuResetSidebar: '重置侧栏记忆宽度',
                  wideBtnTitle: '正文宽度（宽屏模式）',
                  wideTitle: '正文最大宽度',
                  wideDefault: '默认',
                  wideFull: '铺满',
                  wideCurrentDefault: '默认宽度',
                  wideCurrentFull: '自适应铺满',
                  menuWideMode: '设置宽屏模式 / 正文宽度',
                  exportMdBtn: '导出 .md',
                  exportMdTitle: '将当前已加载的全部对话导出为 Markdown 文件',
                  menuExportMd: '导出当前对话为 Markdown (.md)',
                  exportMdEmpty: '当前没有可导出的对话内容',
                  exportMdDone: (n) => `已导出 ${n} 轮对话为 Markdown`,
                  exportRoleUser: '用户',
                  exportRoleModel: 'Gemini',
                  exportAttachment: '附件',
                  settingsBtnTitle: '界面设置（宽屏 / 刻度尺 / 折叠 / 发送键）',
                  settingsTitle: '界面设置',
                  settingsDialSide: '对话刻度尺位置',
                  sideLeft: '左侧',
                  sideRight: '右侧',
                  settingsCodeLines: '代码默认折叠行数',
                  codeFoldOff: '不折叠',
                  settingsCtrlEnter: 'Ctrl+Enter 发送',
                  settingsCtrlEnterDesc: '开启后 Enter 换行，Ctrl+Enter 发送',
                  settingsAntiScroll: '防自动滚底与回跳',
                  settingsAntiScrollDesc: '向上阅读时锁定位置，阻止生成时强拉到底',
                  settingsL3Keep: '长对话精简（仅展开最近）',
                  l3KeepAll: '全部',
                  l3KeepTurns: (n) => `${n}轮`,
                  l3ExpandBtn: '点击展开',
                  l3CollapseBtn: '收起该轮',
                  confirmCardTag: '工具确认',
                  confirmCardPending: '底栏审批中',
                  confirmCardDone: '已处理',
                  confirmCardCollapseBtn: '收起卡片',
                  exportBtnTitle: '导出当前对话（.md / .txt）',
                  exportPopTitle: '导出当前对话',
                  exportPopInfo: (n) => `将导出当前已加载的 ${n} 轮对话（如需更早记录请先在搜索中加载）`,
                  exportMdMode: 'Markdown 格式',
                  exportTxtMode: '纯文本（无 MD 语法）',
                  menuExportTxt: '导出当前对话为纯文本 (.txt)',
                  exportTxtDone: (n) => `已导出 ${n} 轮对话为纯文本 (.txt)`,
                  settingsTopRight: '显示右上角原生按钮',
                  settingsTopRightDesc: '显示 Studio 边栏与对话操作菜单',
                  foldersTitle: '文件夹',
                  folderNewTitle: '新建文件夹',
                  folderEditTitle: '编辑文件夹',
                  folderNamePh: '输入文件夹名称...',
                  folderCancel: '取消',
                  folderSave: '保存',
                  folderAddCurrent: '将当前对话加入此文件夹',
                  folderNoActiveChat: '请先进入任意对话后再归类',
                  folderAddedToast: (name) => `已归类到「${name}」`,
                  folderAlreadyIn: (name) => `当前对话已在「${name}」中`,
                  folderDeleteBtn: '删除文件夹（不删对话）',
                  folderDeleteConfirm: (name) => `确定删除本地文件夹「${name}」？不会删除官方对话。`,
                  folderRemoveChat: '移出此文件夹',
                  folderAssignTitle: '归类到文件夹',
                  folderNewAndAdd: '新建文件夹并加入',
                  folderEmptyHint: '点右上角 + 创建文件夹，或拖入对话',
                  folderExpandAll: '展开全部文件夹',
                  folderCollapseAll: '折叠全部文件夹',
                  folderHideFiledTip: '在“全部”列表中隐藏已归类对话',
                  folderHideFiledOn: '已在“全部”列表中隐藏已归类对话',
                  folderHideFiledOff: '已在“全部”列表中显示全部对话',
                  folderBackupTitle: '导出 / 导入文件夹配置',
                  folderExportBtn: '导出 JSON 备份',
                  folderImportBtn: '导入 JSON 备份',
                  folderExportDone: '已导出文件夹配置 (.json)',
                  folderImportDone: (n) => `已导入 ${n} 个文件夹`,
                  folderImportErr: 'JSON 格式无效，导入失败',
                  debugGroup: '[GeminiFix] 用量诊断',
                  debugAlert: (count, list, info) => `解析到 ${count} 项：${list || '无'}\n直连状态：${info}`,
              }
            : {
                  inspectUsageDom: 'Inspect Usage Endpoint & Data',
                  generating: 'Generating',
                  linesCount: (n) => `${n} lines`,
                  moreCode: 'more',
                  morePrompt: 'more',
                  expandAll: (part) => `Expand all (${part})`,
                  collapseCode: (max) => `Collapse (${max} lines)`,
                  collapseCodeShort: 'Fold block',
                  expandPrompt: (part) => `Expand prompt (${part})`,
                  collapsePrompt: (max) => `Collapse prompt (${max} lines)`,
                  collapsePromptShort: 'Collapse prompt',
                  responseDone: 'Response complete',
                  responseGenerating: 'Generating...',
                  hideCodeShort: 'Close run panel',
                  copyToInputBtn: 'Copy to input',
                  copiedToInputDone: 'Copied to input — switch model & resend',
                  copiedToInputWithFiles: (n) => `Copied to input (${n} attachment${n === 1 ? '' : 's'}) — switch model & resend`,
                  copiedToInputTextOnlyWarn: 'Copied text to input (re-attach non-image files from before reload)',
                  copiedToInputPartialFiles: (ok, miss) => `Copied to input (${ok} attached, ${miss} file${miss === 1 ? '' : 's'} from before reload need re-attach)`,
                  clearTextTitle: 'Clear input text',
                  clearFilesTitle: 'Clear attached files & images',
                  clearedTextDone: 'Cleared input text',
                  clearedFilesDone: (n) => `Removed ${n} attachment${n === 1 ? '' : 's'}`,
                  copyingToInput: 'Copying...',
                  clearAllTitle: 'Clear all (text + attachments)',
                  clearedAllDone: 'Cleared text & attachments',
                  toggleStudio: 'Toggle Studio sidebar',
                  openConvMenu: 'Open conversation menu',
                  moreFeatures: 'More options',
                  navImages: 'Images',
                  navLibrary: 'Library',
                  navScheduled: 'Scheduled',
                  navCustomize: 'Customize',
                  navStudents: 'Students',
                  navNewNotebook: 'New notebook',
                  navMoreOptions: 'More options...',
                  prevTurn: 'Previous turn',
                  nextTurn: 'Next turn',
                  toBottom: 'Scroll to bottom',
                  searchHistory: 'Search conversation',
                  searchPlaceholder: 'Search loaded turns (space for multi-word)...',
                  searchLoadMore10: 'Load +10 turns',
                  searchLoadAll: 'Load all history',
                  searchStopLoad: 'Stop loading',
                  dialLoad10: '10', dialLoadAll: '∞', dialStopLoad: '×',
                  searchLoading10: (n) => `Loading +10 turns... (${n} loaded)`,
                  searchLoadingHistory: (n) => `Loading all history... (${n} turns)`,
                  searchAllLoaded: (n) => `All ${n} turns loaded`,
                  searchLoadedPartial: (n) => `${n} turns currently loaded`,
                  searchHint: (n) => `Searching ${n} loaded turns. Use buttons above to load earlier history`,
                  searchMatchCount: (n) => `${n} match${n === 1 ? '' : 'es'}`,
                  searchNoResult: 'No matches in loaded turns. Load earlier history above',
                  searchRoleQ: 'Q',
                  searchRoleA: 'A',
                  waitingOrNoText: '(Waiting for reply or no text)',
                  codeOrMedia: '(Code or media content)',
                  imageOrAttachment: '(Image or attachment)',
                  usageTitle: 'Usage',
                  modeDirect: 'Direct',
                  modeBgTab: 'Bg tab',
                  guideNeedLearn: 'Direct endpoint missed. Click to re-probe',
                  refreshing: 'Syncing',
                  syncingBg: 'Syncing usage...',
                  noQuotaYet: 'No quota data yet, click ↻ to sync',
                  clickOpenSync: 'Click ↗ to sync',
                  timeoutRetry: 'Timed out, click ↻ to retry',
                  currentUsage: 'Current usage',
                  weeklyLimit: 'Weekly limit',
                  resetPrefix: 'Resets ',
                  menuSyncNow: 'Sync usage now',
                  menuRelearnRpc: 'Re-probe direct usage endpoint',
                  menuToggleDialSide: 'Toggle turn dial side (Left / Right)',
                  dialMovedLeft: 'Turn dial moved to left',
                  dialMovedRight: 'Turn dial moved to right',
                  menuToggleTopRight: 'Toggle top-right native buttons',
                  menuClearCache: 'Clear usage cache & signature',
                  clearedClickSync: 'Cleared, click ↻ to sync',
                  menuResetSidebar: 'Reset saved sidebar width',
                  wideBtnTitle: 'Column width (Widescreen)',
                  wideTitle: 'Max column width',
                  wideDefault: 'Default',
                  wideFull: 'Full',
                  wideCurrentDefault: 'Default width',
                  wideCurrentFull: 'Full width',
                  menuWideMode: 'Widescreen / Column width',
                  exportMdBtn: 'Export .md',
                  exportMdTitle: 'Export all currently loaded turns to Markdown',
                  menuExportMd: 'Export chat to Markdown (.md)',
                  exportMdEmpty: 'No conversation turns to export',
                  exportMdDone: (n) => `Exported ${n} turn${n === 1 ? '' : 's'} to Markdown`,
                  exportRoleUser: 'User',
                  exportRoleModel: 'Gemini',
                  exportAttachment: 'Attachment',
                  settingsBtnTitle: 'UI Settings (Width / Dial / Fold / Send key)',
                  settingsTitle: 'UI Settings',
                  settingsDialSide: 'Turn dial side',
                  sideLeft: 'Left',
                  sideRight: 'Right',
                  settingsCodeLines: 'Code auto-fold lines',
                  codeFoldOff: 'Off',
                  settingsCtrlEnter: 'Ctrl+Enter to send',
                  settingsCtrlEnterDesc: 'Enter adds newline, Ctrl+Enter sends',
                  settingsAntiScroll: 'Prevent auto-scroll & jump',
                  settingsAntiScrollDesc: 'Lock scroll while reading up during generation',
                  settingsL3Keep: 'Slim long chats (keep recent)',
                  l3KeepAll: 'All',
                  l3KeepTurns: (n) => `${n}`,
                  l3ExpandBtn: 'Expand',
                  l3CollapseBtn: 'Collapse turn',
                  confirmCardTag: 'Tool approval',
                  confirmCardPending: 'In Bridge bar',
                  confirmCardDone: 'Resolved',
                  confirmCardCollapseBtn: 'Collapse card',
                  exportBtnTitle: 'Export conversation (.md / .txt)',
                  exportPopTitle: 'Export conversation',
                  exportPopInfo: (n) => `Exports ${n} loaded turn${n === 1 ? '' : 's'} (load earlier turns in Search first if needed)`,
                  exportMdMode: 'Markdown format',
                  exportTxtMode: 'Plain text (no MD syntax)',
                  menuExportTxt: 'Export chat to Plain Text (.txt)',
                  exportTxtDone: (n) => `Exported ${n} turn${n === 1 ? '' : 's'} to plain text (.txt)`,
                  settingsTopRight: 'Top-right native buttons',
                  settingsTopRightDesc: 'Show Studio sidebar and conversation menu',
                  foldersTitle: 'Folders',
                  folderNewTitle: 'New folder',
                  folderEditTitle: 'Edit folder',
                  folderNamePh: 'Folder name...',
                  folderCancel: 'Cancel',
                  folderSave: 'Save',
                  folderAddCurrent: 'Add current chat to folder',
                  folderNoActiveChat: 'Open a chat first to file it',
                  folderAddedToast: (name) => `Filed to "${name}"`,
                  folderAlreadyIn: (name) => `Already in "${name}"`,
                  folderDeleteBtn: 'Delete folder (keeps chats)',
                  folderDeleteConfirm: (name) => `Delete local folder "${name}"? Official chats will not be deleted.`,
                  folderRemoveChat: 'Remove from folder',
                  folderAssignTitle: 'Assign to folders',
                  folderNewAndAdd: 'New folder & add',
                  folderEmptyHint: 'Click + to add a folder or drop chats here',
                  folderExpandAll: 'Expand all folders',
                  folderCollapseAll: 'Collapse all folders',
                  folderHideFiledTip: 'Hide filed chats in "All" list',
                  folderHideFiledOn: 'Hidden filed chats in "All"',
                  folderHideFiledOff: 'Showing all chats in "All"',
                  folderBackupTitle: 'Export / Import folders',
                  folderExportBtn: 'Export JSON backup',
                  folderImportBtn: 'Import JSON backup',
                  folderExportDone: 'Exported folders backup (.json)',
                  folderImportDone: (n) => `Imported ${n} folder${n === 1 ? '' : 's'}`,
                  folderImportErr: 'Invalid JSON file',
                  debugGroup: '[GeminiFix] Usage Inspector',
                  debugAlert: (count, list, info) => `Parsed ${count} item(s): ${list || 'none'}\nDirect status: ${info}`,
              };
    }
    let IS_ZH = detectIsZh();
    let I18N = buildI18n(IS_ZH);
    function refreshI18n() {
        const nextZh = detectIsZh();
        if (nextZh !== IS_ZH) {
            IS_ZH = nextZh;
            I18N = buildI18n(IS_ZH);
            return true;
        }
        return false;
    }
    // --- Configuration & Storage Keys ---
    const CONFIG = {
        CACHE_TTL_MIN: 15,
        AUTO_REFRESH_MIN: 30,
        BG_SYNC_TIMEOUT_MS: 16000,
        USAGE_URL: 'https://gemini.google.com/usage',
        DEBUG: false,
    };
    const STORAGE_KEY = 'gfix_usage_snapshot_v3';
    const GQL_SIG_KEY = 'gfix_usage_gql_sig_v1';
    const DIAL_SIDE_KEY = 'gfix_dial_side_v1';
    const WIDE_MODE_KEY = 'gfix_wide_mode_v1';
    const CODE_LINES_KEY = 'gfix_code_max_lines_v1';
    const CTRL_ENTER_KEY = 'gfix_ctrl_enter_send_v1';
    const LOCK_SCROLL_KEY = 'gfix_anti_autoscroll_v1';
    const L3_KEEP_KEY = 'gfix_l3_keep_recent_v1';
    const SHOW_TOPRIGHT_KEY = 'gfix_show_topright_v1';
    const FOLDERS_KEY = 'gfix_sidebar_folders_v1';
    const LOCK_KEY = 'gfix_bg_sync_lock_v3';
    const BG_HASH_FLAG = 'gfix_bg_sync=1';
    const IS_IFRAME = window.self !== window.top;
    const isUsagePathname = (p = location.pathname) => /^\/(?:u\/\d+\/)?usage(?:\/|$)/.test(p);
    function detectValidBgSyncTab() {
        if (!isUsagePathname()) return false;
        const h = String(location.hash || '');
        if (!h.includes(BG_HASH_FLAG)) return false;
        const m = h.match(/(?:^|[#&])t=(\d{10,16})(?:&|$)/);
        const tabTs = m ? Number(m[1]) : 0;
        const lockTs = Number(GM_getValue(LOCK_KEY, 0));
        const fresh = tabTs > 0 && Math.abs(Date.now() - tabTs) <= 22000;
        const matchesLock = tabTs > 0 && lockTs > 0 && tabTs === lockTs;
        const inBackground = !document.hasFocus();
        try {
            history.replaceState(null, '', location.pathname + location.search);
        } catch (_e) {}
        return Boolean(fresh && matchesLock && inBackground);
    }
    const IS_BG_SYNC_TAB = detectValidBgSyncTab();
    const log = (...args) => {
        if (CONFIG.DEBUG) console.log('[GeminiFix]', ...args);
    };
    // --- DOM & SVG Icon Helpers ---
    function el(tag, props = {}, children = []) {
        const node = document.createElement(tag);
        for (const [k, v] of Object.entries(props)) {
            if (v === undefined || v === null) continue;
            if (k === 'className') node.className = v;
            else if (k === 'text') node.textContent = String(v);
            else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
            else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
            else if (k === 'dataset' && typeof v === 'object') Object.assign(node.dataset, v);
            else node.setAttribute(k, String(v));
        }
        for (const child of Array.isArray(children) ? children : [children]) {
            if (child === null || child === undefined || child === false) continue;
            node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
        }
        return node;
    }
    function svgIcon(paths, size = 20, viewBox = '0 0 24 24', fillMode = 'stroke') {
        const NS = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('width', String(size));
        svg.setAttribute('height', String(size));
        svg.setAttribute('viewBox', viewBox);
        svg.setAttribute('aria-hidden', 'true');
        if (fillMode === 'stroke') {
            svg.setAttribute('fill', 'none');
            svg.setAttribute('stroke', 'currentColor');
            svg.setAttribute('stroke-width', '1.8');
            svg.setAttribute('stroke-linecap', 'round');
            svg.setAttribute('stroke-linejoin', 'round');
        } else {
            svg.setAttribute('fill', 'currentColor');
        }
        for (const def of paths) {
            const shape = document.createElementNS(NS, def.tag || 'path');
            for (const [k, v] of Object.entries(def)) {
                if (k === 'tag') continue;
                shape.setAttribute(k, String(v));
            }
            svg.appendChild(shape);
        }
        return svg;
    }
    const ICONS = {
        studio: () =>
        svgIcon(
            [
                { tag: 'rect', x: 3.5, y: 4.5, width: 17, height: 4.2, rx: 1.2 },
                { d: 'M5 8.7v9.3a1.8 1.8 0 0 0 1.8 1.8h10.4a1.8 1.8 0 0 0 1.8-1.8V8.7' },
                { d: 'M9.5 13.2h5' },
            ],
            20
        ),
        moreVert: () =>
        svgIcon(
            [
                { tag: 'circle', cx: 12, cy: 5.5, r: 1.75 },
                { tag: 'circle', cx: 12, cy: 12, r: 1.75 },
                { tag: 'circle', cx: 12, cy: 18.5, r: 1.75 },
            ],
            20,
            '0 0 24 24',
            'fill'
        ),
        moreHoriz: () =>
        svgIcon(
            [
                { tag: 'circle', cx: 6, cy: 12, r: 1.5 },
                { tag: 'circle', cx: 12, cy: 12, r: 1.5 },
                { tag: 'circle', cx: 18, cy: 12, r: 1.5 },
            ],
            18,
            '0 0 24 24',
            'fill'
        ),
        arrowUp: () =>
        svgIcon(
            [
                { d: 'M12 19V5' },
                { d: 'm6.5 10.5 5.5-5.5 5.5 5.5' },
            ],
            15
        ),
        arrowDown: () =>
        svgIcon(
            [
                { d: 'M12 5v14' },
                { d: 'm6.5 13.5 5.5 5.5 5.5-5.5' },
            ],
            15
        ),
        toBottom: () =>
        svgIcon(
            [
                { d: 'M12 4.5v11.5' },
                { d: 'm7.5 11.5 4.5 4.5 4.5-4.5' },
                { d: 'M5.5 19.5h13' },
            ],
            15
        ),
        chevronUp: () => svgIcon([{ d: 'm18 15-6-6-6 6' }], 14),
        chevronsUp: () => svgIcon([{ d: 'm17 11-5-5-5 5' }, { d: 'm17 18-5-5-5 5' }], 14),
        search: () => svgIcon([{ tag: 'circle', cx: 11, cy: 11, r: 6.5 }, { d: 'm20 20-4.35-4.35' }], 14),
        wide: () => svgIcon([{ d: 'M8 7 3 12l5 5' }, { d: 'm16 7 5 5-5 5' }, { d: 'M3 12h18' }], 14),
        downloadMd: () => svgIcon([{ d: 'M12 4v11' }, { d: 'm7.5 11.5 4.5 4.5 4.5-4.5' }, { d: 'M4.5 19.5h15' }], 13),
        settings: () => svgIcon([{ tag: 'circle', cx: 12, cy: 12, r: 3 }, { d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z' }], 14),
        copyToInput: () => svgIcon([{ tag: 'rect', x: 9, y: 9, width: 11, height: 11, rx: 2 }, { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }], 13),
        clearText: () => svgIcon([{ d: 'M4 6h11' }, { d: 'M4 12h7' }, { d: 'M4 18h6' }, { d: 'm15 11 5 5' }, { d: 'm20 11-5 5' }], 16),
        clearFiles: () => svgIcon([{ d: 'M3 6h18' }, { d: 'M8 6V4h8v2' }, { d: 'M6 6l1 14h10l1-14' }, { d: 'M10 11v5' }, { d: 'M14 11v5' }], 15),
        clearAll: () => svgIcon([{ tag: 'circle', cx: 12, cy: 12, r: 8.5 }, { d: 'm15 9-6 6' }, { d: 'm9 9 6 6' }], 15),
        images: () => svgIcon([{ tag: 'rect', x: 3.5, y: 4.5, width: 17, height: 15, rx: 2 }, { tag: 'circle', cx: 8.5, cy: 9.5, r: 1.5 }, { d: 'm20.5 15.5-5-5L5 20' }], 16),
        library: () =>
        svgIcon(
            [
                { tag: 'rect', x: 4, y: 4, width: 6.5, height: 6.5, rx: 1.2 },
                { tag: 'rect', x: 13.5, y: 4, width: 6.5, height: 6.5, rx: 1.2 },
                { tag: 'rect', x: 4, y: 13.5, width: 6.5, height: 6.5, rx: 1.2 },
                { tag: 'rect', x: 13.5, y: 13.5, width: 6.5, height: 6.5, rx: 1.2 },
            ],
            16
        ),
        scheduled: () =>
        svgIcon(
            [
                { tag: 'circle', cx: 12, cy: 12, r: 8.5 },
                { d: 'M12 7.5V12l3 2' },
            ],
            16
        ),
        students: () =>
        svgIcon(
            [
                { d: 'M2.5 9.5 12 5l9.5 4.5L12 14 2.5 9.5Z' },
                { d: 'M6.5 11.5v4.3c0 1.4 2.5 2.7 5.5 2.7s5.5-1.3 5.5-2.7v-4.3' },
            ],
            16
        ),
        notebook: () =>
        svgIcon(
            [
                { d: 'M12 5v14' },
                { d: 'M5 12h14' },
            ],
            16
        ),
        folder: () => svgIcon([{ d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z' }], 14),
        folderPlus: () => svgIcon([{ d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z' }, { d: 'M12 10.5v5' }, { d: 'M9.5 13h5' }], 14),
        folderFilter: () => svgIcon([{ d: 'M4 6h16' }, { d: 'M7 12h10' }, { d: 'M10 18h4' }], 14),
    };
    if (IS_IFRAME) return;
    GM_addStyle(`
        mat-tooltip-component,
        .mdc-tooltip,
        .mdc-tooltip__surface,
        .mat-mdc-tooltip,
        .mat-mdc-tooltip-panel,
        .mat-tooltip,
        .mat-tooltip-panel,
        [role="tooltip"],
        .cdk-overlay-pane:has(> mat-tooltip-component),
        .cdk-overlay-pane:has(.mdc-tooltip),
        .cdk-overlay-pane:has([role="tooltip"]) {
            display: none !important;
            visibility: hidden !important;
            opacity: 0 !important;
            pointer-events: none !important;
            transform: scale(0) !important;
        }
    `);
    GM_addStyle(`
        :root {
            --gfix-menu-x: 172px;
            --gfix-menu-y: 10px;
            --gfix-more-x: 242px;
            --gfix-more-y: 62px;
            --gfix-icon-color: #c4c7c5;
        }
        html:not(.gfix-show-topright) div:has(> [data-test-id="studio-sidebar-button"]),
        html:not(.gfix-show-topright) div:has(> [data-test-id="conversation-actions-menu-icon-button"]) {
            pointer-events: none !important;
            background: transparent !important;
        }
        html:not(.gfix-show-topright) [data-test-id="studio-sidebar-button"] {
            position: fixed !important;
            left: -9999px !important;
            top: -9999px !important;
            opacity: 0 !important;
            pointer-events: none !important;
        }
        html:not(.gfix-show-topright) [data-test-id="conversation-actions-menu-icon-button"] {
            position: fixed !important;
            left: var(--gfix-menu-x) !important;
            top: var(--gfix-menu-y) !important;
            right: auto !important;
            width: 36px !important;
            height: 36px !important;
            opacity: 0 !important;
            pointer-events: none !important;
            z-index: -1 !important;
        }
                :root {
            --gfix-fab-toast-left: 50vw;
            --gfix-fab-toast-bottom: 112px;
        }
                [data-gfix-fab-toast="1"] {
            position: fixed !important;
            inset: auto !important;
            left: var(--gfix-fab-toast-left, 50vw) !important;
            bottom: var(--gfix-fab-toast-bottom, 112px) !important;
            right: auto !important;
            top: auto !important;
            transform: translateX(-50%) !important;
            translate: none !important;
            animation: none !important;
            --toast-swipe-movement-x: 0px !important;
            --toast-swipe-movement-y: 0px !important;
            --toast-offset-y: 0px !important;
            margin: 0 !important;
            z-index: 9995 !important;
            transition: opacity 0.2s ease !important;
        }
        [data-gfix-fab-toast="1"].gfix-toast-hide {
            opacity: 0 !important;
            pointer-events: none !important;
        }
        aside [role="status"]:has([data-luminous-snackbar-content]),
        aside [role="status"][data-type="default"],
        [data-luminous-snackbar-content],
        [data-gfix-fab-toast="1"] {
            display: none !important;
            visibility: hidden !important;
            opacity: 0 !important;
            pointer-events: none !important;
        }
:root {
            --gfix-toast-left: 50vw;
            --gfix-toast-bottom: 120px;
        }
        .cdk-overlay-pane[data-gfix-toast="1"] {
            position: fixed !important;
            left: var(--gfix-toast-left) !important;
            bottom: var(--gfix-toast-bottom) !important;
            right: auto !important;
            top: auto !important;
            transform: translateX(-50%) !important;
            z-index: 9995 !important;
            transition: opacity 0.2s ease !important;
        }
        .cdk-overlay-pane[data-gfix-toast="1"].gfix-toast-hide {
            opacity: 0 !important;
            pointer-events: none !important;
        }
.gfix-head-btn {
            width: 36px;
            height: 36px;
            border-radius: 50%;
            border: none;
            background: transparent;
            color: var(--gfix-composer-icon-color, #e3e3e3);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            padding: 0;
            transition: background-color 0.15s ease, color 0.15s ease, opacity 0.15s ease;
        }
        .gfix-head-btn:hover {
            background-color: rgba(255, 255, 255, 0.12);
            color: #ffffff;
        }
        body:not(.dark-theme) .gfix-head-btn {
            color: var(--gfix-composer-icon-color, #1f1f1f);
        }
        body:not(.dark-theme) .gfix-head-btn:hover {
            background-color: rgba(0, 0, 0, 0.07);
            color: #000000;
        }
        .gfix-head-btn.active {
            background-color: rgba(138, 180, 248, 0.18);
            color: #8ab4f8;
        }
        .gfix-head-btn.hidden {
            display: none !important;
        }
        [data-gfix-archived-nav="1"] {
            display: none !important;
        }
        [data-gfix-native-more-wrap="1"] {
            position: fixed !important;
            left: var(--gfix-more-x) !important;
            top: var(--gfix-more-y) !important;
            width: 32px !important;
            height: 32px !important;
            opacity: 0 !important;
            pointer-events: none !important;
            overflow: hidden !important;
            z-index: -1 !important;
        }
        #gfix-more-btn {
            position: absolute;
            right: 8px;
            top: 50%;
            transform: translateY(-50%);
            width: 28px;
            height: 28px;
            border-radius: 50%;
            border: none;
            background: transparent;
            color: var(--gfix-icon-color);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            z-index: 4;
            padding: 0;
            transition: background-color 0.15s ease, color 0.15s ease;
        }
        #gfix-more-btn:hover,
        #gfix-more-btn.open {
            background-color: rgba(255, 255, 255, 0.1);
            color: #e3e3e3;
        }
        body:not(.dark-theme) #gfix-more-btn:hover,
        body:not(.dark-theme) #gfix-more-btn.open {
            background-color: rgba(0, 0, 0, 0.07);
            color: #1f1f1f;
        }
        [data-gfix-newchat-row="1"] [data-test-id="new-chat-button"] {
            padding-right: 36px !important;
        }
        [data-gfix-hide-shortcut="1"],
        [data-test-id="new-chat-button"] kbd,
        [data-gfix-newchat-row="1"] kbd {
            display: none !important;
        }
        #gfix-more-popover {
            position: fixed;
            min-width: 168px;
            padding: 6px;
            border-radius: 12px;
            background: #28292c;
            border: 1px solid rgba(255, 255, 255, 0.12);
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
            color: #e3e3e3;
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            font-size: 13px;
            z-index: 9990;
            display: none;
            flex-direction: column;
            gap: 2px;
        }
        #gfix-more-popover.open {
            display: flex;
        }
        body:not(.dark-theme) #gfix-more-popover {
            background: #ffffff;
            border-color: rgba(0, 0, 0, 0.12);
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);
            color: #1f1f1f;
        }
        .gfix-pop-item {
            display: flex;
            align-items: center;
            gap: 10px;
            width: 100%;
            box-sizing: border-box;
            padding: 8px 10px;
            border: none;
            border-radius: 8px;
            background: transparent;
            color: inherit;
            font-size: 13px;
            text-align: left;
            cursor: pointer;
            transition: background-color 0.12s ease;
        }
        .gfix-pop-item:hover {
            background: rgba(255, 255, 255, 0.09);
        }
        body:not(.dark-theme) .gfix-pop-item:hover {
            background: rgba(0, 0, 0, 0.06);
        }
        .gfix-pop-sep {
            height: 1px;
            margin: 4px 6px;
            background: rgba(255, 255, 255, 0.1);
        }
        body:not(.dark-theme) .gfix-pop-sep {
            background: rgba(0, 0, 0, 0.08);
        }
        [data-chat-scrollport],
        [data-chat-scrollport] > div,
        [role="presentation"]:has(> [data-chat-scrollport]) {
            mask-image: none !important;
            -webkit-mask-image: none !important;
            --lumi-scroll-scrim-size: 0px !important;
        }
        html.gfix-in-chat [data-gfix-no-scrim="1"]:not([data-gfix-has-bgimg="1"]) {
            background-image: none !important;
            background-color: transparent !important;
            box-shadow: none !important;
            mask-image: none !important;
            -webkit-mask-image: none !important;
        }
        html.gfix-in-chat [data-gfix-no-scrim="1"]::before,
        html.gfix-in-chat [data-gfix-no-scrim="1"]::after {
            display: none !important;
            background: none !important;
            box-shadow: none !important;
        }
        button[aria-label*="发送" i],
        button[aria-label*="Send" i],
        [data-testid*="send" i] {
            display: inline-flex !important;
            visibility: visible !important;
            opacity: 1 !important;
            flex-shrink: 0 !important;
        }
        div[data-chat-composer-dock] > p,
        div[data-chat-composer-dock] > p + div[aria-hidden="true"],
        div[data-chat-composer-dock] > div[aria-hidden="true"]:last-child,
        [data-gfix-hide-native-scroll="1"],
        hallucination-disclaimer,
        .disclaimer-container,
        .bottom-disclaimer,
        [data-test-id="disclaimer"],
        [data-gfix-disclaimer="1"] {
            display: none !important;
            visibility: hidden !important;
            opacity: 0 !important;
            height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            pointer-events: none !important;
        }
        #gfix-dial-wrap {
            position: fixed;
            top: 50vh;
            transform: translateY(-50%);
            z-index: 55;
            display: none;
            flex-direction: column;
            align-items: center;
            gap: 8px;
            max-height: calc(100vh - 28px);
            opacity: 0.78;
            transition: opacity 0.18s ease, left 0.14s ease;
            user-select: none;
        }
        #gfix-sidenav-resizer {
            position: fixed;
            top: 0;
            width: 5px;
            height: 100vh;
            cursor: col-resize;
            z-index: 70;
            background: transparent;
            transition: background-color 0.15s ease;
        }
        #gfix-sidenav-resizer:hover,
        #gfix-sidenav-resizer.dragging {
            background: rgba(138, 180, 248, 0.45);
        }
        .cdk-overlay-pane:has(.mat-mdc-snack-bar-container),
        .cdk-overlay-pane:has(simple-snack-bar) {
            display: none !important;
        }
        #gfix-dial-wrap.visible {
            display: flex;
        }
        #gfix-dial-wrap:hover {
            opacity: 1;
        }
        #gfix-dial {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 2px;
            padding: 4px 2px;
            position: relative;
            max-height: calc(100vh - 110px);
            overflow-y: auto;
            scrollbar-width: none;
        }
        #gfix-dial::-webkit-scrollbar {
            display: none;
        }
        .gfix-tick-hit {
            display: flex;
            align-items: center;
            justify-content: center;
            height: 11px;
            padding: 0 3px;
            cursor: pointer;
            flex-shrink: 0;
        }
        .gfix-tick-bar {
            display: block;
            height: 2px;
            width: 10px;
            border-radius: 999px;
            background: rgba(227, 227, 227, 0.36);
            transition: width 0.16s ease, background-color 0.16s ease, height 0.16s ease;
        }
        body:not(.dark-theme) .gfix-tick-bar {
            background: rgba(31, 31, 31, 0.25);
        }
        .gfix-tick-hit.near .gfix-tick-bar {
            width: 14px;
            background: rgba(227, 227, 227, 0.58);
        }
        body:not(.dark-theme) .gfix-tick-hit.near .gfix-tick-bar {
            background: rgba(31, 31, 31, 0.48);
        }
        .gfix-tick-hit.active .gfix-tick-bar,
        .gfix-tick-hit:hover .gfix-tick-bar {
            width: 22px;
            height: 2.5px;
            background: #f1f3f4;
        }
        body:not(.dark-theme) .gfix-tick-hit.active .gfix-tick-bar,
        body:not(.dark-theme) .gfix-tick-hit:hover .gfix-tick-bar {
            background: #1f1f1f;
        }
        #gfix-dial-controls {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 4px;
        }
        .gfix-dial-btn {
            width: 24px;
            height: 24px;
            border-radius: 7px;
            border: 1px solid rgba(255, 255, 255, 0.08);
            background: rgba(255, 255, 255, 0.05);
            color: rgba(227, 227, 227, 0.85);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 0;
            cursor: pointer;
            transition: background-color 0.14s ease, color 0.14s ease, opacity 0.14s ease, border-color 0.14s ease;
        }
        .gfix-dial-btn:hover:not(:disabled) {
            background: rgba(255, 255, 255, 0.16);
            border-color: rgba(255, 255, 255, 0.22);
            color: #ffffff;
        }
        .gfix-dial-btn:disabled {
            opacity: 0.28;
            cursor: default;
        }
        body:not(.dark-theme) .gfix-dial-btn {
            background: rgba(0, 0, 0, 0.045);
            border-color: rgba(0, 0, 0, 0.1);
            color: #3c4043;
        }
        body:not(.dark-theme) .gfix-dial-btn:hover:not(:disabled) {
            background: rgba(0, 0, 0, 0.1);
            color: #1f1f1f;
        }
        #gfix-dial-preview {
            position: fixed;
            width: 320px;
            max-width: calc(100vw - 80px);
            padding: 12px 14px;
            border-radius: 14px;
            background: rgba(34, 35, 38, 0.96);
            border: 1px solid rgba(255, 255, 255, 0.12);
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.48);
            backdrop-filter: blur(10px);
            color: #e3e3e3;
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            pointer-events: none;
            z-index: 9980;
            opacity: 0;
            transform: translateX(-4px);
            transition: opacity 0.14s ease, transform 0.14s ease;
        }
        #gfix-dial-preview.show {
            opacity: 1;
            transform: translateX(0);
        }
        body:not(.dark-theme) #gfix-dial-preview {
            background: rgba(255, 255, 255, 0.97);
            border-color: rgba(0, 0, 0, 0.12);
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.14);
            color: #1f1f1f;
        }
        .gfix-dp-q {
            font-size: 13px;
            font-weight: 600;
            line-height: 1.4;
            margin-bottom: 5px;
            display: -webkit-box;
            -webkit-line-clamp: 1;
            -webkit-box-orient: vertical;
            overflow: hidden;
        }
        .gfix-dp-a {
            font-size: 12px;
            line-height: 1.45;
            color: rgba(196, 199, 197, 0.78);
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            overflow: hidden;
        }
        body:not(.dark-theme) .gfix-dp-a {
            color: #5f6368;
        }
        .gfix-dp-idx {
            display: inline-block;
            margin-right: 6px;
            padding: 0 5px;
            border-radius: 5px;
            background: rgba(255, 255, 255, 0.1);
            font-size: 10.5px;
            font-weight: 600;
            color: #8ab4f8;
            vertical-align: 1px;
        }
        body:not(.dark-theme) .gfix-dp-idx {
            background: rgba(26, 115, 232, 0.1);
            color: #1a73e8;
        }
        #gfix-usage-bar {
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            width: calc(100% - 20px);
            margin: 4px 10px 10px 10px;
            padding: 9px 11px;
            border-radius: 12px;
            background: rgba(255, 255, 255, 0.055);
            border: 1px solid rgba(255, 255, 255, 0.1);
            color: rgba(227, 227, 227, 0.92);
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            font-size: 11.5px;
            line-height: 1.35;
            user-select: none;
            flex-shrink: 0;
            cursor: pointer;
            transition: background 0.15s ease, border-color 0.15s ease;
        }
        #gfix-usage-bar:hover {
            background: rgba(255, 255, 255, 0.09);
            border-color: rgba(255, 255, 255, 0.18);
        }
        #gfix-usage-bar.gfix-light {
            background: rgba(0, 0, 0, 0.04);
            border-color: rgba(0, 0, 0, 0.1);
            color: #1f1f1f;
        }
        #gfix-usage-bar.gfix-light .gfix-u-actions,
        #gfix-usage-bar.gfix-light .gfix-u-reset,
        #gfix-usage-bar.gfix-light .gfix-u-empty,
        #gfix-usage-bar.gfix-light .gfix-u-btn {
            color: #5f6368;
        }
        .gfix-u-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            margin-bottom: 7px;
        }
        .gfix-u-title {
            display: flex;
            align-items: center;
            gap: 5px;
            font-weight: 600;
            font-size: 12px;
        }
        .gfix-u-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: #81c995;
            flex-shrink: 0;
        }
        .gfix-u-dot.loading {
            background: #8ab4f8;
            animation: gfix-pulse 1s infinite ease-in-out;
        }
        .gfix-u-dot.warn {
            background: #fdd663;
        }
        .gfix-u-actions {
            display: flex;
            align-items: center;
            gap: 4px;
            color: rgba(196, 199, 197, 0.72);
            font-size: 10.5px;
            font-variant-numeric: tabular-nums;
        }
        .gfix-u-btn {
            background: transparent;
            border: none;
            color: rgba(196, 199, 197, 0.72);
            cursor: pointer;
            padding: 1px 4px;
            border-radius: 4px;
            font-size: 12px;
            line-height: 1;
            text-decoration: none;
        }
        .gfix-u-btn:hover {
            color: inherit;
            background: rgba(128, 128, 128, 0.24);
        }
        .gfix-u-list {
            display: flex;
            flex-direction: column;
            gap: 7px;
        }
        .gfix-u-item {
            display: flex;
            flex-direction: column;
            gap: 3px;
        }
        .gfix-u-row {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            gap: 8px;
        }
        .gfix-u-label {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            font-size: 11.5px;
        }
        .gfix-u-val {
            flex-shrink: 0;
            font-variant-numeric: tabular-nums;
            font-weight: 600;
            font-size: 11.5px;
        }
        .gfix-u-track {
            width: 100%;
            height: 4px;
            border-radius: 999px;
            background: rgba(128, 128, 128, 0.25);
            overflow: hidden;
        }
        .gfix-u-fill {
            height: 100%;
            border-radius: 999px;
            transition: width 0.35s ease;
        }
        .gfix-u-reset {
            font-size: 10.5px;
            line-height: 1.35;
            color: rgba(196, 199, 197, 0.72);
            white-space: normal;
            overflow-wrap: anywhere;
            word-break: break-word;
        }
        .gfix-u-empty {
            font-size: 11px;
            line-height: 1.35;
            color: rgba(196, 199, 197, 0.72);
            white-space: normal;
            overflow-wrap: anywhere;
            word-break: break-word;
        }
        .gfix-u-mini {
            display: none;
            flex-direction: column;
            align-items: center;
            gap: 2px;
            font-size: 10.5px;
            font-weight: 600;
            font-variant-numeric: tabular-nums;
        }
        #gfix-usage-bar.gfix-compact {
            width: 44px;
            padding: 6px 4px;
            margin: 4px auto 8px auto;
            align-items: center;
            border-radius: 10px;
        }
        #gfix-usage-bar.gfix-compact .gfix-u-header,
        #gfix-usage-bar.gfix-compact .gfix-u-list,
        #gfix-usage-bar.gfix-compact .gfix-u-empty {
            display: none;
        }
        #gfix-usage-bar.gfix-compact .gfix-u-mini {
            display: flex;
        }
        @keyframes gfix-pulse {
            0%, 100% { opacity: 0.35; }
            50% { opacity: 1; }
        }
    `);
    GM_addStyle(`
        [data-gfix-fab-toast="1"] {
            position: fixed !important;
            top: auto !important;
            left: auto !important;
            right: var(--gfix-fab-toast-right, 24px) !important;
            bottom: var(--gfix-fab-toast-bottom, 96px) !important;
            transform: none !important;
            translate: none !important;
            animation: none !important;
            margin: 0 !important;
            z-index: 9999 !important;
        }
    `);
GM_addStyle(`
        [data-testid="chat-response-action-bar"] {
            margin-top: 8px !important;
            margin-bottom: 30px !important;
            padding-bottom: 12px !important;
        }
        section[data-test-id="model-response"]:last-of-type,
        section[data-test-id="model-response"]:last-of-type [data-testid="chat-response-action-bar"] {
            margin-bottom: 0px !important;
        }
    `);
GM_addStyle(`
        hallucination-disclaimer,
        .disclaimer-container,
        .bottom-disclaimer,
        [data-test-id="disclaimer"],
        [data-gfix-disclaimer="1"],
        [data-gfix-input-wrap="1"] > p,
        div[data-chat-composer-dock] > p {
            display: none !important;
            visibility: hidden !important;
            opacity: 0 !important;
            height: 0 !important;
            max-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: hidden !important;
            pointer-events: none !important;
        }
    `);
GM_addStyle(`
        [data-gfix-hide-native-scroll="1"],
        button[data-testid="back-to-bottom-fab"] {
            display: none !important;
            visibility: hidden !important;
            opacity: 0 !important;
            pointer-events: none !important;
        }
    `);
GM_addStyle(`
[data-gfix-code-collapsed="1"],
[data-gfix-prompt-collapsed="1"] {
    max-height: var(--gfix-code-max-h, 220px) !important;
    min-height: 0 !important;
    overflow-y: hidden !important;
    position: relative !important;
}
html.gfix-in-chat [data-testid="code-block"] pre,
html.gfix-in-chat [data-test-id="code-block"] pre,
html.gfix-in-chat code-block pre,
html.gfix-in-chat section[data-test-id="model-response"] pre,
html.gfix-in-chat [data-testid="code-block"] pre code,
html.gfix-in-chat [data-test-id="code-block"] pre code,
html.gfix-in-chat code-block pre code,
html.gfix-in-chat section[data-test-id="model-response"] pre code,
html.gfix-in-chat .cm-scroller .cm-content,
html.gfix-in-chat .cm-scroller .cm-line {
    white-space: pre-wrap !important;
    overflow-wrap: anywhere !important;
    word-break: break-word !important;
    max-width: 100% !important;
    box-sizing: border-box !important;
}
html.gfix-in-chat section[data-test-id="model-response"] [data-gfix-md-wrap="1"],
html.gfix-in-chat section[data-test-id="model-response"] .base-ui-disable-scrollbar:not([data-chat-scrollport]):has(pre),
html.gfix-in-chat section[data-test-id="model-response"] .base-ui-disable-scrollbar:not([data-chat-scrollport]):has(code) {
    width: 100% !important;
    max-width: 100% !important;
    min-width: 0 !important;
    overflow-x: auto !important;
    box-sizing: border-box !important;
}
html.gfix-in-chat section[data-test-id="model-response"] .base-ui-disable-scrollbar:not([data-chat-scrollport]) > div,
html.gfix-in-chat section[data-test-id="model-response"] [data-gfix-md-wrap="1"] > div,
html.gfix-in-chat section[data-test-id="model-response"] .base-ui-disable-scrollbar:not([data-chat-scrollport]) div:has(> pre),
html.gfix-in-chat section[data-test-id="model-response"] [data-gfix-md-wrap="1"] div:has(> pre) {
    min-width: 0 !important;
    max-width: 100% !important;
    width: 100% !important;
    flex: 1 1 0% !important;
    box-sizing: border-box !important;
}
html.gfix-in-chat section[data-test-id="model-response"] [data-gfix-md-wrap="1"] *:not(.gb-file-card-label):not(.gb-inline-progress-tool-title):not(.gb-inline-progress-tool-meta),
html.gfix-in-chat section[data-test-id="model-response"] .base-ui-disable-scrollbar:not([data-chat-scrollport]):not([data-gb-inline-progress="1"]):has(pre) pre:not([data-gb-file-cards-hidden="1"]),
html.gfix-in-chat section[data-test-id="model-response"] .base-ui-disable-scrollbar:not([data-chat-scrollport]):not([data-gb-inline-progress="1"]):has(pre) code {
    max-width: 100% !important;
    min-width: 0 !important;
    white-space: pre-wrap !important;
    overflow-wrap: anywhere !important;
    word-break: break-word !important;
    box-sizing: border-box !important;
}
.gfix-code-toggle-bar {
    position: sticky !important;
    left: 0 !important;
    display: flex !important;
    align-items: center !important;
    justify-content: center !important;
    width: var(--gfix-code-vis-w, 100%) !important;
    max-width: 100% !important;
    box-sizing: border-box !important;
    padding: 8px 16px !important;
    border-top: 1px solid rgba(255, 255, 255, 0.08);
    background: rgba(255, 255, 255, 0.025);
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}
body:not(.dark-theme) .gfix-code-toggle-bar {
    border-top-color: rgba(0, 0, 0, 0.08);
    background: rgba(0, 0, 0, 0.025);
}
.gfix-code-toggle-btn {
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.06);
    color: #c4c7c5;
    font-size: 12px;
    line-height: 1.2;
    padding: 5px 12px;
    border-radius: 999px;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
}
.gfix-code-toggle-btn:hover:not(:disabled) {
    background: rgba(138, 180, 248, 0.18);
    border-color: rgba(138, 180, 248, 0.45);
    color: #ffffff;
}
.gfix-code-toggle-btn:disabled,
.gfix-code-toggle-btn.is-generating {
    cursor: default;
    opacity: 0.72;
    pointer-events: none;
}
body:not(.dark-theme) .gfix-code-toggle-btn {
    border-color: rgba(0, 0, 0, 0.14);
    background: rgba(0, 0, 0, 0.04);
    color: #3c4043;
}
body:not(.dark-theme) .gfix-code-toggle-btn:hover:not(:disabled) {
    background: rgba(26, 115, 232, 0.12);
    border-color: rgba(26, 115, 232, 0.35);
    color: #1a73e8;
}
.gfix-code-toggle-bar.gfix-prompt-bar {
    border-top-color: rgba(255, 255, 255, 0.07);
    background: transparent;
    padding: 6px 8px 2px 8px !important;
}
body:not(.dark-theme) .gfix-code-toggle-bar.gfix-prompt-bar {
    background: transparent;
}
#gfix-float-collapse {
    position: fixed;
    left: 50vw;
    bottom: 112px;
    transform: translate(-50%, 8px);
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 6px 14px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.16);
    background: rgba(30, 31, 32, 0.88);
    backdrop-filter: blur(10px);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.42);
    color: #e3e3e3;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    font-size: 12px;
    font-weight: 500;
    line-height: 1.2;
    white-space: nowrap;
    cursor: pointer;
    z-index: 985;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.16s ease, transform 0.16s ease, background-color 0.15s ease, border-color 0.15s ease;
}
#gfix-float-collapse.show {
    opacity: 1;
    pointer-events: auto;
    transform: translate(-50%, 0);
}
#gfix-float-collapse:hover {
    background: rgba(48, 52, 58, 0.96);
    border-color: rgba(138, 180, 248, 0.5);
    color: #ffffff;
}
body:not(.dark-theme) #gfix-float-collapse {
    background: rgba(255, 255, 255, 0.92);
    border-color: rgba(0, 0, 0, 0.14);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.14);
    color: #1f1f1f;
}
body:not(.dark-theme) #gfix-float-collapse:hover {
    background: #ffffff;
    border-color: rgba(26, 115, 232, 0.45);
    color: #1a73e8;
}
#gfix-done-toast {
    position: fixed;
    left: 50vw;
    bottom: 112px;
    top: auto;
    right: auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: max-content;
    min-width: 0;
    max-width: calc(100vw - 40px);
    box-sizing: border-box;
    padding: 8px 18px;
    border-radius: 999px;
    background: #1e1f20;
    border: 1px solid rgba(255, 255, 255, 0.06);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.38);
    color: #e3e3e3;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    font-size: 14px;
    font-weight: 400;
    line-height: 1.35;
    white-space: nowrap;
    text-align: center;
    z-index: 988;
    pointer-events: none;
    opacity: 0;
    transform: translate(-50%, 6px);
    transition: opacity 0.18s ease, transform 0.18s ease;
}
#gfix-done-toast.show {
    opacity: 1;
    transform: translate(-50%, 0);
}
body:not(.dark-theme) #gfix-done-toast {
    background: #f0f4f9;
    border-color: rgba(0, 0, 0, 0.08);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.12);
    color: #1f1f1f;
}
`);
        // --- Code Block Auto-Collapse ---
    function getCodeMaxLines() {
        const raw = GM_getValue(CODE_LINES_KEY, 10);
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0) return 10;
        if (n === 0) return 0;
        return Math.max(3, Math.min(200, Math.round(n)));
    }
    function setCodeMaxLines(n) {
        const val = n <= 0 ? 0 : Math.max(3, Math.min(200, Math.round(n)));
        GM_setValue(CODE_LINES_KEY, val);
        reapplyAllCodeCollapseState();
        updateSettingsPopUI();
    }
    function reapplyAllCodeCollapseState() {
        const maxLines = getCodeMaxLines();
        const targets = findCodeBlockTargets();
        targets.forEach((target) => {
            const slot = mountCodeToggleBar(target);
            if (maxLines <= 0) {
                target.removeAttribute('data-gfix-code-collapsed');
                delete target.dataset.gfixCodeUserToggled;
                target.style.removeProperty('--gfix-code-max-h');
                if (slot.bar && !slot.bar.classList.contains('gfix-prompt-bar') && !slot.bar.classList.contains('gfix-code-exec-bar')) {
                    slot.bar.remove();
                }
                return;
            }
            const lines = Number(target.dataset.gfixLineCount || 0);
            if (lines > 0 && lines <= maxLines) {
                target.removeAttribute('data-gfix-code-collapsed');
                delete target.dataset.gfixCodeUserToggled;
                target.style.removeProperty('--gfix-code-max-h');
                if (slot.bar && !slot.bar.classList.contains('gfix-prompt-bar') && !slot.bar.classList.contains('gfix-code-exec-bar')) {
                    slot.bar.remove();
                }
                return;
            }
            if (!target.dataset.gfixCodeUserToggled) {
                target.setAttribute('data-gfix-code-collapsed', '1');
            }
        });
        patchCodeBlocksCollapse();
        patchMarkdownWrapContainers();
        requestAnimationFrame(updateFloatingCollapsePill);
    }
    function syncChatModeState() {
        const hasTurns = Boolean(
            document.querySelector('section[data-test-id="user-query"], [data-test-id="user-query"], section[data-test-id="model-response"], [data-test-id="model-response"]')
        );
        if (document.documentElement.classList.contains('gfix-in-chat') !== hasTurns) {
            document.documentElement.classList.toggle('gfix-in-chat', hasTurns);
        }
        if (!hasTurns) {
            document.querySelectorAll('[data-gfix-no-scrim], [data-gfix-has-bgimg], [data-gfix-composer-pill]').forEach((n) => {
                if (n.hasAttribute('data-gfix-no-scrim')) n.removeAttribute('data-gfix-no-scrim');
                if (n.hasAttribute('data-gfix-has-bgimg')) n.removeAttribute('data-gfix-has-bgimg');
                if (n.hasAttribute('data-gfix-composer-pill')) n.removeAttribute('data-gfix-composer-pill');
            });
        }
        return hasTurns;
    }
    function findCodeBlockTargets() {
        const results = [];
        const seen = new Set();
        const pushTarget = (target) => {
            if (!target || seen.has(target)) return;
            if (isGeminiBridgeNode(target) || isGbFilesCodeBlock(target)) {
                const slot = mountCodeToggleBar(target);
                if (slot.bar && !slot.bar.classList.contains('gfix-prompt-bar') && !slot.bar.classList.contains('gfix-code-exec-bar')) {
                    slot.bar.remove();
                }
                return;
            }
            if (target.closest('bard-sidenav, [data-test-id="side-nav"], #gfix-dial-wrap, #gfix-usage-bar, #gfix-more-popover, [data-chat-composer-dock], [contenteditable="true"]')) return;
            if (results.some((prev) => prev.contains(target) || target.contains(prev))) return;
            seen.add(target);
            results.push(target);
        };
        document.querySelectorAll('[data-testid="code-block"], [data-test-id="code-block"], code-block').forEach((block) => {
            const target =
                block.querySelector('.cm-scroller') ||
                block.querySelector('pre') ||
                block.querySelector('code')?.closest('div') ||
                block.querySelector('code');
            if (target && target !== block) pushTarget(target);
        });
        document.querySelectorAll('pre').forEach((pre) => pushTarget(pre));
        document.querySelectorAll('.cm-scroller').forEach((cm) => pushTarget(cm));
        return results;
    }
    function mountCodeToggleBar(target) {
        const card = target.closest('[data-testid="code-block"], [data-test-id="code-block"], code-block');
        let host = card;
        if (host) {
            const hs = getComputedStyle(host);
            if ((hs.display.includes('flex') && !hs.flexDirection.startsWith('column')) || host.querySelectorAll('pre, .cm-scroller').length > 1) {
                host = null;
            }
        }
        if (host) {
            let bar = Array.from(host.children).find((c) => c.classList && c.classList.contains('gfix-code-toggle-bar')) || null;
            host.querySelectorAll('.gfix-code-toggle-bar').forEach((oldBar) => {
                if (oldBar !== bar) oldBar.remove();
            });
            return { host, anchor: null, bar };
        }
        let anchor = target;
        let p = anchor.parentElement;
        while (p && !p.matches('article, section, main, [data-chat-scrollport]')) {
            const ps = getComputedStyle(p);
            const isRowFlex = ps.display.includes('flex') && !ps.flexDirection.startsWith('column');
            const isHScroll = ps.overflowX === 'auto' || ps.overflowX === 'scroll';
            if (isRowFlex || isHScroll) {
                anchor = p;
                p = p.parentElement;
            } else {
                break;
            }
        }
        const nextEl = anchor.nextElementSibling;
        const bar = nextEl && nextEl.classList && nextEl.classList.contains('gfix-code-toggle-bar') ? nextEl : null;
        return { host: null, anchor, bar };
    }
    function syncCodeToggleBarWidth(bar, target) {
        if (!bar) return;
        let p = bar.parentElement;
        let hScroller = null;
        while (p && p !== document.body) {
            const ps = getComputedStyle(p);
            if ((ps.overflowX === 'auto' || ps.overflowX === 'scroll') && p.clientWidth > 0) {
                hScroller = p;
                break;
            }
            p = p.parentElement;
        }
        if (hScroller) {
            const wVal = `${Math.round(hScroller.clientWidth)}px`;
            if (bar.style.getPropertyValue('--gfix-code-vis-w') !== wVal) {
                bar.style.setProperty('--gfix-code-vis-w', wVal);
            }
            return;
        }
        const card = target.closest('[data-testid="code-block"], [data-test-id="code-block"], code-block') || bar.parentElement;
        const visW = card ? Math.round(card.clientWidth) : 0;
        if (visW > 0 && bar.parentElement && bar.parentElement.scrollWidth > visW + 4) {
            const wVal = `${visW}px`;
            if (bar.style.getPropertyValue('--gfix-code-vis-w') !== wVal) {
                bar.style.setProperty('--gfix-code-vis-w', wVal);
            }
        } else if (bar.style.getPropertyValue('--gfix-code-vis-w')) {
            bar.style.removeProperty('--gfix-code-vis-w');
        }
    }
    function isCodeTargetGenerating(target) {
        const resp = target.closest('section[data-test-id="model-response"], [data-test-id="model-response"]');
        const lastSec = getLastModelResponse();
        if (resp && lastSec && resp !== lastSec) return false;
        if (isGeminiGenerating()) return true;
        if (!resp) return false;
        const hasActionBar = Boolean(resp.querySelector('[data-testid="chat-response-action-bar"]'));
        if (!hasActionBar && wasGenerating && Date.now() - lastGrowthTs < 3000) {
            return true;
        }
        return false;
    }
    function patchMarkdownWrapContainers() {
        if (!document.documentElement.classList.contains('gfix-in-chat')) return;
        document.querySelectorAll('section[data-test-id="model-response"]').forEach((sec) => {
            const hasMdHdr = Array.from(sec.querySelectorAll('span, div, button, h1, h2, h3')).some(
                (n) => (n.textContent || '').trim() === 'Markdown'
            );
            if (!hasMdHdr) return;
            sec.querySelectorAll('.base-ui-disable-scrollbar').forEach((sc) => {
                if (sc.hasAttribute('data-chat-scrollport') || sc.closest('bard-sidenav, [data-test-id="side-nav"]') || isGeminiBridgeNode(sc)) return;
                if (sc.getAttribute('data-gfix-md-wrap') !== '1') {
                    sc.setAttribute('data-gfix-md-wrap', '1');
                }
            });
        });
    }
    function patchCodeBlocksCollapse() {
        if (!document.documentElement.classList.contains('gfix-in-chat')) return;
        const targets = findCodeBlockTargets();
        targets.forEach((target) => {
            const codeEl = target.querySelector('.cm-content, code') || target;
            const rawText = (codeEl.innerText || codeEl.textContent || '').replace(/\r\n/g, '\n').replace(/\n$/, '');
            const textLines = rawText ? rawText.split('\n').length : 0;
            const domLineEls = codeEl.querySelectorAll('.cm-line, [class*="code-line"], [data-line]').length;
            const cs = getComputedStyle(codeEl);
            const ts = getComputedStyle(target);
            let lh = parseFloat(cs.lineHeight);
            if (!lh || Number.isNaN(lh)) {
                lh = (parseFloat(cs.fontSize) || 14) * 1.5;
            }
            const padY =
                (parseFloat(ts.paddingTop) || 0) +
                (parseFloat(ts.paddingBottom) || 0) +
                (codeEl !== target ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) : 0);
            const maxLinesCfg = getCodeMaxLines();
            if (maxLinesCfg <= 0) return;
            const max10H = Math.ceil(lh * maxLinesCfg + padY);
            const measuredH = Math.max(target.scrollHeight, codeEl.scrollHeight);
            const displayLines = textLines > 1 ? textLines : Math.max(domLineEls, Math.round(Math.max(0, measuredH - padY) / Math.max(12, lh)));
            const exceeds = displayLines > maxLinesCfg || measuredH > max10H + 14;
            if (!exceeds) return;
            const maxHVal = `${max10H}px`;
            if (target.style.getPropertyValue('--gfix-code-max-h') !== maxHVal) {
                target.style.setProperty('--gfix-code-max-h', maxHVal);
            }
            const slot = mountCodeToggleBar(target);
            let bar = slot.bar;
            let btn = bar ? bar.querySelector('.gfix-code-toggle-btn') : null;
            if (!bar) {
                btn = el('button', {
                    type: 'button',
                    className: 'gfix-code-toggle-btn',
                    onClick: (e) => {
                        e.stopPropagation();
                        if (btn.disabled) return;
                        const collapsed = target.getAttribute('data-gfix-code-collapsed') === '1';
                        target.dataset.gfixCodeUserToggled = '1';
                        if (collapsed) {
                            target.setAttribute('data-gfix-code-collapsed', '0');
                            updateCodeToggleLabel(target, btn, false);
                            syncCodeToggleBarWidth(bar, target);
                            requestAnimationFrame(updateFloatingCollapsePill);
                        } else {
                            collapseCodeTarget(target, btn, bar);
                        }
                    },
                });
                bar = el('div', { className: 'gfix-code-toggle-bar' }, [btn]);
                if (slot.host) {
                    slot.host.appendChild(bar);
                } else if (slot.anchor) {
                    slot.anchor.insertAdjacentElement('afterend', bar);
                }
            }
            syncCodeToggleBarWidth(bar, target);
            const targetGen = isCodeTargetGenerating(target);
            if ((targetGen || !target.dataset.gfixCodeUserToggled) && target.getAttribute('data-gfix-code-collapsed') !== '1') {
                target.setAttribute('data-gfix-code-collapsed', '1');
            }
            const lineStr = String(displayLines);
            if (target.dataset.gfixLineCount !== lineStr) {
                target.dataset.gfixLineCount = lineStr;
            }
            if (btn) updateCodeToggleLabel(target, btn, targetGen);
        });
    }
    function updateCodeToggleLabel(target, btn, isGenerating = false) {
        if (isGenerating) {
            if (!btn.disabled) btn.disabled = true;
            if (!btn.classList.contains('is-generating')) btn.classList.add('is-generating');
            if (btn.textContent !== I18N.generating) btn.textContent = I18N.generating;
            return;
        }
        if (btn.disabled) btn.disabled = false;
        if (btn.classList.contains('is-generating')) btn.classList.remove('is-generating');
        const lines = Number(target.dataset.gfixLineCount || 0);
        const collapsed = target.getAttribute('data-gfix-code-collapsed') === '1';
        const maxLinesCfg = getCodeMaxLines() || 10;
        const countPart = lines > maxLinesCfg ? I18N.linesCount(lines) : I18N.moreCode;
        const nextText = collapsed ? I18N.expandAll(countPart) : I18N.collapseCode(maxLinesCfg);
        if (btn.textContent !== nextText) {
            btn.textContent = nextText;
        }
    }
    const PROMPT_MAX_LINES = 10;
    function collapseCodeTarget(target, btn, bar) {
        target.dataset.gfixCodeUserToggled = '1';
        target.setAttribute('data-gfix-code-collapsed', '1');
        if (btn) updateCodeToggleLabel(target, btn, false);
        if (bar) syncCodeToggleBarWidth(bar, target);
        const card = target.closest('[data-testid="code-block"], [data-test-id="code-block"], code-block') || target;
        card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        requestAnimationFrame(updateFloatingCollapsePill);
    }
    function findNativePromptToggle(userSec) {
        for (const btn of userSec.querySelectorAll('button')) {
            if (btn.classList.contains('gfix-code-toggle-btn')) continue;
            const aria = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').trim();
            const txt = (btn.textContent || '').trim();
            const hasExpanded = btn.hasAttribute('aria-expanded');
            if (hasExpanded || /展开|收起|折叠|显示更多|显示更少|show\s*(more|less)|expand|collapse/i.test(`${aria} ${txt}`)) {
                return btn;
            }
        }
        return null;
    }
    function isNativePromptExpanded(btn) {
        if (!btn) return false;
        if (btn.getAttribute('aria-expanded') === 'true') return true;
        const label = `${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('title') || ''} ${btn.textContent || ''}`;
        return /收起|折叠|显示更少|show\s*less|collapse/i.test(label);
    }
    function updatePromptToggleLabel(target, btn) {
        const lines = Number(target.dataset.gfixPromptLineCount || 0);
        const collapsed = target.getAttribute('data-gfix-prompt-collapsed') === '1';
        const countPart = lines > PROMPT_MAX_LINES ? I18N.linesCount(lines) : I18N.morePrompt;
        const nextText = collapsed ? I18N.expandPrompt(countPart) : I18N.collapsePrompt(PROMPT_MAX_LINES);
        if (btn.textContent !== nextText) {
            btn.textContent = nextText;
        }
    }
    function collapsePromptTarget(target, btn, userSec) {
        target.dataset.gfixPromptUserToggled = '1';
        target.setAttribute('data-gfix-prompt-collapsed', '1');
        if (btn) updatePromptToggleLabel(target, btn);
        (userSec || target).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        requestAnimationFrame(updateFloatingCollapsePill);
    }
    // --- Long User Prompt Auto-Collapse ---
    function patchLongUserPrompts() {
        if (!document.documentElement.classList.contains('gfix-in-chat')) return;
        document.querySelectorAll('section[data-test-id="user-query"], [data-test-id="user-query"]').forEach((userSec) => {
            if (findNativePromptToggle(userSec)) return;
            const content = userSec.querySelector('[data-testid="user-prompt-content"]');
            if (!content) return;
            const rawText = (content.innerText || content.textContent || '').replace(/\r\n/g, '\n').trim();
            if (!rawText) return;
            const cs = getComputedStyle(content);
            let lh = parseFloat(cs.lineHeight);
            if (!lh || Number.isNaN(lh)) {
                lh = (parseFloat(cs.fontSize) || 15) * 1.5;
            }
            const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
            const maxH = Math.ceil(lh * PROMPT_MAX_LINES + padY);
            const textLines = rawText.split('\n').length;
            const estLines = Math.max(textLines, Math.round(Math.max(0, content.scrollHeight - padY) / Math.max(14, lh)));
            if (estLines <= PROMPT_MAX_LINES && content.scrollHeight <= maxH + 28) return;
            const maxHVal = `${maxH}px`;
            if (content.style.getPropertyValue('--gfix-code-max-h') !== maxHVal) {
                content.style.setProperty('--gfix-code-max-h', maxHVal);
            }
            const lineStr = String(estLines);
            if (content.dataset.gfixPromptLineCount !== lineStr) {
                content.dataset.gfixPromptLineCount = lineStr;
            }
            let bar = content.nextElementSibling;
            if (!bar || !bar.classList || !bar.classList.contains('gfix-prompt-bar')) {
                const btn = el('button', {
                    type: 'button',
                    className: 'gfix-code-toggle-btn',
                    onClick: (e) => {
                        e.stopPropagation();
                        const collapsed = content.getAttribute('data-gfix-prompt-collapsed') === '1';
                        content.dataset.gfixPromptUserToggled = '1';
                        if (collapsed) {
                            content.setAttribute('data-gfix-prompt-collapsed', '0');
                            updatePromptToggleLabel(content, btn);
                            requestAnimationFrame(updateFloatingCollapsePill);
                        } else {
                            collapsePromptTarget(content, btn, userSec);
                        }
                    },
                });
                bar = el('div', { className: 'gfix-code-toggle-bar gfix-prompt-bar' }, [btn]);
                content.insertAdjacentElement('afterend', bar);
            }
            if (!content.dataset.gfixPromptUserToggled && content.getAttribute('data-gfix-prompt-collapsed') !== '1') {
                content.setAttribute('data-gfix-prompt-collapsed', '1');
            }
            const btn = bar.querySelector('.gfix-code-toggle-btn');
            if (btn) updatePromptToggleLabel(content, btn);
        });
    }
    // --- Floating Collapse Pill & Run Panel Control ---
    let floatCollapseEl = null;
    let lastFloatSig = '';
    let floatPillActions = [];
    let lastExecCloseTs = 0;
    function initFloatingCollapsePill() {
        if (floatCollapseEl) return;
        floatCollapseEl = el('div', { id: 'gfix-float-collapse' });
        document.body.appendChild(floatCollapseEl);
    }
    function closeCodeExecSection(btn, respSec, immediateBar = null) {
        if (!btn || !btn.isConnected) return;
        const now = Date.now();
        if (now - lastExecCloseTs < 320) return;
        lastExecCloseTs = now;
        const expanded = btn.getAttribute('aria-expanded');
        if (expanded === 'false') {
            if (immediateBar && immediateBar.isConnected) immediateBar.remove();
            patchCodeExecCollapseBars();
            requestAnimationFrame(updateFloatingCollapsePill);
            return;
        }
        const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim();
        if (/^(?:显示代码|show\s*code)$/i.test(txt)) {
            if (immediateBar && immediateBar.isConnected) immediateBar.remove();
            patchCodeExecCollapseBars();
            requestAnimationFrame(updateFloatingCollapsePill);
            return;
        }
        const scroller = typeof getActiveChatScroller === 'function' ? getActiveChatScroller() : getScrollport();
        if (immediateBar && immediateBar.isConnected) {
            immediateBar.remove();
        }
        if (respSec) {
            respSec.querySelectorAll('.gfix-code-exec-bar').forEach((b) => b.remove());
        }
        btn.click();
        setTimeout(() => {
            if (btn.isConnected && btn.getAttribute('aria-expanded') === 'true') {
                btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
            }
            patchCodeExecCollapseBars();
            updateFloatingCollapsePill();
            setTimeout(() => {
                if (scroller && btn.isConnected) {
                    const br = btn.getBoundingClientRect();
                    if (br.top < 24 || br.top > window.innerHeight - 120) {
                        scroller.scrollTop = Math.max(0, Math.round(scroller.scrollTop + br.top - 76));
                    }
                }
                patchCodeExecCollapseBars();
                requestAnimationFrame(updateFloatingCollapsePill);
            }, 60);
        }, 35);
        setTimeout(() => {
            patchCodeExecCollapseBars();
            updateFloatingCollapsePill();
        }, 260);
        setTimeout(() => {
            patchCodeExecCollapseBars();
            updateFloatingCollapsePill();
        }, 550);
    }
    function findNativeCodeExecSections() {
        const results = [];
        const seenBtns = new Set();
        const isHideCodeBtn = (btn) => {
            if (!btn || btn.classList.contains('gfix-code-toggle-btn')) return false;
            const r = btn.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return false;
            const tid = (btn.getAttribute('data-testid') || btn.getAttribute('data-test-id') || '').toLowerCase();
            if (tid === 'toggle-code-button') {
                return btn.getAttribute('aria-expanded') === 'true';
            }
            const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim();
            const aria = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
            if (/^(?:隐藏代码|hide\s*code)$/i.test(txt) || /^(?:隐藏代码|hide\s*code)$/i.test(aria)) {
                return true;
            }
            if (btn.getAttribute('aria-expanded') === 'true' && /(?:隐藏代码|显示代码|hide\s*code|show\s*code)/i.test(`${txt} ${aria}`)) {
                return true;
            }
            return false;
        };
        document.querySelectorAll('button[data-testid="toggle-code-button"], button[data-test-id="toggle-code-button"], section[data-test-id="model-response"] button, [data-test-id="model-response"] button').forEach((btn) => {
            if (seenBtns.has(btn) || !isHideCodeBtn(btn)) return;
            const respSec = btn.closest('section[data-test-id="model-response"], [data-test-id="model-response"]');
            if (!respSec) return;
            seenBtns.add(btn);
            const panels = [];
            const seenEls = new Set();
            const addPanel = (node) => {
                if (!node || seenEls.has(node)) return;
                const r = node.getBoundingClientRect();
                if (r.height <= 10 || r.width <= 40) return;
                seenEls.add(node);
                panels.push(node);
            };
            const ctrlAttr = (btn.getAttribute('aria-controls') || '').trim();
            if (ctrlAttr) {
                for (const id of ctrlAttr.split(/\s+/)) {
                    if (!id) continue;
                    const targetEl = document.getElementById(id);
                    if (targetEl) addPanel(targetEl);
                }
            }
            if (panels.length === 0) {
                const iceBlock = btn.closest('[data-testid="ice-code-block"], [data-test-id="ice-code-block"]');
                if (iceBlock) {
                    addPanel(iceBlock);
                } else {
                    let cur = btn;
                    for (let depth = 0; depth < 5 && cur && cur !== respSec; depth++) {
                        let sib = cur.nextElementSibling;
                        while (sib && sib.classList && sib.classList.contains('gfix-code-exec-bar')) {
                            sib = sib.nextElementSibling;
                        }
                        if (sib && !sib.contains(btn) && sib.querySelector('pre, code-block, [data-testid="code-block"]')) {
                            addPanel(sib);
                            break;
                        }
                        cur = cur.parentElement;
                    }
                }
            }
            if (panels.length === 0) return;
            let top = Infinity;
            let bottom = -Infinity;
            let left = Infinity;
            let right = -Infinity;
            for (const p of panels) {
                const pr = p.getBoundingClientRect();
                if (pr.top < top) top = pr.top;
                if (pr.bottom > bottom) bottom = pr.bottom;
                if (pr.left < left) left = pr.left;
                if (pr.right > right) right = pr.right;
            }
            const rect = { top, bottom, left, right, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
            results.push({ respSec, btn, panels, lastPanel: panels[panels.length - 1], rect });
        });
        return results;
    }
    function patchCodeExecCollapseBars() {
        if (!document.documentElement.classList.contains('gfix-in-chat')) return;
        const sections = findNativeCodeExecSections();
        const activeBars = new Set();
        sections.forEach(({ respSec, btn, lastPanel, rect }) => {
            if (rect.height < 180 || !lastPanel) return;
            let bar = lastPanel.nextElementSibling && lastPanel.nextElementSibling.classList?.contains('gfix-code-exec-bar')
                ? lastPanel.nextElementSibling
                : Array.from(lastPanel.children).find((c) => c.classList && c.classList.contains('gfix-code-exec-bar')) || null;
            if (!bar) {
                const toggleBtn = el('button', {
                    type: 'button',
                    className: 'gfix-code-toggle-btn',
                    text: I18N.hideCodeShort,
                    onClick: (e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        closeCodeExecSection(btn, respSec, typeof bar !== 'undefined' ? bar : null);
                    },
                });
                bar = el('div', { className: 'gfix-code-toggle-bar gfix-code-exec-bar' }, [toggleBtn]);
                if (lastPanel.parentElement) {
                    lastPanel.insertAdjacentElement('afterend', bar);
                } else {
                    lastPanel.appendChild(bar);
                }
            } else {
                const toggleBtn = bar.querySelector('.gfix-code-toggle-btn');
                if (toggleBtn && toggleBtn.textContent !== I18N.hideCodeShort) {
                    toggleBtn.textContent = I18N.hideCodeShort;
                }
            }
            activeBars.add(bar);
        });
        document.querySelectorAll('.gfix-code-exec-bar').forEach((bar) => {
            if (!activeBars.has(bar)) bar.remove();
        });
    }
    function getComposerTopSafeEdge() {
        const dock = document.querySelector('[data-chat-composer-dock]');
        const pill = document.querySelector('[data-gfix-composer-pill="1"]');
        const dr = dock ? dock.getBoundingClientRect() : null;
        const pr = pill ? pill.getBoundingClientRect() : null;
        let topEdge =
            pr && pr.height > 0 && pr.top > 120
                ? pr.top
                : dr && dr.height > 0 && dr.top > 120
                ? dr.top
                : window.innerHeight - 98;
        const centerX =
            pr && pr.width > 120
                ? pr.left + pr.width / 2
                : dr && dr.width > 120
                ? dr.left + dr.width / 2
                : window.innerWidth / 2;
        const searchRoot = dock && dock.parentElement ? dock.parentElement : getChatArea() || document.body;
        if (searchRoot) {
            for (const btn of searchRoot.querySelectorAll('button, [role="button"]')) {
                if (isGeminiBridgeNode(btn) || btn.closest('#gfix-done-toast, #gfix-float-collapse, #gfix-dial-wrap, #gfix-search-pop, #gfix-more-popover, bard-sidenav, [data-test-id="side-nav"], article, [data-test-id="model-response"], [data-test-id="user-query"], [data-gfix-hide-native-scroll="1"], [data-gfix-composer-pill="1"], [data-gfix-answer-now]')) continue;
                const r = btn.getBoundingClientRect();
                if (r.width < 44 || r.width > 340 || r.height < 22 || r.height > 58) continue;
                if (r.bottom <= topEdge + 14 && r.top >= topEdge - 108 && Math.abs(r.left + r.width / 2 - centerX) <= 180) {
                    const txt = `${btn.textContent || ''} ${btn.getAttribute('aria-label') || ''}`.trim();
                    if (/立刻回答|立即回答|直接回答|跳过|answer\s*now|skip|respond\s*now|stop\s*thinking/i.test(txt) || r.width >= 68) {
                        if (r.top < topEdge) topEdge = r.top;
                    }
                }
            }
        }
        for (const host of document.querySelectorAll('[data-gemini-bridge-host="top"], [data-gemini-bridge-host="bottom"]')) {
            const hr = host.getBoundingClientRect();
            if (hr.width < 100 || hr.height < 12) continue;
            if (hr.top < 110 || hr.top >= topEdge) continue;
            if (hr.right < centerX - 240 || hr.left > centerX + 240) continue;
            const st = getComputedStyle(host);
            if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) continue;
            if (hr.top < topEdge) topEdge = hr.top;
        }
        return { topEdge, dr, pr };
    }
    function getClippedVisibleRect(node) {
        if (!node || !node.isConnected) return null;
        const base = node.getBoundingClientRect();
        if (base.width <= 1 || base.height <= 1) return null;
        let top = base.top;
        let bottom = base.bottom;
        let left = base.left;
        let right = base.right;
        let cur = node;
        while (cur && cur !== document.body && cur !== document.documentElement) {
            if (cur.getAttribute && (cur.getAttribute('aria-hidden') === 'true' || cur.hasAttribute('inert'))) {
                return null;
            }
            const st = getComputedStyle(cur);
            if (
                st.display === 'none' ||
                st.visibility === 'hidden' ||
                st.visibility === 'collapse' ||
                parseFloat(st.opacity) <= 0.01
            ) {
                return null;
            }
            if (cur !== node) {
                const ovY = st.overflowY || st.overflow || '';
                const ovX = st.overflowX || st.overflow || '';
                const ctn = st.contain || '';
                const clipsY = /hidden|clip|auto|scroll/.test(ovY) || /paint|strict|content/.test(ctn);
                const clipsX = /hidden|clip|auto|scroll/.test(ovX) || /paint|strict|content/.test(ctn);
                if (clipsY || clipsX) {
                    const cr = cur.getBoundingClientRect();
                    if (cr.height <= 1 || cr.width <= 1) return null;
                    if (clipsY) {
                        if (cr.top > top) top = cr.top;
                        if (cr.bottom < bottom) bottom = cr.bottom;
                    }
                    if (clipsX) {
                        if (cr.left > left) left = cr.left;
                        if (cr.right < right) right = cr.right;
                    }
                    if (bottom - top <= 1 || right - left <= 1) return null;
                }
            }
            cur = cur.parentElement;
        }
        const sp = getScrollport();
        if (sp && sp.contains(node)) {
            const sr = sp.getBoundingClientRect();
            if (sr.top > top) top = sr.top;
            if (sr.bottom < bottom) bottom = sr.bottom;
            if (sr.left > left) left = sr.left;
            if (sr.right < right) right = sr.right;
        }
        top = Math.max(0, top);
        bottom = Math.min(window.innerHeight, bottom);
        left = Math.max(0, left);
        right = Math.min(window.innerWidth, right);
        if (bottom - top <= 1 || right - left <= 1) return null;
        return {
            top,
            bottom,
            left,
            right,
            width: right - left,
            height: bottom - top,
            fullHeight: base.height,
        };
    }
    function updateFloatingCollapsePill() {
        if (!floatCollapseEl) return;
        if (!document.documentElement.classList.contains('gfix-in-chat')) {
            floatCollapseEl.classList.remove('show');
            lastFloatSig = '';
            floatPillActions = [];
            return;
        }
        const { topEdge } = getComposerTopSafeEdge();
        const viewTop = 16;
        const viewBottom = Math.round(topEdge - 10);
        const isVisibleCandidate = (rect, visibleBtnRects, minH = 220, minVis = 140) => {
            if (!rect) return 0;
            const totalH = rect.fullHeight || rect.height;
            if (totalH < minH) return 0;
            const visTop = Math.max(viewTop, rect.top);
            const visBottom = Math.min(viewBottom, rect.bottom);
            const visH = visBottom - visTop;
            if (visH < minVis) return 0;
            const btnList = Array.isArray(visibleBtnRects) ? visibleBtnRects : [visibleBtnRects];
            for (const bRect of btnList) {
                if (bRect && bRect.height > 0 && bRect.top >= viewTop + 4 && bRect.bottom <= viewBottom - 4) {
                    return 0;
                }
            }
            return visH;
        };
        let bestInner = null;
        const codeFoldEnabled = typeof getCodeMaxLines === 'function' ? getCodeMaxLines() > 0 : true;
        if (codeFoldEnabled) {
            document.querySelectorAll('[data-gfix-code-collapsed="0"]').forEach((target) => {
                const slot = mountCodeToggleBar(target);
                const bar = slot.bar;
                const btn = bar ? bar.querySelector('.gfix-code-toggle-btn') : null;
                if (!bar || !btn) return;
                const targetVis = getClippedVisibleRect(target);
                if (!targetVis || targetVis.height < 120) return;
                const card = target.closest('[data-testid="code-block"], [data-test-id="code-block"], code-block') || target;
                const r = getClippedVisibleRect(card);
                if (!r) return;
                const br = getClippedVisibleRect(bar);
                const visH = isVisibleCandidate(r, br, 240, 150);
                if (visH > 0 && (!bestInner || visH > bestInner.visH)) {
                    bestInner = {
                        key: 'code',
                        visH,
                        centerX: Math.round(r.left + r.width / 2),
                        label: I18N.collapseCodeShort,
                        action: () => collapseCodeTarget(target, btn, bar),
                    };
                }
            });
        }
        document.querySelectorAll('[data-gfix-prompt-collapsed="0"]').forEach((content) => {
            const userSec = content.closest('section[data-test-id="user-query"], [data-test-id="user-query"]') || content;
            const bar = content.nextElementSibling && content.nextElementSibling.classList?.contains('gfix-prompt-bar') ? content.nextElementSibling : null;
            const btn = bar ? bar.querySelector('.gfix-code-toggle-btn') : null;
            if (!bar || !btn) return;
            const r = getClippedVisibleRect(userSec);
            if (!r) return;
            const br = getClippedVisibleRect(bar);
            const visH = isVisibleCandidate(r, br, 240, 150);
            if (visH > 0 && (!bestInner || visH > bestInner.visH)) {
                bestInner = {
                    key: 'prompt',
                    visH,
                    centerX: Math.round(r.left + r.width / 2),
                    label: I18N.collapsePromptShort,
                    action: () => collapsePromptTarget(content, btn, userSec),
                };
            }
        });
        document.querySelectorAll('section[data-test-id="user-query"], [data-test-id="user-query"]').forEach((userSec) => {
            if (userSec.querySelector('[data-gfix-prompt-collapsed]')) return;
            const nativeBtn = findNativePromptToggle(userSec);
            if (!nativeBtn || !isNativePromptExpanded(nativeBtn)) return;
            const qr = getClippedVisibleRect(userSec);
            if (!qr) return;
            const br = getClippedVisibleRect(nativeBtn);
            const visH = isVisibleCandidate(qr, br, 240, 150);
            if (visH > 0 && (!bestInner || visH > bestInner.visH)) {
                bestInner = {
                    key: 'native-prompt',
                    visH,
                    centerX: Math.round(qr.left + qr.width / 2),
                    label: I18N.collapsePromptShort,
                    action: () => {
                        nativeBtn.click();
                        setTimeout(() => {
                            userSec.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                            requestAnimationFrame(updateFloatingCollapsePill);
                        }, 80);
                    },
                };
            }
        });
        if (!bestInner && getL3KeepRecent() > 0) {
            cachedTurns.forEach((turn) => {
                if (!turn || !turn.userEl || turn.userEl.dataset.gfixL3Expanded !== '1') return;
                const bar = turn.userEl.previousElementSibling;
                if (!bar || !bar.classList?.contains('gfix-l3-summary')) return;
                const uRect = getClippedVisibleRect(turn.userEl);
                const mRect = turn.modelEl ? getClippedVisibleRect(turn.modelEl) : null;
                if (!uRect && !mRect) return;
                const rects = [uRect, mRect].filter(Boolean);
                const combined = {
                    top: Math.min(...rects.map((x) => x.top)),
                    bottom: Math.max(...rects.map((x) => x.bottom)),
                    left: Math.min(...rects.map((x) => x.left)),
                    right: Math.max(...rects.map((x) => x.right)),
                    width: Math.max(...rects.map((x) => x.right)) - Math.min(...rects.map((x) => x.left)),
                    height: Math.max(...rects.map((x) => x.bottom)) - Math.min(...rects.map((x) => x.top)),
                    fullHeight: (uRect?.fullHeight || 0) + (mRect?.fullHeight || 0),
                };
                const barRect = getClippedVisibleRect(bar);
                const visH = isVisibleCandidate(combined, barRect, 260, 160);
                if (visH > 0 && (!bestInner || visH > bestInner.visH)) {
                    bestInner = {
                        key: 'l3-turn',
                        visH,
                        centerX: Math.round(combined.left + combined.width / 2),
                        label: I18N.l3CollapseBtn,
                        action: () => collapseL3Turn(turn),
                    };
                }
            });
        }
        let bestExec = null;
        findNativeCodeExecSections().forEach(({ respSec, btn, panels, lastPanel, rect }) => {
            const visiblePanelRects = panels.map((p) => getClippedVisibleRect(p)).filter(Boolean);
            if (visiblePanelRects.length === 0) return;
            const top = Math.min(...visiblePanelRects.map((x) => x.top));
            const bottom = Math.max(...visiblePanelRects.map((x) => x.bottom));
            const left = Math.min(...visiblePanelRects.map((x) => x.left));
            const right = Math.max(...visiblePanelRects.map((x) => x.right));
            const clippedExecRect = {
                top,
                bottom,
                left,
                right,
                width: Math.max(0, right - left),
                height: Math.max(0, bottom - top),
                fullHeight: rect.height,
            };
            const topBr = getClippedVisibleRect(btn);
            const botBar = lastPanel.nextElementSibling?.classList?.contains('gfix-code-exec-bar')
                ? lastPanel.nextElementSibling
                : lastPanel.querySelector('.gfix-code-exec-bar');
            const botBr = botBar ? getClippedVisibleRect(botBar) : null;
            const visH = isVisibleCandidate(clippedExecRect, [topBr, botBr], 200, 130);
            if (visH > 0 && (!bestExec || visH > bestExec.visH)) {
                bestExec = {
                    key: 'code-exec',
                    visH,
                    centerX: Math.round(clippedExecRect.left + clippedExecRect.width / 2),
                    label: I18N.hideCodeShort,
                    action: () => closeCodeExecSection(btn, respSec, botBar),
                };
            }
        });
        const items = [];
        if (bestInner) items.push(bestInner);
        if (bestExec) items.push(bestExec);
        if (items.length === 0) {
            floatCollapseEl.classList.remove('show');
            lastFloatSig = '';
            floatPillActions = [];
            return;
        }
        floatPillActions = items.map((it) => it.action);
        const sig = items.map((it) => `${it.key}:${it.label}`).join('|');
        if (sig !== lastFloatSig) {
            lastFloatSig = sig;
            floatCollapseEl.replaceChildren(
                ...items.map((it, idx) =>
                    el(
                        'button',
                        {
                            type: 'button',
                            className: it.key === 'code-exec' ? 'gfix-float-pill-btn gfix-pill-exec' : 'gfix-float-pill-btn',
                            dataset: { key: it.key },
                            onClick: (e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                const fn = floatPillActions[idx];
                                if (typeof fn === 'function') fn();
                            },
                        },
                        [it.key === 'code-exec' ? ICONS.chevronsUp() : ICONS.chevronUp(), el('span', { text: it.label })]
                    )
                )
            );
        }
        const centerX = items[0].centerX;
        const safeLeft = Math.max(96, Math.min(window.innerWidth - 96, centerX));
        let bottomPx = Math.max(76, Math.round(window.innerHeight - topEdge + 10));
        if (doneToastEl && doneToastEl.classList.contains('show')) {
            const tr = doneToastEl.getBoundingClientRect();
            if (tr.height > 0 && tr.top > 0) {
                bottomPx = Math.max(bottomPx, Math.round(window.innerHeight - tr.top + 8));
            } else {
                bottomPx += 38;
            }
        }
        floatCollapseEl.style.left = `${safeLeft}px`;
        floatCollapseEl.style.bottom = `${bottomPx}px`;
        floatCollapseEl.classList.add('show');
    }
    // --- Draft File Tracker & Copy-to-Input ---
    let draftTrackerStarted = false;
    let isInjectingDraftFiles = false;
    let draftAttachedFiles = [];
    const turnFilesMap = new WeakMap();
    const recentSubmittedFiles = [];
    function normPromptKey(str) {
        return String(str || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    }
    function recordDraftFiles(fileList) {
        if (isInjectingDraftFiles || !fileList || fileList.length === 0) return;
        const now = Date.now();
        for (const f of Array.from(fileList)) {
            if (!(f instanceof File)) continue;
            const dup = draftAttachedFiles.some(
                (item) =>
                    item.file.name === f.name &&
                    item.file.size === f.size &&
                    item.file.lastModified === f.lastModified &&
                    now - item.ts < 3000
            );
            if (!dup) draftAttachedFiles.push({ file: f, ts: now });
        }
        if (draftAttachedFiles.length > 20) {
            draftAttachedFiles = draftAttachedFiles.slice(-20);
        }
    }
    function getComposerEditor() {
        const dock = document.querySelector('[data-chat-composer-dock]');
        if (dock) {
            const ed = dock.querySelector('rich-textarea [contenteditable="true"], [contenteditable="true"][role="textbox"], [contenteditable="true"], textarea');
            if (ed) return ed;
        }
        return document.querySelector('rich-textarea [contenteditable="true"], [contenteditable="true"][role="textbox"]');
    }
    function snapshotDraftFilesOnSubmit() {
        if (draftAttachedFiles.length === 0) return;
        const ed = getComposerEditor();
        const textKey = normPromptKey(ed ? ed.innerText || ed.value || ed.textContent || '' : '');
        const files = draftAttachedFiles.map((x) => x.file);
        draftAttachedFiles = [];
        const entry = { textKey, files, ts: Date.now() };
        recentSubmittedFiles.unshift(entry);
        if (recentSubmittedFiles.length > 20) recentSubmittedFiles.pop();
        const prevCount = document.querySelectorAll('section[data-test-id="user-query"], [data-test-id="user-query"]').length;
        const bindToNewTurn = (attempt = 0) => {
            const secs = document.querySelectorAll('section[data-test-id="user-query"], [data-test-id="user-query"]');
            if (secs.length > prevCount) {
                const latestUser = secs[secs.length - 1];
                turnFilesMap.set(latestUser, files);
                return;
            }
            if (attempt < 8) setTimeout(() => bindToNewTurn(attempt + 1), 180);
        };
        setTimeout(() => bindToNewTurn(0), 120);
    }
    function initDraftFileTracker() {
        if (draftTrackerStarted) return;
        draftTrackerStarted = true;
        document.addEventListener(
            'change',
            (e) => {
                const t = e.target;
                if (t && t.tagName === 'INPUT' && t.type === 'file' && t.files && t.files.length > 0) {
                    recordDraftFiles(t.files);
                }
            },
            true
        );
        document.addEventListener(
            'drop',
            (e) => {
                if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    recordDraftFiles(e.dataTransfer.files);
                }
            },
            true
        );
        document.addEventListener(
            'paste',
            (e) => {
                const target = e.target;
                if (target && target.closest && target.closest('#gfix-search-pop')) return;
                if (e.clipboardData && e.clipboardData.files && e.clipboardData.files.length > 0) {
                    recordDraftFiles(e.clipboardData.files);
                }
            },
            true
        );
        document.addEventListener(
            'click',
            (e) => {
                const btn = e.target && e.target.closest ? e.target.closest('button') : null;
                if (!btn || !btn.closest('[data-chat-composer-dock]')) return;
                const aria = `${btn.getAttribute('aria-label') || ''} ${btn.getAttribute('title') || ''}`;
                if (/移除|删除|取消|清除|remove|delete|clear/i.test(aria) && draftAttachedFiles.length > 0) {
                    const chipText = (btn.parentElement?.textContent || '').trim();
                    const idx = chipText ? draftAttachedFiles.findIndex((x) => x.file.name && chipText.includes(x.file.name)) : -1;
                    if (idx !== -1) {
                        draftAttachedFiles.splice(idx, 1);
                    } else if (draftAttachedFiles.length === 1) {
                        draftAttachedFiles = [];
                    }
                }
            },
            true
        );
    }
    function extractPromptTextFromUserSec(userSec) {
        if (!userSec) return '';
        const content = userSec.querySelector('[data-testid="user-prompt-content"]');
        if (content) {
            return (content.innerText || content.textContent || '').replace(/\r\n/g, '\n').trim();
        }
        const clone = userSec.cloneNode(true);
        clone.querySelectorAll('button, .gfix-code-toggle-bar, .gfix-reedit-bar').forEach((n) => n.remove());
        return (clone.innerText || clone.textContent || '').replace(/\r\n/g, '\n').trim();
    }
    function gmFetchBlob(url, timeoutMs = 3500) {
        return new Promise((resolve) => {
            if (typeof GM_xmlhttpRequest !== 'function') {
                resolve(null);
                return;
            }
            try {
                GM_xmlhttpRequest({
                    method: 'GET',
                    url,
                    responseType: 'blob',
                    timeout: timeoutMs,
                    onload: (r) => {
                        if (r.status >= 200 && r.status < 300 && r.response && r.response.size > 0) {
                            resolve(r.response);
                        } else {
                            resolve(null);
                        }
                    },
                    onerror: () => resolve(null),
                    ontimeout: () => resolve(null),
                });
            } catch (_e) {
                resolve(null);
            }
        });
    }
    function getReactPropsOf(node) {
        if (!node) return null;
        const target = node.wrappedJSObject || node;
        try {
            const key = Object.keys(target).find((k) => k.startsWith('__reactProps'));
            if (key && target[key]) return target[key];
        } catch (_e) {}
        try {
            const key = Object.keys(node).find((k) => k.startsWith('__reactProps'));
            if (key && node[key]) return node[key];
        } catch (_e2) {}
        return null;
    }
    function getLexicalEditorOf(editor) {
        if (!editor) return null;
        try {
            if (editor.wrappedJSObject && editor.wrappedJSObject.__lexicalEditor) {
                return editor.wrappedJSObject.__lexicalEditor;
            }
        } catch (_e) {}
        try {
            if (editor.__lexicalEditor) return editor.__lexicalEditor;
        } catch (_e2) {}
        return null;
    }
    function dispatchLexicalCommandByType(editor, cmdType, payload) {
        const lex = getLexicalEditorOf(editor);
        if (!lex || typeof lex.dispatchCommand !== 'function' || !lex._commands) return false;
        try {
            for (const key of lex._commands.keys()) {
                if (key && key.type === cmdType) {
                    return Boolean(lex.dispatchCommand(key, payload));
                }
            }
        } catch (_e) {}
        return false;
    }
    async function extractSingleImgAsFile(img, idx) {
        const src = img.currentSrc || img.src;
        if (!src) return null;
        const hostBtn = img.closest('button, [role="button"]');
        const ariaRaw = (hostBtn?.getAttribute('aria-label') || img.alt || '').trim();
        const ariaClean = ariaRaw
            .replace(/^(?:View\s+image|查看图片|预览图片|Image)\s*/i, '')
            .replace(/[\\/:*?"<>|]+/g, '_')
            .trim()
            .slice(0, 64);
        let blob = null;
        try {
            const res = await fetch(src, { credentials: 'include' });
            if (res.ok) {
                const b = await res.blob();
                if (b && b.size > 0) blob = b;
            }
        } catch (_e) {}
        if (!blob && /^https?:/i.test(src)) {
            blob = await gmFetchBlob(src, 3500);
        }
        if (!blob && img.complete && img.naturalWidth > 0) {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth;
                canvas.height = img.naturalHeight;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.drawImage(img, 0, 0);
                    const b = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
                    if (b && b.size > 0) blob = b;
                }
            } catch (_e2) {}
        }
        if (!blob || blob.size === 0) return null;
        const mime = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/png';
        const ext = mime.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
        const fileName = ariaClean
            ? /\.[a-z0-9]{2,5}$/i.test(ariaClean)
                ? ariaClean
                : `${ariaClean}.${ext}`
            : `image_${idx}.${ext}`;
        const FileCtor = (PAGE_WIN && PAGE_WIN.File) || File;
        return new FileCtor([blob], fileName, { type: mime, lastModified: Date.now() });
    }
    async function extractDomImagesAsFiles(userSec) {
        if (!userSec) return [];
        const imgs = Array.from(userSec.querySelectorAll('img')).filter((img) => {
            if (img.closest('.gfix-reedit-bar, .gfix-code-toggle-bar, [data-testid="chat-response-action-bar"]')) return false;
            const r = img.getBoundingClientRect();
            const w = Math.max(r.width, img.naturalWidth || 0);
            const h = Math.max(r.height, img.naturalHeight || 0);
            return w >= 28 && h >= 28 && Boolean(img.currentSrc || img.src);
        });
        if (imgs.length === 0) return [];
        const settled = await Promise.all(imgs.map((img, i) => extractSingleImgAsFile(img, i + 1)));
        return settled.filter(Boolean);
    }
    function countComposerAttachments() {
        const dock = document.querySelector('[data-chat-composer-dock]');
        if (!dock) return 0;
        const removeBtns = findComposerAttachmentRemoveButtons(dock);
        if (removeBtns.length > 0) return removeBtns.length;
        const imgCount = dock.querySelectorAll('img').length;
        const chipCount = dock.querySelectorAll('[data-testid*="attachment" i], [data-testid*="file" i]').length;
        return imgCount + chipCount;
    }
    function clearLexicalEditorState(editor) {
        if (!editor) return false;
        if (dispatchLexicalCommandByType(editor, 'CLEAR_EDITOR_COMMAND', undefined)) {
            if (!(editor.innerText || editor.textContent || '').trim()) return true;
        }
        const lex = getLexicalEditorOf(editor);
        if (lex && typeof lex.parseEditorState === 'function' && typeof lex.setEditorState === 'function') {
            try {
                const emptyJson = JSON.stringify({
                    root: {
                        children: [
                            {
                                children: [],
                                direction: null,
                                format: '',
                                indent: 0,
                                type: 'paragraph',
                                version: 1,
                            },
                        ],
                        direction: null,
                        format: '',
                        indent: 0,
                        type: 'root',
                        version: 1,
                    },
                });
                const nextState = lex.parseEditorState(emptyJson);
                lex.setEditorState(nextState);
                return true;
            } catch (_e) {}
        }
        return false;
    }
    function insertTextIntoComposer(text) {
        const editor = getComposerEditor();
        if (!editor) return false;
        editor.focus();
        if (editor.tagName === 'TEXTAREA' || editor.tagName === 'INPUT') {
            const proto = Object.getPrototypeOf(editor);
            const desc = Object.getOwnPropertyDescriptor(proto, 'value');
            if (desc && desc.set) desc.set.call(editor, text);
            else editor.value = text;
            editor.dispatchEvent(new Event('input', { bubbles: true }));
            return true;
        }
        const lex = getLexicalEditorOf(editor);
        if (lex && typeof lex.parseEditorState === 'function' && typeof lex.setEditorState === 'function') {
            try {
                const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
                const paragraphs = lines.map((line) => ({
                    children: line
                        ? [
                              {
                                  detail: 0,
                                  format: 0,
                                  mode: 'normal',
                                  style: '',
                                  text: line,
                                  type: 'text',
                                  version: 1,
                              },
                          ]
                        : [],
                    direction: 'ltr',
                    format: '',
                    indent: 0,
                    type: 'paragraph',
                    version: 1,
                }));
                const state = lex.parseEditorState(
                    JSON.stringify({
                        root: {
                            children: paragraphs,
                            direction: 'ltr',
                            format: '',
                            indent: 0,
                            type: 'root',
                            version: 1,
                        },
                    })
                );
                lex.setEditorState(state);
                editor.focus();
                return true;
            } catch (_e) {}
        }
        try {
            const sel = window.getSelection();
            const range = document.createRange();
            range.selectNodeContents(editor);
            sel.removeAllRanges();
            sel.addRange(range);
            document.execCommand('insertText', false, text);
            if ((editor.innerText || editor.textContent || '').trim()) {
                return true;
            }
        } catch (_e) {}
        try {
            const DTCtor = (PAGE_WIN && PAGE_WIN.DataTransfer) || DataTransfer;
            const dt = new DTCtor();
            dt.setData('text/plain', text);
            editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
            if ((editor.innerText || editor.textContent || '').trim()) return true;
        } catch (_e2) {}
        editor.textContent = text;
        editor.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
        return true;
    }
    async function waitForAttachmentGrowth(beforeCount, maxMs = 750) {
        const start = Date.now();
        while (Date.now() - start < maxMs) {
            if (countComposerAttachments() > beforeCount) return true;
            await new Promise((r) => setTimeout(r, 60));
        }
        return countComposerAttachments() > beforeCount;
    }
    async function injectFilesIntoComposer(files) {
        if (!Array.isArray(files) || files.length === 0) return false;
        const dock = document.querySelector('[data-chat-composer-dock]');
        const pill = document.querySelector('[data-gfix-composer-pill="1"]') || dock;
        const editor = getComposerEditor();
        const beforeCount = countComposerAttachments();
        const DTCtor = (PAGE_WIN && PAGE_WIN.DataTransfer) || DataTransfer;
        const FileCtor = (PAGE_WIN && PAGE_WIN.File) || File;
        const pageFiles = files.map((f) => {
            try {
                if (f instanceof FileCtor) return f;
                return new FileCtor([f], f.name || 'attachment', { type: f.type || 'application/octet-stream', lastModified: f.lastModified || Date.now() });
            } catch (_e) {
                return f;
            }
        });
        const makeDT = (list) => {
            const dt = new DTCtor();
            for (const f of list) {
                try {
                    dt.items.add(f);
                } catch (_e) {}
            }
            return dt;
        };
        const findPasteHost = () => {
            let cur = editor;
            for (let d = 0; d < 12 && cur && cur !== document.body; d++) {
                const rp = getReactPropsOf(cur);
                if (rp && typeof rp.onPaste === 'function') return { node: cur, onPaste: rp.onPaste };
                cur = cur.parentElement;
            }
            return null;
        };
        isInjectingDraftFiles = true;
        try {
            const allInputs = Array.from((dock || document).querySelectorAll('input[type="file"]'));
            const orderedInputs = [
                ...allInputs.filter((i) => i.multiple && !i.accept),
                ...allInputs.filter((i) => i.multiple && i.accept),
                ...allInputs.filter((i) => !i.multiple && !i.accept),
                ...allInputs.filter((i) => !i.multiple && i.accept),
            ];
            const primaryInput = orderedInputs[0];
            if (primaryInput) {
                try {
                    const dt = makeDT(pageFiles);
                    const rawInp = primaryInput.wrappedJSObject || primaryInput;
                    try {
                        rawInp.value = '';
                    } catch (_e0) {}
                    try {
                        if (rawInp._valueTracker && typeof rawInp._valueTracker.setValue === 'function') {
                            rawInp._valueTracker.setValue('__gfix_reset_' + Date.now());
                        }
                    } catch (_e1) {}
                    rawInp.files = dt.files;
                    const rp = getReactPropsOf(primaryInput);
                    if (rp && typeof rp.onChange === 'function') {
                        try {
                            rp.onChange({
                                target: rawInp,
                                currentTarget: rawInp,
                                preventDefault() {},
                                stopPropagation() {},
                                persist() {},
                            });
                            if (await waitForAttachmentGrowth(beforeCount, 850)) return true;
                        } catch (_e2) {}
                    }
                    rawInp.dispatchEvent(new Event('change', { bubbles: true }));
                    if (await waitForAttachmentGrowth(beforeCount, 500)) return true;
                } catch (_e) {}
            }
            const pasteHost = findPasteHost();
            if (pasteHost) {
                try {
                    const dt = makeDT(pageFiles);
                    pasteHost.onPaste({
                        clipboardData: dt,
                        target: editor || pasteHost.node,
                        currentTarget: pasteHost.node,
                        preventDefault() {},
                        stopPropagation() {},
                        persist() {},
                    });
                    if (await waitForAttachmentGrowth(beforeCount, 600)) return true;
                } catch (_e) {}
            }
            if (editor) {
                try {
                    editor.focus();
                    const dt = makeDT(pageFiles);
                    const ClipCtor = (PAGE_WIN && PAGE_WIN.ClipboardEvent) || ClipboardEvent;
                    editor.dispatchEvent(new ClipCtor('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
                    if (await waitForAttachmentGrowth(beforeCount, 450)) return true;
                } catch (_e) {}
            }
            const dropTarget = pill || dock || editor;
            if (dropTarget) {
                try {
                    const dt = makeDT(pageFiles);
                    const DragCtor = (PAGE_WIN && PAGE_WIN.DragEvent) || DragEvent;
                    dropTarget.dispatchEvent(new DragCtor('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
                    dropTarget.dispatchEvent(new DragCtor('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
                    dropTarget.dispatchEvent(new DragCtor('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
                    if (await waitForAttachmentGrowth(beforeCount, 450)) return true;
                } catch (_e) {}
            }
        } finally {
            setTimeout(() => {
                isInjectingDraftFiles = false;
            }, 140);
        }
        return countComposerAttachments() > beforeCount;
    }
    function extractExpectedFileNamesFromUserSec(userSec) {
        const names = [];
        if (!userSec) return names;
        for (const btn of userSec.querySelectorAll('button, a, [role="button"]')) {
            if (btn.closest('.gfix-reedit-bar, .gfix-code-toggle-bar')) continue;
            const aria = (btn.getAttribute('aria-label') || '').trim();
            const m = aria.match(/^(?:View\s+file|查看文件|打开文件|View\s+attachment)\s+(.+)$/i);
            if (m && m[1]) {
                names.push(m[1].trim());
            }
        }
        return names;
    }
    let isCopyingTurn = false;
    async function copyStoppedTurnToComposer(userSec, triggerBtn) {
        if (!userSec || isCopyingTurn) return;
        isCopyingTurn = true;
        if (triggerBtn) triggerBtn.disabled = true;
        try {
            const text = extractPromptTextFromUserSec(userSec);
            const expectedNames = extractExpectedFileNamesFromUserSec(userSec);
            const domImgCount = userSec.querySelectorAll('img').length;
            const hasMediaWork = domImgCount > 0 || expectedNames.length > 0;
            if (hasMediaWork) {
                showBusyToast(I18N.copyingToInput);
            }
            if (text) {
                insertTextIntoComposer(text);
                syncComposerClearStack();
            }
            const files = [];
            const seenNames = new Set();
            if (expectedNames.length > 0) {
                const candidateLists = [turnFilesMap.get(userSec) || [], ...recentSubmittedFiles.map((x) => x.files || [])];
                for (const list of candidateLists) {
                    for (const f of list) {
                        if (f && expectedNames.includes(f.name) && !seenNames.has(f.name)) {
                            seenNames.add(f.name);
                            files.push(f);
                        }
                    }
                }
            }
            if (domImgCount > 0) {
                const domImgs = await extractDomImagesAsFiles(userSec);
                for (const imgFile of domImgs) {
                    const key = `${imgFile.name}|${imgFile.size}`;
                    if (!seenNames.has(key)) {
                        seenNames.add(key);
                        files.push(imgFile);
                    }
                }
            }
            const missingNonImageFiles = expectedNames.filter((n) => !files.some((f) => f.name === n));
            let attachedOk = false;
            if (files.length > 0) {
                attachedOk = await injectFilesIntoComposer(files);
                if (attachedOk) {
                    draftAttachedFiles = files.map((f) => ({ file: f, ts: Date.now() }));
                }
            }
            const editor = getComposerEditor();
            if (editor) {
                editor.focus();
                editor.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
            setTimeout(syncComposerClearStack, 80);
            if (files.length > 0 && attachedOk && missingNonImageFiles.length === 0) {
                showDoneToast(I18N.copiedToInputWithFiles(files.length), true);
            } else if (files.length > 0 && attachedOk && missingNonImageFiles.length > 0) {
                showDoneToast(I18N.copiedToInputPartialFiles(files.length, missingNonImageFiles.length), true);
            } else if (missingNonImageFiles.length > 0 || (files.length > 0 && !attachedOk)) {
                showDoneToast(I18N.copiedToInputTextOnlyWarn, true);
            } else {
                showDoneToast(I18N.copiedToInputDone, true);
            }
        } finally {
            isCopyingTurn = false;
            if (triggerBtn) triggerBtn.disabled = false;
        }
    }
    function findShowCodeToggleInModel(modelEl) {
        if (!modelEl) return null;
        return modelEl.querySelector('button[data-testid="toggle-code-button"], button[data-test-id="toggle-code-button"]');
    }
    function makeCopyToInputBtn(userSec) {
        const btn = el(
            'button',
            {
                type: 'button',
                className: 'gfix-reedit-btn',
                onClick: (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    const targetUser = btn._gfixUserEl && btn._gfixUserEl.isConnected ? btn._gfixUserEl : userSec;
                    copyStoppedTurnToComposer(targetUser, btn);
                },
            },
            [ICONS.copyToInput(), el('span', { text: I18N.copyToInputBtn })]
        );
        btn._gfixUserEl = userSec;
        return btn;
    }
    function patchStoppedTurnCopyButtons() {
        if (!document.documentElement.classList.contains('gfix-in-chat')) return;
        const turns = collectTurns();
        turns.forEach(({ userEl, modelEl }) => {
            if (!userEl) return;
            const showCodeBtn = findShowCodeToggleInModel(modelEl);
            const userBar = Array.from(userEl.children).find((c) => c.classList && c.classList.contains('gfix-reedit-bar')) || null;
            const modelBar = modelEl ? Array.from(modelEl.children).find((c) => c.classList && c.classList.contains('gfix-reedit-bar')) || null : null;
            if (showCodeBtn && showCodeBtn.parentElement) {
                const row = showCodeBtn.parentElement;
                if (row.getAttribute('data-gfix-showcode-row') !== '1') {
                    row.setAttribute('data-gfix-showcode-row', '1');
                }
                if (userBar) userBar.remove();
                if (modelBar) modelBar.remove();
                let btn = Array.from(row.children).find((c) => c.classList && c.classList.contains('gfix-reedit-btn')) || null;
                if (!btn) {
                    btn = makeCopyToInputBtn(userEl);
                    showCodeBtn.insertAdjacentElement('afterend', btn);
                } else {
                    btn._gfixUserEl = userEl;
                    if (showCodeBtn.nextElementSibling !== btn) {
                        showCodeBtn.insertAdjacentElement('afterend', btn);
                    }
                    const sp = btn.querySelector('span');
                    if (sp && sp.textContent !== I18N.copyToInputBtn) sp.textContent = I18N.copyToInputBtn;
                }
                return;
            }
            if (modelEl) {
                if (userBar) userBar.remove();
                let bar = modelBar;
                if (!bar) {
                    bar = el('div', { className: 'gfix-reedit-bar' }, [makeCopyToInputBtn(userEl)]);
                    modelEl.insertAdjacentElement('afterbegin', bar);
                } else {
                    const b = bar.querySelector('.gfix-reedit-btn');
                    if (b) b._gfixUserEl = userEl;
                    const sp = bar.querySelector('.gfix-reedit-btn span');
                    if (sp && sp.textContent !== I18N.copyToInputBtn) sp.textContent = I18N.copyToInputBtn;
                }
            } else {
                let bar = userBar;
                if (!bar) {
                    bar = el('div', { className: 'gfix-reedit-bar' }, [makeCopyToInputBtn(userEl)]);
                    userEl.appendChild(bar);
                } else {
                    const b = bar.querySelector('.gfix-reedit-btn');
                    if (b) b._gfixUserEl = userEl;
                    const sp = bar.querySelector('.gfix-reedit-btn span');
                    if (sp && sp.textContent !== I18N.copyToInputBtn) sp.textContent = I18N.copyToInputBtn;
                }
            }
        });
    }
    // --- Composer Clear Action Stack ---
    let composerClearStackEl = null;
    let clearTextBtnEl = null;
    let clearFilesBtnEl = null;
    let clearAllBtnEl = null;
    function findComposerExpandButton(dock) {
        if (!dock) return null;
        for (const btn of dock.querySelectorAll('button')) {
            if (btn.closest('#gfix-composer-clear-stack')) continue;
            const r = btn.getBoundingClientRect();
            if (r.width < 20 || r.height < 20) continue;
            const aria = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').trim();
            const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim();
            if (
                /expand\s*input|collapse\s*input|fullscreen|展开输入框|收起输入框|全屏/i.test(aria) ||
                /^(?:expand_content|collapse_content|open_in_full|close_fullscreen)$/i.test(txt)
            ) {
                return btn;
            }
        }
        return null;
    }
    function findComposerAttachmentRemoveButtons(dock) {
        if (!dock) return [];
        const results = [];
        for (const btn of dock.querySelectorAll('button')) {
            if (btn.closest('#gfix-composer-clear-stack')) continue;
            const r = btn.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const aria = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').trim();
            const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
            if (/^(?:remove|移除|删除)\s+\S/i.test(aria) || (txt === 'close' && /remove|移除|删除/i.test(aria))) {
                results.push(btn);
            }
        }
        return results;
    }
    function clearComposerTextOnly(silent = false) {
        const editor = getComposerEditor();
        if (!editor) return false;
        const before = (editor.innerText || editor.value || editor.textContent || '').trim();
        if (!before) return false;
        editor.focus();
        if (editor.tagName === 'TEXTAREA' || editor.tagName === 'INPUT') {
            const proto = Object.getPrototypeOf(editor);
            const desc = Object.getOwnPropertyDescriptor(proto, 'value');
            if (desc && desc.set) desc.set.call(editor, '');
            else editor.value = '';
            editor.dispatchEvent(new Event('input', { bubbles: true }));
            setTimeout(syncComposerClearStack, 40);
            if (!silent) showDoneToast(I18N.clearedTextDone, true);
            return true;
        }
        const clearedViaLexical = clearLexicalEditorState(editor);
        if (!clearedViaLexical || (editor.innerText || editor.textContent || '').trim()) {
            try {
                const sel = window.getSelection();
                const range = document.createRange();
                range.selectNodeContents(editor);
                sel.removeAllRanges();
                sel.addRange(range);
                editor.dispatchEvent(
                    new InputEvent('beforeinput', {
                        inputType: 'deleteContentBackward',
                        bubbles: true,
                        cancelable: true,
                    })
                );
                if ((editor.innerText || editor.textContent || '').trim()) {
                    document.execCommand('delete');
                }
            } catch (_e) {}
        }
        editor.focus();
        setTimeout(syncComposerClearStack, 50);
        setTimeout(syncComposerClearStack, 200);
        if (!silent) showDoneToast(I18N.clearedTextDone, true);
        return true;
    }
    async function clearComposerAttachmentsOnly(silent = false) {
        const dock = document.querySelector('[data-chat-composer-dock]');
        if (!dock) return 0;
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        let removed = 0;
        for (let step = 0; step < 30; step++) {
            const btns = findComposerAttachmentRemoveButtons(dock);
            if (btns.length === 0) break;
            btns[0].click();
            removed++;
            await sleep(50);
        }
        draftAttachedFiles = [];
        dock.querySelectorAll('input[type="file"]').forEach((inp) => {
            try {
                inp.value = '';
            } catch (_e) {}
        });
        setTimeout(syncComposerClearStack, 60);
        if (!silent && removed > 0) {
            showDoneToast(I18N.clearedFilesDone(removed), true);
        }
        return removed;
    }
    async function clearComposerAll() {
        const textCleared = clearComposerTextOnly(true);
        const removedFiles = await clearComposerAttachmentsOnly(true);
        if (textCleared || removedFiles > 0) {
            showDoneToast(I18N.clearedAllDone, true);
        }
        setTimeout(syncComposerClearStack, 60);
    }
    function initComposerClearStack() {
        if (composerClearStackEl) return;
        clearTextBtnEl = el(
            'button',
            {
                type: 'button',
                className: 'gfix-clear-btn',
                'aria-label': I18N.clearTextTitle,
                title: I18N.clearTextTitle,
                onClick: (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    clearComposerTextOnly(false);
                },
            },
            [ICONS.clearText()]
        );
        clearFilesBtnEl = el(
            'button',
            {
                type: 'button',
                className: 'gfix-clear-btn',
                'aria-label': I18N.clearFilesTitle,
                title: I18N.clearFilesTitle,
                onClick: (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    clearComposerAttachmentsOnly(false);
                },
            },
            [ICONS.clearFiles()]
        );
        clearAllBtnEl = el(
            'button',
            {
                type: 'button',
                className: 'gfix-clear-btn gfix-clear-all',
                'aria-label': I18N.clearAllTitle,
                title: I18N.clearAllTitle,
                onClick: (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    clearComposerAll();
                },
            },
            [ICONS.clearAll()]
        );
        composerClearStackEl = el('div', { id: 'gfix-composer-clear-stack' }, [clearTextBtnEl, clearFilesBtnEl, clearAllBtnEl]);
        document.body.appendChild(composerClearStackEl);
    }
    function syncComposerClearStack() {
        initComposerClearStack();
        if (!composerClearStackEl) return;
        const dock = document.querySelector('[data-chat-composer-dock]');
        if (!dock) {
            composerClearStackEl.classList.remove('show');
            return;
        }
        const expandBtn = findComposerExpandButton(dock);
        const ed = getComposerEditor();
        const hasText = Boolean(ed && (ed.innerText || ed.value || ed.textContent || '').trim());
        const hasFiles = findComposerAttachmentRemoveButtons(dock).length > 0;
        if (!expandBtn && !hasFiles) {
            composerClearStackEl.classList.remove('show');
            return;
        }
        let pill = document.querySelector('[data-gfix-composer-pill="1"]');
        if (!pill && ed) {
            let cur = ed.parentElement;
            for (let i = 0; i < 10 && cur && cur !== dock && cur !== document.body; i++) {
                const st = getComputedStyle(cur);
                const br = parseFloat(st.borderTopLeftRadius) || 0;
                const hasSolidBg =
                    st.backgroundColor &&
                    st.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
                    st.backgroundColor !== 'transparent' &&
                    !st.backgroundImage.includes('gradient');
                if (br >= 14 && hasSolidBg) pill = cur;
                cur = cur.parentElement;
            }
        }
        const pr = pill ? pill.getBoundingClientRect() : dock.getBoundingClientRect();
        if (!pr || pr.width < 120) {
            composerClearStackEl.classList.remove('show');
            return;
        }
        const bottomActionBtn = dock.querySelector(
            '[data-testid="send-button"], [data-test-id="send-button"], [data-testid="bard-mode-menu-button"], [data-test-id="bard-mode-menu-button"], button[aria-label*="Send" i], button[aria-label*="发送"], button[aria-label*="Stop" i], button[aria-label*="停止"]'
        );
        const br = bottomActionBtn ? bottomActionBtn.getBoundingClientRect() : null;
        const bottomRowTop = br && br.height > 0 && br.top > 0 ? br.top : pr.bottom - 48;
        const bottomRowH = br && br.height > 0 ? br.height : 36;
        let left = 0;
        let top = 0;
        const placeOnBottomToolbar = () => {
            if (pr.width < 220) return false;
            const midX = pr.left + pr.width * 0.45;
            let rightClusterLeft = br && br.width > 0 ? br.left : pr.right - 44;
            let leftClusterRight = pr.left + 48;
            for (const b of dock.querySelectorAll('button, [role="button"]')) {
                if (b.closest('#gfix-composer-clear-stack')) continue;
                const st = getComputedStyle(b);
                if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) continue;
                const r = b.getBoundingClientRect();
                if (r.width < 18 || r.height < 18) continue;
                if (r.top < bottomRowTop - 10 || r.bottom > pr.bottom + 6) continue;
                if (r.left >= midX) {
                    if (r.left < rightClusterLeft) rightClusterLeft = r.left;
                } else if (r.right <= midX + 60) {
                    if (r.right > leftClusterRight) leftClusterRight = r.right;
                }
            }
            if (rightClusterLeft - leftClusterRight < 108) return false;
            left = Math.round(rightClusterLeft - 106);
            top = Math.round(bottomRowTop + (bottomRowH - 32) / 2);
            return true;
        };
        if (!placeOnBottomToolbar()) {
            if (expandBtn) {
                const er = expandBtn.getBoundingClientRect();
                if (er.width >= 20 && er.height >= 20) {
                    left = Math.max(8, Math.round(er.left - 104));
                    top = Math.round(er.top + (er.height - 32) / 2);
                } else {
                    left = Math.max(8, Math.round(pr.right - 110));
                    top = Math.round(pr.top + 8);
                }
            } else {
                left = Math.max(8, Math.round(pr.right - 110));
                top = Math.round(pr.top + 8);
            }
        }
        composerClearStackEl.classList.add('horizontal');
        if (clearTextBtnEl) {
            clearTextBtnEl.setAttribute('aria-label', I18N.clearTextTitle);
            clearTextBtnEl.setAttribute('title', I18N.clearTextTitle);
            clearTextBtnEl.classList.toggle('dim', !hasText);
        }
        if (clearFilesBtnEl) {
            clearFilesBtnEl.setAttribute('aria-label', I18N.clearFilesTitle);
            clearFilesBtnEl.setAttribute('title', I18N.clearFilesTitle);
            clearFilesBtnEl.classList.toggle('dim', !hasFiles);
        }
        if (clearAllBtnEl) {
            clearAllBtnEl.setAttribute('aria-label', I18N.clearAllTitle);
            clearAllBtnEl.setAttribute('title', I18N.clearAllTitle);
            clearAllBtnEl.classList.toggle('dim', !hasText && !hasFiles);
        }
        composerClearStackEl.style.left = `${left}px`;
        composerClearStackEl.style.top = `${top}px`;
        composerClearStackEl.classList.add('show');
    }
    // --- Answer Now Button Repositioning ---
    function syncAnswerNowButtonPosition() {
        const dock = document.querySelector('[data-chat-composer-dock]');
        const pill = document.querySelector('[data-gfix-composer-pill="1"]');
        const modeBtn = dock ? dock.querySelector('[data-testid="bard-mode-menu-button"], [data-test-id="bard-mode-menu-button"]') : null;
        const searchRoot = (dock && dock.parentElement) || dock || getChatArea() || document.body;
        if (!searchRoot) return;
        const pr = pill ? pill.getBoundingClientRect() : dock ? dock.getBoundingClientRect() : null;
        if (!pr || pr.width < 120) return;
        let activeAnsBtn = null;
        for (const btn of searchRoot.querySelectorAll('button, [role="button"]')) {
            if (isGeminiBridgeNode(btn) || btn.closest('#gfix-done-toast, #gfix-float-collapse, #gfix-dial-wrap, #gfix-search-pop, #gfix-more-popover, #gfix-composer-clear-stack, bard-sidenav, [data-test-id="side-nav"], article, [data-test-id="model-response"], [data-test-id="user-query"], [data-gfix-composer-pill="1"]')) continue;
            const txt = `${btn.textContent || ''} ${btn.getAttribute('aria-label') || ''}`.replace(/\s+/g, ' ').trim();
            if (!/^(?:立刻回答|立即回答|直接回答|跳过|answer\s*now|skip|respond\s*now|stop\s*thinking)$/i.test(txt)) continue;
            const r = btn.getBoundingClientRect();
            if (r.width < 40 || r.height < 20) continue;
            activeAnsBtn = btn;
            break;
        }
        const host = activeAnsBtn
            ? (activeAnsBtn.parentElement && activeAnsBtn.parentElement !== dock && getComputedStyle(activeAnsBtn.parentElement).position === 'absolute'
                ? activeAnsBtn.parentElement
                : activeAnsBtn)
            : null;
        document.querySelectorAll('[data-gfix-answer-now]').forEach((old) => {
            if (old !== host) old.removeAttribute('data-gfix-answer-now');
        });
        if (!activeAnsBtn || !host) return;
        const mr = modeBtn ? modeBtn.getBoundingClientRect() : null;
        const targetRight = mr && mr.width > 0 ? mr.right : pr.right - 16;
        const safeTopEdge = Math.min(pr.top, getComposerTopSafeEdge().topEdge);
        const anchor = host.parentElement;
        const anchorStyle = anchor ? getComputedStyle(anchor) : null;
        const useAbs = Boolean(
            anchor &&
            anchor !== document.body &&
            anchorStyle &&
            anchorStyle.position !== 'static' &&
            anchorStyle.transform === 'none'
        );
        if (useAbs) {
            const ar = anchor.getBoundingClientRect();
            const rightVal = `${Math.max(8, Math.round(ar.right - targetRight))}px`;
            const bottomVal = `${Math.max(8, Math.round(ar.bottom - safeTopEdge + 10))}px`;
            if (document.documentElement.style.getPropertyValue('--gfix-ans-right') !== rightVal) {
                document.documentElement.style.setProperty('--gfix-ans-right', rightVal);
            }
            if (document.documentElement.style.getPropertyValue('--gfix-ans-bottom') !== bottomVal) {
                document.documentElement.style.setProperty('--gfix-ans-bottom', bottomVal);
            }
            if (host.getAttribute('data-gfix-answer-now') !== 'abs') {
                host.setAttribute('data-gfix-answer-now', 'abs');
            }
        } else {
            const hr = host.getBoundingClientRect();
            const leftVal = `${Math.max(Math.round(pr.left + 12), Math.min(window.innerWidth - hr.width - 12, Math.round(targetRight - hr.width)))}px`;
            const topVal = `${Math.max(16, Math.round(safeTopEdge - hr.height - 10))}px`;
            if (document.documentElement.style.getPropertyValue('--gfix-ans-left') !== leftVal) {
                document.documentElement.style.setProperty('--gfix-ans-left', leftVal);
            }
            if (document.documentElement.style.getPropertyValue('--gfix-ans-top') !== topVal) {
                document.documentElement.style.setProperty('--gfix-ans-top', topVal);
            }
            if (host.getAttribute('data-gfix-answer-now') !== 'fixed') {
                host.setAttribute('data-gfix-answer-now', 'fixed');
            }
        }
    }
    // --- Status & Completion Toast ---
    let doneToastEl = null;
    let doneToastDotEl = null;
    let doneToastTextEl = null;
    let doneToastTimer = 0;
    let persistentDoneDismissTimer = 0;
    let persistentDoneActive = false;
    let manualToastUntil = 0;
    function getActiveChatScroller() {
        const candidates = [
            getScrollport(),
            ...Array.from(document.querySelectorAll('.base-ui-disable-scrollbar, [data-chat-scrollport]')).filter(
                (n) => !n.closest('bard-sidenav, [data-test-id="side-nav"]')
            ),
        ].filter(Boolean);
        let best = null;
        for (const c of candidates) {
            if (c.scrollHeight > c.clientHeight + 4 && (!best || c.clientHeight > best.clientHeight)) {
                best = c;
            }
        }
        return best;
    }
    function isNearChatBottom(threshold = 56) {
        const scroller = getActiveChatScroller();
        if (scroller) {
            const dist = scroller.scrollHeight - (scroller.scrollTop + scroller.clientHeight);
            if (dist <= threshold) return true;
        }
        const latest = getLastModelResponse();
        const actionBar = latest ? latest.querySelector('[data-testid="chat-response-action-bar"]') : null;
        if (actionBar) {
            const dock = document.querySelector('[data-chat-composer-dock]');
            const dr = dock ? dock.getBoundingClientRect() : null;
            const bottomEdge = dr && dr.height > 0 && dr.top > 120 ? dr.top : window.innerHeight - 80;
            const br = actionBar.getBoundingClientRect();
            if (br.height > 0 && br.top >= 0 && br.bottom <= bottomEdge + 24) {
                return true;
            }
        }
        if (!scroller) return true;
        return false;
    }
    function ensureDoneToastEl() {
        if (!document.body) return false;
        if (!doneToastEl) {
            doneToastDotEl = el('span', { className: 'gfix-toast-dot' });
            doneToastTextEl = el('span', { text: '' });
            doneToastEl = el(
                'div',
                {
                    id: 'gfix-done-toast',
                    onClick: (e) => {
                        if (!persistentDoneActive) return;
                        e.stopPropagation();
                        scrollToChatBottom();
                        clearPersistentDoneToast(350);
                    },
                },
                [doneToastDotEl, doneToastTextEl]
            );
            document.body.appendChild(doneToastEl);
        }
        return true;
    }
    function positionDoneToast() {
        if (!doneToastEl) return;
        const { topEdge, dr, pr } = getComposerTopSafeEdge();
        const scroller = getScrollport();
        const sr = scroller ? scroller.getBoundingClientRect() : null;
        const anchorRect =
            pr && pr.width > 120
                ? pr
                : dr && dr.width > 120
                ? dr
                : sr && sr.width > 120
                ? sr
                : null;
        const left = anchorRect
            ? Math.round(anchorRect.left + anchorRect.width / 2)
            : Math.round(window.innerWidth / 2);
        const bottom = Math.max(72, Math.round(window.innerHeight - topEdge + 10));
        doneToastEl.style.top = 'auto';
        doneToastEl.style.right = 'auto';
        doneToastEl.style.left = `${left}px`;
        doneToastEl.style.bottom = `${bottom}px`;
    }
    function clearPersistentDoneToast(delayMs = 0) {
        if (!persistentDoneActive) return;
        if (persistentDoneDismissTimer) {
            clearTimeout(persistentDoneDismissTimer);
            persistentDoneDismissTimer = 0;
        }
        const finish = () => {
            persistentDoneActive = false;
            if (doneToastEl) {
                doneToastEl.classList.remove('is-persistent');
                if (!doneToastEl.classList.contains('is-generating') && Date.now() >= manualToastUntil) {
                    doneToastEl.classList.remove('show');
                }
            }
            requestAnimationFrame(updateFloatingCollapsePill);
        };
        if (delayMs > 0) {
            persistentDoneDismissTimer = setTimeout(() => {
                persistentDoneDismissTimer = 0;
                finish();
            }, delayMs);
        } else {
            finish();
        }
    }
    function checkPersistentDoneAtBottom() {
        if (!persistentDoneActive) return;
        if (isNearChatBottom(56)) {
            if (!persistentDoneDismissTimer) {
                clearPersistentDoneToast(420);
            }
        } else if (persistentDoneDismissTimer) {
            clearTimeout(persistentDoneDismissTimer);
            persistentDoneDismissTimer = 0;
        }
    }
    function showBusyToast(message) {
        if (!ensureDoneToastEl()) return;
        persistentDoneActive = false;
        if (persistentDoneDismissTimer) {
            clearTimeout(persistentDoneDismissTimer);
            persistentDoneDismissTimer = 0;
        }
        if (doneToastTimer) {
            clearTimeout(doneToastTimer);
            doneToastTimer = 0;
        }
        if (doneToastTextEl.textContent !== message) {
            doneToastTextEl.textContent = message;
        }
        doneToastEl.classList.remove('is-persistent');
        doneToastEl.classList.add('is-generating');
        positionDoneToast();
        doneToastEl.classList.add('show');
        requestAnimationFrame(updateFloatingCollapsePill);
    }
    function showGeneratingToast() {
        if (Date.now() < manualToastUntil) return;
        if (!ensureDoneToastEl()) return;
        persistentDoneActive = false;
        if (persistentDoneDismissTimer) {
            clearTimeout(persistentDoneDismissTimer);
            persistentDoneDismissTimer = 0;
        }
        if (doneToastTimer) {
            clearTimeout(doneToastTimer);
            doneToastTimer = 0;
        }
        if (doneToastTextEl.textContent !== I18N.responseGenerating) {
            doneToastTextEl.textContent = I18N.responseGenerating;
        }
        doneToastEl.classList.remove('is-persistent');
        doneToastEl.classList.add('is-generating');
        positionDoneToast();
        doneToastEl.classList.add('show');
        requestAnimationFrame(updateFloatingCollapsePill);
    }
    function hideGeneratingToast() {
        if (!doneToastEl || !doneToastEl.classList.contains('is-generating')) return;
        doneToastEl.classList.remove('is-generating');
        doneToastEl.classList.remove('show');
        requestAnimationFrame(updateFloatingCollapsePill);
    }
    function showDoneToast(message = I18N.responseDone, isManual = false) {
        if (!ensureDoneToastEl()) return;
        if (doneToastTimer) {
            clearTimeout(doneToastTimer);
            doneToastTimer = 0;
        }
        if (persistentDoneDismissTimer) {
            clearTimeout(persistentDoneDismissTimer);
            persistentDoneDismissTimer = 0;
        }
        doneToastEl.classList.remove('is-generating');
        if (isManual) {
            manualToastUntil = Date.now() + 2400;
            persistentDoneActive = false;
            doneToastEl.classList.remove('is-persistent');
            if (doneToastTextEl.textContent !== message) {
                doneToastTextEl.textContent = message;
            }
            positionDoneToast();
            doneToastEl.classList.add('show');
            doneToastTimer = setTimeout(() => {
                doneToastTimer = 0;
                if (doneToastEl && !doneToastEl.classList.contains('is-generating') && !persistentDoneActive) {
                    doneToastEl.classList.remove('show');
                    requestAnimationFrame(updateFloatingCollapsePill);
                }
            }, 2600);
            return;
        }
        const alreadyAtBottom = isNearChatBottom(56);
        if (doneToastTextEl.textContent !== message) {
            doneToastTextEl.textContent = message;
        }
        positionDoneToast();
        doneToastEl.classList.add('show');
        if (alreadyAtBottom) {
            persistentDoneActive = false;
            doneToastEl.classList.remove('is-persistent');
            doneToastTimer = setTimeout(() => {
                doneToastTimer = 0;
                if (doneToastEl && !doneToastEl.classList.contains('is-generating') && !persistentDoneActive) {
                    doneToastEl.classList.remove('show');
                    requestAnimationFrame(updateFloatingCollapsePill);
                }
            }, 2600);
        } else {
            persistentDoneActive = true;
            doneToastEl.classList.add('is-persistent');
        }
        requestAnimationFrame(updateFloatingCollapsePill);
    }
    let respWatcherStarted = false;
    let wasGenerating = false;
    let settleDoneTimer = 0;
    let lastNotifiedRespSig = '';
    let lastRoutePath = location.pathname;
    let lastUserSubmitTs = 0;
    let lastStopClickTs = 0;
    let lastGrowthTs = 0;
    let lastObservedSecEl = null;
    let lastObservedLen = 0;
    function getLastModelResponse() {
        const secs = document.querySelectorAll('section[data-test-id="model-response"]');
        return secs.length > 0 ? secs[secs.length - 1] : null;
    }
    // --- L2 Anti Auto-Scroll & Reading Lock ---
    function isAntiAutoScrollEnabled() {
        return GM_getValue(LOCK_SCROLL_KEY, true) !== false;
    }
    function syncAntiAutoScrollAttr() {
        const on = isAntiAutoScrollEnabled();
        if (on) {
            document.documentElement.setAttribute('data-gfix-anti-scroll', '1');
        } else {
            document.documentElement.removeAttribute('data-gfix-anti-scroll');
        }
    }
    function setAntiAutoScrollEnabled(enabled) {
        GM_setValue(LOCK_SCROLL_KEY, Boolean(enabled));
        syncAntiAutoScrollAttr();
        if (!enabled) {
            readingScrollLocked = false;
        }
        if (typeof updateSettingsPopUI === 'function') updateSettingsPopUI();
    }
    let readingScrollLocked = false;
    let lockedScrollTop = 0;
    let lastUserScrollGestureTs = 0;
    let scriptScrollingUntil = 0;
    let scrollGuardStarted = false;
    let pointerDownOnScroller = false;
    let lastObservedScrollTop = 0;
    function markScriptScroll(ms = 800) {
        scriptScrollingUntil = Math.max(scriptScrollingUntil, Date.now() + ms);
    }
    function isScriptScrolling() {
        return Date.now() < scriptScrollingUntil || Boolean(typeof isLoadingAllHistory !== 'undefined' && isLoadingAllHistory);
    }
    function resetReadingScrollLock() {
        readingScrollLocked = false;
        const sp = typeof getActiveChatScroller === 'function' ? getActiveChatScroller() : getScrollport();
        if (sp) {
            lockedScrollTop = sp.scrollTop;
            lastObservedScrollTop = sp.scrollTop;
        }
    }
    function patchScrollerAntiJump(scroller) {
        if (!scroller || scroller.__gfixAntiScrollPatched) return;
        scroller.__gfixAntiScrollPatched = true;
        try {
            const origScrollTo = scroller.scrollTo;
            if (typeof origScrollTo === 'function') {
                scroller.scrollTo = function (...args) {
                    if (
                        isAntiAutoScrollEnabled() &&
                        readingScrollLocked &&
                        !isScriptScrolling() &&
                        Date.now() - lastUserScrollGestureTs > 220
                    ) {
                        let targetTop = null;
                        if (typeof args[0] === 'object' && args[0] !== null && typeof args[0].top === 'number') {
                            targetTop = args[0].top;
                        } else if (typeof args[1] === 'number') {
                            targetTop = args[1];
                        }
                        if (targetTop !== null && targetTop > scroller.scrollTop + 36) {
                            return;
                        }
                    }
                    return origScrollTo.apply(this, args);
                };
            }
            const origScrollBy = scroller.scrollBy;
            if (typeof origScrollBy === 'function') {
                scroller.scrollBy = function (...args) {
                    if (
                        isAntiAutoScrollEnabled() &&
                        readingScrollLocked &&
                        !isScriptScrolling() &&
                        Date.now() - lastUserScrollGestureTs > 220
                    ) {
                        let deltaY = 0;
                        if (typeof args[0] === 'object' && args[0] !== null && typeof args[0].top === 'number') {
                            deltaY = args[0].top;
                        } else if (typeof args[1] === 'number') {
                            deltaY = args[1];
                        }
                        if (deltaY > 36) {
                            return;
                        }
                    }
                    return origScrollBy.apply(this, args);
                };
            }
        } catch (_e) {}
    }
    function initReadingScrollGuard() {
        if (scrollGuardStarted) return;
        scrollGuardStarted = true;
        syncAntiAutoScrollAttr();
        const markUserGesture = (e) => {
            const t = e && e.target;
            if (t && t.nodeType === 1 && (isGeminiBridgeNode(t) || (t.closest && t.closest('bard-sidenav, [data-test-id="side-nav"], #gfix-dial-wrap, #gfix-more-popover, #gfix-search-pop, #gfix-settings-pop, #gfix-export-pop')))) {
                return;
            }
            if (e && e.type === 'wheel' && Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
            lastUserScrollGestureTs = Date.now();
            const sp = typeof getActiveChatScroller === 'function' ? getActiveChatScroller() : getScrollport();
            if (sp) patchScrollerAntiJump(sp);
            if (e && e.type === 'wheel' && e.deltaY < 0 && sp) {
                const dist = sp.scrollHeight - (sp.scrollTop + sp.clientHeight);
                if (dist > 60) {
                    readingScrollLocked = true;
                    lockedScrollTop = sp.scrollTop;
                }
            }
        };
        document.addEventListener('wheel', markUserGesture, { passive: true, capture: true });
        document.addEventListener('touchmove', markUserGesture, { passive: true, capture: true });
        document.addEventListener(
            'pointerdown',
            (e) => {
                const sp = typeof getActiveChatScroller === 'function' ? getActiveChatScroller() : getScrollport();
                if (!sp) return;
                patchScrollerAntiJump(sp);
                const r = sp.getBoundingClientRect();
                if (e.clientX >= r.right - 26 && e.clientX <= r.right + 6 && e.clientY >= r.top && e.clientY <= r.bottom) {
                    pointerDownOnScroller = true;
                    lastUserScrollGestureTs = Date.now();
                }
            },
            { passive: true, capture: true }
        );
        window.addEventListener(
            'pointermove',
            () => {
                if (pointerDownOnScroller) lastUserScrollGestureTs = Date.now();
            },
            { passive: true }
        );
        window.addEventListener(
            'pointerup',
            () => {
                pointerDownOnScroller = false;
            },
            { passive: true }
        );
        document.addEventListener(
            'keydown',
            (e) => {
                if (/^(?:PageUp|PageDown|ArrowUp|ArrowDown|Home|End|Space| )$/.test(e.key)) {
                    const t = e.target;
                    if (t && t.closest && t.closest('[contenteditable="true"], textarea, input')) return;
                    lastUserScrollGestureTs = Date.now();
                }
            },
            { passive: true, capture: true }
        );
    }
    function handleChatScrollGuard(targetEl) {
        const sp = typeof getActiveChatScroller === 'function' ? getActiveChatScroller() : getScrollport();
        if (!sp) return;
        patchScrollerAntiJump(sp);
        if (targetEl && targetEl !== sp && targetEl !== document && targetEl !== document.documentElement && targetEl !== document.body) {
            return;
        }
        const curTop = sp.scrollTop;
        const dist = sp.scrollHeight - (curTop + sp.clientHeight);
        if (!isAntiAutoScrollEnabled() || isScriptScrolling()) {
            lockedScrollTop = curTop;
            lastObservedScrollTop = curTop;
            if (dist <= 48) readingScrollLocked = false;
            return;
        }
        const userActive = pointerDownOnScroller || Date.now() - lastUserScrollGestureTs <= 320;
        if (userActive) {
            if (dist <= 48) {
                readingScrollLocked = false;
            } else if (dist > 80 && curTop <= lastObservedScrollTop + 4) {
                readingScrollLocked = true;
            }
            lockedScrollTop = curTop;
            lastObservedScrollTop = curTop;
            return;
        }
        const isGenActive = Boolean(wasGenerating || isGeminiGenerating());
        const overIframe = Boolean(document.querySelector('iframe:hover'));
        const overGbHost = Boolean(document.querySelector('[data-gemini-bridge-host]:hover'));
        const gbClearance = sp.getAttribute('data-gb-chat-scroller') === '1' ? sp.style.getPropertyValue('--gb-chat-clearance') : '';
        const gbClearanceChanged = gbClearance !== gbLastClearanceVal;
        gbLastClearanceVal = gbClearance;
        if (!isGenActive || overIframe || overGbHost || gbClearanceChanged) {
            lockedScrollTop = curTop;
            lastObservedScrollTop = curTop;
            if (dist <= 48) readingScrollLocked = false;
            return;
        }
        if (readingScrollLocked) {
            if (curTop > lockedScrollTop + 24) {
                sp.scrollTop = lockedScrollTop;
                lastObservedScrollTop = lockedScrollTop;
                return;
            }
            if (curTop < lockedScrollTop) {
                lockedScrollTop = curTop;
            }
        }
        lastObservedScrollTop = sp.scrollTop;
    }
    // --- Generation State Watcher & Ctrl+Enter Handler ---
    function isVisibleActiveStopButton(btn) {
        if (!btn) return false;
        if (btn.disabled || btn.getAttribute('aria-disabled') === 'true' || btn.getAttribute('aria-hidden') === 'true') return false;
        const r = btn.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const st = getComputedStyle(btn);
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.08 || st.pointerEvents === 'none') return false;
        const aria = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').toLowerCase();
        const tid = (btn.getAttribute('data-testid') || btn.getAttribute('data-test-id') || '').toLowerCase();
        return /停止|stop\s*(generating|response|streaming|reply)?|^stop$/i.test(aria) || /(?:^|[-_])stop(?:$|[-_])/.test(tid);
    }
    function hasComposerStopButton() {
        const dock = document.querySelector('[data-chat-composer-dock]');
        if (!dock) return false;
        for (const btn of dock.querySelectorAll('button')) {
            if (btn.closest('article, [data-test-id="model-response"], [data-test-id="user-query"], [data-testid="code-block"], #gfix-dial-wrap, #gfix-input-actions')) continue;
            if (isVisibleActiveStopButton(btn)) return true;
        }
        return false;
    }
    function isLatestTurnStopped() {
        const userSecs = document.querySelectorAll('section[data-test-id="user-query"], [data-test-id="user-query"]');
        const lastUser = userSecs.length > 0 ? userSecs[userSecs.length - 1] : null;
        if (!lastUser) return false;
        if (lastUser.dataset.gfixStoppedTurn === '1') return true;
        const stopRe = /(?:你已停止此回答|已停止此回答|您已停止此回答|已停止生成|You stopped this response|Response stopped)/i;
        let sib = lastUser.nextElementSibling;
        for (let i = 0; i < 4 && sib; i++) {
            const txt = (sib.textContent || '').replace(/\s+/g, ' ').trim();
            if (txt.length <= 260 && stopRe.test(txt)) return true;
            sib = sib.nextElementSibling;
        }
        const parent = lastUser.parentElement;
        if (parent) {
            const m = parent.querySelector('[data-test-id="model-response"]');
            if (m && stopRe.test((m.textContent || '').replace(/\s+/g, ' ').trim())) return true;
        }
        return false;
    }
    function isGeminiGenerating() {
        const stopVisible = hasComposerStopButton();
        const userSecs = document.querySelectorAll('section[data-test-id="user-query"], [data-test-id="user-query"]');
        const modelSecs = document.querySelectorAll('section[data-test-id="model-response"], [data-test-id="model-response"]');
        const lastSec = modelSecs.length > 0 ? modelSecs[modelSecs.length - 1] : null;
        if (!stopVisible && isLatestTurnStopped()) {
            return false;
        }
        const recentLocalSubmit = Date.now() - lastUserSubmitTs < 10000;
        if (userSecs.length === 0 && modelSecs.length === 0) {
            return Boolean(recentLocalSubmit && stopVisible);
        }
        if (lastSec && (lastSec.getAttribute('aria-busy') === 'true' || lastSec.querySelector('[aria-busy="true"]'))) {
            return true;
        }
        if (userSecs.length > modelSecs.length) {
            if (stopVisible) return true;
            return Boolean(Date.now() - lastUserSubmitTs < 3500 && !isLatestTurnStopped());
        }
        const hasActionBar = Boolean(lastSec && lastSec.querySelector('[data-testid="chat-response-action-bar"]'));
        if (hasActionBar) {
            return Boolean(recentLocalSubmit && stopVisible);
        }
        return Boolean(stopVisible);
    }
    function checkResponseDoneState() {
        const curPath = location.pathname;
        const stopVisible = hasComposerStopButton();
        const generating = isGeminiGenerating();
        const secs = document.querySelectorAll('section[data-test-id="model-response"]');
        const lastSec = secs.length > 0 ? secs[secs.length - 1] : null;
        const curLen = lastSec ? (lastSec.textContent || '').length : 0;
        const hasActionBar = Boolean(lastSec && lastSec.querySelector('[data-testid="chat-response-action-bar"]'));
        if (curPath !== lastRoutePath) {
            lastRoutePath = curPath;
            lastObservedSecEl = lastSec;
            lastObservedLen = curLen;
            lastGrowthTs = 0;
            lastUserSubmitTs = 0;
            resetReadingScrollLock();
            clearPersistentDoneToast(0);
            historyLoadedPath = '';
            closeHistorySearch();
            closeSettingsPop();
            closeExportPop();
            if (!generating) {
                wasGenerating = false;
                hideGeneratingToast();
                if (settleDoneTimer) {
                    clearTimeout(settleDoneTimer);
                    settleDoneTimer = 0;
                }
            }
            return;
        }
        if (!stopVisible && isLatestTurnStopped()) {
            wasGenerating = false;
            lastUserSubmitTs = 0;
            lastGrowthTs = 0;
            if (settleDoneTimer) {
                clearTimeout(settleDoneTimer);
                settleDoneTimer = 0;
            }
            hideGeneratingToast();
            patchStoppedTurnCopyButtons();
            return;
        }
        if (generating) {
            wasGenerating = true;
            lastGrowthTs = Date.now();
            lastObservedSecEl = lastSec;
            lastObservedLen = curLen;
            if (settleDoneTimer) {
                clearTimeout(settleDoneTimer);
                settleDoneTimer = 0;
            }
            showGeneratingToast();
            patchCodeBlocksCollapse();
            syncAnswerNowButtonPosition();
            return;
        }
        const justSubmitted = Date.now() - lastUserSubmitTs < 2800;
        const activelyGrowing = Boolean(wasGenerating && lastSec && lastSec === lastObservedSecEl && curLen > lastObservedLen + 2);
        const isUnfinishedStreaming = Boolean(
            lastSec &&
            !hasActionBar &&
            !isLatestTurnStopped() &&
            (activelyGrowing || (justSubmitted && stopVisible))
        );
        lastObservedSecEl = lastSec;
        lastObservedLen = curLen;
        if (isUnfinishedStreaming) {
            wasGenerating = true;
            lastGrowthTs = Date.now();
            if (settleDoneTimer) {
                clearTimeout(settleDoneTimer);
                settleDoneTimer = 0;
            }
            showGeneratingToast();
            patchCodeBlocksCollapse();
            syncAnswerNowButtonPosition();
            return;
        }
        if (wasGenerating && lastSec && hasActionBar && !settleDoneTimer) {
            settleDoneTimer = setTimeout(() => {
                settleDoneTimer = 0;
                if (isGeminiGenerating()) return;
                const latest = getLastModelResponse();
                if (!latest || !latest.querySelector('[data-testid="chat-response-action-bar"]')) return;
                wasGenerating = false;
                lastUserSubmitTs = 0;
                patchCodeBlocksCollapse();
                patchCodeExecCollapseBars();
                const sig = `${location.pathname}|${document.querySelectorAll('section[data-test-id="model-response"]').length}|${(latest.textContent || '').length}`;
                if (sig === lastNotifiedRespSig) {
                    hideGeneratingToast();
                    return;
                }
                lastNotifiedRespSig = sig;
                showDoneToast(I18N.responseDone, false);
                setTimeout(() => refreshUsage(false), 2500);
            }, 450);
            return;
        }
        if (wasGenerating && !generating && Date.now() - lastGrowthTs > 1400) {
            wasGenerating = false;
            lastUserSubmitTs = 0;
            hideGeneratingToast();
            patchCodeBlocksCollapse();
        }
    }
    function isCtrlEnterSendEnabled() {
        return Boolean(GM_getValue(CTRL_ENTER_KEY, false));
    }
    function setCtrlEnterSendEnabled(enabled) {
        GM_setValue(CTRL_ENTER_KEY, Boolean(enabled));
        updateSettingsPopUI();
    }
    function findVisibleComposerSendBtn() {
        const dock = document.querySelector('[data-chat-composer-dock]');
        if (!dock) return null;
        if (hasComposerStopButton()) return null;
        for (const btn of dock.querySelectorAll('button')) {
            if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') continue;
            if (isVisibleActiveStopButton(btn)) continue;
            const r = btn.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const st = getComputedStyle(btn);
            if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.08) continue;
            const aria = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').toLowerCase();
            const tid = (btn.getAttribute('data-testid') || btn.getAttribute('data-test-id') || '').toLowerCase();
            if (/停止|stop|cancel|中止|取消/i.test(`${aria} ${tid}`)) continue;
            if (/发送|send|提交|submit/i.test(aria) || /send/i.test(tid)) {
                return btn;
            }
        }
        return null;
    }
    let isSyntheticShiftEnter = false;
    function insertNewlineInEditor(editor) {
        if (!editor) return;
        if (editor !== document.activeElement && !editor.contains(document.activeElement)) {
            editor.focus();
        }
        if (editor.tagName === 'TEXTAREA' || editor.tagName === 'INPUT') {
            const start = editor.selectionStart ?? editor.value.length;
            const end = editor.selectionEnd ?? editor.value.length;
            const nextVal = editor.value.slice(0, start) + '\n' + editor.value.slice(end);
            const proto = Object.getPrototypeOf(editor);
            const desc = Object.getOwnPropertyDescriptor(proto, 'value');
            if (desc && desc.set) desc.set.call(editor, nextVal);
            else editor.value = nextVal;
            editor.selectionStart = editor.selectionEnd = start + 1;
            editor.dispatchEvent(new Event('input', { bubbles: true }));
            return;
        }
        const lex = getLexicalEditorOf(editor);
        if (lex) {
            if (dispatchLexicalCommandByType(editor, 'INSERT_PARAGRAPH_COMMAND', undefined)) return;
            if (dispatchLexicalCommandByType(editor, 'INSERT_LINE_BREAK_COMMAND', false)) return;
            return;
        }
        try {
            document.execCommand('insertLineBreak');
        } catch (_e) {}
    }
    function initResponseDoneWatcher() {
        if (respWatcherStarted) return;
        respWatcherStarted = true;
        initDraftFileTracker();
        initReadingScrollGuard();
        window.addEventListener(
            'keydown',
            (e) => {
                if (isSyntheticShiftEnter) return;
                if (document.documentElement.getAttribute('data-gb-activating-mention') === '1') return;
                if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
                const t = e.target;
                const editor =
                    t && t.closest
                        ? t.closest('[data-chat-composer-dock] [contenteditable="true"], [data-chat-composer-dock] textarea, rich-textarea [contenteditable="true"], [contenteditable="true"][role="textbox"]')
                        : null;
                if (!editor) return;
                if (isCtrlEnterSendEnabled()) {
                    if (e.ctrlKey || e.metaKey) {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        e.stopPropagation();
                        if (hasComposerStopButton()) return;
                        const sendBtn = findVisibleComposerSendBtn();
                        if (sendBtn) {
                            lastUserSubmitTs = Date.now();
                            resetReadingScrollLock();
                            snapshotDraftFilesOnSubmit();
                            sendBtn.click();
                        }
                        return;
                    }
                    if (!e.shiftKey && !e.altKey) {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                        e.stopPropagation();
                        insertNewlineInEditor(editor);
                        return;
                    }
                    return;
                }
                if (e.shiftKey) return;
                if (hasComposerStopButton()) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    e.stopPropagation();
                    insertNewlineInEditor(editor);
                    return;
                }
                lastUserSubmitTs = Date.now();
                resetReadingScrollLock();
                snapshotDraftFilesOnSubmit();
            },
            true
        );
        window.addEventListener(
            'keypress',
            (e) => {
                if (isSyntheticShiftEnter) return;
                if (document.documentElement.getAttribute('data-gb-activating-mention') === '1') return;
                if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
                if (!isCtrlEnterSendEnabled() && !hasComposerStopButton()) return;
                const t = e.target;
                const editor =
                    t && t.closest
                        ? t.closest('[data-chat-composer-dock] [contenteditable="true"], [data-chat-composer-dock] textarea, rich-textarea [contenteditable="true"], [contenteditable="true"][role="textbox"]')
                        : null;
                if (!editor) return;
                if (!e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    e.stopPropagation();
                }
            },
            true
        );
        document.addEventListener(
            'click',
            (e) => {
                const btn = e.target && e.target.closest ? e.target.closest('button') : null;
                if (!btn) return;
                const aria = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').toLowerCase();
                const tid = (btn.getAttribute('data-testid') || btn.getAttribute('data-test-id') || '').toLowerCase();
                if (tid === 'toggle-code-button' || /^(?:隐藏代码|显示代码|hide\s*code|show\s*code)$/i.test((btn.textContent || '').trim())) {
                    setTimeout(() => {
                        patchCodeExecCollapseBars();
                        updateFloatingCollapsePill();
                    }, 30);
                    setTimeout(() => {
                        patchCodeExecCollapseBars();
                        updateFloatingCollapsePill();
                    }, 260);
                    return;
                }
                if (btn.closest('[data-chat-composer-dock]') && isVisibleActiveStopButton(btn)) {
                    lastStopClickTs = Date.now();
                    lastUserSubmitTs = 0;
                    wasGenerating = false;
                    lastGrowthTs = 0;
                    if (settleDoneTimer) {
                        clearTimeout(settleDoneTimer);
                        settleDoneTimer = 0;
                    }
                    hideGeneratingToast();
                    const userSecs = document.querySelectorAll('section[data-test-id="user-query"], [data-test-id="user-query"]');
                    if (userSecs.length > 0) {
                        userSecs[userSecs.length - 1].dataset.gfixStoppedTurn = '1';
                    }
                    setTimeout(() => {
                        hideGeneratingToast();
                        patchStoppedTurnCopyButtons();
                    }, 150);
                    setTimeout(patchStoppedTurnCopyButtons, 650);
                } else if (btn.closest('[data-chat-composer-dock]') && (/发送|send|提交|submit/i.test(aria) || /send/i.test(tid))) {
                    lastUserSubmitTs = Date.now();
                    resetReadingScrollLock();
                    snapshotDraftFilesOnSubmit();
                } else if (btn.closest('[data-testid="chat-response-action-bar"]') && /重新生成|重做|再试|regenerate|retry|redo/i.test(aria)) {
                    lastUserSubmitTs = Date.now();
                    resetReadingScrollLock();
                }
            },
            true
        );
        setInterval(checkResponseDoneState, 350);
    }
GM_addStyle(`
html.gfix-in-chat div[data-chat-composer-dock]:not([data-gb-padded="1"]) {
    padding-bottom: var(--gfix-composer-pad-b, 16px) !important;
}
`);
    GM_addStyle(`
        #gfix-dial-wrap {
            position: fixed !important;
            top: var(--gfix-dial-top-y, 50vh) !important;
            transform: translateY(-50%) !important;
            align-items: center !important;
            max-height: var(--gfix-dial-max-h, calc(100vh - 28px)) !important;
            transition: opacity 0.18s ease, left 0.14s ease !important;
        }
        #gfix-dial {
            align-items: center !important;
            padding: 4px 2px !important;
            max-height: calc(100vh - 130px) !important;
        }
        .gfix-tick-hit {
            justify-content: center !important;
            padding: 0 3px !important;
        }
        #gfix-dial-wrap.gfix-dial-tight {
            gap: 5px !important;
        }
        #gfix-dial-wrap.gfix-dial-tight .gfix-tick-bar {
            width: 8px !important;
        }
        #gfix-dial-wrap.gfix-dial-tight .gfix-tick-hit.near .gfix-tick-bar {
            width: 11px !important;
        }
        #gfix-dial-wrap.gfix-dial-tight .gfix-tick-hit.active .gfix-tick-bar,
        #gfix-dial-wrap.gfix-dial-tight .gfix-tick-hit:hover .gfix-tick-bar {
            width: 16px !important;
        }
        #gfix-dial-wrap.gfix-dial-tight .gfix-dial-btn {
            width: 20px !important;
            height: 20px !important;
        }
        #gfix-dial-loadbar {
            display: none;
            flex-direction: column;
            align-items: center;
            gap: 7px;
            flex-shrink: 0;
        }
        #gfix-dial-wrap.visible #gfix-dial-loadbar {
            display: flex;
        }
                .gfix-dial-loadbtn {
            width: 24px !important;
            height: 27px !important;
            padding: 0 !important;
            border-radius: 7px;
            border: 1px solid rgba(255, 255, 255, 0.12);
            background: rgba(255, 255, 255, 0.06);
            color: rgba(227, 227, 227, 0.9);
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            font-size: 9.5px;
            font-weight: 600;
            line-height: 1;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            white-space: nowrap;
            box-sizing: border-box;
            flex-shrink: 0;
            transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease, opacity 0.14s ease;
        }
        .gfix-dial-loadbtn:hover:not(:disabled) {
            background: rgba(138, 180, 248, 0.2);
            border-color: rgba(138, 180, 248, 0.48);
            color: #ffffff;
        }
        .gfix-dial-loadbtn.primary {
            border-color: rgba(138, 180, 248, 0.34);
            color: #d2e3fc;
        }
        .gfix-dial-loadbtn.stop {
            border-color: rgba(242, 139, 130, 0.45);
            background: rgba(242, 139, 130, 0.16);
            color: #f28b82;
        }
        .gfix-dial-loadbtn:disabled {
            opacity: 0.45;
            cursor: default;
        }
        body:not(.dark-theme) .gfix-dial-loadbtn {
            border-color: rgba(0, 0, 0, 0.14);
            background: rgba(0, 0, 0, 0.045);
            color: #3c4043;
        }
        body:not(.dark-theme) .gfix-dial-loadbtn:hover:not(:disabled) {
            background: rgba(26, 115, 232, 0.12);
            border-color: rgba(26, 115, 232, 0.4);
            color: #1a73e8;
        }
        body:not(.dark-theme) .gfix-dial-loadbtn.primary {
            border-color: rgba(26, 115, 232, 0.3);
            color: #1967d2;
        }
        body:not(.dark-theme) .gfix-dial-loadbtn.stop {
            border-color: rgba(217, 48, 37, 0.35);
            background: rgba(217, 48, 37, 0.09);
            color: #c5221f;
        }
        #gfix-dial-wrap.gfix-dial-tight .gfix-dial-loadbtn {
            width: 21px !important;
            height: 25px !important;
            border-radius: 6px;
            font-size: 8.5px;
        }
        #gfix-dial {
            flex: 0 1 auto !important;
            min-height: 0 !important;
        }
        #gfix-dial-controls {
            flex-shrink: 0 !important;
        }
        .gfix-dial-btn {
            flex-shrink: 0 !important;
            min-height: 27px !important;
            box-sizing: border-box !important;
        }
        #gfix-dial-wrap.gfix-dial-tight .gfix-dial-btn {
            min-height: 25px !important;
        }
        .gfix-u-mode {
            font-size: 9.5px;
            font-weight: 500;
            padding: 1px 5px;
            border-radius: 999px;
            line-height: 1.3;
            flex-shrink: 0;
        }
        .gfix-u-mode.direct {
            background: rgba(129, 201, 149, 0.16);
            color: #81c995;
        }
        .gfix-u-mode.fallback {
            background: rgba(253, 214, 99, 0.16);
            color: #fdd663;
        }
        #gfix-usage-bar.gfix-light .gfix-u-mode.direct {
            background: rgba(24, 128, 56, 0.12);
            color: #137333;
        }
        #gfix-usage-bar.gfix-light .gfix-u-mode.fallback {
            background: rgba(234, 134, 0, 0.14);
            color: #b06000;
        }
        .gfix-u-guide {
            margin-top: 6px;
            padding: 4px 6px;
            border-radius: 6px;
            background: rgba(253, 214, 99, 0.1);
            border: 1px solid rgba(253, 214, 99, 0.24);
            color: rgba(253, 214, 99, 0.92);
            font-size: 10px;
            line-height: 1.35;
            cursor: pointer;
            white-space: normal;
            overflow-wrap: anywhere;
        }
        .gfix-u-guide:hover {
            background: rgba(253, 214, 99, 0.18);
        }
        #gfix-usage-bar.gfix-light .gfix-u-guide {
            background: rgba(234, 134, 0, 0.08);
            border-color: rgba(234, 134, 0, 0.26);
            color: #b06000;
        }
        #gfix-usage-bar.gfix-compact {
            width: 54px !important;
            padding: 7px 5px !important;
            margin: 6px auto 8px auto !important;
            align-items: stretch !important;
            border-radius: 12px !important;
        }
        #gfix-usage-bar.gfix-compact .gfix-u-guide {
            display: none !important;
        }
        #gfix-done-toast .gfix-toast-dot {
            display: none;
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: #8ab4f8;
            margin-right: 7px;
            flex-shrink: 0;
            animation: gfix-pulse 1s infinite ease-in-out;
        }
        #gfix-done-toast.is-generating .gfix-toast-dot {
            display: inline-block;
        }
        .gfix-code-toggle-bar.gfix-code-exec-bar {
            border-top: none;
            background: transparent;
            padding: 8px 0 4px 0 !important;
        }
        html.gfix-in-chat[data-gfix-dial-gutter="right"] [data-chat-scrollport] > div,
        html.gfix-in-chat[data-gfix-dial-gutter="right"] div[data-chat-composer-dock] {
            padding-left: 10px !important;
            padding-right: 36px !important;
            max-width: 100% !important;
            box-sizing: border-box !important;
        }
        html.gfix-in-chat[data-gfix-dial-gutter="left"] [data-chat-scrollport] > div,
        html.gfix-in-chat[data-gfix-dial-gutter="left"] div[data-chat-composer-dock] {
            padding-left: 34px !important;
            padding-right: 18px !important;
            max-width: 100% !important;
            box-sizing: border-box !important;
        }
        #gfix-float-collapse {
            padding: 0 !important;
            border: none !important;
            background: transparent !important;
            backdrop-filter: none !important;
            box-shadow: none !important;
            gap: 8px !important;
            cursor: default !important;
        }
        #gfix-float-collapse:hover {
            background: transparent !important;
            border-color: transparent !important;
        }
        .gfix-float-pill-btn {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            padding: 6px 14px;
            border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.16);
            background: rgba(30, 31, 32, 0.9);
            backdrop-filter: blur(10px);
            box-shadow: 0 4px 16px rgba(0, 0, 0, 0.42);
            color: #e3e3e3;
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            font-size: 12px;
            font-weight: 500;
            line-height: 1.2;
            white-space: nowrap;
            cursor: pointer;
            transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
        }
        .gfix-float-pill-btn:hover {
            background: rgba(48, 52, 58, 0.96);
            border-color: rgba(138, 180, 248, 0.5);
            color: #ffffff;
        }
        body:not(.dark-theme) .gfix-float-pill-btn {
            background: rgba(255, 255, 255, 0.94);
            border-color: rgba(0, 0, 0, 0.14);
            box-shadow: 0 4px 16px rgba(0, 0, 0, 0.14);
            color: #1f1f1f;
        }
        body:not(.dark-theme) .gfix-float-pill-btn:hover {
            background: #ffffff;
            border-color: rgba(26, 115, 232, 0.45);
            color: #1a73e8;
        }
        .gfix-float-pill-btn.gfix-pill-exec {
            border-color: rgba(138, 180, 248, 0.35);
            color: #d2e3fc;
        }
        body:not(.dark-theme) .gfix-float-pill-btn.gfix-pill-exec {
            border-color: rgba(26, 115, 232, 0.32);
            color: #1967d2;
        }
        #gfix-done-toast.is-persistent {
            pointer-events: auto !important;
            cursor: pointer !important;
            border-color: rgba(129, 201, 149, 0.38);
        }
        #gfix-done-toast.is-persistent:hover {
            border-color: rgba(129, 201, 149, 0.72);
        }
        #gfix-done-toast.is-persistent .gfix-toast-dot {
            display: inline-block;
            background: #81c995;
            animation: none;
        }
        #gfix-float-collapse {
            padding: 0 !important;
            border: none !important;
            background: transparent !important;
            backdrop-filter: none !important;
            box-shadow: none !important;
            gap: 8px !important;
            cursor: default !important;
        }
        #gfix-float-collapse:hover {
            background: transparent !important;
            border-color: transparent !important;
        }
        .gfix-float-pill-btn,
        #gfix-done-toast {
            height: 30px !important;
            padding: 0 13px !important;
            border-radius: 999px !important;
            border: 1px solid rgba(255, 255, 255, 0.15) !important;
            background: rgba(30, 31, 34, 0.9) !important;
            backdrop-filter: blur(12px) !important;
            -webkit-backdrop-filter: blur(12px) !important;
            box-shadow: 0 4px 16px rgba(0, 0, 0, 0.42) !important;
            color: #e3e3e3 !important;
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif !important;
            font-size: 12.5px !important;
            font-weight: 500 !important;
            line-height: 1 !important;
            box-sizing: border-box !important;
            gap: 6px !important;
        }
        .gfix-float-pill-btn:hover {
            background: rgba(46, 50, 56, 0.96) !important;
            border-color: rgba(138, 180, 248, 0.5) !important;
            color: #ffffff !important;
        }
        .gfix-float-pill-btn.gfix-pill-exec {
            border-color: rgba(138, 180, 248, 0.34) !important;
            color: #d2e3fc !important;
        }
        body:not(.dark-theme) .gfix-float-pill-btn,
        body:not(.dark-theme) #gfix-done-toast {
            background: rgba(255, 255, 255, 0.94) !important;
            border-color: rgba(0, 0, 0, 0.13) !important;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12) !important;
            color: #1f1f1f !important;
        }
        body:not(.dark-theme) .gfix-float-pill-btn:hover {
            background: #ffffff !important;
            border-color: rgba(26, 115, 232, 0.45) !important;
            color: #1a73e8 !important;
        }
        body:not(.dark-theme) .gfix-float-pill-btn.gfix-pill-exec {
            border-color: rgba(26, 115, 232, 0.3) !important;
            color: #1967d2 !important;
        }
        #gfix-done-toast .gfix-toast-dot {
            margin-right: 0 !important;
        }
        #gfix-done-toast.is-persistent {
            pointer-events: auto !important;
            cursor: pointer !important;
            border-color: rgba(129, 201, 149, 0.42) !important;
        }
        #gfix-done-toast.is-persistent:hover {
            border-color: rgba(129, 201, 149, 0.75) !important;
        }
        body:not(.dark-theme) #gfix-done-toast.is-persistent {
            border-color: rgba(24, 128, 56, 0.36) !important;
        }
        [data-gfix-showcode-row="1"] {
            gap: 6px !important;
        }
        .gfix-reedit-bar {
            display: flex;
            justify-content: flex-end;
            align-items: center;
            margin: 2px 0 4px 0;
            width: 100%;
            box-sizing: border-box;
        }
        .gfix-reedit-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 5px;
            height: 28px;
            padding: 0 10px;
            border-radius: 9999px;
            border: none;
            background: transparent;
            color: rgba(255, 255, 255, 0.55);
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            font-size: 13.5px;
            font-weight: 500;
            line-height: 1;
            cursor: pointer;
            white-space: nowrap;
            flex-shrink: 0;
            transition: background-color 0.15s ease, color 0.15s ease, opacity 0.15s ease;
        }
        .gfix-reedit-btn:hover:not(:disabled) {
            background: rgba(255, 255, 255, 0.08);
            color: rgba(255, 255, 255, 0.92);
        }
        .gfix-reedit-btn:disabled {
            opacity: 0.45;
            cursor: default;
        }
        body:not(.dark-theme) .gfix-reedit-btn {
            color: rgba(0, 0, 0, 0.56);
        }
        body:not(.dark-theme) .gfix-reedit-btn:hover:not(:disabled) {
            background: rgba(0, 0, 0, 0.06);
            color: #1f1f1f;
        }
        #gfix-composer-clear-stack {
            position: fixed;
            display: none;
            flex-direction: column;
            align-items: center;
            gap: 4px;
            z-index: 62;
            pointer-events: auto;
        }
        #gfix-composer-clear-stack.show {
            display: flex;
        }
        #gfix-composer-clear-stack.horizontal {
            flex-direction: row !important;
            gap: 2px !important;
        }
        html.gfix-sidenav-custom [data-test-id="side-nav"]:not([data-collapsed="true"]),
        html.gfix-sidenav-custom bard-sidenav:has([data-test-id="side-nav"]:not([data-collapsed="true"])) {
            --x-width: var(--gfix-sidenav-w) !important;
            width: var(--gfix-sidenav-w) !important;
        }
        [data-test-id="side-nav"][data-collapsed="true"] {
            max-width: 72px !important;
        }
        [data-test-id="side-nav"][data-collapsed="true"] [data-gfix-newchat-row="1"] [data-test-id="new-chat-button"] {
            padding-right: 0 !important;
        }
        .gfix-clear-btn.gfix-clear-all:hover:not(.dim) {
            background: rgba(242, 139, 130, 0.16) !important;
            color: #f28b82 !important;
        }
        body:not(.dark-theme) .gfix-clear-btn.gfix-clear-all:hover:not(.dim) {
            background: rgba(217, 48, 37, 0.1) !important;
            color: #c5221f !important;
        }
                [data-gfix-answer-now="abs"] {
            position: absolute !important;
            left: auto !important;
            right: var(--gfix-ans-right, 52px) !important;
            top: auto !important;
            bottom: var(--gfix-ans-bottom, 10px) !important;
            width: max-content !important;
            transform: none !important;
            translate: none !important;
            margin: 0 !important;
            z-index: 66 !important;
        }
        [data-gfix-answer-now="fixed"] {
            position: fixed !important;
            left: var(--gfix-ans-left, auto) !important;
            top: var(--gfix-ans-top, auto) !important;
            right: auto !important;
            bottom: auto !important;
            transform: none !important;
            translate: none !important;
            margin: 0 !important;
            z-index: 66 !important;
        }
        .gfix-clear-btn {
            width: 32px;
            height: 32px;
            border-radius: 50%;
            border: none;
            background: transparent;
            color: rgba(227, 227, 227, 0.72);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 0;
            cursor: pointer;
            transition: background-color 0.14s ease, color 0.14s ease, opacity 0.14s ease;
        }
        .gfix-clear-btn:hover:not(.dim) {
            background: rgba(255, 255, 255, 0.1);
            color: #ffffff;
        }
        .gfix-clear-btn.dim {
            opacity: 0.34;
        }
        .gfix-clear-btn.dim:hover {
            background: rgba(255, 255, 255, 0.06);
            opacity: 0.65;
        }
        body:not(.dark-theme) .gfix-clear-btn {
            color: rgba(31, 31, 31, 0.66);
        }
        body:not(.dark-theme) .gfix-clear-btn:hover:not(.dim) {
            background: rgba(0, 0, 0, 0.07);
            color: #000000;
        }
        #gfix-dial-wrap {
            gap: 10px !important;
        }
        #gfix-dial-wrap.gfix-dial-tight {
            gap: 8px !important;
        }
        #gfix-dial-controls {
            gap: 7px !important;
        }
        #gfix-dial-wrap.gfix-dial-tight #gfix-dial-controls {
            gap: 6px !important;
        }
        .gfix-dial-btn {
            width: 24px !important;
            height: 27px !important;
            border-radius: 7px !important;
        }
        #gfix-dial-wrap.gfix-dial-tight .gfix-dial-btn {
            width: 21px !important;
            height: 25px !important;
            border-radius: 6px !important;
        }
        .gfix-dial-btn.active {
            background: rgba(138, 180, 248, 0.22) !important;
            border-color: rgba(138, 180, 248, 0.5) !important;
            color: #8ab4f8 !important;
        }
        body:not(.dark-theme) .gfix-dial-btn.active {
            background: rgba(26, 115, 232, 0.14) !important;
            border-color: rgba(26, 115, 232, 0.4) !important;
            color: #1a73e8 !important;
        }
        #gfix-search-pop {
            position: fixed;
            width: 360px;
            max-width: calc(100vw - 64px);
            max-height: min(520px, calc(100vh - 48px));
            display: none;
            flex-direction: column;
            border-radius: 14px;
            background: rgba(30, 31, 34, 0.97);
            border: 1px solid rgba(255, 255, 255, 0.13);
            box-shadow: 0 12px 32px rgba(0, 0, 0, 0.52);
            backdrop-filter: blur(12px);
            color: #e3e3e3;
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            z-index: 9985;
            overflow: hidden;
        }
        #gfix-search-pop.open {
            display: flex;
        }
        body:not(.dark-theme) #gfix-search-pop {
            background: rgba(255, 255, 255, 0.98);
            border-color: rgba(0, 0, 0, 0.12);
            box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16);
            color: #1f1f1f;
        }
        .gfix-sp-head {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 10px 10px 8px 12px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        }
        body:not(.dark-theme) .gfix-sp-head {
            border-bottom-color: rgba(0, 0, 0, 0.08);
        }
        .gfix-sp-input {
            flex: 1;
            min-width: 0;
            height: 30px;
            padding: 0 10px;
            border-radius: 8px;
            border: 1px solid rgba(255, 255, 255, 0.14);
            background: rgba(255, 255, 255, 0.06);
            color: inherit;
            font-size: 13px;
            outline: none;
        }
        .gfix-sp-input:focus {
            border-color: rgba(138, 180, 248, 0.6);
            background: rgba(255, 255, 255, 0.09);
        }
        body:not(.dark-theme) .gfix-sp-input {
            border-color: rgba(0, 0, 0, 0.16);
            background: rgba(0, 0, 0, 0.035);
        }
        body:not(.dark-theme) .gfix-sp-input:focus {
            border-color: #1a73e8;
            background: #ffffff;
        }
        .gfix-sp-iconbtn {
            width: 26px;
            height: 26px;
            border-radius: 7px;
            border: none;
            background: transparent;
            color: rgba(196, 199, 197, 0.82);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            font-size: 13px;
            padding: 0;
            flex-shrink: 0;
        }
        .gfix-sp-iconbtn:hover {
            background: rgba(255, 255, 255, 0.12);
            color: #ffffff;
        }
        body:not(.dark-theme) .gfix-sp-iconbtn {
            color: #5f6368;
        }
        body:not(.dark-theme) .gfix-sp-iconbtn:hover {
            background: rgba(0, 0, 0, 0.07);
            color: #1f1f1f;
        }
        .gfix-sp-status {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 6px 12px;
            font-size: 11px;
            color: rgba(196, 199, 197, 0.78);
            background: rgba(255, 255, 255, 0.025);
            border-bottom: 1px solid rgba(255, 255, 255, 0.06);
        }
                #gfix-dial-top {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 7px;
            flex-shrink: 0;
        }
        #gfix-dial-wrap.gfix-dial-tight #gfix-dial-top {
            gap: 6px;
        }
        #gfix-dial-wrap.gfix-dial-tight #gfix-dial-loadbar { gap: 6px; }
        #gfix-dial-gear-row { margin-top: 7px; }
        #gfix-dial-wrap.gfix-dial-tight #gfix-dial-gear-row { margin-top: 6px; }
        html.gfix-in-chat[data-gfix-wide] [data-chat-scrollport] [style*="--x-maxWidth"],
        html.gfix-in-chat[data-gfix-wide] div[data-chat-composer-dock] [style*="--x-maxWidth"],
        html.gfix-in-chat[data-gfix-wide] [data-gfix-wide-col="1"] {
            --x-maxWidth: var(--gfix-wide-max-w, 960px) !important;
            max-width: var(--gfix-wide-max-w, 960px) !important;
        }
        html.gfix-in-chat[data-gfix-wide="full"] [data-chat-scrollport] [style*="--x-maxWidth"],
        html.gfix-in-chat[data-gfix-wide="full"] div[data-chat-composer-dock] [style*="--x-maxWidth"],
        html.gfix-in-chat[data-gfix-wide="full"] [data-gfix-wide-col="1"] {
            width: 100% !important;
        }
        html.gfix-in-chat.gfix-has-gb[data-gfix-wide] div[data-chat-composer-dock] [style*="--x-maxWidth"],
        html.gfix-in-chat.gfix-has-gb[data-gfix-wide] div[data-chat-composer-dock] [data-gfix-wide-col="1"] {
            --x-maxWidth: min(var(--gfix-wide-max-w, 960px), 960px) !important;
            max-width: min(var(--gfix-wide-max-w, 960px), 960px) !important;
        }
                        #gfix-dial-wrap.gfix-dial-no-anim {
            transition: opacity 0.18s ease !important;
        }
        html.gfix-in-chat [data-gfix-cv="1"][data-test-id="user-query"] {
            content-visibility: auto;
            contain-intrinsic-size: auto 120px;
            contain: layout style;
        }
        html.gfix-in-chat [data-gfix-cv="1"][data-test-id="model-response"] {
            content-visibility: auto;
            contain-intrinsic-size: auto 320px;
            contain: layout style;
        }
        html.gfix-in-chat[data-gfix-anti-scroll="1"] [data-chat-scrollport] {
            overflow-anchor: auto !important;
        }
        html.gfix-in-chat[data-gfix-anti-scroll="1"] [data-gfix-code-collapsed],
        html.gfix-in-chat[data-gfix-anti-scroll="1"] [data-gfix-prompt-collapsed],
        html.gfix-in-chat[data-gfix-anti-scroll="1"] .gfix-code-toggle-bar,
        html.gfix-in-chat[data-gfix-anti-scroll="1"] [aria-busy="true"],
        html.gfix-in-chat[data-gfix-anti-scroll="1"] section[data-test-id="model-response"]:last-of-type {
            overflow-anchor: none !important;
        }
        #gfix-settings-pop,
        #gfix-export-pop {
            position: fixed;
            width: 292px;
            max-width: calc(100vw - 64px);
            display: none;
            flex-direction: column;
            gap: 12px;
            padding: 13px;
            box-sizing: border-box;
            border-radius: 14px;
            background: rgba(30, 31, 34, 0.97);
            border: 1px solid rgba(255, 255, 255, 0.13);
            box-shadow: 0 12px 32px rgba(0, 0, 0, 0.52);
            backdrop-filter: blur(12px);
            color: #e3e3e3;
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            z-index: 9986;
        }
        #gfix-settings-pop {
            top: 50vh !important;
            transform: translateY(-50%) !important;
            max-height: calc(100vh - 28px) !important;
            overflow-y: auto !important;
            gap: 9px !important;
            padding: 12px 13px !important;
            scrollbar-width: thin;
        }
        #gfix-settings-pop::-webkit-scrollbar {
            width: 5px;
        }
        #gfix-settings-pop::-webkit-scrollbar-thumb {
            background: rgba(128, 128, 128, 0.35);
            border-radius: 999px;
        }
        #gfix-export-pop {
            width: 256px;
            gap: 10px;
        }
        #gfix-settings-pop.open,
        #gfix-export-pop.open {
            display: flex;
        }
        body:not(.dark-theme) #gfix-settings-pop,
        body:not(.dark-theme) #gfix-export-pop {
            background: rgba(255, 255, 255, 0.98);
            border-color: rgba(0, 0, 0, 0.12);
            box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16);
            color: #1f1f1f;
        }
        .gfix-set-sec {
            display: flex;
            flex-direction: column;
            gap: 6px;
        }
        .gfix-set-sep {
            height: 1px;
            background: rgba(255, 255, 255, 0.08);
            margin: 0;
        }
        body:not(.dark-theme) .gfix-set-sep {
            background: rgba(0, 0, 0, 0.08);
        }
        .gfix-set-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
        }
        .gfix-set-label {
            font-size: 12px;
            font-weight: 500;
        }
        .gfix-set-sub {
            font-size: 10.5px;
            color: rgba(196, 199, 197, 0.72);
            line-height: 1.35;
        }
        body:not(.dark-theme) .gfix-set-sub {
            color: #5f6368;
        }
        .gfix-seg-2 {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
            gap: 5px;
        }
        .gfix-seg-5 {
            display: grid;
            grid-template-columns: repeat(5, 1fr);
            gap: 4px;
        }
        .gfix-switch {
            position: relative;
            width: 36px;
            height: 20px;
            border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.18);
            background: rgba(255, 255, 255, 0.1);
            cursor: pointer;
            padding: 0;
            flex-shrink: 0;
            transition: background-color 0.16s ease, border-color 0.16s ease;
        }
        .gfix-switch::after {
            content: '';
            position: absolute;
            top: 2px;
            left: 2px;
            width: 14px;
            height: 14px;
            border-radius: 50%;
            background: #e3e3e3;
            transition: transform 0.16s ease, background-color 0.16s ease;
        }
        .gfix-switch.on {
            background: rgba(138, 180, 248, 0.34);
            border-color: rgba(138, 180, 248, 0.7);
        }
        .gfix-switch.on::after {
            transform: translateX(16px);
            background: #8ab4f8;
        }
        body:not(.dark-theme) .gfix-switch {
            border-color: rgba(0, 0, 0, 0.18);
            background: rgba(0, 0, 0, 0.08);
        }
        body:not(.dark-theme) .gfix-switch::after {
            background: #ffffff;
            box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
        }
        body:not(.dark-theme) .gfix-switch.on {
            background: #1a73e8;
            border-color: #1a73e8;
        }
        body:not(.dark-theme) .gfix-switch.on::after {
            background: #ffffff;
        }
        .gfix-exp-btn {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            width: 100%;
            box-sizing: border-box;
            padding: 8px 10px;
            border-radius: 9px;
            border: 1px solid rgba(255, 255, 255, 0.13);
            background: rgba(255, 255, 255, 0.05);
            color: inherit;
            font-size: 12px;
            font-weight: 500;
            cursor: pointer;
            text-align: left;
            transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
        }
        .gfix-exp-btn:hover {
            background: rgba(138, 180, 248, 0.16);
            border-color: rgba(138, 180, 248, 0.45);
            color: #ffffff;
        }
        .gfix-exp-btn.primary {
            border-color: rgba(129, 201, 149, 0.34);
            background: rgba(129, 201, 149, 0.1);
            color: #a8dab5;
        }
        .gfix-exp-btn.primary:hover {
            background: rgba(129, 201, 149, 0.22);
            border-color: rgba(129, 201, 149, 0.62);
            color: #ffffff;
        }
        body:not(.dark-theme) .gfix-exp-btn {
            border-color: rgba(0, 0, 0, 0.14);
            background: rgba(0, 0, 0, 0.03);
        }
        body:not(.dark-theme) .gfix-exp-btn:hover {
            background: rgba(26, 115, 232, 0.1);
            border-color: rgba(26, 115, 232, 0.4);
            color: #1a73e8;
        }
        body:not(.dark-theme) .gfix-exp-btn.primary {
            border-color: rgba(24, 128, 56, 0.3);
            background: rgba(24, 128, 56, 0.08);
            color: #137333;
        }
        body:not(.dark-theme) .gfix-exp-btn.primary:hover {
            background: rgba(24, 128, 56, 0.16);
            border-color: rgba(24, 128, 56, 0.55);
            color: #0d652d;
        }
        .gfix-exp-ext {
            font-size: 10.5px;
            font-weight: 600;
            padding: 1px 6px;
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.09);
            color: rgba(227, 227, 227, 0.85);
            flex-shrink: 0;
        }
        body:not(.dark-theme) .gfix-exp-ext {
            background: rgba(0, 0, 0, 0.07);
            color: #3c4043;
        }
        #gfix-wide-pop {
            position: fixed;
            width: 276px;
            max-width: calc(100vw - 64px);
            display: none;
            flex-direction: column;
            gap: 10px;
            padding: 12px;
            box-sizing: border-box;
            border-radius: 14px;
            background: rgba(30, 31, 34, 0.97);
            border: 1px solid rgba(255, 255, 255, 0.13);
            box-shadow: 0 12px 32px rgba(0, 0, 0, 0.52);
            backdrop-filter: blur(12px);
            color: #e3e3e3;
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            z-index: 9986;
        }
        #gfix-wide-pop.open {
            display: flex;
        }
        body:not(.dark-theme) #gfix-wide-pop {
            background: rgba(255, 255, 255, 0.98);
            border-color: rgba(0, 0, 0, 0.12);
            box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16);
            color: #1f1f1f;
        }
        .gfix-wp-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
        }
        .gfix-wp-title {
            font-size: 12.5px;
            font-weight: 600;
        }
        .gfix-wp-val {
            font-size: 11px;
            font-weight: 600;
            color: #8ab4f8;
            font-variant-numeric: tabular-nums;
            margin-left: auto;
        }
        body:not(.dark-theme) .gfix-wp-val {
            color: #1a73e8;
        }
        .gfix-wp-presets {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 5px;
        }
        .gfix-wp-preset {
            height: 27px;
            padding: 0 4px;
            border-radius: 8px;
            border: 1px solid rgba(255, 255, 255, 0.13);
            background: rgba(255, 255, 255, 0.05);
            color: inherit;
            font-size: 11.5px;
            font-weight: 500;
            cursor: pointer;
            transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
        }
        .gfix-wp-preset:hover {
            background: rgba(255, 255, 255, 0.12);
        }
        .gfix-wp-preset.active {
            background: rgba(138, 180, 248, 0.22);
            border-color: rgba(138, 180, 248, 0.55);
            color: #d2e3fc;
        }
        body:not(.dark-theme) .gfix-wp-preset {
            border-color: rgba(0, 0, 0, 0.14);
            background: rgba(0, 0, 0, 0.035);
        }
        body:not(.dark-theme) .gfix-wp-preset:hover {
            background: rgba(0, 0, 0, 0.08);
        }
        body:not(.dark-theme) .gfix-wp-preset.active {
            background: rgba(26, 115, 232, 0.12);
            border-color: rgba(26, 115, 232, 0.45);
            color: #1a73e8;
        }
        .gfix-wp-slider-wrap {
            display: flex;
            flex-direction: column;
            gap: 4px;
        }
        .gfix-wp-range {
            width: 100%;
            margin: 0;
            accent-color: #8ab4f8;
            cursor: pointer;
        }
        body:not(.dark-theme) .gfix-wp-range {
            accent-color: #1a73e8;
        }
        .gfix-wp-scale {
            display: flex;
            justify-content: space-between;
            font-size: 10px;
            color: rgba(196, 199, 197, 0.68);
            font-variant-numeric: tabular-nums;
        }
        body:not(.dark-theme) .gfix-wp-scale {
            color: #5f6368;
        }
        #gfix-search-pop {
            width: 380px !important;
        }
        .gfix-sp-exportbtn {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            height: 22px;
            padding: 0 8px;
            border-radius: 999px;
            border: 1px solid rgba(129, 201, 149, 0.36);
            background: rgba(129, 201, 149, 0.12);
            color: #a8dab5;
            font-size: 11px;
            font-weight: 500;
            line-height: 1;
            cursor: pointer;
            white-space: nowrap;
            flex-shrink: 0;
            transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
        }
        .gfix-sp-exportbtn:hover {
            background: rgba(129, 201, 149, 0.24);
            border-color: rgba(129, 201, 149, 0.65);
            color: #ffffff;
        }
        body:not(.dark-theme) .gfix-sp-exportbtn {
            border-color: rgba(24, 128, 56, 0.32);
            background: rgba(24, 128, 56, 0.08);
            color: #137333;
        }
        body:not(.dark-theme) .gfix-sp-exportbtn:hover {
            background: rgba(24, 128, 56, 0.16);
            border-color: rgba(24, 128, 56, 0.55);
            color: #0d652d;
        }
        .gfix-sp-loadbar {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 6px 10px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.06);
            background: rgba(255, 255, 255, 0.015);
        }
        body:not(.dark-theme) .gfix-sp-loadbar {
            border-bottom-color: rgba(0, 0, 0, 0.06);
            background: rgba(0, 0, 0, 0.015);
        }
        .gfix-sp-loadbtn {
            flex: 1;
            height: 26px;
            padding: 0 8px;
            border-radius: 7px;
            border: 1px solid rgba(255, 255, 255, 0.14);
            background: rgba(255, 255, 255, 0.05);
            color: #e3e3e3;
            font-size: 11.5px;
            font-weight: 500;
            cursor: pointer;
            white-space: nowrap;
            transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease, opacity 0.14s ease;
        }
        .gfix-sp-loadbtn:hover:not(:disabled) {
            background: rgba(138, 180, 248, 0.16);
            border-color: rgba(138, 180, 248, 0.45);
            color: #ffffff;
        }
        .gfix-sp-loadbtn.primary {
            border-color: rgba(138, 180, 248, 0.3);
            color: #d2e3fc;
        }
        .gfix-sp-loadbtn.stop {
            border-color: rgba(242, 139, 130, 0.4);
            background: rgba(242, 139, 130, 0.14);
            color: #f28b82;
        }
        .gfix-sp-loadbtn.stop:hover {
            background: rgba(242, 139, 130, 0.24);
            border-color: rgba(242, 139, 130, 0.65);
        }
        .gfix-sp-loadbtn:disabled {
            opacity: 0.45;
            cursor: default;
        }
        body:not(.dark-theme) .gfix-sp-loadbtn {
            border-color: rgba(0, 0, 0, 0.14);
            background: rgba(0, 0, 0, 0.035);
            color: #1f1f1f;
        }
        body:not(.dark-theme) .gfix-sp-loadbtn:hover:not(:disabled) {
            background: rgba(26, 115, 232, 0.1);
            border-color: rgba(26, 115, 232, 0.38);
            color: #1a73e8;
        }
        body:not(.dark-theme) .gfix-sp-loadbtn.primary {
            border-color: rgba(26, 115, 232, 0.28);
            color: #1967d2;
        }
        body:not(.dark-theme) .gfix-sp-loadbtn.stop {
            border-color: rgba(217, 48, 37, 0.35);
            background: rgba(217, 48, 37, 0.08);
            color: #c5221f;
        }
        body:not(.dark-theme) .gfix-sp-status {
            color: #5f6368;
            background: rgba(0, 0, 0, 0.025);
            border-bottom-color: rgba(0, 0, 0, 0.06);
        }
        .gfix-sp-status-left {
            display: flex;
            align-items: center;
            gap: 6px;
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .gfix-sp-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: #81c995;
            flex-shrink: 0;
        }
        .gfix-sp-dot.loading {
            background: #8ab4f8;
            animation: gfix-pulse 1s infinite ease-in-out;
        }
        .gfix-sp-action {
            border: 1px solid rgba(255, 255, 255, 0.14);
            background: transparent;
            color: inherit;
            font-size: 10.5px;
            padding: 1px 7px;
            border-radius: 999px;
            cursor: pointer;
            flex-shrink: 0;
        }
        .gfix-sp-action:hover {
            background: rgba(255, 255, 255, 0.1);
        }
        body:not(.dark-theme) .gfix-sp-action {
            border-color: rgba(0, 0, 0, 0.16);
        }
        .gfix-sp-list {
            flex: 1;
            min-height: 80px;
            overflow-y: auto;
            padding: 6px;
            display: flex;
            flex-direction: column;
            gap: 4px;
        }
        .gfix-sp-item {
            display: flex;
            flex-direction: column;
            gap: 3px;
            width: 100%;
            box-sizing: border-box;
            padding: 8px 10px;
            border-radius: 9px;
            border: 1px solid transparent;
            background: transparent;
            color: inherit;
            text-align: left;
            cursor: pointer;
            transition: background-color 0.12s ease, border-color 0.12s ease;
        }
        .gfix-sp-item:hover,
        .gfix-sp-item.selected {
            background: rgba(138, 180, 248, 0.12);
            border-color: rgba(138, 180, 248, 0.28);
        }
        body:not(.dark-theme) .gfix-sp-item:hover,
        body:not(.dark-theme) .gfix-sp-item.selected {
            background: rgba(26, 115, 232, 0.08);
            border-color: rgba(26, 115, 232, 0.24);
        }
        .gfix-sp-meta {
            display: flex;
            align-items: center;
            gap: 6px;
            font-size: 11px;
            color: rgba(196, 199, 197, 0.78);
        }
        body:not(.dark-theme) .gfix-sp-meta {
            color: #5f6368;
        }
        .gfix-sp-role {
            padding: 0 5px;
            border-radius: 4px;
            font-size: 10px;
            font-weight: 600;
            background: rgba(138, 180, 248, 0.18);
            color: #8ab4f8;
        }
        .gfix-sp-role.ans {
            background: rgba(129, 201, 149, 0.18);
            color: #81c995;
        }
        body:not(.dark-theme) .gfix-sp-role {
            background: rgba(26, 115, 232, 0.12);
            color: #1a73e8;
        }
        body:not(.dark-theme) .gfix-sp-role.ans {
            background: rgba(24, 128, 56, 0.12);
            color: #137333;
        }
        .gfix-sp-snippet {
            font-size: 12px;
            line-height: 1.45;
            color: inherit;
            word-break: break-word;
            display: -webkit-box;
            -webkit-line-clamp: 3;
            -webkit-box-orient: vertical;
            overflow: hidden;
        }
        .gfix-sh-mark {
            background: rgba(253, 214, 99, 0.32);
            color: #fff3b0;
            border-radius: 3px;
            padding: 0 2px;
        }
        body:not(.dark-theme) .gfix-sh-mark {
            background: rgba(251, 188, 4, 0.38);
            color: #1f1f1f;
        }
        .gfix-sp-empty {
            padding: 20px 12px;
            text-align: center;
            font-size: 12px;
            color: rgba(196, 199, 197, 0.68);
        }
        body:not(.dark-theme) .gfix-sp-empty {
            color: #5f6368;
        }
        .gfix-search-flash {
            outline: 2px solid rgba(138, 180, 248, 0.75) !important;
            outline-offset: 4px !important;
            border-radius: 10px !important;
            background-color: rgba(138, 180, 248, 0.12) !important;
            transition: outline-color 0.4s ease, background-color 0.4s ease !important;
        }
        .gfix-u-mini {
            width: 100%;
            gap: 6px !important;
            align-items: stretch !important;
        }
        .gfix-um-head {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            font-size: 9.5px;
            font-weight: 500;
            color: rgba(196, 199, 197, 0.78);
            line-height: 1;
        }
        #gfix-usage-bar.gfix-light .gfix-um-head {
            color: #5f6368;
        }
        .gfix-um-item {
            width: 100%;
            display: flex;
            flex-direction: column;
            align-items: stretch;
            gap: 2px;
        }
        .gfix-um-row {
            display: flex;
            align-items: baseline;
            justify-content: space-between;
            gap: 2px;
            line-height: 1.15;
        }
        .gfix-um-tag {
            font-size: 9px;
            font-weight: 500;
            color: rgba(196, 199, 197, 0.75);
            flex-shrink: 0;
        }
        #gfix-usage-bar.gfix-light .gfix-um-tag {
            color: #5f6368;
        }
        .gfix-um-val {
            font-size: 10.5px;
            font-weight: 700;
            font-variant-numeric: tabular-nums;
            line-height: 1.1;
        }
        .gfix-um-track {
            width: 100%;
            height: 3px;
            border-radius: 999px;
            background: rgba(128, 128, 128, 0.25);
            overflow: hidden;
        }
        .gfix-um-fill {
            height: 100%;
            border-radius: 999px;
            transition: width 0.35s ease;
        }
                #gfix-usage-bar.gfix-compact {
            width: 40px !important;
            min-width: 40px !important;
            max-width: 40px !important;
            padding: 8px 3px 6px 3px !important;
            margin: 6px 0 8px 0 !important;
            align-items: center !important;
            border-radius: 12px !important;
            box-sizing: border-box !important;
        }
        #gfix-usage-bar.gfix-compact .gfix-u-mini {
            width: 100% !important;
            display: flex !important;
            flex-direction: column !important;
            align-items: center !important;
            gap: 7px !important;
        }
        .gfix-um-head {
            display: flex !important;
            flex-direction: column !important;
            align-items: center !important;
            gap: 3px !important;
            width: 100%;
            font-size: 9px;
            font-weight: 600;
            color: rgba(196, 199, 197, 0.85);
            line-height: 1.1;
            font-variant-numeric: tabular-nums;
        }
        .gfix-um-mode {
            font-size: 7.5px;
            font-weight: 600;
            padding: 1px 3px;
            border-radius: 999px;
            line-height: 1.25;
            max-width: 100%;
            box-sizing: border-box;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .gfix-um-mode.direct {
            background: rgba(129, 201, 149, 0.16);
            color: #81c995;
        }
        .gfix-um-mode.fallback {
            background: rgba(253, 214, 99, 0.16);
            color: #fdd663;
        }
        #gfix-usage-bar.gfix-light .gfix-um-mode.direct {
            background: rgba(24, 128, 56, 0.12);
            color: #137333;
        }
        #gfix-usage-bar.gfix-light .gfix-um-mode.fallback {
            background: rgba(234, 134, 0, 0.14);
            color: #b06000;
        }
        .gfix-um-sep {
            width: 24px;
            height: 1px;
            background: rgba(255, 255, 255, 0.1);
            flex-shrink: 0;
        }
        #gfix-usage-bar.gfix-light .gfix-um-sep {
            background: rgba(0, 0, 0, 0.1);
        }
        .gfix-um-item {
            width: 100% !important;
            display: flex !important;
            flex-direction: column !important;
            align-items: center !important;
            gap: 3px !important;
        }
        .gfix-um-tag {
            font-size: 8.5px !important;
            font-weight: 600 !important;
            color: rgba(196, 199, 197, 0.78);
            line-height: 1.1;
            text-align: center;
        }
        .gfix-um-val {
            font-size: 10.5px !important;
            font-weight: 700 !important;
            font-variant-numeric: tabular-nums;
            line-height: 1.1;
            text-align: center;
        }
        .gfix-um-track {
            width: 100% !important;
            height: 4px !important;
            border-radius: 999px;
            background: rgba(128, 128, 128, 0.25);
            overflow: hidden;
        }
        .gfix-um-sub {
            font-size: 7.5px !important;
            line-height: 1.2 !important;
            color: rgba(196, 199, 197, 0.68);
            text-align: center;
            white-space: pre-line !important;
            font-variant-numeric: tabular-nums;
        }
        #gfix-usage-bar.gfix-light .gfix-um-sub {
            color: #5f6368;
        }
        .gfix-um-actions {
            width: 100% !important;
            display: flex !important;
            flex-direction: column !important;
            align-items: stretch !important;
            gap: 4px !important;
            padding-top: 6px !important;
            border-top: 1px solid rgba(255, 255, 255, 0.09);
        }
        #gfix-usage-bar.gfix-light .gfix-um-actions {
            border-top-color: rgba(0, 0, 0, 0.09);
        }
        .gfix-um-btn {
            width: 100% !important;
            height: 22px !important;
            border-radius: 6px;
            border: none;
            background: rgba(255, 255, 255, 0.06);
            color: rgba(227, 227, 227, 0.85);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 12px;
            line-height: 1;
            cursor: pointer;
            text-decoration: none;
            padding: 0;
            transition: background-color 0.14s ease, color 0.14s ease;
        }
        .gfix-um-btn:hover {
            background: rgba(138, 180, 248, 0.22);
            color: #ffffff;
        }
        #gfix-usage-bar.gfix-light .gfix-um-btn {
            background: rgba(0, 0, 0, 0.05);
            color: #3c4043;
        }
        #gfix-usage-bar.gfix-light .gfix-um-btn:hover {
            background: rgba(26, 115, 232, 0.14);
            color: #1a73e8;
        }
        [data-gfix-l3-folded="1"],
        [data-gfix-confirm-folded="1"],
        [data-gfix-confirm-turn-folded="1"] > .gfix-reedit-bar,
        [data-gfix-confirm-turn-folded="1"] [data-testid="chat-response-action-bar"] {
            display: none !important;
            content-visibility: hidden !important;
        }
        .gfix-l3-summary.gfix-confirm-summary {
            margin: 4px 0 !important;
            padding: 6px 11px !important;
            font-size: 12px !important;
        }
        .gfix-l3-summary.gfix-confirm-summary .gfix-l3-idx.is-pending {
            background: rgba(251, 188, 4, 0.16);
            color: #fdd663;
        }
        body:not(.dark-theme) .gfix-l3-summary.gfix-confirm-summary .gfix-l3-idx.is-pending {
            background: rgba(234, 134, 0, 0.14);
            color: #b06000;
        }
        .gfix-l3-summary {
            display: flex;
            align-items: center;
            gap: 8px;
            width: 100%;
            box-sizing: border-box;
            flex-shrink: 0;
            margin: 6px 0;
            padding: 8px 12px;
            border-radius: 10px;
            border: 1px solid rgba(255, 255, 255, 0.08);
            background: rgba(255, 255, 255, 0.03);
            color: rgba(227, 227, 227, 0.84);
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            font-size: 12.5px;
            line-height: 1.35;
            cursor: pointer;
            transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
        }
        .gfix-l3-summary:hover {
            background: rgba(138, 180, 248, 0.1);
            border-color: rgba(138, 180, 248, 0.34);
            color: #ffffff;
        }
        body:not(.dark-theme) .gfix-l3-summary {
            border-color: rgba(0, 0, 0, 0.09);
            background: rgba(0, 0, 0, 0.025);
            color: #3c4043;
        }
        body:not(.dark-theme) .gfix-l3-summary:hover {
            background: rgba(26, 115, 232, 0.07);
            border-color: rgba(26, 115, 232, 0.3);
            color: #1f1f1f;
        }
        .gfix-l3-summary.is-expanded {
            padding: 5px 11px;
            margin: 4px 0 8px 0;
            background: rgba(138, 180, 248, 0.05);
            border-color: rgba(138, 180, 248, 0.22);
            font-size: 12px;
        }
        body:not(.dark-theme) .gfix-l3-summary.is-expanded {
            background: rgba(26, 115, 232, 0.045);
            border-color: rgba(26, 115, 232, 0.2);
        }
        .gfix-l3-idx {
            padding: 1px 6px;
            border-radius: 5px;
            background: rgba(138, 180, 248, 0.15);
            color: #8ab4f8;
            font-size: 11px;
            font-weight: 600;
            font-variant-numeric: tabular-nums;
            flex-shrink: 0;
        }
        body:not(.dark-theme) .gfix-l3-idx {
            background: rgba(26, 115, 232, 0.1);
            color: #1a73e8;
        }
        .gfix-l3-text {
            flex: 1;
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .gfix-l3-act {
            font-size: 11px;
            font-weight: 500;
            color: rgba(138, 180, 248, 0.9);
            flex-shrink: 0;
        }
        body:not(.dark-theme) .gfix-l3-act {
            color: #1a73e8;
        }
        .gfix-seg-4 {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 5px;
        }
        [data-gfix-filed-hidden="1"] {
            display: none !important;
        }
        #gfix-folders-sec {
            display: flex;
            flex-direction: column;
            width: 100%;
            box-sizing: border-box;
            padding: 4px 0 6px 0;
            margin-bottom: 4px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.07);
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            user-select: none;
        }
        body:not(.dark-theme) #gfix-folders-sec {
            border-bottom-color: rgba(0, 0, 0, 0.08);
        }
        .gfix-fs-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 4px;
            height: 30px;
            padding: 0 8px 0 14px;
            box-sizing: border-box;
        }
        .gfix-fs-toggle {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            border: none;
            background: transparent;
            color: rgba(227, 227, 227, 0.85);
            font-size: 12px;
            font-weight: 600;
            padding: 2px 4px 2px 0;
            cursor: pointer;
            min-width: 0;
        }
        .gfix-fs-toggle:hover {
            color: #ffffff;
        }
        body:not(.dark-theme) .gfix-fs-toggle {
            color: #3c4043;
        }
        body:not(.dark-theme) .gfix-fs-toggle:hover {
            color: #000000;
        }
        .gfix-fs-chev {
            display: inline-block;
            font-size: 10px;
            transition: transform 0.14s ease;
            opacity: 0.72;
        }
        .gfix-fs-chev.closed {
            transform: rotate(-90deg);
        }
        .gfix-fs-actions {
            display: inline-flex;
            align-items: center;
            gap: 2px;
            flex-shrink: 0;
        }
        .gfix-fs-btn {
            width: 22px;
            height: 22px;
            border-radius: 6px;
            border: none;
            background: transparent;
            color: rgba(196, 199, 197, 0.78);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 0;
            cursor: pointer;
            transition: background-color 0.12s ease, color 0.12s ease;
        }
        .gfix-fs-btn:hover {
            background: rgba(255, 255, 255, 0.1);
            color: #ffffff;
        }
        .gfix-fs-btn.active {
            background: rgba(138, 180, 248, 0.2);
            color: #8ab4f8;
        }
        body:not(.dark-theme) .gfix-fs-btn {
            color: #5f6368;
        }
        body:not(.dark-theme) .gfix-fs-btn:hover {
            background: rgba(0, 0, 0, 0.07);
            color: #1f1f1f;
        }
        body:not(.dark-theme) .gfix-fs-btn.active {
            background: rgba(26, 115, 232, 0.12);
            color: #1a73e8;
        }
        .gfix-fs-list {
            display: flex;
            flex-direction: column;
            gap: 2px;
            padding: 2px 6px 0 6px;
        }
        .gfix-fs-empty {
            padding: 4px 10px 6px 10px;
            font-size: 11px;
            color: rgba(196, 199, 197, 0.56);
        }
        body:not(.dark-theme) .gfix-fs-empty {
            color: #70757a;
        }
        .gfix-fld-group {
            display: flex;
            flex-direction: column;
            border-radius: 8px;
            transition: background-color 0.12s ease, outline-color 0.12s ease;
        }
        .gfix-fld-group.drag-over {
            background: rgba(138, 180, 248, 0.16);
            outline: 1px dashed rgba(138, 180, 248, 0.7);
        }
        body:not(.dark-theme) .gfix-fld-group.drag-over {
            background: rgba(26, 115, 232, 0.1);
            outline: 1px dashed rgba(26, 115, 232, 0.6);
        }
        .gfix-fld-head {
            display: flex;
            align-items: center;
            gap: 6px;
            height: 30px;
            padding: 0 6px 0 8px;
            border-radius: 8px;
            cursor: pointer;
            color: rgba(227, 227, 227, 0.92);
            font-size: 12.5px;
            position: relative;
            transition: background-color 0.12s ease;
        }
        .gfix-fld-head:hover {
            background: rgba(255, 255, 255, 0.07);
        }
        body:not(.dark-theme) .gfix-fld-head {
            color: #1f1f1f;
        }
        body:not(.dark-theme) .gfix-fld-head:hover {
            background: rgba(0, 0, 0, 0.055);
        }
        .gfix-fld-dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            flex-shrink: 0;
        }
        .gfix-fld-name {
            flex: 1;
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            font-weight: 500;
        }
        .gfix-fld-cnt {
            font-size: 10.5px;
            color: rgba(196, 199, 197, 0.62);
            font-variant-numeric: tabular-nums;
            flex-shrink: 0;
        }
        body:not(.dark-theme) .gfix-fld-cnt {
            color: #5f6368;
        }
        .gfix-fld-acts {
            display: none;
            align-items: center;
            gap: 1px;
            flex-shrink: 0;
        }
        .gfix-fld-head:hover .gfix-fld-acts {
            display: inline-flex;
        }
        .gfix-fld-head:hover .gfix-fld-cnt {
            display: none;
        }
        .gfix-fld-act {
            width: 20px;
            height: 20px;
            border-radius: 5px;
            border: none;
            background: transparent;
            color: rgba(227, 227, 227, 0.78);
            font-size: 12px;
            line-height: 1;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 0;
            cursor: pointer;
        }
        .gfix-fld-act:hover {
            background: rgba(255, 255, 255, 0.14);
            color: #ffffff;
        }
        .gfix-fld-act.danger:hover {
            background: rgba(242, 139, 130, 0.2);
            color: #f28b82;
        }
        body:not(.dark-theme) .gfix-fld-act {
            color: #5f6368;
        }
        body:not(.dark-theme) .gfix-fld-act:hover {
            background: rgba(0, 0, 0, 0.08);
            color: #1f1f1f;
        }
        .gfix-fld-chats {
            display: flex;
            flex-direction: column;
            gap: 1px;
            padding: 1px 0 3px 16px;
        }
        .gfix-fld-chat {
            display: flex;
            align-items: center;
            gap: 5px;
            height: 28px;
            padding: 0 4px 0 8px;
            border-radius: 7px;
            color: rgba(227, 227, 227, 0.84);
            font-size: 12px;
            cursor: pointer;
            text-decoration: none;
            transition: background-color 0.12s ease, color 0.12s ease;
        }
        .gfix-fld-chat:hover {
            background: rgba(255, 255, 255, 0.07);
            color: #ffffff;
        }
        .gfix-fld-chat.active {
            background: rgba(138, 180, 248, 0.16);
            color: #d2e3fc;
            font-weight: 500;
        }
        body:not(.dark-theme) .gfix-fld-chat {
            color: #3c4043;
        }
        body:not(.dark-theme) .gfix-fld-chat:hover {
            background: rgba(0, 0, 0, 0.055);
            color: #1f1f1f;
        }
        body:not(.dark-theme) .gfix-fld-chat.active {
            background: rgba(26, 115, 232, 0.11);
            color: #1a73e8;
        }
        .gfix-fld-chat-title {
            flex: 1;
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .gfix-fld-chat-rm {
            display: none;
            width: 18px;
            height: 18px;
            border-radius: 4px;
            border: none;
            background: transparent;
            color: rgba(196, 199, 197, 0.75);
            font-size: 12px;
            line-height: 1;
            align-items: center;
            justify-content: center;
            padding: 0;
            cursor: pointer;
            flex-shrink: 0;
        }
        .gfix-fld-chat:hover .gfix-fld-chat-rm {
            display: inline-flex;
        }
        .gfix-fld-chat-rm:hover {
            background: rgba(242, 139, 130, 0.2);
            color: #f28b82;
        }
        #gfix-chat-hover-file-btn {
            position: fixed;
            display: none;
            width: 24px;
            height: 24px;
            border-radius: 50%;
            border: none;
            background: rgba(40, 41, 44, 0.92);
            color: rgba(227, 227, 227, 0.85);
            align-items: center;
            justify-content: center;
            padding: 0;
            cursor: pointer;
            z-index: 9982;
            box-shadow: 0 2px 6px rgba(0, 0, 0, 0.32);
            transition: background-color 0.12s ease, color 0.12s ease;
        }
        #gfix-chat-hover-file-btn.show {
            display: inline-flex;
        }
        #gfix-chat-hover-file-btn:hover {
            background: rgba(138, 180, 248, 0.28);
            color: #ffffff;
        }
        #gfix-chat-hover-file-btn.filed {
            color: #8ab4f8;
        }
        body:not(.dark-theme) #gfix-chat-hover-file-btn {
            background: rgba(240, 244, 249, 0.96);
            color: #5f6368;
            box-shadow: 0 1px 5px rgba(0, 0, 0, 0.14);
        }
        body:not(.dark-theme) #gfix-chat-hover-file-btn:hover {
            background: rgba(26, 115, 232, 0.14);
            color: #1a73e8;
        }
        body:not(.dark-theme) #gfix-chat-hover-file-btn.filed {
            color: #1a73e8;
        }
        #gfix-folder-pop {
            position: fixed;
            width: 224px;
            max-height: calc(100vh - 32px);
            overflow-y: auto;
            max-width: calc(100vw - 32px);
            display: none;
            flex-direction: column;
            gap: 6px;
            padding: 10px;
            box-sizing: border-box;
            border-radius: 12px;
            background: rgba(30, 31, 34, 0.98);
            border: 1px solid rgba(255, 255, 255, 0.13);
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.52);
            backdrop-filter: blur(12px);
            color: #e3e3e3;
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            font-size: 12.5px;
            z-index: 9992;
        }
        #gfix-folder-pop.open {
            display: flex;
        }
        body:not(.dark-theme) #gfix-folder-pop {
            background: rgba(255, 255, 255, 0.98);
            border-color: rgba(0, 0, 0, 0.12);
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.16);
            color: #1f1f1f;
        }
        .gfix-fp-title {
            font-size: 12px;
            font-weight: 600;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
        }
        .gfix-fp-input {
            width: 100%;
            height: 28px;
            box-sizing: border-box;
            padding: 0 8px;
            border-radius: 7px;
            border: 1px solid rgba(255, 255, 255, 0.16);
            background: rgba(255, 255, 255, 0.06);
            color: inherit;
            font-size: 12.5px;
            outline: none;
        }
        .gfix-fp-input:focus {
            border-color: rgba(138, 180, 248, 0.65);
        }
        body:not(.dark-theme) .gfix-fp-input {
            border-color: rgba(0, 0, 0, 0.16);
            background: rgba(0, 0, 0, 0.03);
        }
        body:not(.dark-theme) .gfix-fp-input:focus {
            border-color: #1a73e8;
            background: #ffffff;
        }
        .gfix-fp-colors {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 4px;
            padding: 2px 0;
        }
        .gfix-fp-swatch {
            width: 18px;
            height: 18px;
            border-radius: 50%;
            border: 2px solid transparent;
            padding: 0;
            cursor: pointer;
            box-sizing: border-box;
        }
        .gfix-fp-swatch.active {
            border-color: #ffffff;
            transform: scale(1.12);
        }
        body:not(.dark-theme) .gfix-fp-swatch.active {
            border-color: #1f1f1f;
        }
        .gfix-fp-row-btns {
            display: flex;
            justify-content: flex-end;
            gap: 6px;
            margin-top: 2px;
        }
        .gfix-fp-btn {
            height: 26px;
            padding: 0 10px;
            border-radius: 7px;
            border: 1px solid rgba(255, 255, 255, 0.14);
            background: rgba(255, 255, 255, 0.06);
            color: inherit;
            font-size: 12px;
            cursor: pointer;
        }
        .gfix-fp-btn:hover {
            background: rgba(255, 255, 255, 0.14);
        }
        .gfix-fp-btn.primary {
            background: rgba(138, 180, 248, 0.24);
            border-color: rgba(138, 180, 248, 0.55);
            color: #d2e3fc;
            font-weight: 500;
        }
        body:not(.dark-theme) .gfix-fp-btn {
            border-color: rgba(0, 0, 0, 0.14);
            background: rgba(0, 0, 0, 0.04);
        }
        body:not(.dark-theme) .gfix-fp-btn.primary {
            background: #1a73e8;
            border-color: #1a73e8;
            color: #ffffff;
        }
        .gfix-fp-check-item {
            display: flex;
            align-items: center;
            gap: 8px;
            width: 100%;
            box-sizing: border-box;
            padding: 6px 8px;
            border: none;
            border-radius: 7px;
            background: transparent;
            color: inherit;
            font-size: 12.5px;
            text-align: left;
            cursor: pointer;
        }
        .gfix-fp-check-item:hover {
            background: rgba(255, 255, 255, 0.09);
        }
        body:not(.dark-theme) .gfix-fp-check-item:hover {
            background: rgba(0, 0, 0, 0.06);
        }
        .gfix-fp-check {
            width: 14px;
            text-align: center;
            font-weight: 700;
            color: #8ab4f8;
            flex-shrink: 0;
        }
        body:not(.dark-theme) .gfix-fp-check {
            color: #1a73e8;
        }
    `);
    // --- Bootstrap, SPA Navigation & UI Loop ---
    let chatBooted = false;
    let usageMenuRegistered = false;
    let usageScrapedInVisit = false;
    let observedBodyEl = null;
    let mainMutationObserver = null;
    let lastSpaHref = location.href;
    function syncLocalizedControlLabels() {
        if (studioProxyBtn) studioProxyBtn.setAttribute('aria-label', I18N.toggleStudio);
        if (convMenuProxyBtn) convMenuProxyBtn.setAttribute('aria-label', I18N.openConvMenu);
        if (moreBtnEl) moreBtnEl.setAttribute('aria-label', I18N.moreFeatures);
        if (prevTurnBtn) prevTurnBtn.setAttribute('aria-label', I18N.prevTurn);
        if (nextTurnBtn) nextTurnBtn.setAttribute('aria-label', I18N.nextTurn);
        if (toBottomBtn) toBottomBtn.setAttribute('aria-label', I18N.toBottom);
        if (searchTurnBtn) {
            searchTurnBtn.setAttribute('aria-label', I18N.searchHistory);
            searchTurnBtn.setAttribute('title', I18N.searchHistory);
        }
        if (searchInputEl) searchInputEl.placeholder = I18N.searchPlaceholder;
        if (settingsTurnBtn) updateSettingsPopUI();
        if (exportTurnBtn) updateExportPopUI();
        if (foldersSecEl) renderSidebarFolders(true);
        updateSearchStatusUI();
        syncComposerClearStack();
    }
    function ensureMountedNodes() {
        if (!document.body) return;
        const roots = [resizerEl, morePopoverEl, dialWrapEl, previewEl, floatCollapseEl, doneToastEl, searchPopEl, settingsPopEl, exportPopEl, composerClearStackEl, folderPopEl, hoverFileBtnEl];
        for (const node of roots) {
            if (node && !node.isConnected) {
                document.body.appendChild(node);
            }
        }
        if (mainMutationObserver && observedBodyEl !== document.body) {
            try {
                mainMutationObserver.disconnect();
            } catch (_e) {}
            observedBodyEl = document.body;
            mainMutationObserver.observe(observedBodyEl, { childList: true, subtree: true });
        }
    }
    function hideChatFloatingOverlays() {
        if (dialWrapEl) dialWrapEl.classList.remove('visible');
        if (previewEl) previewEl.classList.remove('show');
        if (floatCollapseEl) floatCollapseEl.classList.remove('show');
        if (composerClearStackEl) composerClearStackEl.classList.remove('show');
        if (resizerEl) resizerEl.style.display = 'none';
        if (morePopoverEl) morePopoverEl.classList.remove('open');
        if (hoverFileBtnEl) hoverFileBtnEl.classList.remove('show');
        closeFolderPop();
        cancelHistoryLoad = true;
        isLoadingAllHistory = false;
        updateSearchStatusUI();
        document.querySelectorAll('.gfix-l3-summary').forEach((n) => n.remove());
        closeHistorySearch();
        clearPersistentDoneToast(0);
        hideGeneratingToast();
        setDialGutterMode('');
    }
    function handleRouteActivation() {
        if (!document.body) return;
        refreshI18n();
        if (isUsagePathname()) {
            hideChatFloatingOverlays();
            if (!usageScrapedInVisit) {
                usageScrapedInVisit = true;
                runUsageScraper(IS_BG_SYNC_TAB);
            }
            if (!IS_BG_SYNC_TAB && !usageMenuRegistered) {
                usageMenuRegistered = true;
                GM_registerMenuCommand(I18N.inspectUsageDom, () => debugDumpUsageDOM(document));
            }
            return;
        }
        usageScrapedInVisit = false;
        if (!chatBooted) {
            bootChatUI();
        } else {
            ensureMountedNodes();
            syncLocalizedControlLabels();
            scheduleUI();
        }
    }
    function bootChatUI() {
        if (chatBooted) return;
        if (!document.body) {
            setTimeout(bootChatUI, 100);
            return;
        }
        const steps = [
            refreshI18n,
            initSidebarEnhancer,
            initSidebarResizer,
            initTurnNavigator,
            initFloatingCollapsePill,
            initUsageBar,
            initObserverLoop,
            initResponseDoneWatcher,
            registerMenuCommands,
            syncLocalizedControlLabels,
        ];
        let failed = false;
        for (const fn of steps) {
            try {
                fn();
            } catch (e) {
                failed = true;
                log('bootChatUI step error:', fn.name, e);
            }
        }
        if (failed) {
            setTimeout(bootChatUI, 300);
            return;
        }
        chatBooted = true;
        setTimeout(scheduleUI, 200);
        setTimeout(scheduleUI, 800);
        setTimeout(scheduleUI, 2000);
    }
    function installSpaNavigationWatcher() {
        if (PAGE_WIN.__gfixSpaHooked) return;
        PAGE_WIN.__gfixSpaHooked = true;
        const onNav = () => {
            if (location.href === lastSpaHref && (isUsagePathname() || chatBooted)) return;
            lastSpaHref = location.href;
            setTimeout(handleRouteActivation, 60);
            setTimeout(handleRouteActivation, 350);
            setTimeout(handleRouteActivation, 1000);
        };
        const hookHistory = (hist) => {
            if (!hist || hist.__gfixHooked) return;
            try {
                hist.__gfixHooked = true;
                const origPush = hist.pushState;
                const origReplace = hist.replaceState;
                hist.pushState = function () {
                    const ret = origPush.apply(this, arguments);
                    onNav();
                    return ret;
                };
                hist.replaceState = function () {
                    const ret = origReplace.apply(this, arguments);
                    onNav();
                    return ret;
                };
            } catch (_e) {}
        };
        hookHistory(PAGE_WIN.history);
        if (window.history !== PAGE_WIN.history) hookHistory(window.history);
        window.addEventListener('popstate', onNav);
        window.addEventListener('hashchange', onNav);
        window.addEventListener('pageshow', () => {
            setTimeout(handleRouteActivation, 60);
        });
        window.addEventListener('load', () => {
            setTimeout(handleRouteActivation, 80);
            setTimeout(scheduleUI, 600);
        });
        document.addEventListener('readystatechange', () => {
            if (document.readyState === 'interactive' || document.readyState === 'complete') {
                setTimeout(handleRouteActivation, 60);
            }
        });
        setInterval(() => {
            if (location.href !== lastSpaHref) {
                lastSpaHref = location.href;
                handleRouteActivation();
                return;
            }
            if (!isUsagePathname() && document.body) {
                if (!chatBooted) {
                    bootChatUI();
                } else {
                    ensureMountedNodes();
                }
            }
        }, 1200);
    }
    function boot() {
        if (!document.body) {
            setTimeout(boot, 80);
            return;
        }
        installSpaNavigationWatcher();
        handleRouteActivation();
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
        setTimeout(() => {
            if (!chatBooted && !isUsagePathname() && document.body) boot();
        }, 800);
    } else {
        boot();
    }
    let uiRaf = 0;
    function scheduleUI() {
        if (isUsagePathname()) return;
        if (uiRaf) return;
        uiRaf = requestAnimationFrame(() => {
            uiRaf = 0;
            if (!isUsagePathname()) runAllUIPatches();
        });
    }
    function initObserverLoop() {
        if (mainMutationObserver) return;
        window.addEventListener('resize', scheduleUI, { passive: true });
        document.addEventListener('scroll', onAnyScroll, { passive: true, capture: true });
        const SELF_MUT_IGNORE_SEL =
            '[data-gb-inline-progress="1"], .gb-path-reveal-toast, #gfix-folders-sec, #gfix-usage-bar, #gfix-dial-wrap, #gfix-done-toast, #gfix-float-collapse, #gfix-composer-clear-stack, #gfix-search-pop, #gfix-settings-pop, #gfix-export-pop, #gfix-folder-pop, #gfix-more-popover, #gfix-dial-preview';
        mainMutationObserver = new MutationObserver((mutations) => {
            const allNoise =
                mutations.length > 0 &&
                mutations.every((m) => {
                    const t = m.target && m.target.nodeType === 1 ? m.target : m.target?.parentElement;
                    return Boolean(t && t.closest?.(SELF_MUT_IGNORE_SEL));
                });
            if (allNoise) return;
            scheduleUI();
        });
        observedBodyEl = document.body;
        mainMutationObserver.observe(observedBodyEl, { childList: true, subtree: true });
        scheduleUI();
        setTimeout(scheduleUI, 500);
        setTimeout(scheduleUI, 1500);
        setTimeout(scheduleUI, 2500);
        setTimeout(scheduleUI, 4500);
    }
    function isDarkMode() {
        return (
            document.body.classList.contains('dark-theme') ||
            Boolean(document.querySelector('[data-root-style="dark"]'))
        );
    }
    function getChatArea() {
        return (
            document.querySelector('[data-test-id="chat-container"]') ||
            document.querySelector('bard-sidenav-content') ||
            document.querySelector('main')
        );
    }
    function getScrollport() {
        return (
            document.querySelector('[data-chat-scrollport]') ||
            document.querySelector('infinite-scroller') ||
            document.querySelector('bard-sidenav-content')
        );
    }
    function syncFabToastPosition() {
        document.querySelectorAll('[data-luminous-snackbar-content], aside [role="status"][data-type="default"]').forEach((node) => {
            const toastHost = node.hasAttribute('data-luminous-snackbar-content')
                ? (node.closest('[role="status"]') || node.parentElement)
                : node;
            if (!toastHost) return;
            if (!/已复制到剪贴板|Copied to clipboard/i.test(toastHost.textContent || '')) return;
            toastHost.setAttribute('data-gfix-fab-toast', '1');
            toastHost.style.setProperty('display', 'none', 'important');
            toastHost.style.setProperty('visibility', 'hidden', 'important');
            toastHost.style.setProperty('opacity', '0', 'important');
            toastHost.style.setProperty('pointer-events', 'none', 'important');
        });
    }
    function runAllUIPatches() {
        ensureMountedNodes();
        if (refreshI18n()) {
            syncLocalizedControlLabels();
            const cachedSnap = GM_getValue(STORAGE_KEY, null);
            if (usageBarEl) renderUsageBar(cachedSnap, isFetchingUsage);
        }
        syncChatModeState();
        syncGeminiBridgeCompat();
        applyWideMode();
        const dark = isDarkMode();
        if (usageBarEl) usageBarEl.classList.toggle('gfix-light', !dark);
        patchSidebarHeaderActions();
        patchSidebarCleanAndMore();
        hideNativeScrollDownAndDisclaimer();
        mountSidebarBottomWidgets();
        mountSidebarFolders();
        syncTurnsAndDial();
        patchCodeBlocksCollapse();
        patchMarkdownWrapContainers();
        patchLongUserPrompts();
        patchCodeExecCollapseBars();
        patchStoppedTurnCopyButtons();
        patchConfirmationCardsCollapse();
        syncComposerClearStack();
        syncAnswerNowButtonPosition();
        if (doneToastEl && doneToastEl.classList.contains('show')) positionDoneToast();
        updateFloatingCollapsePill();
        checkPersistentDoneAtBottom();
        syncSidebarResizer();
        syncFabToastPosition();
        const nativeScrollAnchor = document.querySelector('[data-gfix-hide-native-scroll="1"]');
        const chatAreaToast = getChatArea();
        const chatRectToast = chatAreaToast ? chatAreaToast.getBoundingClientRect() : null;
        const dockToast = document.querySelector('[data-chat-composer-dock]');
        const dockRectToast = dockToast ? dockToast.getBoundingClientRect() : null;
        let toastLeft = chatRectToast ? Math.round(chatRectToast.left + chatRectToast.width / 2) : Math.round(window.innerWidth / 2);
        let toastBottom = dockRectToast && dockRectToast.height > 0
            ? Math.round(window.innerHeight - dockRectToast.top + 14)
            : 120;
        if (nativeScrollAnchor) {
            const nr = nativeScrollAnchor.getBoundingClientRect();
            if (nr.width > 0 && nr.height > 0) {
                toastLeft = Math.round(nr.left + nr.width / 2);
                toastBottom = Math.round(window.innerHeight - nr.top + 8);
            }
        }
        document.documentElement.style.setProperty('--gfix-toast-left', `${toastLeft}px`);
        document.documentElement.style.setProperty('--gfix-toast-bottom', `${Math.max(72, toastBottom)}px`);
        const fabBtn = document.querySelector('button[data-testid="back-to-bottom-fab"]');
        const chatAreaFab = getChatArea();
        const chatRectFab = chatAreaFab ? chatAreaFab.getBoundingClientRect() : null;
        let fabLeft = chatRectFab ? Math.round(chatRectFab.left + chatRectFab.width / 2) : Math.round(window.innerWidth / 2);
        let fabBottom = 112;
        if (fabBtn) {
            const fr = fabBtn.getBoundingClientRect();
            if (fr.width > 0 && fr.height > 0) {
                fabLeft = Math.round(fr.left + fr.width / 2);
                fabBottom = Math.round(window.innerHeight - fr.top + 10);
            }
        }
        document.documentElement.style.setProperty('--gfix-fab-toast-left', `${fabLeft}px`);
        document.documentElement.style.setProperty('--gfix-fab-toast-bottom', `${fabBottom}px`);
        document.querySelectorAll('[data-luminous-snackbar-content], div[role="status"][data-type="default"]').forEach((node) => {
            const toastHost = node.hasAttribute('data-luminous-snackbar-content')
                ? (node.closest('[role="status"]') || node.parentElement)
                : node;
            if (!toastHost) return;
            if (!/已复制到剪贴板|Copied to clipboard/i.test(toastHost.textContent || '')) return;
            toastHost.setAttribute('data-gfix-fab-toast', '1');
            if (!toastHost.dataset.gfixToastTimer) {
                toastHost.dataset.gfixToastTimer = '1';
                setTimeout(() => {
                    toastHost.classList.add('gfix-toast-hide');
                    setTimeout(() => { toastHost.style.display = 'none'; }, 240);
                }, 2200);
            }
        });
        document.querySelectorAll('.cdk-overlay-pane').forEach((pane) => {
            if (/已复制到剪贴板|Copied to clipboard/i.test(pane.textContent || '')) {
                pane.setAttribute('data-gfix-toast', '1');
                if (!pane.dataset.gfixToastTimer) {
                    pane.dataset.gfixToastTimer = '1';
                    setTimeout(() => {
                        pane.classList.add('gfix-toast-hide');
                        setTimeout(() => { pane.style.display = 'none'; }, 240);
                    }, 2200);
                }
            }
        });
    }
    // --- Sidebar Resizer ---
    let resizerEl = null;
    let isResizingSidebar = false;
    function setCustomSidebarWidthCss(w) {
        const root = document.documentElement;
        if (w && w >= 200 && w <= 480) {
            root.style.setProperty('--gfix-sidenav-w', `${w}px`);
            root.classList.add('gfix-sidenav-custom');
        } else {
            root.classList.remove('gfix-sidenav-custom');
            root.style.removeProperty('--gfix-sidenav-w');
        }
    }
    function initSidebarResizer() {
        if (resizerEl) return;
        resizerEl = el('div', { id: 'gfix-sidenav-resizer' });
        document.body.appendChild(resizerEl);
        resizerEl.addEventListener('mousedown', (e) => {
            e.preventDefault();
            isResizingSidebar = true;
            resizerEl.classList.add('dragging');
            document.body.style.cursor = 'col-resize';
            document.body.style.userSelect = 'none';
        });
        window.addEventListener('mousemove', (e) => {
            if (!isResizingSidebar) return;
            const sideNav = document.querySelector('[data-test-id="side-nav"]');
            if (!sideNav) return;
            const w = Math.max(200, Math.min(480, Math.round(e.clientX)));
            if (sideNav.getAttribute('data-collapsed') === 'true') {
                const expandBtn = document.querySelector('button[aria-label*="打开边栏"], button[aria-label*="Expand" i], button[aria-label*="Open sidebar" i]');
                if (expandBtn) expandBtn.click();
            }
            setCustomSidebarWidthCss(w);
            syncSidebarResizer();
            syncTurnsAndDial();
            updateFloatingCollapsePill();
            if (document.documentElement.classList.contains('gfix-has-gb')) {
                const nowTs = Date.now();
                if (!resizerEl._gbLastResizeTs || nowTs - resizerEl._gbLastResizeTs > 60) {
                    resizerEl._gbLastResizeTs = nowTs;
                    window.dispatchEvent(new Event('resize'));
                }
            }
        });
        window.addEventListener('mouseup', () => {
            if (!isResizingSidebar) return;
            isResizingSidebar = false;
            resizerEl.classList.remove('dragging');
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            const sideNav = document.querySelector('[data-test-id="side-nav"]');
            if (sideNav && sideNav.getAttribute('data-collapsed') !== 'true') {
                const w = Math.round(sideNav.getBoundingClientRect().width);
                if (w >= 200 && w <= 480) {
                    GM_setValue('gfix_sidenav_width_v1', w);
                    setCustomSidebarWidthCss(w);
                }
            }
            if (document.documentElement.classList.contains('gfix-has-gb')) {
                window.dispatchEvent(new Event('resize'));
            }
        });
    }
    function applySavedSidebarWidth(sideNav) {
        if (!sideNav || isResizingSidebar) return;
        const bardSide = document.querySelector('bard-sidenav');
        if (sideNav.style.width) sideNav.style.removeProperty('width');
        if (bardSide && bardSide.style.width) bardSide.style.removeProperty('width');
        const saved = Number(GM_getValue('gfix_sidenav_width_v1', 0));
        if (saved >= 200 && saved <= 480) {
            setCustomSidebarWidthCss(saved);
        } else {
            setCustomSidebarWidthCss(0);
        }
    }
    function syncSidebarResizer() {
        if (!resizerEl) return;
        const sideNav = document.querySelector('[data-test-id="side-nav"]') || document.querySelector('bard-sidenav');
        if (!sideNav) {
            resizerEl.style.display = 'none';
            return;
        }
        applySavedSidebarWidth(sideNav);
        const isCollapsed = sideNav.getAttribute('data-collapsed') === 'true';
        const r = sideNav.getBoundingClientRect();
        if (isCollapsed || r.width < 120) {
            resizerEl.style.display = 'none';
            return;
        }
        resizerEl.style.display = 'block';
        resizerEl.style.left = `${Math.round(r.right - 2)}px`;
    }
    // --- Sidebar Header & More Menu ---
    let topActionsEl = null;
    let studioProxyBtn = null;
    let convMenuProxyBtn = null;
    let moreBtnEl = null;
    let morePopoverEl = null;
    function initSidebarEnhancer() {
        if (morePopoverEl) return;
        studioProxyBtn = el(
            'button',
            {
                type: 'button',
                className: 'gfix-head-btn',
                'aria-label': I18N.toggleStudio,
                onClick: (e) => {
                    e.stopPropagation();
                    const nativeBtn = document.querySelector('[data-test-id="studio-sidebar-button"]');
                    if (nativeBtn) nativeBtn.click();
                },
            },
            [ICONS.studio()]
        );
        convMenuProxyBtn = el(
            'button',
            {
                type: 'button',
                className: 'gfix-head-btn',
                'aria-label': I18N.openConvMenu,
                onClick: (e) => {
                    e.stopPropagation();
                    const nativeBtn = document.querySelector('[data-test-id="conversation-actions-menu-icon-button"]');
                    if (!nativeBtn) return;
                    const r = convMenuProxyBtn.getBoundingClientRect();
                    document.documentElement.style.setProperty('--gfix-menu-x', `${Math.round(r.left)}px`);
                    document.documentElement.style.setProperty('--gfix-menu-y', `${Math.round(r.top)}px`);
                    nativeBtn.click();
                },
            },
            [ICONS.moreVert()]
        );
        topActionsEl = el('div', { id: 'gfix-input-actions' }, [studioProxyBtn, convMenuProxyBtn]);
        moreBtnEl = el(
            'button',
            {
                id: 'gfix-more-btn',
                type: 'button',
                'aria-label': I18N.moreFeatures,
                onClick: (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    toggleMorePopover();
                },
            },
            [ICONS.moreHoriz()]
        );
        morePopoverEl = el('div', { id: 'gfix-more-popover' });
        document.body.appendChild(morePopoverEl);
        document.addEventListener('click', (e) => {
            if (!morePopoverEl.classList.contains('open')) return;
            if (e.target === moreBtnEl || moreBtnEl.contains(e.target) || morePopoverEl.contains(e.target)) return;
            closeMorePopover();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') closeMorePopover();
        });
    }
    function patchSidebarHeaderActions() {
        const sideNav = document.querySelector('[data-test-id="side-nav"]');
        if (sideNav) {
            const searchBtn = sideNav.querySelector('button[aria-label*="搜索"], button[aria-label*="Search" i]');
            if (searchBtn) {
                const c = getComputedStyle(searchBtn).color;
                if (c) document.documentElement.style.setProperty('--gfix-icon-color', c);
            }
            if (topActionsEl && sideNav.contains(topActionsEl)) {
                topActionsEl.remove();
            }
        }
        const nativeStudio = document.querySelector('[data-test-id="studio-sidebar-button"]');
        const nativeMenu = document.querySelector('[data-test-id="conversation-actions-menu-icon-button"]');
        if (studioProxyBtn) {
            studioProxyBtn.classList.toggle('hidden', !nativeStudio);
            if (nativeStudio) {
                studioProxyBtn.classList.toggle('active', nativeStudio.getAttribute('aria-pressed') === 'true');
            }
        }
        if (convMenuProxyBtn) {
            convMenuProxyBtn.classList.toggle('hidden', !nativeMenu);
        }
    }
    function findSideNavSecondaryMenu(sideNav) {
        let otherMenu = sideNav.querySelector('nav[aria-label="其他操作菜单"], nav[aria-label*="Other" i]');
        if (otherMenu) return otherMenu;
        for (const nav of sideNav.querySelectorAll('nav')) {
            if (nav.querySelector('[data-test-id="new-chat-button"]')) continue;
            if (
                nav.querySelector('a[href*="/library"], a[href*="/scheduled"], a[href*="/students"], a[href*="/images"], a[href*="/imagine"], a[href*="/my-stuff"], a[href*="/gems"]') ||
                nav.querySelector('button[aria-label*="更多"], button[aria-label*="More" i]')
            ) {
                return nav;
            }
        }
        return null;
    }
    function findSideNavNativeMoreBtn(sideNav) {
        const excludeSel = '#gfix-more-btn, [data-test-id="conversation-actions-menu-icon-button"], [role="listitem"], [data-test-id="conversation"], #gfix-usage-bar, #gfix-folders-sec';
        for (const btn of sideNav.querySelectorAll('button[aria-label*="更多导航"], button[aria-label*="More" i], button[aria-label*="更多"]')) {
            if (btn.id === 'gfix-more-btn' || btn.closest(excludeSel)) continue;
            return btn;
        }
        for (const btn of sideNav.querySelectorAll('button')) {
            if (btn.id === 'gfix-more-btn' || btn.closest(excludeSel)) continue;
            const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim();
            if (/^(?:more_horiz\s*)?(?:更多|More)$/i.test(txt)) return btn;
        }
        return null;
    }
    function findSideNavImagesEntry(sideNav) {
        const byHref = sideNav.querySelector('a[href*="/images"], a[href*="/imagine"], a[href*="/my-stuff"]');
        if (byHref) return byHref;
        for (const item of sideNav.querySelectorAll('a, button')) {
            if (item.id === 'gfix-more-btn' || item.closest('[role="listitem"], #gfix-usage-bar, [data-gfix-newchat-row="1"]')) continue;
            const txt = (item.textContent || '').replace(/\s+/g, ' ').trim();
            if (/^(?:图片|图像|Images)$/i.test(txt)) return item;
        }
        return null;
    }
    function patchSidebarCleanAndMore() {
        const sideNav = document.querySelector('[data-test-id="side-nav"]');
        if (!sideNav) return;
        const sRect = sideNav.getBoundingClientRect();
        const collapsed = sideNav.getAttribute('data-collapsed') === 'true' || sRect.width < 160;
        const newChatLink = sideNav.querySelector('[data-test-id="new-chat-button"]');
        if (newChatLink && newChatLink.parentElement) {
            const row = newChatLink.parentElement;
            if (row.getAttribute('data-gfix-newchat-row') !== '1') {
                row.setAttribute('data-gfix-newchat-row', '1');
            }
            if (!row.contains(moreBtnEl)) {
                row.appendChild(moreBtnEl);
            }
            moreBtnEl.style.display = collapsed ? 'none' : 'inline-flex';
            for (const node of row.querySelectorAll('span, div, kbd')) {
                if (node === moreBtnEl || moreBtnEl.contains(node)) continue;
                if (node.children.length > 0) continue;
                const t = (node.textContent || '').trim();
                if (/^(?:Ctrl|Cmd|Alt|Shift|⌘|⇧|⌥|⌃)[\s+\-A-Za-z0-9⌘⇧⌥⌃]*$/i.test(t) && t.length <= 24) {
                    if (node.getAttribute('data-gfix-hide-shortcut') !== '1') {
                        node.setAttribute('data-gfix-hide-shortcut', '1');
                    }
                }
            }
        }
        const otherMenu = findSideNavSecondaryMenu(sideNav);
        const nativeMoreBtn = findSideNavNativeMoreBtn(otherMenu || sideNav);
        if (otherMenu) {
            Array.from(otherMenu.children).forEach((child) => {
                if (nativeMoreBtn && child.contains(nativeMoreBtn)) {
                    if (child.getAttribute('data-gfix-native-more-wrap') !== '1') {
                        child.setAttribute('data-gfix-native-more-wrap', '1');
                    }
                } else if (child.getAttribute('data-gfix-archived-nav') !== '1') {
                    child.setAttribute('data-gfix-archived-nav', '1');
                }
            });
            if (otherMenu.style.margin !== '0px') otherMenu.style.margin = '0';
            if (otherMenu.style.padding !== '0px') otherMenu.style.padding = '0';
            if (otherMenu.style.minHeight !== '0px') otherMenu.style.minHeight = '0';
        } else {
            const selectors = ['a[href*="/library"]', 'a[href*="/scheduled"]', 'a[href*="/students"]', 'a[href*="/images"]', 'a[href*="/imagine"]', 'a[href*="/my-stuff"]'];
            for (const sel of selectors) {
                const a = sideNav.querySelector(sel);
                if (a && a.parentElement && a.parentElement !== sideNav && a.parentElement.getAttribute('data-gfix-archived-nav') !== '1') {
                    a.parentElement.setAttribute('data-gfix-archived-nav', '1');
                }
            }
            const imgEntry = findSideNavImagesEntry(sideNav);
            if (imgEntry && imgEntry.parentElement && imgEntry.parentElement !== sideNav && imgEntry.parentElement.getAttribute('data-gfix-archived-nav') !== '1') {
                imgEntry.parentElement.setAttribute('data-gfix-archived-nav', '1');
            }
            if (nativeMoreBtn && nativeMoreBtn.parentElement && nativeMoreBtn.parentElement !== sideNav && nativeMoreBtn.parentElement.getAttribute('data-gfix-native-more-wrap') !== '1') {
                nativeMoreBtn.parentElement.setAttribute('data-gfix-native-more-wrap', '1');
            }
        }
        const nbBtn = sideNav.querySelector('button[aria-label*="Notebooks" i], button[aria-label*="笔记本"]');
        if (nbBtn) {
            const section = nbBtn.closest('section');
            let wrap = section;
            while (wrap && wrap.parentElement && wrap.parentElement !== sideNav) {
                const p = wrap.parentElement;
                if (p.children.length > 1 && p.querySelector('button[aria-label*="全部"], button[aria-label*="All" i]')) {
                    break;
                }
                wrap = p;
            }
            if (wrap && wrap.getAttribute('data-gfix-archived-nav') !== '1') {
                wrap.setAttribute('data-gfix-archived-nav', '1');
            }
        }
    }
    function toggleMorePopover() {
        if (morePopoverEl.classList.contains('open')) {
            closeMorePopover();
            return;
        }
        buildMorePopoverItems();
        const r = moreBtnEl.getBoundingClientRect();
        morePopoverEl.style.left = `${Math.min(window.innerWidth - 190, Math.round(r.right + 6))}px`;
        morePopoverEl.style.top = `${Math.round(r.top)}px`;
        morePopoverEl.classList.add('open');
        moreBtnEl.classList.add('open');
    }
    function closeMorePopover() {
        morePopoverEl.classList.remove('open');
        moreBtnEl.classList.remove('open');
    }
    function extractCleanNavLabel(node) {
        if (!node) return '';
        const clone = node.cloneNode(true);
        clone.querySelectorAll('mat-icon, svg, [aria-hidden="true"], .material-symbols-outlined, .google-symbols, kbd').forEach((n) => n.remove());
        let txt = (clone.textContent || '').replace(/\s+/g, ' ').trim();
        txt = txt.replace(/^[a-z0-9_]+(?=[A-Z\u4e00-\u9fff])/g, '').trim();
        if (!txt) {
            txt = (node.getAttribute('aria-label') || node.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
        }
        return txt;
    }
    function buildMorePopoverItems() {
        const sideNav = document.querySelector('[data-test-id="side-nav"]') || document;
        const otherMenu = findSideNavSecondaryMenu(sideNav);
        const nativeMore = findSideNavNativeMoreBtn(otherMenu || sideNav);
        const nodes = [];
        const addedTargets = new Set();
        const pushEntry = (label, iconFn, target) => {
            if (!target || addedTargets.has(target)) return;
            addedTargets.add(target);
            nodes.push(
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'gfix-pop-item',
                        onClick: () => {
                            closeMorePopover();
                            target.click();
                        },
                    },
                    [iconFn(), el('span', { text: label })]
                )
            );
        };
        pushEntry(I18N.navImages, ICONS.images, findSideNavImagesEntry(sideNav));
        const entries = [
            { label: I18N.navLibrary, icon: ICONS.library, sel: 'a[href*="/library"]' },
            { label: I18N.navScheduled, icon: ICONS.scheduled, sel: 'a[href*="/scheduled"]' },
            { label: I18N.navCustomize, icon: ICONS.settings, sel: 'a[href*="/customize"]' },
            { label: I18N.navStudents, icon: ICONS.students, sel: 'a[href*="/students"]' },
            { label: I18N.navNewNotebook, icon: ICONS.notebook, sel: 'a[href*="/notebooks/create"]' },
        ];
        for (const item of entries) {
            pushEntry(item.label, item.icon, sideNav.querySelector(item.sel));
        }
        if (otherMenu) {
            for (const item of otherMenu.querySelectorAll('a, button')) {
                if (item === nativeMore || item.id === 'gfix-more-btn' || addedTargets.has(item)) continue;
                const label = extractCleanNavLabel(item);
                if (!label) continue;
                pushEntry(label, ICONS.library, item);
            }
        }
        if (nativeMore) {
            if (nodes.length > 0) nodes.push(el('div', { className: 'gfix-pop-sep' }));
            nodes.push(
                el(
                    'button',
                    {
                        type: 'button',
                        className: 'gfix-pop-item',
                        onClick: () => {
                            const r = moreBtnEl.getBoundingClientRect();
                            document.documentElement.style.setProperty('--gfix-more-x', `${Math.round(r.left)}px`);
                            document.documentElement.style.setProperty('--gfix-more-y', `${Math.round(r.top)}px`);
                            closeMorePopover();
                            nativeMore.click();
                        },
                    },
                    [ICONS.moreHoriz(), el('span', { text: I18N.navMoreOptions })]
                )
            );
        }
        morePopoverEl.replaceChildren(...nodes);
    }
    function scrollToChatBottom() {
        resetReadingScrollLock(); markScriptScroll(900);
        const candidates = [
            getScrollport(),
            ...Array.from(document.querySelectorAll('.base-ui-disable-scrollbar, [data-chat-scrollport]')).filter(
                (n) => !n.closest('bard-sidenav, [data-test-id="side-nav"]')
            ),
        ].filter(Boolean);
        let best = null;
        for (const c of candidates) {
            if (c.scrollHeight > c.clientHeight + 4 && (!best || c.clientHeight > best.clientHeight)) {
                best = c;
            }
        }
        if (best) {
            best.scrollTo({ top: best.scrollHeight, behavior: 'smooth' });
            return;
        }
        const turns = collectTurns();
        if (turns.length > 0) {
            const last = turns[turns.length - 1];
            (last.modelEl || last.userEl).scrollIntoView({ behavior: 'smooth', block: 'end' });
        }
    }
    function patchVoiceButtonToScrollDown() {
        return;
    }
    function stripBottomScrimShadows(chatArea, inputBox) {
        if (!inputBox) return;
        if (!document.documentElement.classList.contains('gfix-in-chat')) return;
        const dock = inputBox.closest('[data-chat-composer-dock]');
        let pill = (dock || chatArea).querySelector('[data-gfix-composer-pill="1"]');
        if (!pill) {
            let cur = inputBox.parentElement;
            for (let i = 0; i < 10 && cur && cur !== dock && cur !== chatArea; i++) {
                const st = getComputedStyle(cur);
                const br = parseFloat(st.borderTopLeftRadius) || 0;
                const hasSolidBg =
                      st.backgroundColor &&
                      st.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
                      st.backgroundColor !== 'transparent' &&
                      !st.backgroundImage.includes('gradient');
                if (br >= 14 && hasSolidBg) {
                    pill = cur;
                }
                cur = cur.parentElement;
            }
            if (pill) {
                pill.setAttribute('data-gfix-composer-pill', '1');
                pill.removeAttribute('data-gfix-no-scrim');
            }
        }
        if (pill) {
            const sampleBtn = Array.from(pill.querySelectorAll('button')).find(
                (b) => !b.closest('#gfix-input-actions') && !b.hasAttribute('data-gfix-voice-btn') && b.getBoundingClientRect().width > 0
            );
            if (sampleBtn) {
                const sc = getComputedStyle(sampleBtn).color;
                if (sc && sc !== 'rgba(0, 0, 0, 0)') {
                    document.documentElement.style.setProperty('--gfix-composer-icon-color', sc);
                }
            }
        }
        let anc = (pill || inputBox).parentElement;
        while (anc && anc !== chatArea && anc !== document.body) {
            if (anc !== pill && anc.getAttribute('data-gb-chat-scroller') !== '1' && !isGeminiBridgeNode(anc)) {
                const st = getComputedStyle(anc);
                const beforeBg = getComputedStyle(anc, '::before').backgroundImage || '';
                const afterBg = getComputedStyle(anc, '::after').backgroundImage || '';
                const hasBgImg =
                      (st.backgroundImage && st.backgroundImage.includes('url(')) ||
                      beforeBg.includes('url(') ||
                      afterBg.includes('url(');
                if (hasBgImg) {
                    anc.setAttribute('data-gfix-has-bgimg', '1');
                    anc = anc.parentElement;
                    continue;
                }
                if (
                    (st.backgroundImage && st.backgroundImage.includes('gradient')) ||
                    beforeBg.includes('gradient') ||
                    afterBg.includes('gradient') ||
                    (st.boxShadow && st.boxShadow !== 'none')
                ) {
                    anc.setAttribute('data-gfix-no-scrim', '1');
                }
            }
            anc = anc.parentElement;
        }
        for (const d of chatArea.querySelectorAll('div')) {
            if (pill && (d === pill || pill.contains(d) || d.contains(pill))) continue;
            if (d.getAttribute('data-gb-chat-scroller') === '1' || isGeminiBridgeNode(d)) continue;
            if (d.closest('article, [data-test-id="model-response"], [data-test-id="user-query"], [data-testid="code-block"]')) {
                continue;
            }
            const r = d.getBoundingClientRect();
            if (r.height === 0 || r.height > 260 || r.bottom < window.innerHeight - 260) continue;
            if (d.querySelector('img, picture, video, canvas')) continue;
            const st = getComputedStyle(d);
            if (st.backgroundImage && st.backgroundImage.includes('url(')) continue;
            if (
                (st.backgroundImage && st.backgroundImage.includes('gradient')) ||
                (st.maskImage && st.maskImage !== 'none') ||
                (st.webkitMaskImage && st.webkitMaskImage !== 'none')
            ) {
                d.setAttribute('data-gfix-no-scrim', '1');
            }
        }
    }
    function hideNativeScrollDownAndDisclaimer() {
        document.querySelectorAll('[data-gfix-disclaimer="1"]').forEach((elNode) => {
            const txt = (elNode.textContent || '').trim();
            if (
                txt.length > 120 ||
                elNode.querySelector('article, section, textarea, [contenteditable="true"], button, [data-chat-scrollport]') ||
                elNode.hasAttribute('data-chat-container') ||
                elNode.hasAttribute('data-chat-island-root')
            ) {
                elNode.removeAttribute('data-gfix-disclaimer');
            }
        });
        const chatArea = getChatArea();
        if (!chatArea) return;
        const chatRect = chatArea.getBoundingClientRect();
        const chatCenterX = chatRect.left + chatRect.width / 2;
        const exclude =
              'bard-sidenav, [data-test-id="side-nav"], article, [data-test-id="model-response"], [data-test-id="user-query"], [data-testid="code-block"], .cdk-overlay-container, #gfix-dial-wrap, #gfix-input-actions, [data-gemini-bridge-host], [data-gb-inline-progress="1"], [data-gb-file-cards="1"], [data-gb-hijacked]';
        const explicit = chatArea.querySelectorAll(
            '[data-testid*="scroll-to-bottom" i], [data-test-id*="scroll-to-bottom" i], button[aria-label*="滚动到底部"], button[aria-label*="回到底部"], button[aria-label*="跳转到底部"], button[aria-label*="Scroll to bottom" i]'
        );
        explicit.forEach((b) => {
            if (!b.closest(exclude)) b.setAttribute('data-gfix-hide-native-scroll', '1');
        });
        const inputBox = chatArea.querySelector('[contenteditable="true"], textarea');
        const inputRect = inputBox ? inputBox.getBoundingClientRect() : null;
        for (const btn of chatArea.querySelectorAll('button')) {
            if (btn.getAttribute('data-gfix-hide-native-scroll') === '1') continue;
            if (btn.closest(exclude)) continue;
            if (btn.closest('rich-textarea, form, [role="textbox"]')) continue;
            const r = btn.getBoundingClientRect();
            if (r.width < 26 || r.width > 56 || r.height < 26 || r.height > 56) continue;
            if (Math.abs(r.width - r.height) > 10) continue;
            if (Math.abs(r.left + r.width / 2 - chatCenterX) > 110) continue;
            if (r.bottom < window.innerHeight * 0.45 || r.bottom > window.innerHeight - 36) continue;
            if (inputRect && inputRect.height > 0 && r.top > inputRect.top + 8) continue;
            const txt = (btn.textContent || '').trim().toLowerCase();
            if (/arrow_downward|keyboard_arrow_down|south|expand_more|vertical_align_bottom|↓/.test(txt) || (txt.length === 0 && btn.querySelector('svg'))) {
                btn.setAttribute('data-gfix-hide-native-scroll', '1');
            }
        }
        if (inputBox && inputRect && inputRect.height > 0) {
            stripBottomScrimShadows(chatArea, inputBox);
        }
        if (!inputBox || !inputRect || inputRect.height === 0) return;
        const msgAncestors =
              'article, [data-test-id="model-response"], [data-test-id="user-query"], [data-testid="code-block"], [data-chat-scrollport]';
        const regex = /Gemini\s*是一款\s*AI\s*工具|其回答未必正确无误|Gemini\s+can\s+make\s+mistakes/i;
        const walker = document.createTreeWalker(chatArea, NodeFilter.SHOW_TEXT);
        let textNode;
        while ((textNode = walker.nextNode())) {
            const val = (textNode.nodeValue || '').trim();
            if (!val || val.length > 100 || !regex.test(val)) continue;
            const host = textNode.parentElement;
            if (!host || host.getAttribute('data-gfix-disclaimer') === '1') continue;
            if (host.closest(msgAncestors)) continue;
            if (host.querySelector('article, section, textarea, [contenteditable="true"], button, input, [data-chat-scrollport]')) continue;
            const hr = host.getBoundingClientRect();
            if (hr.height === 0 || hr.height > 88 || hr.top < inputRect.bottom - 6) continue;
            let hideTarget = host;
            let p = host.parentElement;
            for (let i = 0; i < 3 && p && p !== chatArea; i++) {
                if (
                    p.children.length === 1 &&
                    !p.hasAttribute('data-chat-container') &&
                    !p.hasAttribute('data-chat-island-root') &&
                    !p.querySelector('article, section, textarea, [contenteditable="true"], button, input, [data-chat-scrollport]') &&
                    (p.textContent || '').trim().length <= 120 &&
                    p.getBoundingClientRect().height <= 48
                ) {
                    hideTarget = p;
                    p = p.parentElement;
                } else {
                    break;
                }
            }
            hideTarget.setAttribute('data-gfix-disclaimer', '1');
            if (hideTarget.parentElement && hideTarget.parentElement !== chatArea) {
                hideTarget.parentElement.setAttribute('data-gfix-input-wrap', '1');
            }
        }
    }
    // --- Turn Dial Navigator, Settings & Export ---
    let dialWrapEl = null;
    let dialEl = null;
    let previewEl = null;
    let prevTurnBtn = null;
    let nextTurnBtn = null;
    let toBottomBtn = null;
    let dialLoad10Btn = null;
    let dialLoadAllBtn = null;
    let dialStopLoadBtn = null;
    let dialLoadBarEl = null;
    let cachedTurns = [];
    let lastTurnSig = '';
    let activeTurnIdx = 0;
    let wheelThrottleTs = 0;
    let scrollRaf = 0;
    let exportTurnBtn = null;
    let exportPopEl = null;
    let exportPopTitleEl = null;
    let exportPopInfoEl = null;
    let exportMdBtnEl = null;
    let exportTxtBtnEl = null;
    let settingsTurnBtn = null;
    let settingsPopEl = null;
    let settingsTitleEl = null;
    let wideLabelEl = null;
    let wideValEl = null;
    let wideRangeEl = null;
    let widePresetBtns = [];
    let dialSideLabelEl = null;
    let dialSideBtns = [];
    let codeLinesLabelEl = null;
    let codeLinesValEl = null;
    let codeLinesBtns = [];
    let ctrlEnterLabelEl = null;
    let ctrlEnterSubEl = null;
    let ctrlEnterSwitchEl = null;
    let antiScrollLabelEl = null;
    let antiScrollSubEl = null;
    let antiScrollSwitchEl = null;
    let l3KeepLabelEl = null;
    let l3KeepValEl = null;
    let l3KeepBtns = [];
    let topRightLabelEl = null;
    let topRightSubEl = null;
    let topRightSwitchEl = null;
    function getWideMode() {
        const raw = String(GM_getValue(WIDE_MODE_KEY, 'default') || 'default').trim();
        if (raw === 'default' || raw === 'full') return raw;
        const num = parseInt(raw, 10);
        if (!Number.isNaN(num) && num >= 760 && num <= 1800) return String(num);
        return 'default';
    }
    function setWideMode(val) {
        const next = String(val || 'default').trim();
        GM_setValue(WIDE_MODE_KEY, next);
        applyWideMode();
        updateSettingsPopUI();
        syncTurnsAndDial();
        if (doneToastEl && doneToastEl.classList.contains('show')) positionDoneToast();
        updateFloatingCollapsePill();
    }
    function patchWideModeTargets() {
        const mode = getWideMode();
        if (mode === 'default' || !document.documentElement.classList.contains('gfix-in-chat')) return;
        const scroller = getScrollport();
        const chatArea = getChatArea();
        const dock = document.querySelector('[data-chat-composer-dock]');
        const markConstrainedAncestors = (startNode, stopNode) => {
            let cur = startNode;
            for (let depth = 0; depth < 9 && cur && cur !== stopNode && cur !== document.body; depth++) {
                if (cur.getAttribute('data-gfix-wide-col') === '1') {
                    cur = cur.parentElement;
                    continue;
                }
                const styleAttr = cur.getAttribute('style') || '';
                const cs = getComputedStyle(cur);
                const mw = parseFloat(cs.maxWidth);
                if (styleAttr.includes('--x-maxWidth') || (!Number.isNaN(mw) && mw >= 520 && mw <= 960)) {
                    cur.setAttribute('data-gfix-wide-col', '1');
                }
                cur = cur.parentElement;
            }
        };
        document.querySelectorAll('section[data-test-id="model-response"], [data-test-id="model-response"], section[data-test-id="user-query"], [data-test-id="user-query"]').forEach((sec) => {
            markConstrainedAncestors(sec, scroller || chatArea);
            if (sec.matches('[data-test-id="model-response"]')) {
                Array.from(sec.children).forEach((ch) => {
                    const cs = getComputedStyle(ch);
                    const mw = parseFloat(cs.maxWidth);
                    if (!Number.isNaN(mw) && mw >= 520 && mw <= 960) {
                        ch.setAttribute('data-gfix-wide-col', '1');
                    }
                });
            }
        });
        const pill = document.querySelector('[data-gfix-composer-pill="1"]');
        if (pill) {
            markConstrainedAncestors(pill, dock || chatArea);
        } else if (dock) {
            Array.from(dock.children).forEach((ch) => {
                const cs = getComputedStyle(ch);
                const mw = parseFloat(cs.maxWidth);
                if ((ch.getAttribute('style') || '').includes('--x-maxWidth') || (!Number.isNaN(mw) && mw >= 520 && mw <= 960)) {
                    ch.setAttribute('data-gfix-wide-col', '1');
                }
            });
        }
    }
    function applyWideMode() {
        const mode = getWideMode();
        const root = document.documentElement;
        if (mode === 'default') {
            root.removeAttribute('data-gfix-wide');
            root.style.removeProperty('--gfix-wide-max-w');
        } else if (mode === 'full') {
            root.setAttribute('data-gfix-wide', 'full');
            root.style.setProperty('--gfix-wide-max-w', '100%');
            patchWideModeTargets();
        } else {
            root.setAttribute('data-gfix-wide', 'custom');
            root.style.setProperty('--gfix-wide-max-w', `${mode}px`);
            patchWideModeTargets();
        }
    }
    function formatWideModeLabel(mode) {
        if (mode === 'default') return I18N.wideCurrentDefault;
        if (mode === 'full') return I18N.wideCurrentFull;
        return `${mode}px`;
    }
    function updateSettingsPopUI() {
        const mode = getWideMode();
        const side = getDialSide();
        const lines = getCodeMaxLines();
        const ctrlOn = isCtrlEnterSendEnabled();
        if (settingsTitleEl) settingsTitleEl.textContent = I18N.settingsTitle;
        if (wideLabelEl) wideLabelEl.textContent = I18N.wideTitle;
        if (wideValEl) wideValEl.textContent = formatWideModeLabel(mode);
        if (wideRangeEl) {
            const num = mode === 'default' ? 760 : mode === 'full' ? 1600 : Math.max(760, Math.min(1600, parseInt(mode, 10) || 960));
            wideRangeEl.value = String(num);
        }
        widePresetBtns.forEach(({ btn, value, labelFn }) => {
            btn.textContent = labelFn();
            btn.classList.toggle('active', mode === value);
        });
        if (dialSideLabelEl) dialSideLabelEl.textContent = I18N.settingsDialSide;
        dialSideBtns.forEach(({ btn, value, labelFn }) => {
            btn.textContent = labelFn();
            btn.classList.toggle('active', side === value);
        });
        if (codeLinesLabelEl) codeLinesLabelEl.textContent = I18N.settingsCodeLines;
        if (codeLinesValEl) codeLinesValEl.textContent = lines === 0 ? I18N.codeFoldOff : I18N.linesCount(lines);
        codeLinesBtns.forEach(({ btn, value, labelFn }) => {
            btn.textContent = labelFn();
            btn.classList.toggle('active', lines === value);
        });
        if (ctrlEnterLabelEl) ctrlEnterLabelEl.textContent = I18N.settingsCtrlEnter;
        if (ctrlEnterSubEl) ctrlEnterSubEl.textContent = I18N.settingsCtrlEnterDesc;
        if (ctrlEnterSwitchEl) {
            ctrlEnterSwitchEl.classList.toggle('on', ctrlOn);
            ctrlEnterSwitchEl.setAttribute('aria-pressed', ctrlOn ? 'true' : 'false');
        }
        const antiScrollOn = isAntiAutoScrollEnabled();
        if (antiScrollLabelEl) antiScrollLabelEl.textContent = I18N.settingsAntiScroll;
        if (antiScrollSubEl) antiScrollSubEl.textContent = I18N.settingsAntiScrollDesc;
        if (antiScrollSwitchEl) {
            antiScrollSwitchEl.classList.toggle('on', antiScrollOn);
            antiScrollSwitchEl.setAttribute('aria-pressed', antiScrollOn ? 'true' : 'false');
        }
        const l3Keep = getL3KeepRecent();
        if (l3KeepLabelEl) l3KeepLabelEl.textContent = I18N.settingsL3Keep;
        if (l3KeepValEl) l3KeepValEl.textContent = l3Keep === 0 ? I18N.l3KeepAll : I18N.l3KeepTurns(l3Keep);
        l3KeepBtns.forEach(({ btn, value, labelFn }) => {
            btn.textContent = labelFn();
            btn.classList.toggle('active', l3Keep === value);
        });
        const topRightOn = isShowTopRightEnabled();
        if (topRightLabelEl) topRightLabelEl.textContent = I18N.settingsTopRight;
        if (topRightSubEl) topRightSubEl.textContent = I18N.settingsTopRightDesc;
        if (topRightSwitchEl) {
            topRightSwitchEl.classList.toggle('on', topRightOn);
            topRightSwitchEl.setAttribute('aria-pressed', topRightOn ? 'true' : 'false');
        }
        if (settingsTurnBtn) {
            settingsTurnBtn.setAttribute('aria-label', I18N.settingsBtnTitle);
            settingsTurnBtn.setAttribute('title', I18N.settingsBtnTitle);
            settingsTurnBtn.classList.toggle('active', Boolean(settingsPopEl && settingsPopEl.classList.contains('open')));
        }
    }
    function initSettingsPop() {
        if (settingsPopEl) return;
        settingsTitleEl = el('span', { className: 'gfix-wp-title', text: I18N.settingsTitle });
        const closeBtn = el('button', {
            type: 'button',
            className: 'gfix-sp-iconbtn',
            text: '×',
            onClick: (e) => {
                e.stopPropagation();
                closeSettingsPop();
            },
        });
        const head = el('div', { className: 'gfix-wp-head' }, [settingsTitleEl, closeBtn]);
        wideLabelEl = el('span', { className: 'gfix-set-label', text: I18N.wideTitle });
        wideValEl = el('span', { className: 'gfix-wp-val', text: '' });
        const wideHead = el('div', { className: 'gfix-set-row' }, [wideLabelEl, wideValEl]);
        const presetDefs = [
            { value: 'default', labelFn: () => I18N.wideDefault },
            { value: '960', labelFn: () => '960px' },
            { value: '1160', labelFn: () => '1160px' },
            { value: 'full', labelFn: () => I18N.wideFull },
        ];
        widePresetBtns = presetDefs.map((def) => {
            const btn = el('button', {
                type: 'button',
                className: 'gfix-wp-preset',
                text: def.labelFn(),
                onClick: (e) => {
                    e.stopPropagation();
                    setWideMode(def.value);
                },
            });
            return { btn, value: def.value, labelFn: def.labelFn };
        });
        const presetsRow = el('div', { className: 'gfix-wp-presets' }, widePresetBtns.map((x) => x.btn));
        wideRangeEl = el('input', {
            type: 'range',
            className: 'gfix-wp-range',
            min: '760',
            max: '1600',
            step: '20',
            value: '960',
            onInput: (e) => {
                const v = parseInt(e.target.value, 10);
                if (v <= 760) setWideMode('default');
                else if (v >= 1600) setWideMode('full');
                else setWideMode(String(v));
            },
        });
        const scaleRow = el('div', { className: 'gfix-wp-scale' }, [
            el('span', { text: '760px' }),
            el('span', { text: '1160px' }),
            el('span', { text: '1600px' }),
        ]);
        const wideSec = el('div', { className: 'gfix-set-sec' }, [wideHead, presetsRow, el('div', { className: 'gfix-wp-slider-wrap' }, [wideRangeEl, scaleRow])]);
        dialSideLabelEl = el('span', { className: 'gfix-set-label', text: I18N.settingsDialSide });
        const sideDefs = [
            { value: 'left', labelFn: () => I18N.sideLeft },
            { value: 'right', labelFn: () => I18N.sideRight },
        ];
        dialSideBtns = sideDefs.map((def) => {
            const btn = el('button', {
                type: 'button',
                className: 'gfix-wp-preset',
                text: def.labelFn(),
                onClick: (e) => {
                    e.stopPropagation();
                    GM_setValue(DIAL_SIDE_KEY, def.value);
                    syncTurnsAndDial();
                    updateSettingsPopUI();
                    positionSettingsPop();
                },
            });
            return { btn, value: def.value, labelFn: def.labelFn };
        });
        const sideSec = el('div', { className: 'gfix-set-sec' }, [dialSideLabelEl, el('div', { className: 'gfix-seg-2' }, dialSideBtns.map((x) => x.btn))]);
        codeLinesLabelEl = el('span', { className: 'gfix-set-label', text: I18N.settingsCodeLines });
        codeLinesValEl = el('span', { className: 'gfix-wp-val', text: '' });
        const codeHead = el('div', { className: 'gfix-set-row' }, [codeLinesLabelEl, codeLinesValEl]);
        const lineDefs = [
            { value: 5, labelFn: () => '5' },
            { value: 10, labelFn: () => '10' },
            { value: 15, labelFn: () => '15' },
            { value: 20, labelFn: () => '20' },
            { value: 0, labelFn: () => I18N.codeFoldOff },
        ];
        codeLinesBtns = lineDefs.map((def) => {
            const btn = el('button', {
                type: 'button',
                className: 'gfix-wp-preset',
                text: def.labelFn(),
                onClick: (e) => {
                    e.stopPropagation();
                    setCodeMaxLines(def.value);
                },
            });
            return { btn, value: def.value, labelFn: def.labelFn };
        });
        const codeSec = el('div', { className: 'gfix-set-sec' }, [codeHead, el('div', { className: 'gfix-seg-5' }, codeLinesBtns.map((x) => x.btn))]);
        ctrlEnterLabelEl = el('span', { className: 'gfix-set-label', text: I18N.settingsCtrlEnter });
        ctrlEnterSubEl = el('span', { className: 'gfix-set-sub', text: I18N.settingsCtrlEnterDesc });
        ctrlEnterSwitchEl = el('button', {
            type: 'button',
            className: 'gfix-switch',
            onClick: (e) => {
                e.stopPropagation();
                setCtrlEnterSendEnabled(!isCtrlEnterSendEnabled());
            },
        });
        const ctrlSec = el('div', { className: 'gfix-set-sec' }, [
            el('div', { className: 'gfix-set-row' }, [ctrlEnterLabelEl, ctrlEnterSwitchEl]),
            ctrlEnterSubEl,
        ]);
        antiScrollLabelEl = el('span', { className: 'gfix-set-label', text: I18N.settingsAntiScroll });
        antiScrollSubEl = el('span', { className: 'gfix-set-sub', text: I18N.settingsAntiScrollDesc });
        antiScrollSwitchEl = el('button', {
            type: 'button',
            className: 'gfix-switch',
            onClick: (e) => {
                e.stopPropagation();
                setAntiAutoScrollEnabled(!isAntiAutoScrollEnabled());
            },
        });
        const antiScrollSec = el('div', { className: 'gfix-set-sec' }, [
            el('div', { className: 'gfix-set-row' }, [antiScrollLabelEl, antiScrollSwitchEl]),
            antiScrollSubEl,
        ]);
        l3KeepLabelEl = el('span', { className: 'gfix-set-label', text: I18N.settingsL3Keep });
        l3KeepValEl = el('span', { className: 'gfix-wp-val', text: '' });
        const l3Defs = [
            { value: 0, labelFn: () => I18N.l3KeepAll },
            { value: 10, labelFn: () => I18N.l3KeepTurns(10) },
            { value: 20, labelFn: () => I18N.l3KeepTurns(20) },
            { value: 30, labelFn: () => I18N.l3KeepTurns(30) },
        ];
        l3KeepBtns = l3Defs.map((def) => {
            const btn = el('button', {
                type: 'button',
                className: 'gfix-wp-preset',
                text: def.labelFn(),
                onClick: (e) => {
                    e.stopPropagation();
                    setL3KeepRecent(def.value);
                },
            });
            return { btn, value: def.value, labelFn: def.labelFn };
        });
        const l3Sec = el('div', { className: 'gfix-set-sec' }, [
            el('div', { className: 'gfix-set-row' }, [l3KeepLabelEl, l3KeepValEl]),
            el('div', { className: 'gfix-seg-4' }, l3KeepBtns.map((x) => x.btn)),
        ]);
        topRightLabelEl = el('span', { className: 'gfix-set-label', text: I18N.settingsTopRight });
        topRightSubEl = el('span', { className: 'gfix-set-sub', text: I18N.settingsTopRightDesc });
        topRightSwitchEl = el('button', {
            type: 'button',
            className: 'gfix-switch',
            onClick: (e) => {
                e.stopPropagation();
                setShowTopRightEnabled(!isShowTopRightEnabled());
            },
        });
        const topRightSec = el('div', { className: 'gfix-set-sec' }, [
            el('div', { className: 'gfix-set-row' }, [topRightLabelEl, topRightSwitchEl]),
            topRightSubEl,
        ]);
        settingsPopEl = el('div', { id: 'gfix-settings-pop' }, [
            head,
            el('div', { className: 'gfix-set-sep' }),
            wideSec,
            el('div', { className: 'gfix-set-sep' }),
            sideSec,
            el('div', { className: 'gfix-set-sep' }),
            codeSec,
            el('div', { className: 'gfix-set-sep' }),
            ctrlSec,
            el('div', { className: 'gfix-set-sep' }),
            antiScrollSec,
            el('div', { className: 'gfix-set-sep' }),
            l3Sec,
            el('div', { className: 'gfix-set-sep' }),
            topRightSec,
        ]);
        document.body.appendChild(settingsPopEl);
        document.addEventListener('click', (e) => {
            if (!settingsPopEl || !settingsPopEl.classList.contains('open')) return;
            if (settingsPopEl.contains(e.target) || (settingsTurnBtn && settingsTurnBtn.contains(e.target))) return;
            closeSettingsPop();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && settingsPopEl && settingsPopEl.classList.contains('open')) {
                closeSettingsPop();
            }
        });
        updateSettingsPopUI();
    }
    function positionPopNextToDialBtn(popEl, btnEl, popW, minBottomSpace = 220) {
        if (!popEl) return;
        const w = Math.min(popW, window.innerWidth - 64);
        if (btnEl && btnEl.getBoundingClientRect().width > 0) {
            const r = btnEl.getBoundingClientRect();
            const targetDialLeft = dialWrapEl && dialWrapEl.dataset.gfixTargetLeft ? Number(dialWrapEl.dataset.gfixTargetLeft) : NaN;
            const targetDialW = dialWrapEl && dialWrapEl.dataset.gfixTargetW ? Number(dialWrapEl.dataset.gfixTargetW) : NaN;
            const anchorLeft = Number.isFinite(targetDialLeft) ? targetDialLeft : r.left;
            const anchorRight = Number.isFinite(targetDialLeft) && Number.isFinite(targetDialW) ? targetDialLeft + targetDialW : r.right;
            const preferLeft = getDialSide() === 'right' || anchorRight + 12 + w > window.innerWidth - 12;
            const left = preferLeft
                ? Math.max(12, Math.round(anchorLeft - w - 12))
                : Math.min(window.innerWidth - w - 12, Math.round(anchorRight + 12));
            const top = Math.max(16, Math.min(window.innerHeight - minBottomSpace, Math.round(r.top - 6)));
            popEl.style.left = `${left}px`;
            popEl.style.top = `${top}px`;
            return;
        }
        popEl.style.left = `${Math.max(16, Math.round((window.innerWidth - w) / 2))}px`;
        popEl.style.top = '88px';
    }
    function positionSettingsPop() {
        if (!settingsPopEl) return;
        const w = Math.min(292, window.innerWidth - 64);
        if (settingsTurnBtn && settingsTurnBtn.getBoundingClientRect().width > 0) {
            const r = settingsTurnBtn.getBoundingClientRect();
            const targetDialLeft = dialWrapEl && dialWrapEl.dataset.gfixTargetLeft ? Number(dialWrapEl.dataset.gfixTargetLeft) : NaN;
            const targetDialW = dialWrapEl && dialWrapEl.dataset.gfixTargetW ? Number(dialWrapEl.dataset.gfixTargetW) : NaN;
            const anchorLeft = Number.isFinite(targetDialLeft) ? targetDialLeft : r.left;
            const anchorRight = Number.isFinite(targetDialLeft) && Number.isFinite(targetDialW) ? targetDialLeft + targetDialW : r.right;
            const preferLeft = getDialSide() === 'right' || anchorRight + 12 + w > window.innerWidth - 12;
            const left = preferLeft
                ? Math.max(12, Math.round(anchorLeft - w - 12))
                : Math.min(window.innerWidth - w - 12, Math.round(anchorRight + 12));
            settingsPopEl.style.left = `${left}px`;
            settingsPopEl.style.top = '50vh';
            return;
        }
        settingsPopEl.style.left = `${Math.max(16, Math.round((window.innerWidth - w) / 2))}px`;
        settingsPopEl.style.top = '50vh';
    }
    function openSettingsPop() {
        initSettingsPop();
        if (previewEl) previewEl.classList.remove('show');
        closeHistorySearch();
        closeExportPop();
        updateSettingsPopUI();
        settingsPopEl.classList.add('open');
        positionSettingsPop();
        if (settingsTurnBtn) settingsTurnBtn.classList.add('active');
    }
    function closeSettingsPop() {
        if (settingsPopEl) settingsPopEl.classList.remove('open');
        if (settingsTurnBtn) settingsTurnBtn.classList.remove('active');
    }
    function toggleSettingsPop() {
        if (settingsPopEl && settingsPopEl.classList.contains('open')) {
            closeSettingsPop();
        } else {
            openSettingsPop();
        }
    }
    function updateExportPopUI() {
        const count = collectTurns().length;
        if (exportPopTitleEl) exportPopTitleEl.textContent = I18N.exportPopTitle;
        if (exportPopInfoEl) exportPopInfoEl.textContent = I18N.exportPopInfo(count);
        if (exportMdBtnEl) {
            const lbl = exportMdBtnEl.querySelector('.gfix-exp-lbl');
            if (lbl) lbl.textContent = I18N.exportMdMode;
        }
        if (exportTxtBtnEl) {
            const lbl = exportTxtBtnEl.querySelector('.gfix-exp-lbl');
            if (lbl) lbl.textContent = I18N.exportTxtMode;
        }
        if (exportTurnBtn) {
            exportTurnBtn.setAttribute('aria-label', I18N.exportBtnTitle);
            exportTurnBtn.setAttribute('title', I18N.exportBtnTitle);
            exportTurnBtn.classList.toggle('active', Boolean(exportPopEl && exportPopEl.classList.contains('open')));
        }
    }
    function initExportPop() {
        if (exportPopEl) return;
        exportPopTitleEl = el('span', { className: 'gfix-wp-title', text: I18N.exportPopTitle });
        const closeBtn = el('button', {
            type: 'button',
            className: 'gfix-sp-iconbtn',
            text: '×',
            onClick: (e) => {
                e.stopPropagation();
                closeExportPop();
            },
        });
        const head = el('div', { className: 'gfix-wp-head' }, [exportPopTitleEl, closeBtn]);
        exportPopInfoEl = el('div', { className: 'gfix-set-sub', text: '' });
        exportMdBtnEl = el(
            'button',
            {
                type: 'button',
                className: 'gfix-exp-btn primary',
                onClick: (e) => {
                    e.stopPropagation();
                    closeExportPop();
                    exportConversation('md');
                },
            },
            [el('span', { className: 'gfix-exp-lbl', text: I18N.exportMdMode }), el('span', { className: 'gfix-exp-ext', text: '.md' })]
        );
        exportTxtBtnEl = el(
            'button',
            {
                type: 'button',
                className: 'gfix-exp-btn',
                onClick: (e) => {
                    e.stopPropagation();
                    closeExportPop();
                    exportConversation('txt');
                },
            },
            [el('span', { className: 'gfix-exp-lbl', text: I18N.exportTxtMode }), el('span', { className: 'gfix-exp-ext', text: '.txt' })]
        );
        exportPopEl = el('div', { id: 'gfix-export-pop' }, [head, exportPopInfoEl, exportMdBtnEl, exportTxtBtnEl]);
        document.body.appendChild(exportPopEl);
        document.addEventListener('click', (e) => {
            if (!exportPopEl || !exportPopEl.classList.contains('open')) return;
            if (exportPopEl.contains(e.target) || (exportTurnBtn && exportTurnBtn.contains(e.target))) return;
            closeExportPop();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && exportPopEl && exportPopEl.classList.contains('open')) {
                closeExportPop();
            }
        });
        updateExportPopUI();
    }
    function positionExportPop() {
        positionPopNextToDialBtn(exportPopEl, exportTurnBtn, 256, 180);
    }
    function openExportPop() {
        initExportPop();
        if (previewEl) previewEl.classList.remove('show');
        closeHistorySearch();
        closeSettingsPop();
        updateExportPopUI();
        exportPopEl.classList.add('open');
        positionExportPop();
        if (exportTurnBtn) exportTurnBtn.classList.add('active');
    }
    function closeExportPop() {
        if (exportPopEl) exportPopEl.classList.remove('open');
        if (exportTurnBtn) exportTurnBtn.classList.remove('active');
    }
    function toggleExportPop() {
        if (exportPopEl && exportPopEl.classList.contains('open')) {
            closeExportPop();
        } else {
            openExportPop();
        }
    }
    function extractCodeBlockData(blockEl) {
        let lang = '';
        const headerCand = blockEl.querySelector('[class*="header" i], [class*="lang" i], [data-testid*="lang" i], span');
        if (headerCand && !headerCand.closest('pre, code, .cm-scroller')) {
            const rawLang = (headerCand.textContent || '').trim().split(/\s+/)[0] || '';
            if (/^[a-z0-9#+.+-]{1,20}$/i.test(rawLang) && !/^(copy|download|code|expand|collapse|hide|show)$/i.test(rawLang)) {
                lang = rawLang.toLowerCase();
            }
        }
        const codeEl = blockEl.querySelector('code') || blockEl.querySelector('.cm-content') || blockEl.querySelector('pre') || blockEl;
        if (!lang && codeEl.className && typeof codeEl.className === 'string') {
            const m = codeEl.className.match(/language-([a-z0-9#+-]+)/i);
            if (m) lang = m[1].toLowerCase();
        }
        let codeText = '';
        const cmLines = codeEl.querySelectorAll ? codeEl.querySelectorAll('.cm-line') : [];
        if (cmLines.length > 0) {
            codeText = Array.from(cmLines).map((ln) => ln.textContent || '').join('\n');
        } else {
            codeText = (codeEl.textContent || '').replace(/\r\n/g, '\n');
        }
        codeText = codeText.replace(/^\n+|\n+$/g, '');
        return { lang, codeText };
    }
    function extractCodeBlockForMd(blockEl) {
        const { lang, codeText } = extractCodeBlockData(blockEl);
        let fenceLen = 3;
        const backtickRuns = codeText.match(/`+/g);
        if (backtickRuns) {
            for (const run of backtickRuns) {
                if (run.length >= fenceLen) fenceLen = run.length + 1;
            }
        }
        const fence = '`'.repeat(fenceLen);
        return `\n\n${fence}${lang}\n${codeText}\n${fence}\n\n`;
    }
    function tableElToMd(tableEl) {
        const rows = Array.from(tableEl.querySelectorAll('tr'));
        if (rows.length === 0) return '';
        const grid = rows.map((tr) =>
            Array.from(tr.children)
                .filter((c) => c.tagName === 'TH' || c.tagName === 'TD')
                .map((cell) => domToMarkdown(cell, { inline: true }).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim())
        ).filter((r) => r.length > 0);
        if (grid.length === 0) return '';
        const colCount = Math.max(...grid.map((r) => r.length));
        const padRow = (r) => {
            const out = r.slice();
            while (out.length < colCount) out.push('');
            return `| ${out.join(' | ')} |`;
        };
        const sep = `| ${Array(colCount).fill('---').join(' | ')} |`;
        const lines = [padRow(grid[0]), sep, ...grid.slice(1).map(padRow)];
        return `\n\n${lines.join('\n')}\n\n`;
    }
    function tableElToPlainText(tableEl) {
        const rows = Array.from(tableEl.querySelectorAll('tr'));
        if (rows.length === 0) return '';
        const lines = rows
            .map((tr) =>
                Array.from(tr.children)
                    .filter((c) => c.tagName === 'TH' || c.tagName === 'TD')
                    .map((cell) => domToPlainText(cell).replace(/\s+/g, ' ').trim())
                    .join('\t')
            )
            .filter(Boolean);
        return lines.length > 0 ? `\n\n${lines.join('\n')}\n\n` : '';
    }
    function domToMarkdown(node, opts = {}) {
        if (!node) return '';
        if (node.nodeType === 3) {
            return String(node.nodeValue || '').replace(/\u00a0/g, ' ');
        }
        if (node.nodeType !== 1) return '';
        const tag = node.tagName.toLowerCase();
        if (
            tag === 'script' ||
            tag === 'style' ||
            tag === 'noscript' ||
            tag === 'svg' ||
            tag === 'button' ||
            tag === 'input' ||
            tag === 'textarea' ||
            node.classList.contains('gfix-code-toggle-bar') ||
            node.classList.contains('gfix-reedit-bar') ||
            node.classList.contains('gfix-confirm-summary') ||
            node.classList.contains('sr-only') ||
            isGeminiBridgeNode(node) ||
            isGbFilesCodeBlock(node) ||
            node.matches('[data-testid="chat-response-action-bar"], [data-hide-from-message-actions], [data-testid="toggle-code-button"], [data-test-id="toggle-code-button"]')
        ) {
            return '';
        }
        if (node.classList.contains('katex-display') || node.classList.contains('katex') || tag === 'math') {
            const ann = node.querySelector('annotation[encoding="application/x-tex"]');
            if (ann && ann.textContent) {
                const tex = ann.textContent.trim();
                const isBlock = node.classList.contains('katex-display') || Boolean(node.closest('.katex-display'));
                return isBlock ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex}$`;
            }
        }
        const dataMath = node.getAttribute('data-math');
        if (dataMath) {
            const isBlock = tag === 'div' || node.classList.contains('math-block');
            return isBlock ? `\n\n$$\n${dataMath.trim()}\n$$\n\n` : `$${dataMath.trim()}$`;
        }
        if (node.getAttribute('aria-hidden') === 'true') return '';
        if (node.matches('[data-testid="code-block"], [data-test-id="code-block"], code-block')) {
            const innerPres = node.querySelectorAll('pre, .cm-scroller');
            if (innerPres.length <= 1) {
                return extractCodeBlockForMd(node);
            }
        }
        if (tag === 'pre' || node.classList.contains('cm-scroller')) {
            return extractCodeBlockForMd(node);
        }
        if (tag === 'table') {
            return tableElToMd(node);
        }
        if (tag === 'br') return '\n';
        if (tag === 'hr') return '\n\n---\n\n';
        if (tag === 'img') {
            const src = node.currentSrc || node.getAttribute('src') || '';
            const alt = (node.getAttribute('alt') || 'image').replace(/[\[\]]/g, '');
            const r = node.getBoundingClientRect();
            if (!src || (r.width > 0 && r.width < 20 && r.height < 20)) return '';
            return `![${alt}](${src})`;
        }
        const listDepth = opts.listDepth || 0;
        const childrenMd = () => Array.from(node.childNodes).map((c) => domToMarkdown(c, opts)).join('');
        if (tag === 'code') {
            const txt = (node.textContent || '').replace(/\r?\n/g, ' ');
            if (!txt) return '';
            const ticks = txt.includes('`') ? '``' : '`';
            const pad = txt.startsWith('`') || txt.endsWith('`') ? ' ' : '';
            return `${ticks}${pad}${txt}${pad}${ticks}`;
        }
        if (tag === 'strong' || tag === 'b') {
            const inner = childrenMd().trim();
            return inner ? `**${inner}**` : '';
        }
        if (tag === 'em' || tag === 'i') {
            const inner = childrenMd().trim();
            return inner ? `*${inner}*` : '';
        }
        if (tag === 'del' || tag === 's') {
            const inner = childrenMd().trim();
            return inner ? `~~${inner}~~` : '';
        }
        if (tag === 'a') {
            const href = node.getAttribute('href') || '';
            const inner = childrenMd().trim();
            if (!inner) return '';
            if (!href || href.startsWith('javascript:')) return inner;
            return `[${inner}](${href})`;
        }
        if (/^h[1-6]$/.test(tag)) {
            const level = parseInt(tag[1], 10);
            const inner = childrenMd().replace(/\s+/g, ' ').trim();
            return inner ? `\n\n${'#'.repeat(level)} ${inner}\n\n` : '';
        }
        if (tag === 'blockquote') {
            const inner = childrenMd().trim();
            if (!inner) return '';
            return `\n\n${inner.split('\n').map((l) => `> ${l}`).join('\n')}\n\n`;
        }
        if (tag === 'ul' || tag === 'ol') {
            const indent = '  '.repeat(listDepth);
            const isOrdered = tag === 'ol';
            let idx = parseInt(node.getAttribute('start') || '1', 10) || 1;
            const lines = [];
            for (const ch of Array.from(node.children)) {
                if (ch.tagName.toLowerCase() !== 'li') continue;
                const itemBody = Array.from(ch.childNodes)
                    .map((c) => domToMarkdown(c, { ...opts, listDepth: listDepth + 1 }))
                    .join('')
                    .replace(/\n{3,}/g, '\n\n')
                    .trim();
                if (!itemBody) continue;
                const marker = isOrdered ? `${idx++}. ` : '- ';
                const formatted = itemBody
                    .split('\n')
                    .map((ln, lineIdx) => (lineIdx === 0 ? `${indent}${marker}${ln}` : `${indent}  ${ln}`))
                    .join('\n');
                lines.push(formatted);
            }
            return lines.length > 0 ? `\n\n${lines.join('\n')}\n\n` : '';
        }
        if (tag === 'p') {
            const inner = childrenMd().trim();
            return inner ? `\n\n${inner}\n\n` : '';
        }
        const out = childrenMd();
        if (tag === 'div' || tag === 'section' || tag === 'article') {
            return out ? `\n${out}\n` : '';
        }
        return out;
    }
    function domToPlainText(node, opts = {}) {
        if (!node) return '';
        if (node.nodeType === 3) {
            return String(node.nodeValue || '').replace(/\u00a0/g, ' ');
        }
        if (node.nodeType !== 1) return '';
        const tag = node.tagName.toLowerCase();
        if (
            tag === 'script' ||
            tag === 'style' ||
            tag === 'noscript' ||
            tag === 'svg' ||
            tag === 'button' ||
            tag === 'input' ||
            tag === 'textarea' ||
            node.classList.contains('gfix-code-toggle-bar') ||
            node.classList.contains('gfix-reedit-bar') ||
            node.classList.contains('gfix-confirm-summary') ||
            node.classList.contains('sr-only') ||
            isGeminiBridgeNode(node) ||
            isGbFilesCodeBlock(node) ||
            node.matches('[data-testid="chat-response-action-bar"], [data-hide-from-message-actions], [data-testid="toggle-code-button"], [data-test-id="toggle-code-button"]')
        ) {
            return '';
        }
        if (node.classList.contains('katex-display') || node.classList.contains('katex') || tag === 'math') {
            const ann = node.querySelector('annotation[encoding="application/x-tex"]');
            if (ann && ann.textContent) {
                const tex = ann.textContent.trim();
                const isBlock = node.classList.contains('katex-display') || Boolean(node.closest('.katex-display'));
                return isBlock ? `\n\n${tex}\n\n` : tex;
            }
        }
        const dataMath = node.getAttribute('data-math');
        if (dataMath) {
            const isBlock = tag === 'div' || node.classList.contains('math-block');
            return isBlock ? `\n\n${dataMath.trim()}\n\n` : dataMath.trim();
        }
        if (node.getAttribute('aria-hidden') === 'true') return '';
        if (node.matches('[data-testid="code-block"], [data-test-id="code-block"], code-block')) {
            const innerPres = node.querySelectorAll('pre, .cm-scroller');
            if (innerPres.length <= 1) {
                const { lang, codeText } = extractCodeBlockData(node);
                const label = lang ? `[${lang.toUpperCase()}]\n` : '';
                return `\n\n${label}${codeText}\n\n`;
            }
        }
        if (tag === 'pre' || node.classList.contains('cm-scroller')) {
            const { lang, codeText } = extractCodeBlockData(node);
            const label = lang ? `[${lang.toUpperCase()}]\n` : '';
            return `\n\n${label}${codeText}\n\n`;
        }
        if (tag === 'table') {
            return tableElToPlainText(node);
        }
        if (tag === 'br') return '\n';
        if (tag === 'hr') return '\n\n----------------------------------------\n\n';
        if (tag === 'img') {
            const alt = (node.getAttribute('alt') || '').trim();
            const r = node.getBoundingClientRect();
            if (r.width > 0 && r.width < 20 && r.height < 20) return '';
            return alt ? `[${I18N.exportAttachment}: ${alt}]` : `[${I18N.exportAttachment}]`;
        }
        const listDepth = opts.listDepth || 0;
        const childrenTxt = () => Array.from(node.childNodes).map((c) => domToPlainText(c, opts)).join('');
        if (tag === 'code') {
            return (node.textContent || '').replace(/\r?\n/g, ' ');
        }
        if (tag === 'a') {
            const href = (node.getAttribute('href') || '').trim();
            const inner = childrenTxt().trim();
            if (!inner) return '';
            if (!href || href.startsWith('javascript:') || inner === href) return inner;
            return `${inner} (${href})`;
        }
        if (/^h[1-6]$/.test(tag)) {
            const inner = childrenTxt().replace(/\s+/g, ' ').trim();
            return inner ? `\n\n${inner}\n\n` : '';
        }
        if (tag === 'blockquote') {
            const inner = childrenTxt().trim();
            if (!inner) return '';
            return `\n\n${inner.split('\n').map((l) => `    ${l}`).join('\n')}\n\n`;
        }
        if (tag === 'ul' || tag === 'ol') {
            const indent = '  '.repeat(listDepth);
            const isOrdered = tag === 'ol';
            let idx = parseInt(node.getAttribute('start') || '1', 10) || 1;
            const lines = [];
            for (const ch of Array.from(node.children)) {
                if (ch.tagName.toLowerCase() !== 'li') continue;
                const itemBody = Array.from(ch.childNodes)
                    .map((c) => domToPlainText(c, { ...opts, listDepth: listDepth + 1 }))
                    .join('')
                    .replace(/\n{3,}/g, '\n\n')
                    .trim();
                if (!itemBody) continue;
                const marker = isOrdered ? `${idx++}. ` : '• ';
                const formatted = itemBody
                    .split('\n')
                    .map((ln, lineIdx) => (lineIdx === 0 ? `${indent}${marker}${ln}` : `${indent}  ${ln}`))
                    .join('\n');
                lines.push(formatted);
            }
            return lines.length > 0 ? `\n\n${lines.join('\n')}\n\n` : '';
        }
        if (tag === 'p') {
            const inner = childrenTxt().trim();
            return inner ? `\n\n${inner}\n\n` : '';
        }
        const out = childrenTxt();
        if (tag === 'div' || tag === 'section' || tag === 'article') {
            return out ? `\n${out}\n` : '';
        }
        return out;
    }
    function getConversationTitleForExport() {
        const activeNav = document.querySelector('[data-test-id="side-nav"] a[aria-current="page"], [data-test-id="side-nav"] [aria-selected="true"]');
        let title = activeNav ? (activeNav.textContent || '').replace(/\s+/g, ' ').trim() : '';
        if (!title) {
            title = (document.title || '').replace(/\s*[-–—|]\s*(?:Google\s*)?Gemini\s*$/i, '').trim();
        }
        return title || 'Gemini Chat';
    }
    function exportConversation(format = 'md') {
        const isTxt = format === 'txt';
        const turns = collectTurns();
        if (turns.length === 0) {
            showDoneToast(I18N.exportMdEmpty, true);
            return;
        }
        const title = getConversationTitleForExport();
        const now = new Date();
        const pad2 = (n) => String(n).padStart(2, '0');
        const tsDisplay = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
        const tsFile = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}_${pad2(now.getHours())}${pad2(now.getMinutes())}`;
        const blocks = isTxt
            ? [
                  title,
                  `URL: ${location.href}`,
                  `Exported: ${tsDisplay}`,
                  `Turns: ${turns.length}`,
                  '========================================',
              ]
            : [
                  `# ${title}`,
                  '',
                  `- URL: ${location.href}`,
                  `- Exported: ${tsDisplay}`,
                  `- Turns: ${turns.length}`,
                  '',
                  '---',
              ];
        turns.forEach((turn, idx) => {
            const qText = typeof extractPromptTextFromUserSec === 'function'
                ? extractPromptTextFromUserSec(turn.userEl)
                : ((turn.userEl.querySelector('[data-testid="user-prompt-content"]') || turn.userEl).innerText || '').trim();
            const imgCount = turn.userEl.querySelectorAll('img').length;
            let userBody = qText || I18N.imageOrAttachment;
            if (imgCount > 0 && qText) {
                userBody += isTxt
                    ? `\n\n[${I18N.exportAttachment}: ${imgCount}]`
                    : `\n\n*[${I18N.exportAttachment}: ${imgCount}]*`;
            }
            const rawModelBody = turn.modelEl
                ? (isTxt ? domToPlainText(turn.modelEl) : domToMarkdown(turn.modelEl))
                      .replace(/[ \t]+\n/g, '\n')
                      .replace(/\n{3,}/g, '\n\n')
                      .trim()
                : I18N.waitingOrNoText;
            if (isTxt) {
                blocks.push(
                    '',
                    `[${idx + 1}] ${I18N.exportRoleUser}:`,
                    userBody,
                    '',
                    `${I18N.exportRoleModel}:`,
                    rawModelBody || I18N.codeOrMedia,
                    '',
                    '----------------------------------------'
                );
            } else {
                blocks.push(
                    '',
                    `## #${idx + 1} ${I18N.exportRoleUser}`,
                    '',
                    userBody,
                    '',
                    `### ${I18N.exportRoleModel}`,
                    '',
                    rawModelBody || I18N.codeOrMedia,
                    '',
                    '---'
                );
            }
        });
        const content = blocks.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
        const safeName = title.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_').slice(0, 60) || 'gemini_chat';
        const ext = isTxt ? 'txt' : 'md';
        const mime = isTxt ? 'text/plain;charset=utf-8' : 'text/markdown;charset=utf-8';
        const fileName = `${safeName}_${tsFile}.${ext}`;
        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = el('a', { href: url, download: fileName, style: { display: 'none' } });
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        showDoneToast(isTxt ? I18N.exportTxtDone(turns.length) : I18N.exportMdDone(turns.length), true);
    }
    function exportConversationToMarkdown() {
        exportConversation('md');
    }
    let searchTurnBtn = null;
    let searchPopEl = null;
    let searchInputEl = null;
    let searchDotEl = null;
    let searchStatusTextEl = null;
    let searchLoad10BtnEl = null;
    let searchLoadAllBtnEl = null;
    let searchStopBtnEl = null;
    let searchCountEl = null;
    let searchListEl = null;
    let isLoadingAllHistory = false;
    let currentLoadMode = '';
    let cancelHistoryLoad = false;
    let historyLoadedPath = '';
    let searchResultsData = [];
    let searchSelectedIdx = -1;
    let searchJumpedDuringLoad = false;
    function initHistorySearch() {
        if (searchPopEl) return;
        searchInputEl = el('input', {
            type: 'text',
            className: 'gfix-sp-input',
            placeholder: I18N.searchPlaceholder,
            onInput: () => {
                searchSelectedIdx = 0;
                renderHistorySearchResults();
            },
            onKeydown: (e) => {
                if (e.key === 'Escape') {
                    e.stopPropagation();
                    closeHistorySearch();
                } else if (e.key === 'ArrowDown') {
                    if (searchResultsData.length === 0) return;
                    e.preventDefault();
                    searchSelectedIdx = (searchSelectedIdx + 1) % searchResultsData.length;
                    highlightSelectedSearchItem();
                } else if (e.key === 'ArrowUp') {
                    if (searchResultsData.length === 0) return;
                    e.preventDefault();
                    searchSelectedIdx = (searchSelectedIdx - 1 + searchResultsData.length) % searchResultsData.length;
                    highlightSelectedSearchItem();
                } else if (e.key === 'Enter') {
                    if (searchResultsData.length === 0) return;
                    e.preventDefault();
                    if (e.shiftKey) {
                        searchSelectedIdx = (searchSelectedIdx - 1 + searchResultsData.length) % searchResultsData.length;
                    } else if (searchSelectedIdx < 0) {
                        searchSelectedIdx = 0;
                    }
                    jumpToSearchResult(searchSelectedIdx);
                }
            },
        });
        const closeBtn = el('button', {
            type: 'button',
            className: 'gfix-sp-iconbtn',
            text: '×',
            onClick: (e) => {
                e.stopPropagation();
                closeHistorySearch();
            },
        });
        const head = el('div', { className: 'gfix-sp-head' }, [searchInputEl, closeBtn]);
        searchDotEl = el('span', { className: 'gfix-sp-dot' });
        searchStatusTextEl = el('span', { text: '' });
        searchCountEl = el('span', { text: '' });
        const statusBar = el('div', { className: 'gfix-sp-status' }, [
            el('div', { className: 'gfix-sp-status-left' }, [searchDotEl, searchStatusTextEl]),
            el('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: '0' } }, [searchCountEl]),
        ]);
        searchLoad10BtnEl = el('button', {
            type: 'button',
            className: 'gfix-sp-loadbtn',
            text: I18N.searchLoadMore10,
            onClick: (e) => {
                e.stopPropagation();
                loadConversationHistory('batch', true);
            },
        });
        searchLoadAllBtnEl = el('button', {
            type: 'button',
            className: 'gfix-sp-loadbtn primary',
            text: I18N.searchLoadAll,
            onClick: (e) => {
                e.stopPropagation();
                loadConversationHistory('all', true);
            },
        });
        searchStopBtnEl = el('button', {
            type: 'button',
            className: 'gfix-sp-loadbtn stop',
            text: I18N.searchStopLoad,
            style: { display: 'none' },
            onClick: (e) => {
                e.stopPropagation();
                cancelHistoryLoad = true;
            },
        });
        const loadBar = el('div', { className: 'gfix-sp-loadbar' }, [searchLoad10BtnEl, searchLoadAllBtnEl, searchStopBtnEl]);
        searchListEl = el('div', { className: 'gfix-sp-list' });
        searchPopEl = el('div', { id: 'gfix-search-pop' }, [head, statusBar, loadBar, searchListEl]);
        document.body.appendChild(searchPopEl);
        document.addEventListener('click', (e) => {
            if (!searchPopEl || !searchPopEl.classList.contains('open')) return;
            if (searchPopEl.contains(e.target) || (searchTurnBtn && searchTurnBtn.contains(e.target))) return;
            closeHistorySearch();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && searchPopEl && searchPopEl.classList.contains('open')) {
                closeHistorySearch();
            }
        });
    }
    function positionHistorySearchPop() {
        if (!searchPopEl || !searchTurnBtn) return;
        positionPopNextToDialBtn(searchPopEl, searchTurnBtn, 380, 260);
    }
    function updateSearchStatusUI() {
        if (dialLoad10Btn) {
            dialLoad10Btn.textContent = I18N.dialLoad10;
            dialLoad10Btn.title = I18N.searchLoadMore10;
            dialLoad10Btn.setAttribute('aria-label', I18N.searchLoadMore10);
            dialLoad10Btn.style.display = isLoadingAllHistory ? 'none' : 'inline-flex';
        }
        if (dialLoadAllBtn) {
            dialLoadAllBtn.textContent = I18N.dialLoadAll;
            dialLoadAllBtn.title = I18N.searchLoadAll;
            dialLoadAllBtn.setAttribute('aria-label', I18N.searchLoadAll);
            dialLoadAllBtn.style.display = isLoadingAllHistory ? 'none' : 'inline-flex';
        }
        if (dialStopLoadBtn) {
            dialStopLoadBtn.textContent = I18N.dialStopLoad;
            dialStopLoadBtn.title = I18N.searchStopLoad;
            dialStopLoadBtn.setAttribute('aria-label', I18N.searchStopLoad);
            dialStopLoadBtn.style.display = isLoadingAllHistory ? 'inline-flex' : 'none';
        }
        if (!searchStatusTextEl || !searchDotEl) return;
        const count = collectTurns().length;
        if (searchLoad10BtnEl) searchLoad10BtnEl.textContent = I18N.searchLoadMore10;
        if (searchLoadAllBtnEl) searchLoadAllBtnEl.textContent = I18N.searchLoadAll;
        if (searchStopBtnEl) searchStopBtnEl.textContent = I18N.searchStopLoad;
        if (isLoadingAllHistory) {
            searchDotEl.classList.add('loading');
            searchStatusTextEl.textContent =
                currentLoadMode === 'batch' ? I18N.searchLoading10(count) : I18N.searchLoadingHistory(count);
            if (searchLoad10BtnEl) searchLoad10BtnEl.style.display = 'none';
            if (searchLoadAllBtnEl) searchLoadAllBtnEl.style.display = 'none';
            if (searchStopBtnEl) searchStopBtnEl.style.display = 'inline-block';
        } else {
            searchDotEl.classList.remove('loading');
            searchStatusTextEl.textContent =
                historyLoadedPath === location.pathname
                    ? I18N.searchAllLoaded(count)
                    : I18N.searchLoadedPartial(count);
            if (searchLoad10BtnEl) searchLoad10BtnEl.style.display = 'inline-block';
            if (searchLoadAllBtnEl) searchLoadAllBtnEl.style.display = 'inline-block';
            if (searchStopBtnEl) searchStopBtnEl.style.display = 'none';
        }
    }
    function openHistorySearch() {
        initHistorySearch();
        closeSettingsPop();
        closeExportPop();
        if (previewEl) previewEl.classList.remove('show');
        if (searchInputEl) searchInputEl.placeholder = I18N.searchPlaceholder;
        searchPopEl.classList.add('open');
        if (searchTurnBtn) searchTurnBtn.classList.add('active');
        positionHistorySearchPop();
        updateSearchStatusUI();
        renderHistorySearchResults();
        setTimeout(() => {
            if (searchInputEl) {
                searchInputEl.focus();
                searchInputEl.select();
            }
        }, 20);
    }
    function closeHistorySearch() {
        cancelHistoryLoad = true;
        if (searchPopEl) searchPopEl.classList.remove('open');
        if (searchTurnBtn) searchTurnBtn.classList.remove('active');
    }
    function toggleHistorySearch() {
        if (searchPopEl && searchPopEl.classList.contains('open')) {
            closeHistorySearch();
        } else {
            openHistorySearch();
        }
    }
    function hasTopHistorySpinner(scroller) {
        if (!scroller) return false;
        const sr = scroller.getBoundingClientRect();
        for (const node of scroller.querySelectorAll('[role="progressbar"], mat-spinner, mat-progress-spinner, [aria-busy="true"], [class*="spinner" i], [class*="loading" i]')) {
            if (node.closest('section[data-test-id="model-response"], [data-test-id="model-response"], section[data-test-id="user-query"], [data-test-id="user-query"]')) continue;
            const r = node.getBoundingClientRect();
            if (r.width > 0 && r.height > 0 && r.top <= sr.top + 260) return true;
        }
        return false;
    }
    function clickTopLoadMoreIfAny(scroller) {
        if (!scroller) return false;
        const sr = scroller.getBoundingClientRect();
        for (const btn of scroller.querySelectorAll('button')) {
            if (btn.closest('section[data-test-id="model-response"], [data-test-id="model-response"], section[data-test-id="user-query"], [data-test-id="user-query"]')) continue;
            const r = btn.getBoundingClientRect();
            if (r.width === 0 || r.height === 0 || r.top > sr.top + 220) continue;
            const txt = `${btn.textContent || ''} ${btn.getAttribute('aria-label') || ''}`.trim();
            if (/加载更多|显示更早|更多历史|load\s*more|show\s*earlier|older\s*messages/i.test(txt)) {
                btn.click();
                return true;
            }
        }
        return false;
    }
    function countLoadedTurnNodes() {
        return document.querySelectorAll('section[data-test-id="user-query"], [data-test-id="user-query"]').length;
    }
    function getFirstTurnSig() {
        const first = document.querySelector('section[data-test-id="user-query"], [data-test-id="user-query"]');
        if (!first) return '';
        return (first.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    }
    async function loadConversationHistory(mode = 'all', force = false) {
        if (isLoadingAllHistory) return;
        const startPath = location.pathname;
        if (!force && historyLoadedPath === startPath) {
            updateSearchStatusUI();
            renderHistorySearchResults();
            return;
        }
        const scroller = typeof getActiveChatScroller === 'function' ? getActiveChatScroller() : getScrollport();
        if (!scroller) {
            historyLoadedPath = startPath;
            updateSearchStatusUI();
            return;
        }
        isLoadingAllHistory = true;
        currentLoadMode = mode === 'batch' ? 'batch' : 'all';
        cancelHistoryLoad = false;
        searchJumpedDuringLoad = false;
        const anchorTurnEl = cachedTurns[activeTurnIdx]?.userEl || null;
        const anchorOffsetTop = anchorTurnEl && anchorTurnEl.isConnected ? anchorTurnEl.getBoundingClientRect().top : null;
        const prevScrollTop = scroller.scrollTop;
        updateSearchStatusUI();
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const dispatchScrollEvents = (withWheel = false) => {
            scroller.dispatchEvent(new Event('scroll', { bubbles: false }));
            if (withWheel) {
                try {
                    scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -180, bubbles: true, cancelable: true }));
                } catch (_e) {}
            }
        };
        const maxBatches = currentLoadMode === 'batch' ? 1 : 120;
        const maxSteps = currentLoadMode === 'batch' ? 6 : 120;
        let loadedBatches = 0;
        let prevCount = countLoadedTurnNodes();
        let prevHeight = scroller.scrollHeight;
        let prevFirstSig = getFirstTurnSig();
        let emptyRounds = 0;
        let reachedTop = false;
        for (let step = 0; step < maxSteps; step++) {
            if (cancelHistoryLoad || location.pathname !== startPath) break;
            const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
            const bounceY = Math.min(maxScroll, Math.max(1200, Math.round(scroller.clientHeight * 1.6)));
            if ((step > 0 || scroller.scrollTop < 320) && bounceY > 80 && scroller.scrollTop < Math.min(bounceY * 0.75, 900)) {
                scroller.scrollTop = bounceY;
                dispatchScrollEvents(false);
                await sleep(220);
                if (cancelHistoryLoad || location.pathname !== startPath) break;
            }
            if (scroller.scrollTop > 180) {
                scroller.scrollTop = 120;
                dispatchScrollEvents(false);
                await sleep(50);
            }
            scroller.scrollTop = 0;
            dispatchScrollEvents(true);
            clickTopLoadMoreIfAny(scroller);
            let grew = false;
            const waitStart = Date.now();
            let nudged = false;
            while (Date.now() - waitStart < 4800) {
                await sleep(160);
                if (cancelHistoryLoad || location.pathname !== startPath) break;
                const curCount = countLoadedTurnNodes();
                const curHeight = scroller.scrollHeight;
                const curFirstSig = getFirstTurnSig();
                if (curCount > prevCount || (curFirstSig && curFirstSig !== prevFirstSig) || curHeight > prevHeight + 60) {
                    prevCount = curCount;
                    prevHeight = curHeight;
                    prevFirstSig = curFirstSig;
                    grew = true;
                    break;
                }
                const elapsed = Date.now() - waitStart;
                const spinning = hasTopHistorySpinner(scroller);
                if (!nudged && elapsed >= 750 && !spinning) {
                    nudged = true;
                    scroller.scrollTop = 0;
                    dispatchScrollEvents(true);
                    clickTopLoadMoreIfAny(scroller);
                }
                if (!spinning && elapsed >= 1650) {
                    break;
                }
            }
            if (cancelHistoryLoad || location.pathname !== startPath) break;
            if (grew) {
                loadedBatches++;
                emptyRounds = 0;
                syncTurnsAndDial();
                updateSearchStatusUI();
                renderHistorySearchResults();
                await sleep(220);
                prevCount = countLoadedTurnNodes();
                prevHeight = scroller.scrollHeight;
                prevFirstSig = getFirstTurnSig();
                if (loadedBatches >= maxBatches) break;
            } else {
                emptyRounds++;
                if (emptyRounds >= 3) {
                    reachedTop = true;
                    break;
                }
            }
        }
        isLoadingAllHistory = false;
        currentLoadMode = '';
        if (reachedTop && !cancelHistoryLoad && location.pathname === startPath) {
            historyLoadedPath = startPath;
        }
        syncTurnsAndDial();
        if (!searchJumpedDuringLoad && location.pathname === startPath) {
            if (anchorTurnEl && anchorTurnEl.isConnected && anchorOffsetTop !== null) {
                const delta = anchorTurnEl.getBoundingClientRect().top - anchorOffsetTop;
                scroller.scrollTop = Math.max(0, scroller.scrollTop + delta);
            } else if (anchorTurnEl && anchorTurnEl.isConnected) {
                anchorTurnEl.scrollIntoView({ behavior: 'instant', block: 'start' });
            } else {
                scroller.scrollTop = prevScrollTop;
            }
            updateActiveTurnIndex();
        }
        updateSearchStatusUI();
        renderHistorySearchResults();
    }
    function buildHighlightedSnippetNodes(text, terms) {
        const clean = String(text || '').replace(/\s+/g, ' ').trim();
        const lower = clean.toLowerCase();
        let firstIdx = -1;
        for (const t of terms) {
            const idx = lower.indexOf(t);
            if (idx !== -1 && (firstIdx === -1 || idx < firstIdx)) firstIdx = idx;
        }
        const start = Math.max(0, firstIdx - 28);
        const end = Math.min(clean.length, start + 128);
        const slice = (start > 0 ? '…' : '') + clean.slice(start, end) + (end < clean.length ? '…' : '');
        const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean);
        if (escaped.length === 0) return [document.createTextNode(slice)];
        const re = new RegExp(`(${escaped.join('|')})`, 'gi');
        const nodes = [];
        let last = 0;
        let m;
        while ((m = re.exec(slice))) {
            if (m.index > last) nodes.push(document.createTextNode(slice.slice(last, m.index)));
            nodes.push(el('mark', { className: 'gfix-sh-mark', text: m[0] }));
            last = m.index + m[0].length;
            if (m[0].length === 0) break;
        }
        if (last < slice.length) nodes.push(document.createTextNode(slice.slice(last)));
        return nodes;
    }
    function extractCleanModelText(modelEl) {
        if (!modelEl) return '';
        if (!modelEl.querySelector(GB_IGNORE_SEL)) {
            return (modelEl.textContent || '').replace(/\s+/g, ' ').trim();
        }
        const clone = modelEl.cloneNode(true);
        clone.querySelectorAll(GB_IGNORE_SEL).forEach((n) => n.remove());
        return (clone.textContent || '').replace(/\s+/g, ' ').trim();
    }
    function renderHistorySearchResults() {
        if (!searchListEl || !searchInputEl) return;
        const rawQuery = (searchInputEl.value || '').trim();
        const terms = rawQuery.toLowerCase().split(/\s+/).filter(Boolean);
        const turns = collectTurns();
        if (terms.length === 0) {
            searchResultsData = [];
            searchSelectedIdx = -1;
            if (searchCountEl) searchCountEl.textContent = '';
            searchListEl.replaceChildren(
                el('div', {
                    className: 'gfix-sp-empty',
                    text: I18N.searchHint(turns.length),
                })
            );
            return;
        }
        const matches = [];
        turns.forEach((turn, idx) => {
            const qEl = turn.userEl.querySelector('[data-testid="user-prompt-content"]') || turn.userEl;
            const qFull = (qEl.textContent || '').replace(/\s+/g, ' ').trim();
            const qLower = qFull.toLowerCase();
            if (qFull && terms.every((t) => qLower.includes(t))) {
                matches.push({ turnIdx: idx, total: turns.length, role: 'user', targetRoot: turn.userEl, text: qFull, terms });
            }
            if (turn.modelEl) {
                const aFull = extractCleanModelText(turn.modelEl);
                const aLower = aFull.toLowerCase();
                if (aFull && terms.every((t) => aLower.includes(t))) {
                    matches.push({ turnIdx: idx, total: turns.length, role: 'model', targetRoot: turn.modelEl, text: aFull, terms });
                }
            }
        });
        searchResultsData = matches;
        if (searchSelectedIdx >= matches.length) searchSelectedIdx = matches.length - 1;
        if (searchSelectedIdx < 0 && matches.length > 0) searchSelectedIdx = 0;
        if (searchCountEl) searchCountEl.textContent = I18N.searchMatchCount(matches.length);
        if (matches.length === 0) {
            searchListEl.replaceChildren(el('div', { className: 'gfix-sp-empty', text: I18N.searchNoResult }));
            return;
        }
        const nodes = matches.slice(0, 120).map((item, i) =>
            el(
                'button',
                {
                    type: 'button',
                    className: `gfix-sp-item${i === searchSelectedIdx ? ' selected' : ''}`,
                    dataset: { idx: String(i) },
                    onClick: (e) => {
                        e.stopPropagation();
                        searchSelectedIdx = i;
                        jumpToSearchResult(i);
                    },
                },
                [
                    el('div', { className: 'gfix-sp-meta' }, [
                        el('span', { className: `gfix-sp-role${item.role === 'model' ? ' ans' : ''}`, text: item.role === 'user' ? I18N.searchRoleQ : I18N.searchRoleA }),
                        el('span', { text: `#${item.turnIdx + 1}/${item.total}` }),
                    ]),
                    el('div', { className: 'gfix-sp-snippet' }, buildHighlightedSnippetNodes(item.text, item.terms)),
                ]
            )
        );
        searchListEl.replaceChildren(...nodes);
    }
    function highlightSelectedSearchItem() {
        if (!searchListEl) return;
        const btns = searchListEl.querySelectorAll('.gfix-sp-item');
        btns.forEach((b, i) => b.classList.toggle('selected', i === searchSelectedIdx));
        const active = btns[searchSelectedIdx];
        if (active) active.scrollIntoView({ block: 'nearest' });
    }
    function findDeepestMatchNode(root, terms) {
        if (!root) return root;
        const firstTerm = terms[0];
        const blocks = root.querySelectorAll('pre, .cm-scroller, p, li, h1, h2, h3, h4, td, blockquote, [data-testid="user-prompt-content"]');
        let fallback = null;
        for (const b of blocks) {
            if (isGeminiBridgeNode(b) || isGbFilesCodeBlock(b)) continue;
            const txt = (b.textContent || '').toLowerCase();
            if (terms.every((t) => txt.includes(t))) return b;
            if (!fallback && firstTerm && txt.includes(firstTerm)) fallback = b;
        }
        return fallback || root;
    }
    function jumpToSearchResult(idx) {
        markScriptScroll(800);
        const item = searchResultsData[idx];
        if (!item || !item.targetRoot || !item.targetRoot.isConnected) return;
        searchJumpedDuringLoad = true;
        cancelHistoryLoad = true;
        highlightSelectedSearchItem();
        if (cachedTurns[item.turnIdx]) expandL3Turn(cachedTurns[item.turnIdx]);
        const hitEl = findDeepestMatchNode(item.targetRoot, item.terms);
        const collapsedCode = hitEl.closest('[data-gfix-code-collapsed="1"]') || (hitEl.getAttribute?.('data-gfix-code-collapsed') === '1' ? hitEl : null);
        if (collapsedCode) {
            collapsedCode.dataset.gfixCodeUserToggled = '1';
            collapsedCode.setAttribute('data-gfix-code-collapsed', '0');
            const slot = mountCodeToggleBar(collapsedCode);
            const btn = slot.bar ? slot.bar.querySelector('.gfix-code-toggle-btn') : null;
            if (btn) updateCodeToggleLabel(collapsedCode, btn, false);
        }
        const collapsedPrompt = hitEl.closest('[data-gfix-prompt-collapsed="1"]') || (hitEl.getAttribute?.('data-gfix-prompt-collapsed') === '1' ? hitEl : null);
        if (collapsedPrompt) {
            collapsedPrompt.dataset.gfixPromptUserToggled = '1';
            collapsedPrompt.setAttribute('data-gfix-prompt-collapsed', '0');
            const bar = collapsedPrompt.nextElementSibling?.classList?.contains('gfix-prompt-bar') ? collapsedPrompt.nextElementSibling : null;
            const btn = bar ? bar.querySelector('.gfix-code-toggle-btn') : null;
            if (btn) updatePromptToggleLabel(collapsedPrompt, btn);
        }
        if (item.role === 'user') {
            const nativeBtn = findNativePromptToggle(item.targetRoot);
            if (nativeBtn && !isNativePromptExpanded(nativeBtn)) {
                nativeBtn.click();
            }
        }
        const scrollTarget = hitEl && hitEl.getBoundingClientRect().height > 0 ? hitEl : item.targetRoot;
        scrollTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
        scrollTarget.classList.remove('gfix-search-flash');
        void scrollTarget.offsetWidth;
        scrollTarget.classList.add('gfix-search-flash');
        setTimeout(() => scrollTarget.classList.remove('gfix-search-flash'), 1800);
        activeTurnIdx = item.turnIdx;
        refreshTurnNavVisuals();
        requestAnimationFrame(updateFloatingCollapsePill);
    }
function initTurnNavigator() {
        if (dialWrapEl) return;
        dialEl = el('div', { id: 'gfix-dial' });
        dialEl.addEventListener(
            'wheel',
            (e) => {
                if (cachedTurns.length <= 1) return;
                e.preventDefault();
                stepTurnByWheel(e.deltaY);
            },
            { passive: false }
        );
        dialEl.addEventListener('mouseleave', () => {
            if (previewEl) previewEl.classList.remove('show');
        });
        prevTurnBtn = el(
            'button',
            {
                type: 'button',
                className: 'gfix-dial-btn',
                'aria-label': I18N.prevTurn,
                onClick: (e) => {
                    e.stopPropagation();
                    jumpToTurn(activeTurnIdx - 1);
                },
            },
            [ICONS.arrowUp()]
        );
        nextTurnBtn = el(
            'button',
            {
                type: 'button',
                className: 'gfix-dial-btn',
                'aria-label': I18N.nextTurn,
                onClick: (e) => {
                    e.stopPropagation();
                    jumpToTurn(activeTurnIdx + 1);
                },
            },
            [ICONS.arrowDown()]
        );
        toBottomBtn = el(
            'button',
            {
                type: 'button',
                className: 'gfix-dial-btn',
                'aria-label': I18N.toBottom,
                onClick: (e) => {
                    e.stopPropagation();
                    scrollToChatBottom();
                },
            },
            [ICONS.toBottom()]
        );
        const controls = el('div', { id: 'gfix-dial-controls' }, [prevTurnBtn, nextTurnBtn, toBottomBtn]);
        searchTurnBtn = el(
            'button',
            {
                type: 'button',
                className: 'gfix-dial-btn',
                'aria-label': I18N.searchHistory,
                title: I18N.searchHistory,
                onClick: (e) => {
                    e.stopPropagation();
                    toggleHistorySearch();
                },
            },
            [ICONS.search()]
        );
        exportTurnBtn = el(
            'button',
            {
                type: 'button',
                className: 'gfix-dial-btn',
                'aria-label': I18N.exportBtnTitle,
                title: I18N.exportBtnTitle,
                onClick: (e) => {
                    e.stopPropagation();
                    toggleExportPop();
                },
            },
            [ICONS.downloadMd()]
        );
        settingsTurnBtn = el(
            'button',
            {
                type: 'button',
                className: 'gfix-dial-btn',
                'aria-label': I18N.settingsBtnTitle,
                title: I18N.settingsBtnTitle,
                onClick: (e) => {
                    e.stopPropagation();
                    toggleSettingsPop();
                },
            },
            [ICONS.settings()]
        );
        dialLoad10Btn = el('button', {
            type: 'button',
            className: 'gfix-dial-loadbtn',
            title: I18N.searchLoadMore10,
            'aria-label': I18N.searchLoadMore10,
            text: I18N.dialLoad10,
            onClick: (e) => {
                e.stopPropagation();
                loadConversationHistory('batch', true);
            },
        });
        dialLoadAllBtn = el('button', {
            type: 'button',
            className: 'gfix-dial-loadbtn primary',
            title: I18N.searchLoadAll,
            'aria-label': I18N.searchLoadAll,
            text: I18N.dialLoadAll,
            onClick: (e) => {
                e.stopPropagation();
                loadConversationHistory('all', true);
            },
        });
        dialStopLoadBtn = el('button', {
            type: 'button',
            className: 'gfix-dial-loadbtn stop',
            title: I18N.searchStopLoad,
            'aria-label': I18N.searchStopLoad,
            text: I18N.dialStopLoad,
            style: { display: 'none' },
            onClick: (e) => {
                e.stopPropagation();
                cancelHistoryLoad = true;
            },
        });
        dialLoadBarEl = el('div', { id: 'gfix-dial-loadbar' }, [dialLoad10Btn, dialLoadAllBtn, dialStopLoadBtn]);
        const topControls = el('div', { id: 'gfix-dial-top' }, [searchTurnBtn, exportTurnBtn]);
        const bottomGearRow = el('div', { id: 'gfix-dial-gear-row', style: { display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: '0' } }, [settingsTurnBtn]);
        dialWrapEl = el('div', { id: 'gfix-dial-wrap' }, [topControls, dialLoadBarEl, bottomGearRow, dialEl, controls]);
        document.body.appendChild(dialWrapEl);
        previewEl = el('div', { id: 'gfix-dial-preview' });
        document.body.appendChild(previewEl);
        GM_addValueChangeListener(DIAL_SIDE_KEY, () => { syncTurnsAndDial(); updateSettingsPopUI(); });
        GM_addValueChangeListener(WIDE_MODE_KEY, () => {
            applyWideMode();
            updateSettingsPopUI();
            syncTurnsAndDial();
        });
        GM_addValueChangeListener(CODE_LINES_KEY, () => {
            reapplyAllCodeCollapseState();
            updateSettingsPopUI();
        });
        GM_addValueChangeListener(CTRL_ENTER_KEY, () => updateSettingsPopUI());
        GM_addValueChangeListener(LOCK_SCROLL_KEY, () => { syncAntiAutoScrollAttr(); updateSettingsPopUI(); });
        GM_addValueChangeListener(L3_KEEP_KEY, () => { syncL3TurnFolding(collectTurns()); updateSettingsPopUI(); });
        applyWideMode();
    }
    function stepTurnByWheel(deltaY) {
        const now = Date.now();
        if (now - wheelThrottleTs < 170) return;
        wheelThrottleTs = now;
        const dir = deltaY > 0 ? 1 : -1;
        jumpToTurn(activeTurnIdx + dir);
    }
    function cleanSnippet(str, maxLen = 110) {
        const s = (str || '').replace(/\s+/g, ' ').trim();
        return s.length > maxLen ? `${s.slice(0, maxLen)}…` : s;
    }
    function extractModelSummary(modelEl) {
        if (!modelEl) return I18N.waitingOrNoText;
        const parts = [];
        const nodes = modelEl.querySelectorAll('p, h1, h2, h3, li');
        for (const n of nodes) {
            if (isGeminiBridgeNode(n) || n.closest('[data-hide-from-message-actions], [data-testid="chat-response-action-bar"], .gfix-confirm-summary, button')) continue;
            const t = (n.textContent || '').replace(/\s+/g, ' ').trim();
            if (!t) continue;
            parts.push(t);
            if (parts.join(' ').length >= 130) break;
        }
        const joined = parts.join(' ') || extractCleanModelText(modelEl);
        return cleanSnippet(joined, 120) || I18N.codeOrMedia;
    }
    function collectTurns() {
        const userSections = Array.from(document.querySelectorAll('section[data-test-id="user-query"], [data-test-id="user-query"]'));
        const turns = [];
        const seen = new Set();
        for (const u of userSections) {
            if (seen.has(u)) continue;
            seen.add(u);
            const qNode = u.querySelector('[data-testid="user-prompt-content"]') || u;
            const qText = cleanSnippet(qNode.textContent || '', 68) || I18N.imageOrAttachment;
            let modelEl = null;
            if (u.nextElementSibling && u.nextElementSibling.matches('[data-test-id="model-response"]')) {
                modelEl = u.nextElementSibling;
            } else if (u.parentElement) {
                modelEl = u.parentElement.querySelector('[data-test-id="model-response"]');
            }
            turns.push({
                userEl: u,
                modelEl,
                qText,
                aText: extractModelSummary(modelEl),
            });
        }
        return turns;
    }
    function getDialSide() {
        return GM_getValue(DIAL_SIDE_KEY, 'left') === 'right' ? 'right' : 'left';
    }
    function setDialGutterMode(mode) {
        const cur = document.documentElement.getAttribute('data-gfix-dial-gutter') || '';
        if (cur === mode) return;
        if (mode) {
            document.documentElement.setAttribute('data-gfix-dial-gutter', mode);
        } else {
            document.documentElement.removeAttribute('data-gfix-dial-gutter');
        }
    }
    function getResponseColumnBounds(chatArea, chatRect, sideRight, isWideActive = false) {
        const lefts = [];
        const rights = [];
        const maxColW = isWideActive
            ? Math.max(300, chatRect.width - 20)
            : chatRect.width > 980
            ? Math.min(980, chatRect.width - 64)
            : Math.max(300, chatRect.width - 24);
        const minValidLeft = sideRight + 4;
        const maxValidRight = chatRect.right - 10;
        const collect = (node) => {
            if (!node) return;
            const r = node.getBoundingClientRect();
            if (r.width < 200 || r.height === 0) return;
            if (r.width > maxColW) return;
            if (r.left < minValidLeft || r.right > maxValidRight) return;
            lefts.push(r.left);
            rights.push(r.right);
        };
        [
            document.querySelector('[data-gfix-composer-pill="1"]'),
            document.querySelector('div[data-chat-composer-dock] > div[style*="--x-maxWidth"]'),
        ].forEach(collect);
        document.querySelectorAll('[data-testid="code-block"], [data-test-id="code-block"], code-block').forEach((cb) => {
            if (cb.closest('bard-sidenav, [data-test-id="side-nav"]')) return;
            collect(cb);
        });
        document.querySelectorAll('section[data-test-id="model-response"], [data-test-id="model-response"]').forEach((sec) => {
            const sr = sec.getBoundingClientRect();
            if (sr.height === 0) return;
            if (sr.width >= 200 && sr.width <= maxColW && sr.left >= minValidLeft && sr.right <= maxValidRight) {
                lefts.push(sr.left);
                rights.push(sr.right);
                return;
            }
            const inners = sec.querySelectorAll('[data-testid="chat-response-action-bar"], p, h1, h2, h3, ul, ol');
            let picked = 0;
            for (const inner of inners) {
                collect(inner);
                picked++;
                if (picked >= 4) break;
            }
        });
        let left = lefts.length > 0 ? Math.min(...lefts) : null;
        let right = rights.length > 0 ? Math.max(...rights) : null;
        if (!isWideActive && left !== null && (right === null || (chatRect.width > 980 && right - left > 1020))) {
            const mirroredRight = Math.round(chatRect.left + chatRect.right - left);
            if (mirroredRight > left + 260 && mirroredRight < maxValidRight) {
                right = mirroredRight;
            }
        }
        return { left, right };
    }
    // --- L3 Long-Chat Slim Folding ---
    function getL3KeepRecent() {
        const n = Number(GM_getValue(L3_KEEP_KEY, 0));
        if (!Number.isFinite(n) || n <= 0) return 0;
        return Math.max(5, Math.min(100, Math.round(n)));
    }
    function setL3KeepRecent(val) {
        const n = Number(val);
        const next = !Number.isFinite(n) || n <= 0 ? 0 : Math.max(5, Math.min(100, Math.round(n)));
        const scroller = typeof getActiveChatScroller === 'function' ? getActiveChatScroller() : getScrollport();
        const turns = collectTurns();
        const anchorTurn = turns[turns.length - 1]?.userEl || null;
        const anchorTop = anchorTurn && anchorTurn.isConnected ? anchorTurn.getBoundingClientRect().top : null;
        GM_setValue(L3_KEEP_KEY, next);
        document.querySelectorAll('[data-gfix-l3-expanded]').forEach((elNode) => {
            delete elNode.dataset.gfixL3Expanded;
        });
        syncL3TurnFolding(collectTurns());
        if (scroller && anchorTurn && anchorTurn.isConnected && anchorTop !== null) {
            const delta = anchorTurn.getBoundingClientRect().top - anchorTop;
            if (Math.abs(delta) > 2) {
                scroller.scrollTop = Math.max(0, scroller.scrollTop + delta);
            }
        }
        if (typeof updateSettingsPopUI === 'function') updateSettingsPopUI();
        syncTurnsAndDial();
    }
    function expandL3Turn(turn) {
        if (!turn || !turn.userEl) return;
        turn.userEl.dataset.gfixL3Expanded = '1';
        if (turn.userEl.getAttribute('data-gfix-l3-folded') === '1') {
            turn.userEl.removeAttribute('data-gfix-l3-folded');
        }
        if (turn.modelEl && turn.modelEl.getAttribute('data-gfix-l3-folded') === '1') {
            turn.modelEl.removeAttribute('data-gfix-l3-folded');
        }
        syncL3TurnFolding(cachedTurns.length ? cachedTurns : collectTurns());
        requestAnimationFrame(updateFloatingCollapsePill);
    }
    function collapseL3Turn(turn) {
        if (!turn || !turn.userEl) return;
        delete turn.userEl.dataset.gfixL3Expanded;
        syncL3TurnFolding(cachedTurns.length ? cachedTurns : collectTurns());
        const prev = turn.userEl.previousElementSibling;
        if (prev && prev.classList && prev.classList.contains('gfix-l3-summary')) {
            prev.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        requestAnimationFrame(updateFloatingCollapsePill);
    }
    const CONFIRM_CARD_SEL =
        'section[data-test-id="confirmation-action-card"], [data-test-id="confirmation-action-card"], [data-testid="confirmation-action-card"], remy-confirmation-card-v2, remy-confirmation-card';
    const PURE_CONFIRM_REPLY_RE =
        /^(?:允许|允许一次|始终允许|允许此次操作|拒绝|不允许|取消|allow|allow\s+once|always\s+allow|allow\s+this\s+action|deny|reject|don'?t\s+allow|cancel)$/i;
    function isConfirmCardResolved(card) {
        if (!card) return false;
        const row = card.querySelector('[data-test-id="confirmation-buttons-row"], [data-testid="confirmation-buttons-row"]');
        let btns = row ? Array.from(row.querySelectorAll('button, [role="button"]')) : [];
        if (btns.length === 0) {
            btns = Array.from(card.querySelectorAll('button, [role="button"]')).filter((b) => {
                const t = (b.textContent || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
                return PURE_CONFIRM_REPLY_RE.test(t);
            });
        }
        if (btns.length === 0) return false;
        return btns.every((b) => b.disabled || b.getAttribute('aria-disabled') === 'true');
    }
    function getConfirmCardHijackedHost(card) {
        if (!card) return null;
        if (card.getAttribute('data-gb-hijacked') === '1' || card.getAttribute('data-gb-hijacked') === 'clicking') {
            return card;
        }
        const anc = card.closest('[data-gb-hijacked="1"], [data-gb-hijacked="clicking"]');
        if (anc) return anc;
        const desc = card.querySelector('[data-gb-hijacked="1"], [data-gb-hijacked="clicking"]');
        return desc ? card : null;
    }
    function extractConfirmCardTitle(card) {
        if (!card) return I18N.confirmCardTag;
        const disc = card.querySelector('[data-test-id="confirmation-body-disclosure"], [data-testid="confirmation-body-disclosure"]');
        const headCand = card.querySelector('h1, h2, h3, h4, [data-test-id="gem-banner-title-slot"]');
        const rawParts = [];
        for (const elNode of [disc, headCand]) {
            if (!elNode) continue;
            const t = (elNode.textContent || '').replace(/\s+/g, ' ').trim();
            if (t && t.length >= 4) rawParts.push(t);
        }
        for (const p of rawParts) {
            const mTool = p.match(/(?:要允许\s*Gemini\s*使用[“"']?([^”"'\n?？]{2,48})[”"']?|Let\s+Gemini\s+use\s+[“"']?([^”"'\n?？]{2,48})[”"']?|Tool:\s*([^\n]{2,48}))/i);
            if (mTool) {
                const name = (mTool[1] || mTool[2] || mTool[3] || '').trim();
                if (name) return `${I18N.confirmCardTag}：${cleanSnippet(name, 42)}`;
            }
        }
        if (rawParts.length > 0) return cleanSnippet(rawParts[0], 54);
        const clone = card.cloneNode(true);
        clone.querySelectorAll('[data-test-id="confirmation-buttons-row"], [data-testid="confirmation-buttons-row"], [data-test-id="confirmation-inner-disclaimer"], [data-testid="confirmation-inner-disclaimer"]').forEach((n) => n.remove());
        const fallback = (clone.textContent || '').replace(/\s+/g, ' ').trim();
        return cleanSnippet(fallback, 54) || I18N.confirmCardTag;
    }
    function isConfirmOnlyModelSec(modelSec, card) {
        if (!modelSec || !card) return false;
        const clone = modelSec.cloneNode(true);
        clone.querySelectorAll(`${CONFIRM_CARD_SEL}, [data-gb-inline-progress="1"], [data-gb-file-cards="1"], [data-gb-file-cards-hidden="1"], [data-gb-native-steps-hidden="1"], [data-testid="chat-response-action-bar"], .gfix-reedit-bar, .gfix-confirm-summary`).forEach((n) => n.remove());
        const leftover = (clone.textContent || '').replace(/\s+/g, ' ').trim();
        return leftover.length < 4;
    }
    function getFollowingPureConfirmUserEl(modelSec, turns) {
        if (!modelSec || !Array.isArray(turns) || turns.length === 0) return null;
        const idx = turns.findIndex((t) => t.modelEl === modelSec);
        if (idx < 0 || idx + 1 >= turns.length) return null;
        const nextUser = turns[idx + 1]?.userEl;
        if (!nextUser) return null;
        if (nextUser.querySelector('img, picture, video, canvas')) return null;
        if (extractExpectedFileNamesFromUserSec(nextUser).length > 0) return null;
        const txt = extractPromptTextFromUserSec(nextUser).replace(/\s+/g, ' ').trim();
        if (!txt || !PURE_CONFIRM_REPLY_RE.test(txt)) return null;
        return { userEl: nextUser, label: txt };
    }
    function patchConfirmationCardsCollapse() {
        if (!document.documentElement.classList.contains('gfix-in-chat')) return;
        document.querySelectorAll('.gfix-confirm-summary').forEach((bar) => {
            const nxt = bar.nextElementSibling;
            if (!nxt || (!nxt.matches(CONFIRM_CARD_SEL) && !nxt.hasAttribute('data-gb-hijacked') && !nxt.querySelector?.(CONFIRM_CARD_SEL))) {
                bar.remove();
            }
        });
        const cards = Array.from(document.querySelectorAll(CONFIRM_CARD_SEL)).filter((c) => !c.closest('#gfix-dial-wrap, #gfix-search-pop, #gfix-more-popover'));
        if (cards.length === 0) return;
        const turns = cachedTurns.length ? cachedTurns : collectTurns();
        cards.forEach((card) => {
            const modelSec = card.closest('section[data-test-id="model-response"], [data-test-id="model-response"]');
            const hijackedHost = getConfirmCardHijackedHost(card);
            const isHijacked = Boolean(hijackedHost);
            const isResolved = isConfirmCardResolved(card);
            const mountAnchor = hijackedHost || card;
            const prevSib = mountAnchor.previousElementSibling;
            const existingBar = prevSib && prevSib.classList?.contains('gfix-confirm-summary') ? prevSib : null;
            const followReply = getFollowingPureConfirmUserEl(modelSec, turns);
            const shouldManage = isHijacked || isResolved;
            if (!shouldManage) {
                if (card.getAttribute('data-gfix-confirm-folded') === '1') card.removeAttribute('data-gfix-confirm-folded');
                if (modelSec && modelSec.getAttribute('data-gfix-confirm-turn-folded') === '1') {
                    modelSec.removeAttribute('data-gfix-confirm-turn-folded');
                }
                if (followReply?.userEl && followReply.userEl.getAttribute('data-gfix-confirm-folded') === '1') {
                    followReply.userEl.removeAttribute('data-gfix-confirm-folded');
                }
                if (existingBar) existingBar.remove();
                return;
            }
            const userExpanded = card.dataset.gfixConfirmUserExpanded === '1';
            const foldedNow = isHijacked ? true : !userExpanded;
            if (isHijacked) {
                if (card.getAttribute('data-gfix-confirm-folded') === '1') card.removeAttribute('data-gfix-confirm-folded');
            } else if (foldedNow) {
                if (card.getAttribute('data-gfix-confirm-folded') !== '1') card.setAttribute('data-gfix-confirm-folded', '1');
            } else {
                if (card.getAttribute('data-gfix-confirm-folded') === '1') card.removeAttribute('data-gfix-confirm-folded');
            }
            const onlyConfirmTurn = isConfirmOnlyModelSec(modelSec, card);
            if (modelSec) {
                if (onlyConfirmTurn && foldedNow) {
                    if (modelSec.getAttribute('data-gfix-confirm-turn-folded') !== '1') {
                        modelSec.setAttribute('data-gfix-confirm-turn-folded', '1');
                    }
                } else if (modelSec.getAttribute('data-gfix-confirm-turn-folded') === '1') {
                    modelSec.removeAttribute('data-gfix-confirm-turn-folded');
                }
            }
            if (followReply?.userEl) {
                if (foldedNow) {
                    if (followReply.userEl.getAttribute('data-gfix-confirm-folded') !== '1') {
                        followReply.userEl.setAttribute('data-gfix-confirm-folded', '1');
                    }
                } else if (followReply.userEl.getAttribute('data-gfix-confirm-folded') === '1') {
                    followReply.userEl.removeAttribute('data-gfix-confirm-folded');
                }
            }
            const badgeText = isHijacked
                ? I18N.confirmCardPending
                : followReply?.label || I18N.confirmCardDone;
            const titleText = extractConfirmCardTitle(card);
            const actText = isHijacked
                ? ''
                : foldedNow
                ? I18N.l3ExpandBtn
                : I18N.confirmCardCollapseBtn;
            if (!existingBar) {
                const bar = el(
                    'div',
                    {
                        className: foldedNow ? 'gfix-l3-summary gfix-confirm-summary' : 'gfix-l3-summary gfix-confirm-summary is-expanded',
                        role: 'button',
                        tabindex: '0',
                        onClick: (e) => {
                            e.stopPropagation();
                            const curCard = bar._gfixConfirmCard;
                            if (!curCard || getConfirmCardHijackedHost(curCard)) return;
                            if (curCard.dataset.gfixConfirmUserExpanded === '1') {
                                delete curCard.dataset.gfixConfirmUserExpanded;
                            } else {
                                curCard.dataset.gfixConfirmUserExpanded = '1';
                            }
                            patchConfirmationCardsCollapse();
                        },
                    },
                    [
                        el('span', { className: isHijacked ? 'gfix-l3-idx is-pending' : 'gfix-l3-idx', text: badgeText }),
                        el('span', { className: 'gfix-l3-text', text: titleText }),
                        el('span', { className: 'gfix-l3-act', text: actText }),
                    ]
                );
                bar._gfixConfirmCard = card;
                mountAnchor.insertAdjacentElement('beforebegin', bar);
            } else {
                existingBar._gfixConfirmCard = card;
                existingBar.classList.toggle('is-expanded', !foldedNow);
                const idxEl = existingBar.querySelector('.gfix-l3-idx');
                const txtEl = existingBar.querySelector('.gfix-l3-text');
                const actEl = existingBar.querySelector('.gfix-l3-act');
                if (idxEl) {
                    idxEl.classList.toggle('is-pending', isHijacked);
                    if (idxEl.textContent !== badgeText) idxEl.textContent = badgeText;
                }
                if (txtEl && txtEl.textContent !== titleText) txtEl.textContent = titleText;
                if (actEl && actEl.textContent !== actText) actEl.textContent = actText;
            }
        });
    }
    function syncL3TurnFolding(turns) {
        document.querySelectorAll('.gfix-l3-summary:not(.gfix-confirm-summary)').forEach((bar) => {
            const nxt = bar.nextElementSibling;
            if (!nxt || !nxt.matches('[data-test-id="user-query"]')) {
                bar.remove();
            }
        });
        if (!Array.isArray(turns) || turns.length === 0) return;
        const keepN = getL3KeepRecent();
        const cutoff = keepN > 0 ? Math.max(0, turns.length - keepN) : 0;
        turns.forEach((turn, idx) => {
            const { userEl, modelEl, qText } = turn;
            if (!userEl) return;
            const inEarlyRange = keepN > 0 && idx < cutoff;
            const isManuallyExpanded = userEl.dataset.gfixL3Expanded === '1';
            const shouldFold = inEarlyRange && !isManuallyExpanded;
            const prev = userEl.previousElementSibling;
            const summaryBar = prev && prev.classList && prev.classList.contains('gfix-l3-summary') ? prev : null;
            if (!inEarlyRange) {
                if (userEl.getAttribute('data-gfix-l3-folded') === '1') userEl.removeAttribute('data-gfix-l3-folded');
                if (modelEl && modelEl.getAttribute('data-gfix-l3-folded') === '1') modelEl.removeAttribute('data-gfix-l3-folded');
                if (summaryBar) summaryBar.remove();
                return;
            }
            if (shouldFold) {
                if (userEl.getAttribute('data-gfix-l3-folded') !== '1') userEl.setAttribute('data-gfix-l3-folded', '1');
                if (modelEl && modelEl.getAttribute('data-gfix-l3-folded') !== '1') modelEl.setAttribute('data-gfix-l3-folded', '1');
            } else {
                if (userEl.getAttribute('data-gfix-l3-folded') === '1') userEl.removeAttribute('data-gfix-l3-folded');
                if (modelEl && modelEl.getAttribute('data-gfix-l3-folded') === '1') modelEl.removeAttribute('data-gfix-l3-folded');
            }
            const shortQ = cleanSnippet(qText || '', 38);
            const actText = shouldFold ? I18N.l3ExpandBtn : I18N.l3CollapseBtn;
            if (!summaryBar) {
                const bar = el(
                    'div',
                    {
                        className: shouldFold ? 'gfix-l3-summary' : 'gfix-l3-summary is-expanded',
                        role: 'button',
                        tabindex: '0',
                        onClick: (e) => {
                            e.stopPropagation();
                            const curTurn = bar._gfixTurn || turn;
                            if (curTurn.userEl.getAttribute('data-gfix-l3-folded') === '1') {
                                expandL3Turn(curTurn);
                            } else {
                                collapseL3Turn(curTurn);
                            }
                        },
                    },
                    [
                        el('span', { className: 'gfix-l3-idx', text: `#${idx + 1}` }),
                        el('span', { className: 'gfix-l3-text', text: shortQ }),
                        el('span', { className: 'gfix-l3-act', text: actText }),
                    ]
                );
                bar._gfixTurn = turn;
                userEl.insertAdjacentElement('beforebegin', bar);
            } else {
                summaryBar._gfixTurn = turn;
                summaryBar.classList.toggle('is-expanded', !shouldFold);
                const idxEl = summaryBar.querySelector('.gfix-l3-idx');
                const txtEl = summaryBar.querySelector('.gfix-l3-text');
                const actEl = summaryBar.querySelector('.gfix-l3-act');
                if (idxEl && idxEl.textContent !== `#${idx + 1}`) idxEl.textContent = `#${idx + 1}`;
                if (txtEl && txtEl.textContent !== shortQ) txtEl.textContent = shortQ;
                if (actEl && actEl.textContent !== actText) actEl.textContent = actText;
            }
        });
    }
    function syncHistoryContentVisibility(turns) {
        const cutoff = turns.length - 2;
        turns.forEach((turn, idx) => {
            const enableCv = idx < cutoff;
            if (turn.userEl) {
                const cur = turn.userEl.getAttribute('data-gfix-cv') === '1';
                if (enableCv && !cur) turn.userEl.setAttribute('data-gfix-cv', '1');
                else if (!enableCv && cur) turn.userEl.removeAttribute('data-gfix-cv');
            }
            if (turn.modelEl) {
                const cur = turn.modelEl.getAttribute('data-gfix-cv') === '1';
                if (enableCv && !cur) turn.modelEl.setAttribute('data-gfix-cv', '1');
                else if (!enableCv && cur) turn.modelEl.removeAttribute('data-gfix-cv');
            }
        });
    }
    let lastDialScrollIdx = -1;
    function syncTurnsAndDial() {
        if (!dialWrapEl || !dialEl) return;
        const turns = collectTurns();
        cachedTurns = turns;
        syncHistoryContentVisibility(turns);
        syncL3TurnFolding(turns);
        const chatArea = getChatArea();
        const chatRect = chatArea ? chatArea.getBoundingClientRect() : null;
        if (!chatRect || turns.length === 0 || chatRect.width < 320) {
            dialWrapEl.classList.remove('visible');
            if (previewEl) previewEl.classList.remove('show');
            setDialGutterMode('');
        } else {
            dialWrapEl.classList.add('visible');
            const side = getDialSide();
            const wideMode = getWideMode();
            const isWideActive = wideMode !== 'default';
            const wideNum = wideMode === 'full' ? Infinity : wideMode === 'default' ? 0 : parseInt(wideMode, 10) || 0;
            const needGutter =
                wideMode === 'full'
                    ? true
                    : wideNum > 0
                    ? chatRect.width < wideNum + 108
                    : side === 'right'
                    ? chatRect.width < 860
                    : chatRect.width < 840;
            setDialGutterMode(needGutter ? side : '');
            const sideNavForDial = document.querySelector('[data-test-id="side-nav"]') || document.querySelector('bard-sidenav');
            const bardSideForDial = document.querySelector('bard-sidenav');
            const isSideCollapsedForDial = Boolean(sideNavForDial && sideNavForDial.getAttribute('data-collapsed') === 'true');
            const rawSideRight = sideNavForDial ? sideNavForDial.getBoundingClientRect().right : 0;
            const bardSideRight = bardSideForDial ? bardSideForDial.getBoundingClientRect().right : 0;
            const sideRight = isSideCollapsedForDial && bardSideRight > 20 ? Math.min(rawSideRight || bardSideRight, bardSideRight + 16) : rawSideRight;
            const bounds = getResponseColumnBounds(chatArea, chatRect, sideRight, isWideActive);
            let dialLeft;
            let isTight = false;
            if (side === 'right') {
                const sp = getScrollport();
                const spRect = sp ? sp.getBoundingClientRect() : chatRect;
                const sbReserve = 12;
                const maxRightEdge = Math.min(window.innerWidth - sbReserve, Math.round(spRect.right - sbReserve));
                const colRight = bounds.right;
                const rawGap = colRight !== null ? maxRightEdge - colRight : 0;
                isTight = needGutter || (colRight !== null && rawGap > 0 && rawGap < 44);
                dialWrapEl.classList.toggle('gfix-dial-tight', isTight);
                const dialW = Math.max(isTight ? 20 : 26, Math.ceil(dialWrapEl.getBoundingClientRect().width) || (isTight ? 22 : 28));
                const outerX = Math.max(sideRight + 8, maxRightEdge - dialW);
                if (colRight !== null) {
                    const innerX = Math.round(colRight + 18);
                    const t = Math.max(0, Math.min(1, (rawGap - 88) / 72));
                    dialLeft = Math.round(outerX + (innerX - outerX) * t);
                    dialLeft = Math.min(outerX, Math.max(Math.round(colRight + 4), dialLeft));
                    dialLeft = Math.min(outerX, dialLeft);
                } else {
                    dialLeft = outerX;
                }
            } else {
                const colLeft = bounds.left;
                const rawGap = colLeft !== null ? colLeft - sideRight : 0;
                isTight = needGutter || (colLeft !== null && rawGap > 0 && rawGap < 44);
                dialWrapEl.classList.toggle('gfix-dial-tight', isTight);
                const dialW = Math.max(isTight ? 20 : 26, Math.ceil(dialWrapEl.getBoundingClientRect().width) || (isTight ? 22 : 28));
                const outerX = sideRight > 0 ? Math.round(sideRight + 5) : 5;
                if (colLeft !== null) {
                    const innerX = Math.round(colLeft - dialW - 18);
                    const t = Math.max(0, Math.min(1, (rawGap - 88) / 72));
                    dialLeft = Math.round(outerX + (innerX - outerX) * t);
                    dialLeft = Math.max(Math.max(4, Math.round(sideRight + 3)), Math.min(Math.round(colLeft - dialW - 4), dialLeft));
                } else {
                    dialLeft = outerX;
                }
            }
            const finalDialLeft = Math.max(4, dialLeft);
            const finalDialW = Math.max(isTight ? 20 : 26, Math.ceil(dialWrapEl.getBoundingClientRect().width) || (isTight ? 22 : 28));
            dialWrapEl.dataset.gfixTargetLeft = String(finalDialLeft);
            dialWrapEl.dataset.gfixTargetW = String(finalDialW);
            const prevSide = dialWrapEl.dataset.gfixLastSide || '';
            const sideChanged = Boolean(prevSide && prevSide !== side);
            dialWrapEl.dataset.gfixLastSide = side;
            const leftStr = `${finalDialLeft}px`;
            if (dialWrapEl.style.left !== leftStr) {
                if (sideChanged) {
                    dialWrapEl.classList.add('gfix-dial-no-anim');
                    dialWrapEl.style.left = leftStr;
                    void dialWrapEl.offsetWidth;
                    requestAnimationFrame(() => dialWrapEl && dialWrapEl.classList.remove('gfix-dial-no-anim'));
                } else {
                    dialWrapEl.style.left = leftStr;
                }
            }
            let topSafe = 14;
            if (side === 'right' && isShowTopRightEnabled()) {
                for (const tid of ['studio-sidebar-button', 'conversation-actions-menu-icon-button']) {
                    const nb = document.querySelector(`[data-test-id="${tid}"]`);
                    if (!nb) continue;
                    const nr = nb.getBoundingClientRect();
                    if (nr.width > 12 && nr.height > 12 && nr.bottom > 0 && nr.top < 120 && nr.right > finalDialLeft - 14) {
                        topSafe = Math.max(topSafe, Math.ceil(nr.bottom + 12));
                    }
                }
            }
            const bottomSafe = 14;
            const safeSpanH = Math.max(220, Math.round(window.innerHeight - topSafe - bottomSafe));
            const dialCenterY = Math.round(topSafe + safeSpanH / 2);
            const topYStr = topSafe > 14 ? `${dialCenterY}px` : '50vh';
            const wrapMaxHStr = `${safeSpanH}px`;
            if (dialWrapEl.style.getPropertyValue('--gfix-dial-top-y') !== topYStr) {
                dialWrapEl.style.setProperty('--gfix-dial-top-y', topYStr);
            }
            if (dialWrapEl.style.getPropertyValue('--gfix-dial-max-h') !== wrapMaxHStr) {
                dialWrapEl.style.setProperty('--gfix-dial-max-h', wrapMaxHStr);
            }
            const controlsEl = document.getElementById('gfix-dial-controls');
            const controlsH = controlsEl ? Math.ceil(controlsEl.getBoundingClientRect().height) : 96;
            const topGroupEl = document.getElementById('gfix-dial-top');
            const topH = topGroupEl ? Math.ceil(topGroupEl.getBoundingClientRect().height) : 64;
            const loadBarH = dialLoadBarEl && dialLoadBarEl.offsetHeight ? Math.ceil(dialLoadBarEl.getBoundingClientRect().height) : 0;
            const gearRowEl = document.getElementById('gfix-dial-gear-row');
            const gearH = gearRowEl && gearRowEl.offsetHeight ? Math.ceil(gearRowEl.getBoundingClientRect().height) : 0;
            const availDialH = Math.max(64, Math.round(safeSpanH - controlsH - topH - loadBarH - gearH - 44));
            if (searchPopEl && searchPopEl.classList.contains('open')) positionHistorySearchPop();
            if (settingsPopEl && settingsPopEl.classList.contains('open')) positionSettingsPop();
            if (exportPopEl && exportPopEl.classList.contains('open')) positionExportPop();
            const maxHStr = `${availDialH}px`;
            if (dialEl.style.maxHeight !== maxHStr) {
                dialEl.style.maxHeight = maxHStr;
            }
        }
        const sig = turns.map((t) => `${t.qText.slice(0, 18)}|${t.aText.slice(0, 18)}`).join('||');
        if (sig !== lastTurnSig) {
            lastTurnSig = sig;
            lastDialScrollIdx = -1;
            rebuildDialTicks(turns);
        }
        updateActiveTurnIndex();
    }
    function rebuildDialTicks(turns) {
        const tickNodes = turns.map((t, idx) => {
            const hit = el(
                'div',
                {
                    className: 'gfix-tick-hit',
                    dataset: { idx: String(idx) },
                    onMouseenter: () => showDialPreview(idx, hit),
                    onClick: (e) => {
                        e.stopPropagation();
                        jumpToTurn(idx);
                    },
                },
                [el('span', { className: 'gfix-tick-bar' })]
            );
            return hit;
        });
        dialEl.replaceChildren(...tickNodes);
    }
    function showDialPreview(idx, hitEl) {
        const turn = cachedTurns[idx];
        if (!turn || !previewEl) return;
        const r = hitEl.getBoundingClientRect();
        const maxBottom = window.innerHeight - 16;
        const previewW = Math.min(320, window.innerWidth - 80);
        const preferLeft = getDialSide() === 'right' || r.right + 12 + previewW > window.innerWidth - 12;
        const left = preferLeft
            ? Math.max(12, Math.round(r.left - previewW - 12))
            : Math.min(window.innerWidth - previewW - 12, Math.round(r.right + 12));
        const top = Math.max(12, Math.min(Math.max(12, maxBottom - 96), Math.round(r.top - 14)));
        previewEl.style.left = `${left}px`;
        previewEl.style.top = `${top}px`;
        const qLine = el('div', { className: 'gfix-dp-q' }, [
            el('span', { className: 'gfix-dp-idx', text: `${idx + 1}/${cachedTurns.length}` }),
            document.createTextNode(turn.qText),
        ]);
        const aLine = el('div', { className: 'gfix-dp-a', text: turn.aText });
        previewEl.replaceChildren(qLine, aLine);
        previewEl.classList.add('show');
    }
    function onAnyScroll(e) {
        const t = e.target;
        if (t && t.nodeType === 1 && t.closest && t.closest('bard-sidenav, [data-test-id="side-nav"], #gfix-dial-wrap, #gfix-more-popover, pre, .cm-scroller')) return;
        handleChatScrollGuard(t);
        if (scrollRaf) return;
        scrollRaf = requestAnimationFrame(() => {
            scrollRaf = 0;
            updateActiveTurnIndex();
            updateFloatingCollapsePill();
            checkPersistentDoneAtBottom();
        });
    }
    function updateActiveTurnIndex() {
        const len = cachedTurns.length;
        if (len === 0) return;
        const scroller = getScrollport();
        const sRect = scroller ? scroller.getBoundingClientRect() : { top: 0, height: window.innerHeight };
        const anchorY = sRect.top + Math.min(220, sRect.height * 0.28);
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < len; i++) {
            const prevSum = cachedTurns[i].userEl.previousElementSibling;
            const targetRectNode = cachedTurns[i].userEl.getAttribute('data-gfix-l3-folded') === '1' && prevSum && prevSum.classList?.contains('gfix-l3-summary') ? prevSum : cachedTurns[i].userEl;
            const ur = targetRectNode.getBoundingClientRect();
            const dist = Math.abs(ur.top - anchorY);
            if (ur.top <= anchorY + 24) {
                bestIdx = i;
                bestDist = dist;
            } else if (i === 0 && dist < bestDist) {
                bestIdx = 0;
            }
        }
        activeTurnIdx = Math.max(0, Math.min(len - 1, bestIdx));
        refreshTurnNavVisuals();
    }
    function refreshTurnNavVisuals() {
        const len = cachedTurns.length;
        if (prevTurnBtn) prevTurnBtn.disabled = activeTurnIdx <= 0;
        if (nextTurnBtn) nextTurnBtn.disabled = activeTurnIdx >= len - 1;
        if (!dialEl) return;
        const hits = dialEl.querySelectorAll('.gfix-tick-hit');
        hits.forEach((h, i) => {
            h.classList.toggle('active', i === activeTurnIdx);
            h.classList.toggle('near', Math.abs(i - activeTurnIdx) === 1);
        });
        const activeHit = hits[activeTurnIdx];
        if (activeHit && dialEl.scrollHeight > dialEl.clientHeight + 2) {
            const top = activeHit.offsetTop;
            const bottom = top + activeHit.offsetHeight;
            const outOfView = top < dialEl.scrollTop + 6 || bottom > dialEl.scrollTop + dialEl.clientHeight - 6;
            if (activeTurnIdx !== lastDialScrollIdx || outOfView) {
                lastDialScrollIdx = activeTurnIdx;
                const targetTop = top - Math.round(dialEl.clientHeight / 2) + Math.round(activeHit.offsetHeight / 2);
                dialEl.scrollTop = Math.max(0, targetTop);
            }
        }
    }
    function jumpToTurn(idx) {
        markScriptScroll(750);
        const len = cachedTurns.length;
        if (len === 0) return;
        const targetIdx = Math.max(0, Math.min(len - 1, idx));
        activeTurnIdx = targetIdx;
        refreshTurnNavVisuals();
        const turn = cachedTurns[targetIdx];
        if (turn && turn.userEl) {
            expandL3Turn(turn);
            turn.userEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
            const hit = dialEl?.querySelector(`.gfix-tick-hit[data-idx="${targetIdx}"]`);
            if (hit && dialEl.matches(':hover')) {
                showDialPreview(targetIdx, hit);
            }
        }
    }
    // --- Top-Right Native Buttons Visibility ---
    function isShowTopRightEnabled() {
        return GM_getValue(SHOW_TOPRIGHT_KEY, true) !== false;
    }
    function syncShowTopRightClass() {
        document.documentElement.classList.toggle('gfix-show-topright', isShowTopRightEnabled());
    }
    function setShowTopRightEnabled(enabled) {
        GM_setValue(SHOW_TOPRIGHT_KEY, Boolean(enabled));
        syncShowTopRightClass();
        if (typeof updateSettingsPopUI === 'function') updateSettingsPopUI();
        if (typeof syncTurnsAndDial === 'function') syncTurnsAndDial();
    }
    syncShowTopRightClass();
    // --- Sidebar Local Folders ---
    const FOLDER_COLORS = ['#8ab4f8', '#81c995', '#fdd663', '#f28b82', '#c58af9', '#78d9ec', '#fcad70', '#ff8bcb'];
    let foldersSecEl = null;
    let folderPopEl = null;
    let hoverFileBtnEl = null;
    let hoverChatPayload = null;
    let hoverHideTimer = 0;
    let draggedChatPayload = null;
    let draggedFolderId = '';
    let foldersInitialized = false;
    let lastFoldersRenderSig = '';
    let lastMetaSyncTs = 0;
    let folderPointerDown = false;
    let pendingFoldersRender = false;
    function normalizeChatUrlPath(urlOrPath, chatId) {
        const raw = String(urlOrPath || '').trim();
        const m = raw.match(/(\/u\/\d+)?\/app\/[a-zA-Z0-9_-]{6,}/i);
        if (m) return m[0];
        return chatId ? `/app/${chatId}` : raw;
    }
    function extractChatIdFromUrl(urlOrPath) {
        const m = String(urlOrPath || '').match(/\/(?:u\/\d+\/)?app\/([a-zA-Z0-9_-]{6,})/i);
        return m ? m[1] : '';
    }
    function getDefaultFolderStore() {
        return { folders: [], chatMeta: {}, hideFiledInAll: true, sectionCollapsed: false };
    }
    function loadFolderStore() {
        const raw = GM_getValue(FOLDERS_KEY, null);
        if (!raw || typeof raw !== 'object') return getDefaultFolderStore();
        return {
            folders: Array.isArray(raw.folders) ? raw.folders : [],
            chatMeta: raw.chatMeta && typeof raw.chatMeta === 'object' ? raw.chatMeta : {},
            hideFiledInAll: raw.hideFiledInAll !== undefined ? Boolean(raw.hideFiledInAll) : true,
            sectionCollapsed: Boolean(raw.sectionCollapsed),
        };
    }
    function saveFolderStore(store) {
        GM_setValue(FOLDERS_KEY, store);
        lastFoldersRenderSig = '';
        renderSidebarFolders(true);
        applyNativeChatFolderFilter();
    }
    function getAllFiledChatIds(store) {
        const set = new Set();
        for (const f of store.folders) {
            if (Array.isArray(f.chatIds)) {
                for (const id of f.chatIds) set.add(id);
            }
        }
        return set;
    }
    function getNativeChatPayloadFromEl(node) {
        if (!node) return null;
        const row = node.closest ? node.closest('[data-test-id="conversation"]') : null;
        const link = (row && row.querySelector('a[href*="/app/"]')) || (node.closest ? node.closest('a[href*="/app/"]') : null);
        if (!link) return null;
        const href = link.getAttribute('href') || '';
        const chatId = extractChatIdFromUrl(href);
        if (!chatId) return null;
        const title = (link.textContent || '').replace(/\s+/g, ' ').trim() || chatId;
        return { chatId, title, url: href, row: row || link.parentElement };
    }
    function getActiveChatPayload() {
        const chatId = extractChatIdFromUrl(location.pathname);
        if (!chatId) return null;
        const sideNav = document.querySelector('[data-test-id="side-nav"]');
        const nativeLink = sideNav ? sideNav.querySelector(`a[href*="/app/${chatId}"]`) : null;
        const title =
            (nativeLink && (nativeLink.textContent || '').replace(/\s+/g, ' ').trim()) ||
            (typeof getConversationTitleForExport === 'function' ? getConversationTitleForExport() : '') ||
            chatId;
        return { chatId, title, url: location.pathname };
    }
    function syncChatMetaFromSidebar(sideNav) {
        if (!sideNav) return;
        const now = Date.now();
        if (now - lastMetaSyncTs < 1200) return;
        lastMetaSyncTs = now;
        const store = loadFolderStore();
        const filedSet = getAllFiledChatIds(store);
        if (filedSet.size === 0) return;
        let dirty = false;
        const seenIds = new Set();
        sideNav.querySelectorAll('a[href*="/app/"]').forEach((a) => {
            if (a.closest('#gfix-folders-sec')) return;
            const href = a.getAttribute('href') || '';
            const chatId = extractChatIdFromUrl(href);
            if (!chatId || !filedSet.has(chatId) || seenIds.has(chatId)) return;
            seenIds.add(chatId);
            const title = (a.textContent || '').replace(/\s+/g, ' ').trim();
            if (!title) return;
            const normUrl = normalizeChatUrlPath(href, chatId);
            const prev = store.chatMeta[chatId];
            const prevUrl = prev ? normalizeChatUrlPath(prev.url, chatId) : '';
            if (!prev || prev.title !== title || prevUrl !== normUrl) {
                store.chatMeta[chatId] = { title, url: normUrl, updatedAt: now };
                dirty = true;
            }
        });
        const cur = getActiveChatPayload();
        if (cur && filedSet.has(cur.chatId) && !seenIds.has(cur.chatId) && cur.title && cur.title !== 'Gemini Chat') {
            const normUrl = normalizeChatUrlPath(cur.url, cur.chatId);
            const prev = store.chatMeta[cur.chatId];
            const prevUrl = prev ? normalizeChatUrlPath(prev.url, cur.chatId) : '';
            if (!prev || prev.title !== cur.title || prevUrl !== normUrl) {
                store.chatMeta[cur.chatId] = { title: cur.title, url: normUrl, updatedAt: now };
                dirty = true;
            }
        }
        if (dirty) {
            GM_setValue(FOLDERS_KEY, store);
        }
    }
    function addChatToFolder(folderId, payload) {
        if (!folderId || !payload || !payload.chatId) return;
        const store = loadFolderStore();
        const folder = store.folders.find((f) => f.id === folderId);
        if (!folder) return;
        if (!Array.isArray(folder.chatIds)) folder.chatIds = [];
        const exists = folder.chatIds.includes(payload.chatId);
        if (!exists) {
            folder.chatIds.unshift(payload.chatId);
        }
        folder.collapsed = false;
        store.chatMeta[payload.chatId] = {
            title: payload.title || store.chatMeta[payload.chatId]?.title || payload.chatId,
            url: payload.url || store.chatMeta[payload.chatId]?.url || `/app/${payload.chatId}`,
            updatedAt: Date.now(),
        };
        saveFolderStore(store);
        showDoneToast(exists ? I18N.folderAlreadyIn(folder.name) : I18N.folderAddedToast(folder.name), true);
    }
    function toggleChatInFolder(folderId, payload) {
        if (!folderId || !payload || !payload.chatId) return;
        const store = loadFolderStore();
        const folder = store.folders.find((f) => f.id === folderId);
        if (!folder) return;
        if (!Array.isArray(folder.chatIds)) folder.chatIds = [];
        const idx = folder.chatIds.indexOf(payload.chatId);
        if (idx >= 0) {
            folder.chatIds.splice(idx, 1);
        } else {
            folder.chatIds.unshift(payload.chatId);
            store.chatMeta[payload.chatId] = {
                title: payload.title || store.chatMeta[payload.chatId]?.title || payload.chatId,
                url: payload.url || store.chatMeta[payload.chatId]?.url || `/app/${payload.chatId}`,
                updatedAt: Date.now(),
            };
        }
        saveFolderStore(store);
    }
    function removeChatFromFolder(folderId, chatId) {
        const store = loadFolderStore();
        const folder = store.folders.find((f) => f.id === folderId);
        if (!folder || !Array.isArray(folder.chatIds)) return;
        folder.chatIds = folder.chatIds.filter((id) => id !== chatId);
        saveFolderStore(store);
    }
    function navigateToFolderChat(chatId) {
        const sideNav = document.querySelector('[data-test-id="side-nav"]');
        if (sideNav) {
            const links = sideNav.querySelectorAll(`a[href*="/app/${chatId}"]`);
            for (const link of links) {
                if (link.closest('#gfix-folders-sec')) continue;
                link.click();
                return;
            }
        }
        const store = loadFolderStore();
        const savedUrl = store.chatMeta[chatId]?.url || '';
        if (savedUrl && savedUrl.includes(chatId)) {
            location.href = savedUrl;
            return;
        }
        const prefixMatch = location.pathname.match(/^(\/u\/\d+)\//);
        const prefix = prefixMatch ? prefixMatch[1] : '';
        location.href = `${prefix}/app/${chatId}`;
    }
    function closeFolderPop() {
        if (folderPopEl) folderPopEl.classList.remove('open');
    }
    function positionFolderPop(anchorRect) {
        if (!folderPopEl) return;
        const popW = 224;
        const left = Math.min(window.innerWidth - popW - 12, Math.max(12, Math.round(anchorRect.right + 8)));
        const top = Math.min(window.innerHeight - 240, Math.max(16, Math.round(anchorRect.top - 4)));
        folderPopEl.style.left = `${left}px`;
        folderPopEl.style.top = `${top}px`;
    }
    function openFolderEditorPop(anchorEl, editingFolder = null, onCreatedCb = null) {
        if (!folderPopEl) return;
        const r = anchorEl ? anchorEl.getBoundingClientRect() : { right: 204, top: 110 };
        let selectedColor = editingFolder ? editingFolder.color || FOLDER_COLORS[0] : FOLDER_COLORS[loadFolderStore().folders.length % FOLDER_COLORS.length];
        const nameInput = el('input', {
            type: 'text',
            className: 'gfix-fp-input',
            placeholder: I18N.folderNamePh,
            value: editingFolder ? editingFolder.name : '',
        });
        const swatches = FOLDER_COLORS.map((c) => {
            const sw = el('button', {
                type: 'button',
                className: `gfix-fp-swatch${c === selectedColor ? ' active' : ''}`,
                style: { backgroundColor: c },
                onClick: (e) => {
                    e.stopPropagation();
                    selectedColor = c;
                    swatches.forEach((b) => b.classList.toggle('active', b === sw));
                },
            });
            return sw;
        });
        const submit = () => {
            const name = (nameInput.value || '').trim();
            if (!name) {
                nameInput.focus();
                return;
            }
            const store = loadFolderStore();
            if (editingFolder) {
                const target = store.folders.find((f) => f.id === editingFolder.id);
                if (target) {
                    target.name = name;
                    target.color = selectedColor;
                }
                saveFolderStore(store);
                closeFolderPop();
            } else {
                const newFld = {
                    id: `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                    name,
                    color: selectedColor,
                    collapsed: false,
                    chatIds: [],
                };
                store.folders.push(newFld);
                store.sectionCollapsed = false;
                saveFolderStore(store);
                closeFolderPop();
                if (typeof onCreatedCb === 'function') onCreatedCb(newFld);
            }
        };
        nameInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                submit();
            } else if (e.key === 'Escape') {
                e.stopPropagation();
                closeFolderPop();
            }
        });
        folderPopEl.replaceChildren(
            el('div', { className: 'gfix-fp-title' }, [
                el('span', { text: editingFolder ? I18N.folderEditTitle : I18N.folderNewTitle }),
                el('button', { type: 'button', className: 'gfix-sp-iconbtn', text: '×', onClick: closeFolderPop }),
            ]),
            nameInput,
            el('div', { className: 'gfix-fp-colors' }, swatches),
            el('div', { className: 'gfix-fp-row-btns' }, [
                el('button', { type: 'button', className: 'gfix-fp-btn', text: I18N.folderCancel, onClick: closeFolderPop }),
                el('button', { type: 'button', className: 'gfix-fp-btn primary', text: I18N.folderSave, onClick: submit }),
            ])
        );
        positionFolderPop(r);
        folderPopEl.classList.add('open');
        setTimeout(() => {
            nameInput.focus();
            nameInput.select();
        }, 20);
    }
    function openFolderPickerPop(anchorEl, payload) {
        if (!folderPopEl || !payload || !payload.chatId) return;
        const r = anchorEl.getBoundingClientRect();
        const renderPicker = () => {
            const store = loadFolderStore();
            const items = store.folders.map((fld) => {
                const inFld = Array.isArray(fld.chatIds) && fld.chatIds.includes(payload.chatId);
                return el(
                    'button',
                    {
                        type: 'button',
                        className: 'gfix-fp-check-item',
                        onClick: (e) => {
                            e.stopPropagation();
                            toggleChatInFolder(fld.id, payload);
                            renderPicker();
                        },
                    },
                    [
                        el('span', { className: 'gfix-fp-check', text: inFld ? '✓' : '' }),
                        el('span', { className: 'gfix-fld-dot', style: { backgroundColor: fld.color || FOLDER_COLORS[0] } }),
                        el('span', { className: 'gfix-fld-name', text: fld.name }),
                    ]
                );
            });
            const newBtn = el(
                'button',
                {
                    type: 'button',
                    className: 'gfix-fp-check-item',
                    onClick: (e) => {
                        e.stopPropagation();
                        openFolderEditorPop(anchorEl, null, (newFld) => {
                            addChatToFolder(newFld.id, payload);
                        });
                    },
                },
                [el('span', { className: 'gfix-fp-check', text: '+' }), el('span', { text: I18N.folderNewAndAdd })]
            );
            folderPopEl.replaceChildren(
                el('div', { className: 'gfix-fp-title' }, [
                    el('span', { text: I18N.folderAssignTitle }),
                    el('button', { type: 'button', className: 'gfix-sp-iconbtn', text: '×', onClick: closeFolderPop }),
                ]),
                ...items,
                el('div', { className: 'gfix-pop-sep' }),
                newBtn
            );
        };
        renderPicker();
        positionFolderPop(r);
        folderPopEl.classList.add('open');
    }
    function openFolderBackupPop(anchorEl) {
        if (!folderPopEl) return;
        const r = anchorEl.getBoundingClientRect();
        const exportJson = () => {
            const store = loadFolderStore();
            const blob = new Blob([JSON.stringify(store, null, 2)], { type: 'application/json;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = el('a', { href: url, download: `gemini_folders_${new Date().toISOString().slice(0, 10)}.json`, style: { display: 'none' } });
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 4000);
            closeFolderPop();
            showDoneToast(I18N.folderExportDone, true);
        };
        const importJson = () => {
            const inp = el('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
            inp.addEventListener('change', async () => {
                const file = inp.files && inp.files[0];
                inp.remove();
                if (!file) return;
                try {
                    const parsed = JSON.parse(await file.text());
                    if (!parsed || !Array.isArray(parsed.folders)) throw new Error('invalid');
                    const cleanFolders = parsed.folders
                        .filter((f) => f && typeof f.name === 'string' && f.name.trim())
                        .map((f, idx) => ({
                            id: String(f.id || `f_imp_${Date.now()}_${idx}`),
                            name: f.name.trim().slice(0, 48),
                            color: String(f.color || FOLDER_COLORS[idx % FOLDER_COLORS.length]),
                            collapsed: Boolean(f.collapsed),
                            chatIds: Array.isArray(f.chatIds) ? [...new Set(f.chatIds.map(String).filter(Boolean))] : [],
                        }));
                    const cur = loadFolderStore();
                    const mergedMeta = { ...cur.chatMeta, ...(parsed.chatMeta && typeof parsed.chatMeta === 'object' ? parsed.chatMeta : {}) };
                    saveFolderStore({
                        folders: cleanFolders,
                        chatMeta: mergedMeta,
                        hideFiledInAll: Boolean(parsed.hideFiledInAll),
                        sectionCollapsed: false,
                    });
                    closeFolderPop();
                    showDoneToast(I18N.folderImportDone(cleanFolders.length), true);
                } catch (_e) {
                    showDoneToast(I18N.folderImportErr, true);
                }
            });
            document.body.appendChild(inp);
            inp.click();
        };
        folderPopEl.replaceChildren(
            el('div', { className: 'gfix-fp-title' }, [
                el('span', { text: I18N.folderBackupTitle }),
                el('button', { type: 'button', className: 'gfix-sp-iconbtn', text: '×', onClick: closeFolderPop }),
            ]),
            el('button', { type: 'button', className: 'gfix-fp-check-item', onClick: exportJson }, [
                el('span', { className: 'gfix-fp-check', text: '↓' }),
                el('span', { text: I18N.folderExportBtn }),
            ]),
            el('button', { type: 'button', className: 'gfix-fp-check-item', onClick: importJson }, [
                el('span', { className: 'gfix-fp-check', text: '↑' }),
                el('span', { text: I18N.folderImportBtn }),
            ])
        );
        positionFolderPop(r);
        folderPopEl.classList.add('open');
    }
    function findSidebarAllSection(sideNav) {
        if (!sideNav) return null;
        const allBtn = sideNav.querySelector('button[aria-label*="全部"], button[aria-label*="All" i]');
        if (allBtn && !allBtn.closest('#gfix-folders-sec')) {
            const sec = allBtn.closest('section');
            if (sec) return sec;
        }
        const recentNav = sideNav.querySelector('nav[aria-label*="近期对话"], nav[aria-label*="Recent" i]');
        if (recentNav) {
            const sec = recentNav.closest('section');
            if (sec) return sec;
        }
        const firstConv = sideNav.querySelector('[data-test-id="conversation"]');
        return firstConv ? firstConv.closest('section') : null;
    }
    function applyNativeChatFolderFilter() {
        const sideNav = document.querySelector('[data-test-id="side-nav"]');
        if (!sideNav) return;
        const store = loadFolderStore();
        const filedSet = store.hideFiledInAll ? getAllFiledChatIds(store) : null;
        sideNav.querySelectorAll('[data-test-id="conversation"]').forEach((row) => {
            if (row.closest('#gfix-folders-sec')) return;
            const link = row.querySelector('a[href*="/app/"]');
            const chatId = link ? extractChatIdFromUrl(link.getAttribute('href') || '') : '';
            const shouldHide = Boolean(filedSet && chatId && filedSet.has(chatId));
            if (shouldHide) {
                if (row.getAttribute('data-gfix-filed-hidden') !== '1') row.setAttribute('data-gfix-filed-hidden', '1');
            } else if (row.hasAttribute('data-gfix-filed-hidden')) {
                row.removeAttribute('data-gfix-filed-hidden');
            }
        });
    }
    function renderSidebarFolders(force = false) {
        if (!foldersSecEl) return;
        if (folderPointerDown && !force) {
            pendingFoldersRender = true;
            return;
        }
        pendingFoldersRender = false;
        const store = loadFolderStore();
        const curChatId = extractChatIdFromUrl(location.pathname);
        const sig = JSON.stringify({
            zh: IS_ZH,
            cur: curChatId,
            h: store.hideFiledInAll,
            sc: store.sectionCollapsed,
            f: store.folders.map((x) => [x.id, x.name, x.color, x.collapsed, x.chatIds]),
            m: store.folders.flatMap((x) => (x.chatIds || []).map((id) => store.chatMeta[id]?.title || id)),
        });
        if (!force && sig === lastFoldersRenderSig) return;
        lastFoldersRenderSig = sig;
        const allCollapsed = store.folders.length > 0 && store.folders.every((f) => f.collapsed);
        const newBtn = el('button', {
            type: 'button',
            className: 'gfix-fs-btn',
            title: I18N.folderNewTitle,
            'aria-label': I18N.folderNewTitle,
            onClick: (e) => {
                e.stopPropagation();
                openFolderEditorPop(newBtn, null);
            },
        }, [ICONS.folderPlus()]);
        const foldAllBtn = el('button', {
            type: 'button',
            className: 'gfix-fs-btn',
            title: allCollapsed ? I18N.folderExpandAll : I18N.folderCollapseAll,
            'aria-label': allCollapsed ? I18N.folderExpandAll : I18N.folderCollapseAll,
            text: allCollapsed ? '▸' : '▾',
            onClick: (e) => {
                e.stopPropagation();
                const s = loadFolderStore();
                const next = !s.folders.every((f) => f.collapsed);
                s.folders.forEach((f) => { f.collapsed = next; });
                s.sectionCollapsed = false;
                saveFolderStore(s);
            },
        });
        const filterBtn = el('button', {
            type: 'button',
            className: `gfix-fs-btn${store.hideFiledInAll ? ' active' : ''}`,
            title: I18N.folderHideFiledTip,
            'aria-label': I18N.folderHideFiledTip,
            onClick: (e) => {
                e.stopPropagation();
                const s = loadFolderStore();
                s.hideFiledInAll = !s.hideFiledInAll;
                saveFolderStore(s);
                showDoneToast(s.hideFiledInAll ? I18N.folderHideFiledOn : I18N.folderHideFiledOff, true);
            },
        }, [ICONS.folderFilter()]);
        const backupBtn = el('button', {
            type: 'button',
            className: 'gfix-fs-btn',
            title: I18N.folderBackupTitle,
            'aria-label': I18N.folderBackupTitle,
            onClick: (e) => {
                e.stopPropagation();
                openFolderBackupPop(backupBtn);
            },
        }, [ICONS.downloadMd()]);
        const header = el('div', { className: 'gfix-fs-head' }, [
            el(
                'button',
                {
                    type: 'button',
                    className: 'gfix-fs-toggle',
                    onClick: (e) => {
                        e.stopPropagation();
                        const s = loadFolderStore();
                        s.sectionCollapsed = !s.sectionCollapsed;
                        saveFolderStore(s);
                    },
                },
                [
                    el('span', { className: `gfix-fs-chev${store.sectionCollapsed ? ' closed' : ''}`, text: '▾' }),
                    el('span', { text: I18N.foldersTitle }),
                ]
            ),
            el('div', { className: 'gfix-fs-actions' }, [newBtn, foldAllBtn, filterBtn, backupBtn]),
        ]);
        const children = [header];
        if (!store.sectionCollapsed) {
            if (store.folders.length === 0) {
                children.push(el('div', { className: 'gfix-fs-empty', text: I18N.folderEmptyHint }));
            } else {
                const listNodes = store.folders.map((fld) => {
                    const chatIds = Array.isArray(fld.chatIds) ? fld.chatIds : [];
                    const groupEl = el('div', { className: 'gfix-fld-group', dataset: { folderId: fld.id } });
                    const headEl = el(
                        'div',
                        {
                            className: 'gfix-fld-head',
                            draggable: 'true',
                            onClick: (e) => {
                                e.stopPropagation();
                                const s = loadFolderStore();
                                const t = s.folders.find((x) => x.id === fld.id);
                                if (t) {
                                    t.collapsed = !t.collapsed;
                                    saveFolderStore(s);
                                }
                            },
                        },
                        [
                            el('span', { className: `gfix-fs-chev${fld.collapsed ? ' closed' : ''}`, text: '▾' }),
                            el('span', { className: 'gfix-fld-dot', style: { backgroundColor: fld.color || FOLDER_COLORS[0] } }),
                            el('span', { className: 'gfix-fld-name', text: fld.name }),
                            el('span', { className: 'gfix-fld-cnt', text: String(chatIds.length) }),
                            el('div', { className: 'gfix-fld-acts' }, [
                                el('button', {
                                    type: 'button',
                                    className: 'gfix-fld-act',
                                    text: '+',
                                    title: I18N.folderAddCurrent,
                                    onClick: (e) => {
                                        e.stopPropagation();
                                        const cur = getActiveChatPayload();
                                        if (!cur) {
                                            showDoneToast(I18N.folderNoActiveChat, true);
                                            return;
                                        }
                                        addChatToFolder(fld.id, cur);
                                    },
                                }),
                                el('button', {
                                    type: 'button',
                                    className: 'gfix-fld-act',
                                    text: '✎',
                                    title: I18N.folderEditTitle,
                                    onClick: (e) => {
                                        e.stopPropagation();
                                        openFolderEditorPop(headEl, fld);
                                    },
                                }),
                                el('button', {
                                    type: 'button',
                                    className: 'gfix-fld-act danger',
                                    text: '×',
                                    title: I18N.folderDeleteBtn,
                                    onClick: (e) => {
                                        e.stopPropagation();
                                        if (!window.confirm(I18N.folderDeleteConfirm(fld.name))) return;
                                        const s = loadFolderStore();
                                        s.folders = s.folders.filter((x) => x.id !== fld.id);
                                        saveFolderStore(s);
                                    },
                                }),
                            ]),
                        ]
                    );
                    headEl.addEventListener('dragstart', (e) => {
                        draggedFolderId = fld.id;
                        draggedChatPayload = null;
                        try {
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', fld.id);
                        } catch (_e) {}
                    });
                    headEl.addEventListener('dragend', () => {
                        draggedFolderId = '';
                    });
                    groupEl.addEventListener('dragover', (e) => {
                        if (!draggedChatPayload && (!draggedFolderId || draggedFolderId === fld.id)) return;
                        e.preventDefault();
                        groupEl.classList.add('drag-over');
                    });
                    groupEl.addEventListener('dragleave', (e) => {
                        if (!groupEl.contains(e.relatedTarget)) groupEl.classList.remove('drag-over');
                    });
                    groupEl.addEventListener('drop', (e) => {
                        e.preventDefault();
                        groupEl.classList.remove('drag-over');
                        if (draggedChatPayload) {
                            const payload = draggedChatPayload;
                            draggedChatPayload = null;
                            addChatToFolder(fld.id, payload);
                            return;
                        }
                        if (draggedFolderId && draggedFolderId !== fld.id) {
                            const s = loadFolderStore();
                            const fromIdx = s.folders.findIndex((x) => x.id === draggedFolderId);
                            const toIdx = s.folders.findIndex((x) => x.id === fld.id);
                            draggedFolderId = '';
                            if (fromIdx >= 0 && toIdx >= 0) {
                                const [moved] = s.folders.splice(fromIdx, 1);
                                s.folders.splice(toIdx, 0, moved);
                                saveFolderStore(s);
                            }
                        }
                    });
                    groupEl.appendChild(headEl);
                    if (!fld.collapsed && chatIds.length > 0) {
                        const chatNodes = chatIds.map((cid) => {
                            const meta = store.chatMeta[cid] || { title: cid };
                            return el(
                                'div',
                                {
                                    className: `gfix-fld-chat${cid === curChatId ? ' active' : ''}`,
                                    title: meta.title || cid,
                                    onClick: (e) => {
                                        e.stopPropagation();
                                        navigateToFolderChat(cid);
                                    },
                                },
                                [
                                    el('span', { className: 'gfix-fld-chat-title', text: meta.title || cid }),
                                    el('button', {
                                        type: 'button',
                                        className: 'gfix-fld-chat-rm',
                                        text: '×',
                                        title: I18N.folderRemoveChat,
                                        onClick: (e) => {
                                            e.stopPropagation();
                                            removeChatFromFolder(fld.id, cid);
                                        },
                                    }),
                                ]
                            );
                        });
                        groupEl.appendChild(el('div', { className: 'gfix-fld-chats' }, chatNodes));
                    }
                    return groupEl;
                });
                children.push(el('div', { className: 'gfix-fs-list' }, listNodes));
            }
        }
        foldersSecEl.replaceChildren(...children);
    }
    function initSidebarFolders() {
        if (foldersInitialized) return;
        foldersInitialized = true;
        foldersSecEl = el('div', { id: 'gfix-folders-sec' });
        foldersSecEl.addEventListener('pointerdown', () => {
            folderPointerDown = true;
        }, true);
        const releaseFolderPointer = () => {
            if (!folderPointerDown) return;
            folderPointerDown = false;
            if (pendingFoldersRender) {
                pendingFoldersRender = false;
                setTimeout(() => renderSidebarFolders(false), 30);
            }
        };
        window.addEventListener('pointerup', releaseFolderPointer, true);
        window.addEventListener('pointercancel', releaseFolderPointer, true);
        folderPopEl = el('div', { id: 'gfix-folder-pop' });
        document.body.appendChild(folderPopEl);
        hoverFileBtnEl = el(
            'button',
            {
                id: 'gfix-chat-hover-file-btn',
                type: 'button',
                title: I18N.folderAssignTitle,
                'aria-label': I18N.folderAssignTitle,
                onMouseenter: () => {
                    if (hoverHideTimer) {
                        clearTimeout(hoverHideTimer);
                        hoverHideTimer = 0;
                    }
                },
                onMouseleave: () => {
                    hoverHideTimer = setTimeout(() => {
                        if (hoverFileBtnEl) hoverFileBtnEl.classList.remove('show');
                    }, 120);
                },
                onClick: (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    if (hoverChatPayload) openFolderPickerPop(hoverFileBtnEl, hoverChatPayload);
                },
            },
            [ICONS.folder()]
        );
        document.body.appendChild(hoverFileBtnEl);
        document.addEventListener('dragstart', (e) => {
            const target = e.target;
            if (!target || !target.closest) return;
            if (target.closest('#gfix-folders-sec')) return;
            if (!target.closest('[data-test-id="side-nav"]')) return;
            const payload = getNativeChatPayloadFromEl(target);
            if (!payload) return;
            draggedChatPayload = payload;
            draggedFolderId = '';
            try {
                e.dataTransfer.effectAllowed = 'copyMove';
                e.dataTransfer.setData('text/plain', payload.chatId);
            } catch (_e) {}
        }, true);
        document.addEventListener('dragend', () => {
            draggedChatPayload = null;
            draggedFolderId = '';
            document.querySelectorAll('.gfix-fld-group.drag-over').forEach((n) => n.classList.remove('drag-over'));
        }, true);
        document.addEventListener('mouseover', (e) => {
            const t = e.target;
            if (!t || !t.closest || !hoverFileBtnEl) return;
            if (t.closest('#gfix-chat-hover-file-btn')) return;
            const row = t.closest('[data-test-id="side-nav"] [data-test-id="conversation"]');
            if (!row || row.closest('#gfix-folders-sec')) {
                if (hoverFileBtnEl.classList.contains('show') && !hoverHideTimer) {
                    hoverHideTimer = setTimeout(() => {
                        hoverHideTimer = 0;
                        if (hoverFileBtnEl && !hoverFileBtnEl.matches(':hover')) hoverFileBtnEl.classList.remove('show');
                    }, 100);
                }
                return;
            }
            const sideNav = row.closest('[data-test-id="side-nav"]');
            if (!sideNav || sideNav.getAttribute('data-collapsed') === 'true' || sideNav.getBoundingClientRect().width < 140) {
                hoverFileBtnEl.classList.remove('show');
                return;
            }
            const payload = getNativeChatPayloadFromEl(row);
            if (!payload) return;
            if (hoverHideTimer) {
                clearTimeout(hoverHideTimer);
                hoverHideTimer = 0;
            }
            hoverChatPayload = payload;
            const rr = row.getBoundingClientRect();
            const filedSet = getAllFiledChatIds(loadFolderStore());
            hoverFileBtnEl.classList.toggle('filed', filedSet.has(payload.chatId));
            hoverFileBtnEl.setAttribute('title', I18N.folderAssignTitle);
            hoverFileBtnEl.style.left = `${Math.max(8, Math.round(rr.right - 56))}px`;
            hoverFileBtnEl.style.top = `${Math.round(rr.top + (rr.height - 24) / 2)}px`;
            hoverFileBtnEl.classList.add('show');
        }, true);
        document.addEventListener('click', (e) => {
            if (!folderPopEl || !folderPopEl.classList.contains('open')) return;
            if (folderPopEl.contains(e.target) || (hoverFileBtnEl && hoverFileBtnEl.contains(e.target))) return;
            if (e.target.closest && e.target.closest('.gfix-fs-btn, .gfix-fld-act')) return;
            closeFolderPop();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') closeFolderPop();
        });
        GM_addValueChangeListener(FOLDERS_KEY, (_name, _oldVal, _newVal, remote) => {
            if (remote === false) return;
            renderSidebarFolders(false);
            applyNativeChatFolderFilter();
        });
        GM_addValueChangeListener(SHOW_TOPRIGHT_KEY, () => {
            syncShowTopRightClass();
            if (typeof updateSettingsPopUI === 'function') updateSettingsPopUI();
            if (typeof syncTurnsAndDial === 'function') syncTurnsAndDial();
        });
    }
    function mountSidebarFolders() {
        initSidebarFolders();
        if (!foldersSecEl) return;
        const sideNav = document.querySelector('[data-test-id="side-nav"]');
        if (!sideNav) return;
        const sr = sideNav.getBoundingClientRect();
        const collapsed = sideNav.getAttribute('data-collapsed') === 'true' || sr.width < 140;
        if (collapsed) {
            foldersSecEl.style.display = 'none';
            if (hoverFileBtnEl) hoverFileBtnEl.classList.remove('show');
            return;
        }
        foldersSecEl.style.display = 'flex';
        const allSec = findSidebarAllSection(sideNav);
        if (allSec && allSec.parentElement && allSec.previousElementSibling !== foldersSecEl) {
            allSec.insertAdjacentElement('beforebegin', foldersSecEl);
        }
        syncChatMetaFromSidebar(sideNav);
        renderSidebarFolders(false);
        applyNativeChatFolderFilter();
    }
    // --- Usage Monitor (Direct GraphQL & Fallback) ---
    let usageBarEl = null;
    function mountSidebarBottomWidgets() {
        const sideNav = document.querySelector('[data-test-id="side-nav"]') || document.querySelector('bard-sidenav');
        if (!sideNav || !usageBarEl) return;
        const sRect = sideNav.getBoundingClientRect();
        if (sRect.width < 36) {
            usageBarEl.style.display = 'none';
            return;
        }
        usageBarEl.style.display = 'flex';
        const isCompact = sideNav.getAttribute('data-collapsed') === 'true' || sRect.width < 110;
        usageBarEl.classList.toggle('gfix-compact', isCompact);
        const anchorBtn =
              sideNav.querySelector('[data-test-id="settings-and-help-button"]') ||
              sideNav.querySelector('a[gem-open-account-menu]');
        if (!anchorBtn) return;
        let footerRow = anchorBtn;
        while (footerRow.parentElement && footerRow.parentElement !== sideNav) {
            const p = footerRow.parentElement;
            const ps = getComputedStyle(p);
            if (ps.display.includes('flex') && ps.flexDirection.startsWith('column')) {
                break;
            }
            footerRow = p;
        }
        if (!footerRow || !footerRow.parentElement) return;
        if (footerRow.nextElementSibling !== usageBarEl) {
            footerRow.insertAdjacentElement('afterend', usageBarEl);
        }
    }
    function formatResetFromIso(isoStr) {
        if (!isoStr) return '';
        const ms = Date.parse(String(isoStr));
        if (Number.isNaN(ms) || ms <= 0) return '';
        const d = new Date(ms);
        const now = new Date();
        const sameDay =
            d.getFullYear() === now.getFullYear() &&
            d.getMonth() === now.getMonth() &&
            d.getDate() === now.getDate();
        try {
            if (IS_ZH) {
                const timeStr = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
                if (sameDay) return `${I18N.resetPrefix}${timeStr}`;
                const dateStr = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' }).format(d);
                return `${I18N.resetPrefix}${dateStr} ${timeStr}`;
            }
            const timeStr = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
            if (sameDay) return `Resets at ${timeStr}`;
            const dateStr = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(d);
            return `Resets ${dateStr} at ${timeStr}`;
        } catch (_e) {
            return `${I18N.resetPrefix}${d.toLocaleString()}`;
        }
    }
    function parseGqlJsonChunks(rawText) {
        const cleaned = String(rawText || '').replace(/^\)\]\}'\s*/, '').trim();
        if (!cleaned) return [];
        try {
            const parsed = JSON.parse(cleaned);
            return Array.isArray(parsed) ? parsed : [parsed];
        } catch (_e) {}
        const chunks = [];
        for (const line of cleaned.split('\n')) {
            const t = line.trim();
            if (!t || (t[0] !== '{' && t[0] !== '[')) continue;
            try {
                const p = JSON.parse(t);
                if (Array.isArray(p)) chunks.push(...p);
                else chunks.push(p);
            } catch (_e2) {}
        }
        return chunks;
    }
    function findUsagePoolsInObject(node, depth = 0) {
        if (depth > 18 || node === null || node === undefined) return null;
        if (Array.isArray(node)) {
            for (const item of node) {
                const found = findUsagePoolsInObject(item, depth + 1);
                if (found) return found;
            }
            return null;
        }
        if (typeof node === 'object') {
            if (node.getUsageInfo && Array.isArray(node.getUsageInfo.pools)) {
                const valid = node.getUsageInfo.pools.filter(
                    (p) => p && typeof p === 'object' && (p.poolType === 'GXU_FIVE_HOURLY' || p.poolType === 'GXU_WEEKLY' || typeof p.percentageUsed === 'number')
                );
                if (valid.length > 0) return valid;
            }
            for (const [k, v] of Object.entries(node)) {
                if (/extra_usage/i.test(k)) continue;
                const found = findUsagePoolsInObject(v, depth + 1);
                if (found) return found;
            }
        }
        return null;
    }
    function poolsToUsageItems(pools) {
        if (!Array.isArray(pools) || pools.length === 0) return [];
        const rank = (t) => (t === 'GXU_FIVE_HOURLY' ? 0 : t === 'GXU_WEEKLY' ? 1 : 2);
        const stdPools = pools.filter((p) => p && typeof p === 'object' && (p.poolType === 'GXU_FIVE_HOURLY' || p.poolType === 'GXU_WEEKLY'));
        const basePools = stdPools.length > 0 ? stdPools : pools.filter((p) => p && typeof p === 'object' && typeof p.percentageUsed === 'number');
        const sorted = [...basePools].sort((a, b) => rank(a.poolType) - rank(b.poolType));
        const items = [];
        const seen = new Set();
        for (const p of sorted) {
            const pt = String(p.poolType || '');
            if (pt && seen.has(pt)) continue;
            if (pt) seen.add(pt);
            const rawPct = typeof p.percentageUsed === 'number' ? p.percentageUsed : parseFloat(p.percentageUsed);
            if (Number.isNaN(rawPct)) continue;
            const scaled = rawPct <= 1 ? rawPct * 100 : rawPct;
            const pct = Math.max(0, Math.min(100, Math.round(scaled * 10) / 10));
            const refreshIso = p.gxu?.windowRefreshesAt || p.windowRefreshesAt || p.resetsAt || '';
            const resetAtMs = refreshIso ? Date.parse(String(refreshIso)) : 0;
            const label =
                pt === 'GXU_FIVE_HOURLY'
                    ? I18N.currentUsage
                    : pt === 'GXU_WEEKLY'
                    ? I18N.weeklyLimit
                    : items.length === 0
                    ? I18N.currentUsage
                    : I18N.weeklyLimit;
            items.push({
                poolType: pt,
                label,
                percent: pct,
                isRemaining: false,
                valueText: `${Math.round(pct)}%`,
                resetText: formatResetFromIso(refreshIso),
                resetAtMs: Number.isNaN(resetAtMs) ? 0 : resetAtMs,
            });
        }
        return items;
    }
    async function fetchUsageByGraphQL(querySig) {
        if (!querySig) return { ok: false, items: [], status: 0 };
        try {
            const q = new URLSearchParams({
                query_signature: querySig,
                variables: JSON.stringify(USAGE_GQL_VARS),
            });
            const res = await fetch(`/_/BardChatUi/graphql/schemas/GEMINI_WEB_GRAPHQL/executeQuery?${q.toString()}`, {
                method: 'GET',
                credentials: 'include',
                headers: { accept: 'application/json' },
            });
            if (!res.ok) return { ok: false, items: [], status: res.status };
            const text = await res.text();
            const chunks = parseGqlJsonChunks(text);
            const pools = findUsagePoolsInObject(chunks);
            const items = poolsToUsageItems(pools);
            return { ok: items.length > 0, items, status: res.status };
        } catch (e) {
            log('fetchUsageByGraphQL failed:', e);
            return { ok: false, items: [], status: 0 };
        }
    }
    function extractBalancedJsonArray(str, openIdx) {
        if (openIdx < 0 || str[openIdx] !== '[') return '';
        let depth = 0;
        let inStr = false;
        let esc = false;
        const limit = Math.min(str.length, openIdx + 8000);
        for (let i = openIdx; i < limit; i++) {
            const ch = str[i];
            if (inStr) {
                if (esc) esc = false;
                else if (ch === '\\') esc = true;
                else if (ch === '"') inStr = false;
                continue;
            }
            if (ch === '"') inStr = true;
            else if (ch === '[') depth++;
            else if (ch === ']') {
                depth--;
                if (depth === 0) return str.slice(openIdx, i + 1);
            }
        }
        return '';
    }
    function parsePoolsFromUsageHtml(html) {
        const variants = [String(html || '')];
        variants.push(variants[0].replace(/\\"/g, '"').replace(/\\\//g, '/'));
        for (const text of variants) {
            const re = /"pools"\s*:\s*\[/g;
            let m;
            while ((m = re.exec(text))) {
                const arrStr = extractBalancedJsonArray(text, m.index + m[0].length - 1);
                if (!arrStr || !/GXU_FIVE_HOURLY|GXU_WEEKLY|percentageUsed/.test(arrStr)) continue;
                try {
                    const arr = JSON.parse(arrStr);
                    const items = poolsToUsageItems(arr);
                    if (items.length > 0) return items;
                } catch (_e) {}
            }
        }
        return [];
    }
    function extractCandidateGqlSigs(text) {
        const unesc = String(text || '').replace(/\\"/g, '"').replace(/\\\//g, '/');
        const sigs = [];
        const seen = new Set();
        const add = (s) => {
            if (!s || seen.has(s)) return;
            seen.add(s);
            sigs.push(s);
        };
        const nearRe = /(?:UsagePage|usageLimits|includeUsageLimits|sections:1)[^"'\n]{0,180}(2\/[A-Za-z0-9+/]{30,64}=)/gi;
        let m;
        while ((m = nearRe.exec(unesc))) add(m[1]);
        const anyRe = /"(2\/[A-Za-z0-9+/]{35,64}=)"/g;
        while ((m = anyRe.exec(unesc))) {
            add(m[1]);
            if (sigs.length >= 16) break;
        }
        return sigs;
    }
    async function autoHealGraphQLUsage() {
        try {
            const res = await fetch('/usage', { credentials: 'include' });
            if (!res.ok) return { ok: false, items: [], sig: '' };
            const html = await res.text();
            const ssrItems = parsePoolsFromUsageHtml(html);
            const sigCandidates = extractCandidateGqlSigs(html);
            const bundleMatches = html.match(/https:\/\/(?:gemini|www)\.gstatic\.com\/[^"'\s<>]*UsagePage[^"'\s<>]*\.js/gi) || [];
            for (const bundleUrl of [...new Set(bundleMatches)].slice(0, 3)) {
                try {
                    const bRes = await fetch(bundleUrl);
                    if (bRes.ok) {
                        const bTxt = await bRes.text();
                        for (const s of extractCandidateGqlSigs(bTxt)) {
                            if (!sigCandidates.includes(s)) sigCandidates.unshift(s);
                        }
                    }
                } catch (_e) {}
            }
            for (const sig of sigCandidates.slice(0, 10)) {
                const probe = await fetchUsageByGraphQL(sig);
                if (probe.ok && probe.items.length > 0) {
                    GM_setValue(GQL_SIG_KEY, sig);
                    return { ok: true, items: probe.items, sig };
                }
            }
            if (ssrItems.length > 0) {
                return { ok: true, items: ssrItems, sig: 'ssr-html' };
            }
        } catch (e) {
            log('autoHealGraphQLUsage failed:', e);
        }
        return { ok: false, items: [], sig: '' };
    }
    let isFetchingUsage = false;
    let activeBgTab = null;
    let activeBgTimer = 0;
    let resetRefreshTimer = 0;
    function scheduleResetAutoRefresh(snapshot) {
        if (resetRefreshTimer) {
            clearTimeout(resetRefreshTimer);
            resetRefreshTimer = 0;
        }
        const items = Array.isArray(snapshot?.items) ? snapshot.items : [];
        const now = Date.now();
        let nextMs = Infinity;
        for (const it of items) {
            if (typeof it.resetAtMs === 'number' && it.resetAtMs > now && it.resetAtMs < nextMs) {
                nextMs = it.resetAtMs;
            }
        }
        if (Number.isFinite(nextMs)) {
            const delay = nextMs - now + 5000;
            if (delay >= 5000 && delay <= 6 * 3600 * 1000) {
                resetRefreshTimer = setTimeout(() => {
                    resetRefreshTimer = 0;
                    if (document.visibilityState === 'visible') {
                        refreshUsage(false);
                    }
                }, delay);
            }
        }
    }
    function initUsageBar() {
        if (usageBarEl) return;
        usageBarEl = el('div', {
            id: 'gfix-usage-bar',
            onClick: (e) => {
                if (e.target.closest('a')) return;
                refreshUsage(true);
            },
        });
        const cached =
              GM_getValue(STORAGE_KEY, null) ||
              GM_getValue('gfix_usage_snapshot_v2', null) ||
              GM_getValue('gfix_usage_snapshot_v1', null);
        if (cached && Array.isArray(cached.items) && cached.items.length > 0) {
            renderUsageBar(cached, false);
            scheduleResetAutoRefresh(cached);
            const ageMin = (Date.now() - (cached.updatedAt || 0)) / 60000;
            if (ageMin >= CONFIG.CACHE_TTL_MIN) {
                refreshUsage(false);
            }
        } else {
            renderUsageBar(null, true);
            refreshUsage(false);
        }
        GM_addValueChangeListener(STORAGE_KEY, (_name, _oldVal, newVal) => {
            if (newVal && Array.isArray(newVal.items) && newVal.items.length > 0) {
                finishBgSync(newVal);
            }
        });
        const checkStaleAndRefresh = () => {
            if (document.visibilityState !== 'visible') return;
            const lockTs = GM_getValue(LOCK_KEY, 0);
            if (lockTs && Date.now() - lockTs > CONFIG.BG_SYNC_TIMEOUT_MS + 4000) {
                GM_setValue(LOCK_KEY, 0);
                isFetchingUsage = false;
            }
            const cur = GM_getValue(STORAGE_KEY, null);
            const ageMin = cur?.updatedAt ? (Date.now() - cur.updatedAt) / 60000 : Infinity;
            if (ageMin >= CONFIG.CACHE_TTL_MIN) {
                refreshUsage(false);
            }
        };
        document.addEventListener('visibilitychange', checkStaleAndRefresh);
        let lastAutoCollapseTs = 0;
        const syncSidebarByViewport = () => {
            const now = Date.now();
            if (now - lastAutoCollapseTs < 600) return;
            const sideNav = document.querySelector('[data-test-id="side-nav"]');
            if (!sideNav) return;
            const collapsed = sideNav.getAttribute('data-collapsed') === 'true';
            if (window.innerWidth < 760 && !collapsed) {
                const closeBtn = sideNav.querySelector('[data-test-id="side-nav-close-button"], button[aria-label*="Close sidebar" i], button[aria-label*="关闭边栏"]');
                if (closeBtn) {
                    lastAutoCollapseTs = now;
                    closeBtn.click();
                }
            }
        };
        window.addEventListener('resize', syncSidebarByViewport, { passive: true });
        setInterval(() => {
            if (document.visibilityState !== 'visible') return;
            const cur = GM_getValue(STORAGE_KEY, null);
            const ageMin = cur?.updatedAt ? (Date.now() - cur.updatedAt) / 60000 : Infinity;
            if (ageMin >= CONFIG.AUTO_REFRESH_MIN) {
                refreshUsage(false);
            }
        }, 30 * 1000);
    }
    function formatTimeHM(ts) {
        if (!ts) return '--:--';
        const d = new Date(ts);
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    function getBarColor(pct, isRemaining, valueText = '') {
        if (/100\s*%/.test(valueText || '') && !isRemaining) return '#f28b82';
        if (pct === null || pct === undefined || Number.isNaN(pct)) return '#8ab4f8';
        const remain = isRemaining ? pct : 100 - pct;
        if (remain <= 15) return '#f28b82';
        if (remain <= 40) return '#fdd663';
        return '#81c995';
    }
    function isDirectSnapshot(snapshot) {
        const src = String(snapshot?.source || '');
        return src.startsWith('gql') || src.startsWith('ssr');
    }
    function renderUsageBar(snapshot, loading, errorMsg = '') {
        if (!usageBarEl) return;
        const items = Array.isArray(snapshot?.items) ? snapshot.items.slice(0, 4) : [];
        const dotClass = loading ? 'gfix-u-dot loading' : errorMsg ? 'gfix-u-dot warn' : 'gfix-u-dot';
        const directOk = isDirectSnapshot(snapshot);
        const showFallbackHint = Boolean(snapshot && !directOk && !loading);
        const header = el('div', { className: 'gfix-u-header' }, [
            el('div', { className: 'gfix-u-title' }, [
                el('span', { className: dotClass }),
                el('span', { text: I18N.usageTitle }),
                snapshot
                    ? el('span', {
                          className: `gfix-u-mode ${directOk ? 'direct' : 'fallback'}`,
                          text: directOk ? I18N.modeDirect : I18N.modeBgTab,
                      })
                    : null,
            ]),
            el('div', { className: 'gfix-u-actions' }, [
                el('span', { text: loading ? I18N.refreshing : formatTimeHM(snapshot?.updatedAt) }),
                el('button', {
                    className: 'gfix-u-btn',
                    text: '↻',
                    type: 'button',
                    onClick: (e) => {
                        e.stopPropagation();
                        refreshUsage(true);
                    },
                }),
                el('a', {
                    className: 'gfix-u-btn',
                    text: '↗',
                    href: CONFIG.USAGE_URL,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    onClick: (e) => e.stopPropagation(),
                }),
            ]),
        ]);
        let body;
        if (items.length > 0) {
            body = el(
                'div',
                { className: 'gfix-u-list' },
                items.map((item) => {
                    const pct = typeof item.percent === 'number' ? Math.max(0, Math.min(100, item.percent)) : null;
                    const color = getBarColor(pct, item.isRemaining, item.valueText);
                    const labelText =
                        item.poolType === 'GXU_FIVE_HOURLY'
                            ? I18N.currentUsage
                            : item.poolType === 'GXU_WEEKLY'
                            ? I18N.weeklyLimit
                            : item.label;
                    const resetDisplay = item.resetAtMs ? formatResetFromIso(new Date(item.resetAtMs).toISOString()) : item.resetText;
                    return el('div', { className: 'gfix-u-item' }, [
                        el('div', { className: 'gfix-u-row' }, [
                            el('span', { className: 'gfix-u-label', text: labelText }),
                            el('span', {
                                className: 'gfix-u-val',
                                text: item.valueText || (pct !== null ? `${Math.round(pct)}%` : '--'),
                                style: { color },
                            }),
                        ]),
                        pct !== null
                        ? el('div', { className: 'gfix-u-track' }, [
                            el('div', {
                                className: 'gfix-u-fill',
                                style: { width: `${pct}%`, backgroundColor: color },
                            }),
                        ])
                        : null,
                        resetDisplay ? el('div', { className: 'gfix-u-reset', text: resetDisplay }) : null,
                    ]);
                })
            );
        } else {
            body = el('div', {
                className: 'gfix-u-empty',
                text: loading ? I18N.syncingBg : errorMsg || I18N.noQuotaYet,
            });
        }
        const guideEl = showFallbackHint
            ? el('div', {
                  className: 'gfix-u-guide',
                  text: I18N.guideNeedLearn,
                  onClick: (e) => {
                      e.stopPropagation();
                      refreshUsage(true, true);
                  },
              })
            : null;
        const shortTag = (item, idx) => {
            if (item.poolType === 'GXU_FIVE_HOURLY') return IS_ZH ? '日' : '5h';
            if (item.poolType === 'GXU_WEEKLY') return IS_ZH ? '周' : 'Wk';
            const lbl = String(item.label || '');
            if (/周|week/i.test(lbl)) return IS_ZH ? '周' : 'Wk';
            if (/当前|日|小时|hour|day|current/i.test(lbl)) return IS_ZH ? '日' : '5h';
            return idx === 0 ? (IS_ZH ? '日' : '5h') : idx === 1 ? (IS_ZH ? '周' : 'Wk') : `#${idx + 1}`;
        };
        const formatCompactReset = (item) => {
            if (item.resetAtMs) {
                const d = new Date(item.resetAtMs);
                const now = new Date();
                const sameDay =
                    d.getFullYear() === now.getFullYear() &&
                    d.getMonth() === now.getMonth() &&
                    d.getDate() === now.getDate();
                const hh = String(d.getHours()).padStart(2, '0');
                const mm = String(d.getMinutes()).padStart(2, '0');
                return sameDay ? `${hh}:${mm}` : `${d.getMonth() + 1}/${d.getDate()}\n${hh}:${mm}`;
            }
            const m = String(item.resetText || '').match(/\d{1,2}:\d{2}/);
            return m ? m[0] : '';
        };
        const miniHead = el('div', { className: 'gfix-um-head' }, [
            el('span', { className: dotClass }),
            el('span', { text: loading ? '...' : formatTimeHM(snapshot?.updatedAt) }),
            snapshot
                ? el('span', {
                      className: `gfix-um-mode ${directOk ? 'direct' : 'fallback'}`,
                      text: directOk ? I18N.modeDirect : I18N.modeBgTab,
                  })
                : null,
        ]);
        const miniNodes = [miniHead];
        if (items.length > 0) {
            items.forEach((item, idx) => {
                miniNodes.push(el('div', { className: 'gfix-um-sep' }));
                const pct = typeof item.percent === 'number' ? Math.max(0, Math.min(100, item.percent)) : null;
                const color = getBarColor(pct, item.isRemaining, item.valueText);
                const pctNumMatch = String(item.valueText || '').match(/(\d+(?:\.\d+)?)\s*%/);
                const shortVal = pct !== null ? `${Math.round(pct)}%` : pctNumMatch ? `${Math.round(parseFloat(pctNumMatch[1]))}%` : '--';
                const subReset = formatCompactReset(item);
                miniNodes.push(
                    el('div', { className: 'gfix-um-item' }, [
                        el('span', { className: 'gfix-um-tag', text: shortTag(item, idx) }),
                        el('span', { className: 'gfix-um-val', text: shortVal, style: { color } }),
                        pct !== null
                            ? el('div', { className: 'gfix-um-track' }, [
                                  el('div', { className: 'gfix-um-fill', style: { width: `${pct}%`, backgroundColor: color } }),
                              ])
                            : null,
                        subReset ? el('div', { className: 'gfix-um-sub', text: subReset }) : null,
                    ])
                );
            });
        } else {
            miniNodes.push(el('span', { className: 'gfix-um-val', text: loading ? '...' : '--' }));
        }
        const miniActions = el('div', { className: 'gfix-um-actions' }, [
            el('button', {
                className: 'gfix-um-btn',
                text: '↻',
                type: 'button',
                title: I18N.menuSyncNow,
                onClick: (e) => {
                    e.stopPropagation();
                    refreshUsage(true);
                },
            }),
            el('a', {
                className: 'gfix-um-btn',
                text: '↗',
                href: CONFIG.USAGE_URL,
                target: '_blank',
                rel: 'noopener noreferrer',
                title: I18N.usageTitle,
                onClick: (e) => e.stopPropagation(),
            }),
        ]);
        miniNodes.push(miniActions);
        usageBarEl.title = items.length > 0
            ? items.map((it) => {
                  const lbl = it.poolType === 'GXU_FIVE_HOURLY' ? I18N.currentUsage : it.poolType === 'GXU_WEEKLY' ? I18N.weeklyLimit : it.label;
                  const rt = it.resetAtMs ? formatResetFromIso(new Date(it.resetAtMs).toISOString()) : it.resetText;
                  return `${lbl}: ${it.valueText || (it.percent != null ? Math.round(it.percent) + '%' : '--')}${rt ? ' (' + rt + ')' : ''}`;
              }).join('\n')
            : I18N.usageTitle;
        const mini = el('div', { className: 'gfix-u-mini' }, miniNodes);
        usageBarEl.replaceChildren(...[header, body, guideEl, mini].filter(Boolean));
    }
    function closeActiveBgTab() {
        if (activeBgTimer) {
            clearTimeout(activeBgTimer);
            activeBgTimer = 0;
        }
        if (activeBgTab) {
            try {
                if (typeof activeBgTab.close === 'function') activeBgTab.close();
            } catch (_e) {}
            activeBgTab = null;
        }
    }
    function finishBgSync(snapshot) {
        isFetchingUsage = false;
        closeActiveBgTab();
        renderUsageBar(snapshot, false);
        scheduleResetAutoRefresh(snapshot);
    }
    function openUsageBgTabFallback(now, existing) {
        closeActiveBgTab();
        try {
            activeBgTab = GM_openInTab(`${CONFIG.USAGE_URL}#${BG_HASH_FLAG}&t=${now}`, {
                active: false,
                insert: false,
                setParent: true,
            });
        } catch (e) {
            log('GM_openInTab failed:', e);
            isFetchingUsage = false;
            GM_setValue(LOCK_KEY, 0);
            renderUsageBar(existing, false, I18N.clickOpenSync);
            return;
        }
        activeBgTimer = setTimeout(() => {
            closeActiveBgTab();
            isFetchingUsage = false;
            GM_setValue(LOCK_KEY, 0);
            const latest = GM_getValue(STORAGE_KEY, null);
            renderUsageBar(latest, false, latest?.items?.length ? '' : I18N.timeoutRetry);
        }, CONFIG.BG_SYNC_TIMEOUT_MS);
    }
    async function refreshUsage(manual = false, forceReprobe = false) {
        if (isFetchingUsage) return;
        const now = Date.now();
        const lockTs = GM_getValue(LOCK_KEY, 0);
        if (!manual && !forceReprobe && now - lockTs < 15000) return;
        isFetchingUsage = true;
        GM_setValue(LOCK_KEY, now);
        const existing = GM_getValue(STORAGE_KEY, null);
        renderUsageBar(existing, true);
        const savedSig = forceReprobe ? '' : String(GM_getValue(GQL_SIG_KEY, '') || '');
        const sigQueue = [];
        if (savedSig) sigQueue.push(savedSig);
        if (!sigQueue.includes(DEFAULT_GQL_SIG)) sigQueue.push(DEFAULT_GQL_SIG);
        for (const sig of sigQueue) {
            const direct = await fetchUsageByGraphQL(sig);
            if (direct.ok && direct.items.length > 0) {
                GM_setValue(GQL_SIG_KEY, sig);
                const snap = {
                    items: direct.items,
                    updatedAt: Date.now(),
                    source: 'gql-direct',
                };
                GM_setValue(STORAGE_KEY, snap);
                GM_setValue(LOCK_KEY, 0);
                finishBgSync(snap);
                return;
            }
        }
        const healed = await autoHealGraphQLUsage();
        if (healed.ok && healed.items.length > 0) {
            const snap = {
                items: healed.items,
                updatedAt: Date.now(),
                source: healed.sig === 'ssr-html' ? 'ssr-direct' : 'gql-healed',
            };
            GM_setValue(STORAGE_KEY, snap);
            GM_setValue(LOCK_KEY, 0);
            finishBgSync(snap);
            return;
        }
        openUsageBgTabFallback(now, existing);
    }
    function runUsageScraper(isBgSync) {
        let done = false;
        let mo = null;
        let timer = 0;
        const finishScrape = (items, source) => {
            if (done) return;
            done = true;
            if (mo) mo.disconnect();
            if (timer) clearInterval(timer);
            const payload = {
                items,
                updatedAt: Date.now(),
                source,
            };
            GM_setValue(STORAGE_KEY, payload);
            GM_setValue(LOCK_KEY, 0);
            if (isBgSync && !document.hasFocus()) {
                setTimeout(() => {
                    if (document.hasFocus()) return;
                    try {
                        window.close();
                    } catch (_e) {}
                }, 150);
            }
        };
        const tryScrape = () => {
            if (done || !document.body) return;
            const items = parseUsageFromDocument(document);
            if (items.length > 0) {
                finishScrape(items, isBgSync ? 'bg-tab' : 'manual-tab');
            }
        };
        const start = async () => {
            if (!document.body) {
                setTimeout(start, 80);
                return;
            }
            const direct = await fetchUsageByGraphQL(String(GM_getValue(GQL_SIG_KEY, '') || DEFAULT_GQL_SIG));
            if (direct.ok && direct.items.length > 0) {
                finishScrape(direct.items, 'gql-direct');
                return;
            }
            tryScrape();
            if (done) return;
            mo = new MutationObserver(tryScrape);
            mo.observe(document.body, { childList: true, subtree: true, characterData: true });
            let ticks = 0;
            timer = setInterval(() => {
                ticks++;
                tryScrape();
                if (done || ticks >= 25) {
                    clearInterval(timer);
                    if (mo) mo.disconnect();
                    if (isBgSync && !done && !document.hasFocus()) {
                        GM_setValue(LOCK_KEY, 0);
                        try {
                            window.close();
                        } catch (_e) {}
                    }
                }
            }, 500);
        };
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', start, { once: true });
        } else {
            start();
        }
    }
    function parseUsageFromDocument(doc) {
        const root = doc.querySelector('main') || doc.querySelector('bard-sidenav-content') || doc.body;
        if (!root) return [];
        const results = [];
        const seen = new Set();
        const pushItem = (item) => {
            if (!item || !item.label) return;
            const key = `${item.label}|${item.valueText}|${item.percent}`;
            if (seen.has(key)) return;
            seen.add(key);
            results.push(item);
        };
        const bars = Array.from(root.querySelectorAll('[role="progressbar"], mat-progress-bar, progress'));
        for (const bar of bars) {
            if (bar.closest('bard-sidenav, [data-test-id="side-nav"], nav')) continue;
            const pct = extractProgressBarPercent(bar);
            const card = findCardContainer(bar, root);
            if (!card) continue;
            const parsed = parseCardText(card, pct);
            if (parsed) pushItem(parsed);
        }
        if (results.length === 0) {
            const blocks = Array.from(
                root.querySelectorAll('section, article, mat-card, [class*="card"], [class*="usage"], [class*="quota"], div')
            );
            for (const block of blocks) {
                if (block.closest('bard-sidenav, [data-test-id="side-nav"], nav, script, style')) continue;
                const text = (block.innerText || block.textContent || '').trim();
                if (!text || text.length < 4 || text.length > 260) continue;
                if (block.querySelectorAll('div').length > 10) continue;
                if (/(\d+(?:\.\d+)?\s*%|\d+\s*\/\s*\d+|已用|已使用|剩余|限额|重置|Resets|used|remaining)/i.test(text)) {
                    const parsed = parseCardText(block, null);
                    if (parsed && (parsed.percent !== null || parsed.resetText)) {
                        pushItem(parsed);
                    }
                }
            }
        }
        return results;
    }
    function extractProgressBarPercent(bar) {
        const now = parseFloat(bar.getAttribute('aria-valuenow'));
        const max = parseFloat(bar.getAttribute('aria-valuemax')) || 100;
        if (!Number.isNaN(now) && max > 0) {
            return Math.round((now / max) * 1000) / 10;
        }
        if (bar.tagName === 'PROGRESS' && bar.max > 0) {
            return Math.round((bar.value / bar.max) * 1000) / 10;
        }
        const inner = bar.querySelector('.mdc-linear-progress__primary-bar, [style*="scaleX"], [style*="width"]');
        if (inner) {
            const styleAttr = inner.getAttribute('style') || '';
            const scaleMatch = styleAttr.match(/scaleX\(\s*([\d.]+)\s*\)/i);
            if (scaleMatch) return Math.round(parseFloat(scaleMatch[1]) * 1000) / 10;
            const widthMatch = styleAttr.match(/width\s*:\s*([\d.]+)%/i);
            if (widthMatch) return Math.round(parseFloat(widthMatch[1]) * 10) / 10;
        }
        return null;
    }
    function findCardContainer(bar, root) {
        let cur = bar.parentElement;
        let best = cur;
        for (let depth = 0; depth < 6 && cur && cur !== root && cur !== cur.ownerDocument.body; depth++) {
            const text = (cur.innerText || cur.textContent || '').trim();
            const barCount = cur.querySelectorAll('[role="progressbar"], mat-progress-bar, progress').length;
            if (barCount > 1) break;
            if (text.length >= 4 && text.length <= 300) {
                best = cur;
                if (/(%|\/|已用|已使用|剩余|重置|Resets)/i.test(text) && text.split(/\n+/).length >= 2) {
                    return cur;
                }
            }
            cur = cur.parentElement;
        }
        return best;
    }
    function parseCardText(card, barPct) {
        const raw = (card.innerText || card.textContent || '')
        .replace(/\r/g, '\n')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
        if (raw.length === 0) return null;
        const full = raw.join(' ');
        let percent = barPct;
        let valueText = '';
        let isRemaining = /剩余|可用|remaining|left/i.test(full) && !/已用|已使用|used/i.test(full);
        const pctMatch = full.match(/(已使用|已用|剩余|可用|used|remaining)?\s*(\d+(?:\.\d+)?)\s*%/i);
        if (pctMatch) {
            const num = parseFloat(pctMatch[2]);
            if (percent === null) percent = num;
            const prefix = pctMatch[1] ? pctMatch[1].trim() : '';
            if (/剩余|可用|remaining/i.test(prefix)) isRemaining = true;
            if (/已用|已使用|used/i.test(prefix)) isRemaining = false;
            valueText = prefix ? `${prefix} ${Math.round(num)}%` : `${Math.round(num)}%`;
        }
        const fracMatch = full.match(/(\d+)\s*\/\s*(\d+)/);
        if (fracMatch) {
            const a = parseInt(fracMatch[1], 10);
            const b = parseInt(fracMatch[2], 10);
            if (b > 0) {
                if (percent === null) percent = Math.round((a / b) * 1000) / 10;
                if (!valueText) valueText = `${a}/${b}`;
            }
        }
        const resetLine = raw.find((line) => /重置|恢复|刷新|reset|refresh|将于.*\d|后重置/i.test(line)) || '';
        const headingEl = card.querySelector('h1, h2, h3, h4, strong, [class*="title"], [class*="name"], [class*="label"]');
        let label = headingEl ? (headingEl.textContent || '').trim() : '';
        if (!label || label.length > 36) {
            label =
                raw.find(
                (line) =>
                line !== resetLine &&
                !/^(已使用|已用|剩余|可用)?\s*\d+(?:\.\d+)?\s*%$/.test(line) &&
                !/^\d+\s*\/\s*\d+$/.test(line) &&
                !/^(了解详情|升级|Learn more|Upgrade)$/i.test(line)
            ) || I18N.currentUsage;
        }
        if (percent === null && !valueText && !resetLine) return null;
        return {
            label,
            percent,
            isRemaining,
            valueText: valueText || (percent !== null ? `${Math.round(percent)}%` : ''),
            resetText: resetLine,
        };
    }
    // --- Userscript Menu Commands & Diagnostics ---
    let menuCommandsRegistered = false;
    function registerMenuCommands() {
        if (menuCommandsRegistered) return;
        menuCommandsRegistered = true;
        GM_registerMenuCommand(I18N.menuSyncNow, () => refreshUsage(true));
        GM_registerMenuCommand(I18N.menuRelearnRpc, () => refreshUsage(true, true));
        GM_registerMenuCommand(I18N.menuWideMode, () => openSettingsPop());
        GM_registerMenuCommand(I18N.menuExportMd, () => exportConversationToMarkdown());
        GM_registerMenuCommand(I18N.menuExportTxt, () => exportConversation('txt'));
        GM_registerMenuCommand(I18N.menuToggleDialSide, () => {
            const next = getDialSide() === 'right' ? 'left' : 'right';
            GM_setValue(DIAL_SIDE_KEY, next);
            syncTurnsAndDial();
            showDoneToast(next === 'right' ? I18N.dialMovedRight : I18N.dialMovedLeft, true);
        });
        GM_registerMenuCommand(I18N.menuToggleTopRight, () => {
            setShowTopRightEnabled(!isShowTopRightEnabled());
        });
        GM_registerMenuCommand(I18N.menuClearCache, () => {
            GM_setValue(STORAGE_KEY, null);
            GM_setValue(GQL_SIG_KEY, '');
            GM_setValue(LOCK_KEY, 0);
            renderUsageBar(null, false, I18N.clearedClickSync);
        });
        GM_registerMenuCommand(I18N.menuResetSidebar, () => {
            GM_setValue('gfix_sidenav_width_v1', 0);
            setCustomSidebarWidthCss(0);
            const sideNav = document.querySelector('[data-test-id="side-nav"]');
            const bardSide = document.querySelector('bard-sidenav');
            if (sideNav) {
                sideNav.style.removeProperty('--x-width');
                sideNav.style.removeProperty('width');
            }
            if (bardSide) bardSide.style.removeProperty('width');
            syncSidebarResizer();
            syncTurnsAndDial();
            syncFabToastPosition();
        });
    }
    async function debugDumpUsageDOM(doc) {
        const sig = String(GM_getValue(GQL_SIG_KEY, '') || DEFAULT_GQL_SIG);
        const direct = await fetchUsageByGraphQL(sig);
        const domParsed = parseUsageFromDocument(doc);
        const items = direct.ok ? direct.items : domParsed;
        const info = direct.ok ? `OK (sig=${sig.slice(0, 14)}...)` : `MISS (status=${direct.status})`;
        console.group(I18N.debugGroup);
        console.log('GraphQL direct:', direct);
        console.log('DOM parsed:', domParsed);
        console.groupEnd();
        alert(I18N.debugAlert(items.length, items.map((i) => `${i.label} ${i.valueText}`).join(' / '), info));
    }
    setInterval(() => {
        const secs = document.querySelectorAll('section[data-test-id="model-response"]');
        if (secs.length === 0) return;
        const lastIdx = secs.length - 1;
        secs.forEach((sec, i) => {
            const bar = sec.querySelector('[data-testid="chat-response-action-bar"]');
            if (i < lastIdx) {
                if (sec.style.getPropertyValue('margin-bottom') === '0px') {
                    sec.style.removeProperty('margin-bottom');
                }
                if (bar && bar.style.getPropertyValue('margin-bottom') === '0px') {
                    bar.style.removeProperty('margin-bottom');
                }
                return;
            }
            if (sec.style.getPropertyValue('margin-bottom') !== '0px') {
                sec.style.setProperty('margin-bottom', '0px', 'important');
            }
            if (bar) {
                if (bar.style.getPropertyValue('margin-bottom') !== '0px') {
                    bar.style.setProperty('margin-bottom', '0px', 'important');
                }
                if (bar.style.getPropertyValue('padding-bottom') !== '12px') {
                    bar.style.setProperty('padding-bottom', '12px', 'important');
                }
            }
        });
    }, 1200);
})();
