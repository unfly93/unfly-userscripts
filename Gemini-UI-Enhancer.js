// ==UserScript==
// @name         Gemini UI Enhancer: Turn Navigator, Usage Bar & Code Collapse
// @name:zh-CN   Gemini 界面优化：对话刻度尺、用量监控与代码折叠
// @namespace    https://greasyfork.org/users/100108
// @version      1.1.0
// @description  Streamlines the Gemini web UI with a resizable sidebar, left/right response-docked turn dial, zero-tab self-healing GraphQL usage monitor, compact percentage card, auto-collapsing long prompts & code blocks with floating collapse pill, response completion toast, and clutter removal.
// @description:zh-CN  优化 Gemini 网页界面：侧栏宽度调节与精简收纳、支持左右切换且居中自适应的对话刻度尺、零标签自愈 GraphQL 用量直连监控与简略百分比卡片、长问题与代码块折叠及悬浮快捷收起、回答完成提示及冗余元素清理。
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
// @license      MIT
// @homepage     https://github.com/unfly93/unfly-userscripts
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
    function detectIsZh() {
        const uiProbe =
            document.querySelector('[data-test-id="new-chat-button"]')?.textContent ||
            document.querySelector('[data-test-id="settings-and-help-button"]')?.textContent ||
            document.querySelector('[data-chat-composer-dock]')?.textContent ||
            '';
        if (/发起新对话|新对话|问问\s*Gemini|设置和帮助|当前用量|每周限额|用量限额/.test(uiProbe)) return true;
        if (/New chat|Ask Gemini|Settings & help|Usage limits|Current usage|Weekly limit/i.test(uiProbe)) return false;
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
                  toggleStudio: '开启/关闭 Studio 边栏',
                  openConvMenu: '打开对话操作菜单',
                  moreFeatures: '更多功能',
                  navLibrary: '库',
                  navScheduled: '已安排',
                  navStudents: '学生',
                  navNewNotebook: '新建笔记本',
                  navMoreOptions: '更多选项...',
                  prevTurn: '上一轮对话',
                  nextTurn: '下一轮对话',
                  toBottom: '滚到底部',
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
                  toggleStudio: 'Toggle Studio sidebar',
                  openConvMenu: 'Open conversation menu',
                  moreFeatures: 'More options',
                  navLibrary: 'Library',
                  navScheduled: 'Scheduled',
                  navStudents: 'Students',
                  navNewNotebook: 'New notebook',
                  navMoreOptions: 'More options...',
                  prevTurn: 'Previous turn',
                  nextTurn: 'Next turn',
                  toBottom: 'Scroll to bottom',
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
    const LOCK_KEY = 'gfix_bg_sync_lock_v3';
    const BG_HASH_FLAG = 'gfix_bg_sync=1';
    const IS_IFRAME = window.self !== window.top;
    const IS_USAGE_PAGE = /^\/(?:u\/\d+\/)?usage(?:\/|$)/.test(location.pathname);
    const IS_BG_SYNC_TAB = IS_USAGE_PAGE && location.hash.includes(BG_HASH_FLAG);
    const log = (...args) => {
        if (CONFIG.DEBUG) console.log('[GeminiFix]', ...args);
    };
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
    if (IS_USAGE_PAGE) {
        const startUsagePage = () => {
            refreshI18n();
            runUsageScraper(IS_BG_SYNC_TAB);
            if (!IS_BG_SYNC_TAB) {
                GM_registerMenuCommand(I18N.inspectUsageDom, () => debugDumpUsageDOM(document));
            }
        };
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', startUsagePage, { once: true });
        } else {
            startUsagePage();
        }
        return;
    }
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
    z-index: 9975;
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
    z-index: 9998;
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
    const CODE_MAX_LINES = 10;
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
            const max10H = Math.ceil(lh * CODE_MAX_LINES + padY);
            const measuredH = Math.max(target.scrollHeight, codeEl.scrollHeight);
            const displayLines = textLines > 1 ? textLines : Math.max(domLineEls, Math.round(Math.max(0, measuredH - padY) / Math.max(12, lh)));
            const exceeds = displayLines > CODE_MAX_LINES || measuredH > max10H + 14;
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
        const countPart = lines > CODE_MAX_LINES ? I18N.linesCount(lines) : I18N.moreCode;
        const nextText = collapsed ? I18N.expandAll(countPart) : I18N.collapseCode(CODE_MAX_LINES);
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
    let floatCollapseEl = null;
    let lastFloatSig = '';
    function initFloatingCollapsePill() {
        if (floatCollapseEl) return;
        floatCollapseEl = el('div', { id: 'gfix-float-collapse' });
        document.body.appendChild(floatCollapseEl);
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
                        btn.click();
                        setTimeout(() => {
                            (btn.isConnected ? btn : respSec).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                            requestAnimationFrame(updateFloatingCollapsePill);
                        }, 80);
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
    function updateFloatingCollapsePill() {
        if (!floatCollapseEl) return;
        if (!document.documentElement.classList.contains('gfix-in-chat')) {
            floatCollapseEl.classList.remove('show');
            lastFloatSig = '';
            return;
        }
        const dock = document.querySelector('[data-chat-composer-dock]');
        const dr = dock ? dock.getBoundingClientRect() : null;
        const viewTop = 16;
        const viewBottom = dr && dr.height > 0 && dr.top > 180 ? Math.round(dr.top - 12) : Math.round(window.innerHeight - 96);
        const isVisibleCandidate = (rect, visibleBtnRects, minH = 220, minVis = 140) => {
            if (!rect || rect.height < minH) return 0;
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
        document.querySelectorAll('[data-gfix-code-collapsed="0"]').forEach((target) => {
            const card = target.closest('[data-testid="code-block"], [data-test-id="code-block"], code-block') || target;
            const slot = mountCodeToggleBar(target);
            const bar = slot.bar;
            const btn = bar ? bar.querySelector('.gfix-code-toggle-btn') : null;
            const br = bar ? bar.getBoundingClientRect() : null;
            const r = card.getBoundingClientRect();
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
        document.querySelectorAll('[data-gfix-prompt-collapsed="0"]').forEach((content) => {
            const userSec = content.closest('section[data-test-id="user-query"], [data-test-id="user-query"]') || content;
            const bar = content.nextElementSibling && content.nextElementSibling.classList?.contains('gfix-prompt-bar') ? content.nextElementSibling : null;
            const btn = bar ? bar.querySelector('.gfix-code-toggle-btn') : null;
            const br = bar ? bar.getBoundingClientRect() : null;
            const r = userSec.getBoundingClientRect();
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
            const qr = userSec.getBoundingClientRect();
            const br = nativeBtn.getBoundingClientRect();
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
        let bestExec = null;
        findNativeCodeExecSections().forEach(({ respSec, btn, lastPanel, rect }) => {
            const topBr = btn.getBoundingClientRect();
            const botBar = lastPanel.nextElementSibling?.classList?.contains('gfix-code-exec-bar')
                ? lastPanel.nextElementSibling
                : lastPanel.querySelector('.gfix-code-exec-bar');
            const botBr = botBar ? botBar.getBoundingClientRect() : null;
            const visH = isVisibleCandidate(rect, [topBr, botBr], 200, 130);
            if (visH > 0 && (!bestExec || visH > bestExec.visH)) {
                bestExec = {
                    key: 'code-exec',
                    visH,
                    centerX: Math.round(rect.left + rect.width / 2),
                    label: I18N.hideCodeShort,
                    action: () => {
                        btn.click();
                        setTimeout(() => {
                            (btn.isConnected ? btn : respSec).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                            requestAnimationFrame(updateFloatingCollapsePill);
                        }, 80);
                    },
                };
            }
        });
        const items = [];
        if (bestInner) items.push(bestInner);
        if (bestExec) items.push(bestExec);
        if (items.length === 0) {
            floatCollapseEl.classList.remove('show');
            lastFloatSig = '';
            return;
        }
        const sig = items.map((it) => `${it.key}:${it.label}`).join('|');
        if (sig !== lastFloatSig) {
            lastFloatSig = sig;
            floatCollapseEl.replaceChildren(
                ...items.map((it) =>
                    el(
                        'button',
                        {
                            type: 'button',
                            className: it.key === 'code-exec' ? 'gfix-float-pill-btn gfix-pill-exec' : 'gfix-float-pill-btn',
                            dataset: { key: it.key },
                            onClick: (e) => {
                                e.stopPropagation();
                                it.action();
                            },
                        },
                        [it.key === 'code-exec' ? ICONS.chevronsUp() : ICONS.chevronUp(), el('span', { text: it.label })]
                    )
                )
            );
        } else {
            const btns = floatCollapseEl.querySelectorAll('.gfix-float-pill-btn');
            items.forEach((it, idx) => {
                if (btns[idx]) {
                    btns[idx].onclick = (e) => {
                        e.stopPropagation();
                        it.action();
                    };
                }
            });
        }
        const centerX = items[0].centerX;
        const safeLeft = Math.max(96, Math.min(window.innerWidth - 96, centerX));
        const toastShowing = Boolean(doneToastEl && doneToastEl.classList.contains('show'));
        const bottomPx = Math.max(76, Math.round(window.innerHeight - viewBottom + 8)) + (toastShowing ? 44 : 0);
        floatCollapseEl.style.left = `${safeLeft}px`;
        floatCollapseEl.style.bottom = `${bottomPx}px`;
        floatCollapseEl.classList.add('show');
    }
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
        const dock = document.querySelector('[data-chat-composer-dock]');
        const pill = document.querySelector('[data-gfix-composer-pill="1"]');
        const scroller = getScrollport();
        const dr = dock ? dock.getBoundingClientRect() : null;
        const pr = pill ? pill.getBoundingClientRect() : null;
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
        const topEdge =
            dr && dr.height > 0
                ? dr.top
                : pr && pr.height > 0
                ? pr.top
                : window.innerHeight - 98;
        const bottom = Math.max(72, Math.round(window.innerHeight - topEdge + 14));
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
    let lastGrowthTs = 0;
    let lastObservedSecEl = null;
    let lastObservedLen = 0;
    function getLastModelResponse() {
        const secs = document.querySelectorAll('section[data-test-id="model-response"]');
        return secs.length > 0 ? secs[secs.length - 1] : null;
    }
    function isGeminiGenerating() {
        const dock = document.querySelector('[data-chat-composer-dock]') || getChatArea();
        if (dock) {
            for (const btn of dock.querySelectorAll('button')) {
                if (btn.closest('article, [data-test-id="model-response"], [data-test-id="user-query"], [data-testid="code-block"], #gfix-dial-wrap, #gfix-input-actions')) continue;
                const r = btn.getBoundingClientRect();
                if (r.width === 0 || r.height === 0) continue;
                const aria = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').toLowerCase();
                const tid = (btn.getAttribute('data-testid') || btn.getAttribute('data-test-id') || '').toLowerCase();
                if (/停止|stop\s*(generating|response|streaming|reply)?|^stop$/i.test(aria) || /(?:^|[-_])stop(?:$|[-_])/.test(tid)) {
                    return true;
                }
            }
        }
        const lastSec = getLastModelResponse();
        if (lastSec && (lastSec.getAttribute('aria-busy') === 'true' || lastSec.querySelector('[aria-busy="true"]'))) {
            return true;
        }
        return false;
    }
    function checkResponseDoneState() {
        const curPath = location.pathname;
        const generating = isGeminiGenerating();
        const secs = document.querySelectorAll('section[data-test-id="model-response"]');
        const lastSec = secs.length > 0 ? secs[secs.length - 1] : null;
        const curLen = lastSec ? (lastSec.textContent || '').length : 0;
        const hasActionBar = Boolean(lastSec && lastSec.querySelector('[data-testid="chat-response-action-bar"]'));
        const recentSubmit = Date.now() - lastUserSubmitTs < 45000;
        if (curPath !== lastRoutePath) {
            lastRoutePath = curPath;
            lastObservedSecEl = lastSec;
            lastObservedLen = curLen;
            lastGrowthTs = 0;
            clearPersistentDoneToast(0);
            if (!generating && Date.now() - lastUserSubmitTs >= 15000) {
                wasGenerating = false;
                hideGeneratingToast();
                if (settleDoneTimer) {
                    clearTimeout(settleDoneTimer);
                    settleDoneTimer = 0;
                }
            }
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
            return;
        }
        const isUnfinishedStreaming = Boolean(
            lastSec &&
            !hasActionBar &&
            (recentSubmit || (wasGenerating && lastSec === lastObservedSecEl && curLen > lastObservedLen + 2))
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
        if (wasGenerating && !generating && Date.now() - lastGrowthTs > 3200) {
            wasGenerating = false;
            lastUserSubmitTs = 0;
            hideGeneratingToast();
            patchCodeBlocksCollapse();
        }
    }
    function initResponseDoneWatcher() {
        if (respWatcherStarted) return;
        respWatcherStarted = true;
        document.addEventListener(
            'keydown',
            (e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
                const t = e.target;
                if (t && t.closest && t.closest('[data-chat-composer-dock], rich-textarea, [contenteditable="true"], textarea')) {
                    lastUserSubmitTs = Date.now();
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
                if (btn.closest('[data-chat-composer-dock]') && (/发送|send|提交|submit/i.test(aria) || /send/i.test(tid))) {
                    lastUserSubmitTs = Date.now();
                } else if (btn.closest('[data-testid="chat-response-action-bar"]') && /重新生成|重做|再试|regenerate|retry|redo/i.test(aria)) {
                    lastUserSubmitTs = Date.now();
                }
            },
            true
        );
        setInterval(checkResponseDoneState, 350);
    }
GM_addStyle(`
html.gfix-in-chat div[data-chat-composer-dock] {
    padding-bottom: 16px !important;
}
`);
    GM_addStyle(`
        #gfix-dial-wrap {
            position: fixed !important;
            top: 50vh !important;
            transform: translateY(-50%) !important;
            align-items: center !important;
            max-height: calc(100vh - 28px) !important;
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
    `);
function boot() {
        if (!document.body) {
            setTimeout(boot, 100);
            return;
        }
        refreshI18n();
        initSidebarEnhancer();
        initSidebarResizer();
        initTurnNavigator();
        initFloatingCollapsePill();
        initUsageBar();
        initObserverLoop();
        initResponseDoneWatcher();
        registerMenuCommands();
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }
    let uiRaf = 0;
    function scheduleUI() {
        if (uiRaf) return;
        uiRaf = requestAnimationFrame(() => {
            uiRaf = 0;
            runAllUIPatches();
        });
    }
    function initObserverLoop() {
        window.addEventListener('resize', scheduleUI, { passive: true });
        document.addEventListener('scroll', onAnyScroll, { passive: true, capture: true });
        const mo = new MutationObserver(scheduleUI);
        mo.observe(document.body, { childList: true, subtree: true });
        scheduleUI();
        setTimeout(scheduleUI, 500);
        setTimeout(scheduleUI, 1500);
        setTimeout(scheduleUI, 2500);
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
        if (refreshI18n()) {
            const cachedSnap = GM_getValue(STORAGE_KEY, null);
            if (usageBarEl) renderUsageBar(cachedSnap, isFetchingUsage);
        }
        syncChatModeState();
        const dark = isDarkMode();
        if (usageBarEl) usageBarEl.classList.toggle('gfix-light', !dark);
        patchSidebarHeaderActions();
        patchSidebarCleanAndMore();
        hideNativeScrollDownAndDisclaimer();
        mountSidebarBottomWidgets();
        syncTurnsAndDial();
        patchCodeBlocksCollapse();
        patchLongUserPrompts();
        patchCodeExecCollapseBars();
        if (doneToastEl && doneToastEl.classList.contains('show')) positionDoneToast();
        updateFloatingCollapsePill();
        checkPersistentDoneAtBottom();
        const sideNavRestore = document.querySelector('[data-test-id="side-nav"]');
        if (sideNavRestore && sideNavRestore.getAttribute('data-collapsed') === 'true') {
            const savedW = Number(GM_getValue('gfix_sidenav_width_v1', 0));
            if (savedW >= 200 && savedW <= 480) {
                const expandBtn = document.querySelector('button[aria-label*="打开边栏"], button[aria-label*="Expand" i]');
                if (expandBtn && !sideNavRestore.dataset.gfixAutoExpanded) {
                    sideNavRestore.dataset.gfixAutoExpanded = '1';
                    expandBtn.click();
                }
            }
        }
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
    let resizerEl = null;
    let isResizingSidebar = false;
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
            const bardSide = document.querySelector('bard-sidenav');
            if (!sideNav) return;
            const w = Math.max(200, Math.min(480, Math.round(e.clientX)));
            if (sideNav.getAttribute('data-collapsed') === 'true') {
                const expandBtn = document.querySelector('button[aria-label*="打开边栏"], button[aria-label*="Expand" i]');
                if (expandBtn) expandBtn.click();
            }
            sideNav.style.setProperty('--x-width', `${w}px`);
            sideNav.style.width = `${w}px`;
            if (bardSide) bardSide.style.width = `${w}px`;
            syncSidebarResizer();
            syncTurnsAndDial();
            updateFloatingCollapsePill();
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
                }
            }
        });
    }
    function applySavedSidebarWidth(sideNav) {
        if (!sideNav || isResizingSidebar) return;
        if (sideNav.getAttribute('data-collapsed') === 'true') return;
        const saved = Number(GM_getValue('gfix_sidenav_width_v1', 0));
        if (!saved || saved < 200 || saved > 480) return;
        const bardSide = document.querySelector('bard-sidenav');
        if (sideNav.style.width !== `${saved}px`) {
            sideNav.style.setProperty('--x-width', `${saved}px`);
            sideNav.style.width = `${saved}px`;
        }
        if (bardSide && bardSide.style.width !== `${saved}px`) {
            bardSide.style.width = `${saved}px`;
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
        const r = sideNav.getBoundingClientRect();
        if (r.width < 36) {
            resizerEl.style.display = 'none';
            return;
        }
        resizerEl.style.display = 'block';
        resizerEl.style.left = `${Math.round(r.right - 2)}px`;
    }
    let topActionsEl = null;
    let studioProxyBtn = null;
    let convMenuProxyBtn = null;
    let moreBtnEl = null;
    let morePopoverEl = null;
    function initSidebarEnhancer() {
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
    function patchSidebarCleanAndMore() {
        const sideNav = document.querySelector('[data-test-id="side-nav"]');
        if (!sideNav) return;
        const sRect = sideNav.getBoundingClientRect();
        const collapsed = sideNav.getAttribute('data-collapsed') === 'true' || sRect.width < 160;
        const newChatLink = sideNav.querySelector('[data-test-id="new-chat-button"]');
        if (newChatLink && newChatLink.parentElement) {
            const row = newChatLink.parentElement;
            row.setAttribute('data-gfix-newchat-row', '1');
            if (!row.contains(moreBtnEl)) {
                row.appendChild(moreBtnEl);
            }
            moreBtnEl.style.display = collapsed ? 'none' : 'inline-flex';
            for (const node of row.querySelectorAll('span, div, kbd')) {
                if (node === moreBtnEl || moreBtnEl.contains(node)) continue;
                if (node.children.length > 0) continue;
                const t = (node.textContent || '').trim();
                if (/^(?:Ctrl|Cmd|Alt|Shift|⌘|⇧|⌥|⌃)[\s+\-A-Za-z0-9⌘⇧⌥⌃]*$/i.test(t) && t.length <= 24) {
                    node.setAttribute('data-gfix-hide-shortcut', '1');
                }
            }
        }
        const otherMenu = sideNav.querySelector('nav[aria-label="其他操作菜单"], nav[aria-label*="Other" i]');
        if (otherMenu) {
            const nativeMoreBtn = otherMenu.querySelector('button[aria-label*="更多"], button[aria-label*="More" i]');
            Array.from(otherMenu.children).forEach((child) => {
                if (nativeMoreBtn && child.contains(nativeMoreBtn)) {
                    child.setAttribute('data-gfix-native-more-wrap', '1');
                } else {
                    child.setAttribute('data-gfix-archived-nav', '1');
                }
            });
            otherMenu.style.margin = '0';
            otherMenu.style.padding = '0';
            otherMenu.style.minHeight = '0';
        } else {
            const selectors = ['a[href*="/library"]', 'a[href*="/scheduled"]', 'a[href*="/students"]'];
            for (const sel of selectors) {
                const a = sideNav.querySelector(sel);
                if (a && a.parentElement) {
                    a.parentElement.setAttribute('data-gfix-archived-nav', '1');
                }
            }
        }
        const nbBtn = sideNav.querySelector('button[aria-label*="Notebooks" i]');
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
            if (wrap) wrap.setAttribute('data-gfix-archived-nav', '1');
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
    function buildMorePopoverItems() {
        const sideNav = document.querySelector('[data-test-id="side-nav"]') || document;
        const entries = [
            { label: I18N.navLibrary, icon: ICONS.library, sel: 'a[href*="/library"]' },
            { label: I18N.navScheduled, icon: ICONS.scheduled, sel: 'a[href*="/scheduled"]' },
            { label: I18N.navStudents, icon: ICONS.students, sel: 'a[href*="/students"]' },
            { label: I18N.navNewNotebook, icon: ICONS.notebook, sel: 'a[href*="/notebooks/create"]' },
        ];
        const nodes = [];
        for (const item of entries) {
            const target = sideNav.querySelector(item.sel);
            if (!target) continue;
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
                    [item.icon(), el('span', { text: item.label })]
                )
            );
        }
        const nativeMore = sideNav.querySelector('button[aria-label*="更多导航"], button[aria-label*="More" i]');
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
            if (anc !== pill) {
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
              'bard-sidenav, [data-test-id="side-nav"], article, [data-test-id="model-response"], [data-test-id="user-query"], [data-testid="code-block"], .cdk-overlay-container, #gfix-dial-wrap, #gfix-input-actions';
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
    let dialWrapEl = null;
    let dialEl = null;
    let previewEl = null;
    let prevTurnBtn = null;
    let nextTurnBtn = null;
    let toBottomBtn = null;
    let cachedTurns = [];
    let lastTurnSig = '';
    let activeTurnIdx = 0;
    let wheelThrottleTs = 0;
    let scrollRaf = 0;
    function initTurnNavigator() {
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
        dialWrapEl = el('div', { id: 'gfix-dial-wrap' }, [dialEl, controls]);
        document.body.appendChild(dialWrapEl);
        previewEl = el('div', { id: 'gfix-dial-preview' });
        document.body.appendChild(previewEl);
        GM_addValueChangeListener(DIAL_SIDE_KEY, () => syncTurnsAndDial());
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
            if (n.closest('[data-hide-from-message-actions], [data-testid="chat-response-action-bar"], button')) continue;
            const t = (n.textContent || '').replace(/\s+/g, ' ').trim();
            if (!t) continue;
            parts.push(t);
            if (parts.join(' ').length >= 130) break;
        }
        const joined = parts.join(' ') || (modelEl.textContent || '');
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
    function getResponseColumnBounds(chatArea, chatRect, sideRight) {
        const lefts = [];
        const rights = [];
        const maxColW = chatRect.width > 980 ? Math.min(980, chatRect.width - 64) : Math.max(300, chatRect.width - 24);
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
        if (left !== null && (right === null || (chatRect.width > 980 && right - left > 1020))) {
            const mirroredRight = Math.round(chatRect.left + chatRect.right - left);
            if (mirroredRight > left + 260 && mirroredRight < maxValidRight) {
                right = mirroredRight;
            }
        }
        return { left, right };
    }
    let lastDialScrollIdx = -1;
    function syncTurnsAndDial() {
        if (!dialWrapEl || !dialEl) return;
        const turns = collectTurns();
        cachedTurns = turns;
        const chatArea = getChatArea();
        const chatRect = chatArea ? chatArea.getBoundingClientRect() : null;
        if (!chatRect || turns.length === 0 || chatRect.width < 320) {
            dialWrapEl.classList.remove('visible');
            if (previewEl) previewEl.classList.remove('show');
            setDialGutterMode('');
        } else {
            dialWrapEl.classList.add('visible');
            const side = getDialSide();
            const needGutter = side === 'right' ? chatRect.width < 860 : chatRect.width < 840;
            setDialGutterMode(needGutter ? side : '');
            const sideNavForDial = document.querySelector('[data-test-id="side-nav"]') || document.querySelector('bard-sidenav');
            const sideRight = sideNavForDial ? sideNavForDial.getBoundingClientRect().right : 0;
            const bounds = getResponseColumnBounds(chatArea, chatRect, sideRight);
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
            const leftStr = `${Math.max(4, dialLeft)}px`;
            if (dialWrapEl.style.left !== leftStr) {
                dialWrapEl.style.left = leftStr;
            }
            const controlsEl = document.getElementById('gfix-dial-controls');
            const controlsH = controlsEl ? Math.ceil(controlsEl.getBoundingClientRect().height) : 84;
            const availDialH = Math.max(64, Math.round(window.innerHeight - 28 - controlsH - 8));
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
            const ur = cachedTurns[i].userEl.getBoundingClientRect();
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
        const len = cachedTurns.length;
        if (len === 0) return;
        const targetIdx = Math.max(0, Math.min(len - 1, idx));
        activeTurnIdx = targetIdx;
        refreshTurnNavVisuals();
        const turn = cachedTurns[targetIdx];
        if (turn && turn.userEl) {
            turn.userEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
            const hit = dialEl?.querySelector(`.gfix-tick-hit[data-idx="${targetIdx}"]`);
            if (hit && dialEl.matches(':hover')) {
                showDialPreview(targetIdx, hit);
            }
        }
    }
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
                const closeBtn = sideNav.querySelector('[data-test-id="side-nav-close-button"]');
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
        const miniHead = el('div', { className: 'gfix-um-head' }, [
            el('span', { className: dotClass }),
            el('span', { text: loading ? '...' : formatTimeHM(snapshot?.updatedAt) }),
        ]);
        const miniItems = items.length > 0
            ? items.map((item, idx) => {
                  const pct = typeof item.percent === 'number' ? Math.max(0, Math.min(100, item.percent)) : null;
                  const color = getBarColor(pct, item.isRemaining, item.valueText);
                  const pctNumMatch = String(item.valueText || '').match(/(\d+(?:\.\d+)?)\s*%/);
                  const shortVal = pct !== null ? `${Math.round(pct)}%` : pctNumMatch ? `${Math.round(parseFloat(pctNumMatch[1]))}%` : '--';
                  return el('div', { className: 'gfix-um-item' }, [
                      el('div', { className: 'gfix-um-row' }, [
                          el('span', { className: 'gfix-um-tag', text: shortTag(item, idx) }),
                          el('span', { className: 'gfix-um-val', text: shortVal, style: { color } }),
                      ]),
                      pct !== null
                          ? el('div', { className: 'gfix-um-track' }, [
                                el('div', { className: 'gfix-um-fill', style: { width: `${pct}%`, backgroundColor: color } }),
                            ])
                          : null,
                  ]);
              })
            : [el('span', { className: 'gfix-um-val', text: loading ? '...' : '--' })];
        usageBarEl.title = items.length > 0
            ? items.map((it) => {
                  const lbl = it.poolType === 'GXU_FIVE_HOURLY' ? I18N.currentUsage : it.poolType === 'GXU_WEEKLY' ? I18N.weeklyLimit : it.label;
                  const rt = it.resetAtMs ? formatResetFromIso(new Date(it.resetAtMs).toISOString()) : it.resetText;
                  return `${lbl}: ${it.valueText || (it.percent != null ? Math.round(it.percent) + '%' : '--')}${rt ? ' (' + rt + ')' : ''}`;
              }).join('\n')
            : I18N.usageTitle;
        const mini = el('div', { className: 'gfix-u-mini' }, [miniHead, ...miniItems]);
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
            if (isBgSync) {
                setTimeout(() => {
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
                    if (isBgSync && !done) {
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
    function registerMenuCommands() {
        GM_registerMenuCommand(I18N.menuSyncNow, () => refreshUsage(true));
        GM_registerMenuCommand(I18N.menuRelearnRpc, () => refreshUsage(true, true));
        GM_registerMenuCommand(I18N.menuToggleDialSide, () => {
            const next = getDialSide() === 'right' ? 'left' : 'right';
            GM_setValue(DIAL_SIDE_KEY, next);
            syncTurnsAndDial();
            showDoneToast(next === 'right' ? I18N.dialMovedRight : I18N.dialMovedLeft, true);
        });
        GM_registerMenuCommand(I18N.menuToggleTopRight, () => {
            document.documentElement.classList.toggle('gfix-show-topright');
        });
        GM_registerMenuCommand(I18N.menuClearCache, () => {
            GM_setValue(STORAGE_KEY, null);
            GM_setValue(GQL_SIG_KEY, '');
            GM_setValue(LOCK_KEY, 0);
            renderUsageBar(null, false, I18N.clearedClickSync);
        });
        GM_registerMenuCommand(I18N.menuResetSidebar, () => {
            GM_setValue('gfix_sidenav_width_v1', 0);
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
