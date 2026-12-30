// ==UserScript==
// @name         Reddit Auto Expand All
// @name:zh-CN   Reddit 帖子与评论自动全部展开
// @namespace    https://greasyfork.org/users/100108
// @version      6.4
// @description  Automatically expands collapsed comments, "Read more" sections, and Shadow DOM "View more" buttons on Reddit post pages (desktop & mobile). Fork of Mei In's script (GF #571030).
// @description:zh-CN  自动展开 Reddit 帖子页内的折叠评论、「阅读更多」长文以及 Shadow DOM 中的「查看更多」按钮（兼容桌面与移动版）。基于 Mei In 原作 (GF #571030) 修改。
// @author       unfly
// @match        https://www.reddit.com/*
// @match        https://new.reddit.com/*
// @match        https://sh.reddit.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=reddit.com
// @homepageURL  https://github.com/unfly93/unfly-userscripts
// @supportURL   https://github.com/unfly93/unfly-userscripts/issues
// @run-at       document-start
// @grant        GM_addStyle
// @license      MIT
// ==/UserScript==
//
// Copyright (c) Mei In (original script: https://greasyfork.org/scripts/571030)
// Modified by unfly (https://github.com/unfly93/unfly-userscripts)
// Licensed under the MIT License (see LICENSES/MIT.txt).

(function () {
    'use strict';

    // ═══════════════ CSS 注入（全站生效，负责基础长文展开） ═══════════════
    const CSS = `
        faceplate-read-more-v2, faceplate-read-more {
            max-height: none !important;
            overflow: visible !important;
            mask-image: none !important;
            -webkit-mask-image: none !important;
        }
        faceplate-read-more-v2::after, faceplate-read-more::after { display: none !important; }
        faceplate-read-more-v2 > button[name="read-more"],
        button[aria-label="Read more"] { display: none !important; }
        shreddit-comment .md, shreddit-comment [slot="comment"],
        div[data-click-id="text"] {
            max-height: none !important;
            overflow: visible !important;
            -webkit-line-clamp: unset !important;
        }
        div[data-click-id="text"]::after { display: none !important; }
    `;

    if (typeof GM_addStyle === 'function') GM_addStyle(CSS);
    else {
        const s = document.createElement('style');
        s.textContent = CSS;
        (document.head || document.documentElement).appendChild(s);
    }

    // ═══════════════ 状态与工具 ═══════════════
    const seen = new WeakSet();
    const EXPAND_BTN_RE = /view more|more comment|load more|show more|检视更多|查看更多|载入更多|加载更多|展开|显示更多|もっと见る/i;
    const MAX_SCAN = 5 * 60 * 1000;

    let scanTimer = null;
    let scanStart = 0;
    let idleRounds = 0;

    const isPostPage = () => /^\/r\/[^/]+\/comments\//.test(location.pathname);

    // ═══════════════ 核心展开逻辑 ═══════════════

    function expandAll() {
        if (!isPostPage()) return 0;
        let count = 0;

        // ── 1. 合并：Shadow DOM 内的展开按钮（含移动版橘色 button-brand）──
        document.querySelectorAll('shreddit-comment, shreddit-comment-tree').forEach(host => {
            if (!host.shadowRoot) return;
            const isTree = host.tagName === 'SHREDDIT-COMMENT-TREE';
            host.shadowRoot.querySelectorAll('button').forEach(btn => {
                if (seen.has(btn)) return;
                const text = (btn.textContent || '').trim().toLowerCase();
                const isBrand = isTree && (btn.classList.contains('button-brand') || btn.className.includes('button-brand'));
                if (isBrand || EXPAND_BTN_RE.test(text)) {
                    seen.add(btn);
                    btn.click();
                    count++;
                }
            });
        });

        // ── 2. 合并：faceplate-partial[loading="action" | "lazy"] → 改成 eager ──
        document.querySelectorAll('faceplate-partial[loading="action"], faceplate-partial[loading="lazy"]').forEach(el => {
            if (seen.has(el)) return;
            const src = el.getAttribute('src') || '';
            if (src.includes('more-comments') || src.includes('comments/')) {
                seen.add(el);
                el.setAttribute('loading', 'eager');
                count++;
            }
        });

        // ── 3. faceplate-partial 内部的按钮（后备点击）──
        document.querySelectorAll('faceplate-partial[loading="eager"]').forEach(el => {
            const btn = el.querySelector('button');
            if (btn && !seen.has(btn)) {
                const text = (btn.textContent || '').trim();
                if (text && !/^(collapse|hide|收起|隐藏)$/i.test(text)) {
                    seen.add(btn);
                    btn.click();
                    count++;
                }
            }
        });

        // ── 4. shreddit-comment[collapsed] → 移除折叠 ──
        document.querySelectorAll('shreddit-comment[collapsed]').forEach(el => {
            el.removeAttribute('collapsed');
            count++;
        });

        // ── 5. Read More - Shadow DOM 穿透（增加 seen 去重）──
        document.querySelectorAll('faceplate-read-more-v2, faceplate-read-more').forEach(el => {
            if (seen.has(el)) return;
            seen.add(el);
            el.style.maxHeight = 'none';
            el.style.overflow = 'visible';
            el.style.maskImage = 'none';
            el.style.webkitMaskImage = 'none';
            if (el.shadowRoot) {
                const c = el.shadowRoot.firstElementChild;
                if (c) {
                    c.style.maxHeight = 'none';
                    c.style.overflow = 'visible';
                    c.style.maskImage = 'none';
                }
                el.shadowRoot.querySelectorAll('button').forEach(b => { b.style.display = 'none'; });
            }
            count++;
        });

        return count;
    }

    // ═══════════════ 扫描循环 ═══════════════

    function stopScan() {
        if (scanTimer) { clearTimeout(scanTimer); scanTimer = null; }
    }

    function scanLoop() {
        if (!isPostPage()) { stopScan(); return; }
        const found = expandAll();
        found > 0 ? (idleRounds = 0) : idleRounds++;

        if (Date.now() - scanStart > MAX_SCAN) { stopScan(); return; }

        const next = idleRounds > 20 ? 5000
                   : idleRounds > 10 ? 3000
                   : idleRounds > 5 ? 2000
                   : 800;

        scanTimer = setTimeout(scanLoop, next);
    }

    function startScan() {
        stopScan();
        if (!isPostPage()) return;
        scanStart = Date.now();
        idleRounds = 0;
        scanLoop();
    }

    // ═══════════════ Observer（带 300ms 防抖 + 非帖子页跳过）═══════════════

    function startObserver() {
        if (!document.body) { setTimeout(startObserver, 50); return; }
        let mutTimer = null;
        new MutationObserver(muts => {
            if (!isPostPage()) return;
            if (muts.some(m => m.addedNodes.length > 0)) {
                clearTimeout(mutTimer);
                mutTimer = setTimeout(() => {
                    expandAll();
                    if (idleRounds > 3) idleRounds = 0;
                }, 300);
            }
        }).observe(document.body, { childList: true, subtree: true });
    }

    // ═══════════════ 路由监听 ═══════════════

    function watchRoute() {
        let lastUrl = location.href;
        const check = () => {
            if (location.href !== lastUrl) {
                lastUrl = location.href;
                if (isPostPage()) setTimeout(startScan, 1000);
                else stopScan();
            }
        };
        window.addEventListener('popstate', check);
        if (window.navigation) window.navigation.addEventListener('navigatesuccess', check);
        const _p = history.pushState, _r = history.replaceState;
        history.pushState = function (...a) { _p.apply(this, a); check(); };
        history.replaceState = function (...a) { _r.apply(this, a); check(); };
    }

    // ═══════════════ 启动 ═══════════════

    function init() {
        startObserver();
        watchRoute();

        if (!isPostPage()) return;
        expandAll();

        const wait = setInterval(() => {
            if (!isPostPage()) { clearInterval(wait); return; }
            if (document.querySelector('shreddit-comment-tree, #comment-tree')) {
                clearInterval(wait);
                setTimeout(startScan, 1500);
            }
        }, 500);
        setTimeout(() => { clearInterval(wait); startScan(); }, 8000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else init();
})();
