
// ==UserScript==
// @name         Reddit Auto Expand All v6 (Mobile + Desktop)
// @name:zh-CN   Reddit 自动展开全部 v6（手机+桌面）
// @namespace    https://greasyfork.org/users/reddit-auto-expand
// @version      6.1
// @description  Reddit Auto Expand All
// @description:zh-CN  实测移动版验证：Shadow DOM 橘色按钮 + faceplate-partial + 排除导航链接（防抖优化版）
// @author       YourName
// @match        https://www.reddit.com/*
// @match        https://new.reddit.com/*
// @match        https://sh.reddit.com/*
// @grant        GM_addStyle
// @run-at       document-start
// @license      MIT
// @homepage     https://github.com/unfly93/unfly-userscripts
// @supportURL   https://github.com/unfly93/unfly-userscripts/issues
// ==/UserScript==

(function () {
    'use strict';

    // ═══════════════ CSS 注入 ═══════════════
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

    // ═══════════════ 状态 ═══════════════
    const seen = new WeakSet();
    let scanTimer = null;
    let scanStart = 0;
    let idleRounds = 0;
    const MAX_SCAN = 5 * 60 * 1000;

    // ═══════════════ 核心展开逻辑 ═══════════════

    function expandAll() {
        let count = 0;

        // ── 1. 橘色按钮：shreddit-comment-tree Shadow DOM 里的 button-brand ──
        document.querySelectorAll('shreddit-comment-tree').forEach(tree => {
            if (!tree.shadowRoot) return;
            tree.shadowRoot.querySelectorAll('button').forEach(btn => {
                if (seen.has(btn)) return;
                const text = (btn.textContent || '').trim().toLowerCase();
                const isBrand = btn.classList.contains('button-brand') ||
                                btn.className.includes('button-brand');
                const isViewMore = /view more|more comment|检视更多|查看更多|载入更多|加载更多|もっと见る/i.test(text);

                if (isBrand || isViewMore) {
                    seen.add(btn);
                    btn.click();
                    count++;
                }
            });
        });

        // ── 2. faceplate-partial[loading="action"] → 改成 eager ──
        document.querySelectorAll('faceplate-partial[loading="action"]').forEach(el => {
            if (seen.has(el)) return;
            const src = el.getAttribute('src') || '';
            if (src.includes('more-comments') || src.includes('comments/')) {
                seen.add(el);
                el.setAttribute('loading', 'eager');
                count++;
            }
        });

        // ── 3. faceplate-partial[loading="lazy"] 评论相关的 → 改成 eager ──
        document.querySelectorAll('faceplate-partial[loading="lazy"]').forEach(el => {
            if (seen.has(el)) return;
            const src = el.getAttribute('src') || '';
            if (src.includes('more-comments') || src.includes('comments/')) {
                seen.add(el);
                el.setAttribute('loading', 'eager');
                count++;
            }
        });

        // ── 4. faceplate-partial 内部的按钮（后备点击）──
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

        // ── 5. shreddit-comment[collapsed] → 移除折叠 ──
        document.querySelectorAll('shreddit-comment[collapsed]').forEach(el => {
            el.removeAttribute('collapsed');
            count++;
        });

        // ── 6. Read More - Shadow DOM 穿透 ──
        document.querySelectorAll('faceplate-read-more-v2, faceplate-read-more').forEach(el => {
            el.style.maxHeight = 'none';
            el.style.overflow = 'visible';
            el.style.maskImage = 'none';
            el.style.webkitMaskImage = 'none';
            if (el.shadowRoot) {
                const c = el.shadowRoot.firstElementChild;
                if (c) { c.style.maxHeight = 'none'; c.style.overflow = 'visible'; c.style.maskImage = 'none'; }
                el.shadowRoot.querySelectorAll('button').forEach(b => { b.style.display = 'none'; });
            }
        });

        // ── 7. 其他 Shadow DOM 里的展开按钮（通用搜索）──
        document.querySelectorAll('shreddit-comment, shreddit-comment-tree').forEach(host => {
            if (!host.shadowRoot) return;
            host.shadowRoot.querySelectorAll('button').forEach(btn => {
                if (seen.has(btn)) return;
                const text = (btn.textContent || '').trim().toLowerCase();
                if (/view more|more comment|load more|show more|检视更多|查看更多|载入更多|展开|显示更多/i.test(text)) {
                    seen.add(btn);
                    btn.click();
                    count++;
                }
            });
        });

        return count;
    }

    // ═══════════════ 扫描循环 ═══════════════

    function scanLoop() {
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
        scanStart = Date.now();
        idleRounds = 0;
        scanLoop();
    }

    function stopScan() {
        if (scanTimer) { clearTimeout(scanTimer); scanTimer = null; }
    }

    // ═══════════════ Observer（带 300ms 防抖）═══════════════

    function startObserver() {
        if (!document.body) { setTimeout(startObserver, 50); return; }
        let mutTimer = null;
        new MutationObserver(muts => {
            if (muts.some(m => m.addedNodes.length > 0)) {
                clearTimeout(mutTimer);
                mutTimer = setTimeout(() => {
                    expandAll();
                    if (idleRounds > 3) idleRounds = 0;
                }, 300);
            }
        }).observe(document.body, { childList: true, subtree: true });
    }

    // ═══════════════ 路由 ═══════════════

    function watchRoute() {
        let lastUrl = location.href;
        const check = () => {
            if (location.href !== lastUrl) {
                lastUrl = location.href;
                setTimeout(startScan, 1000);
            }
        };
        window.addEventListener('popstate', check);
        if (window.navigation) window.navigation.addEventListener('navigatesuccess', check);
        const _p = history.pushState, _r = history.replaceState;
        history.pushState = function (...a) { _p.apply(this, a); check(); };
        history.replaceState = function (...a) { _r.apply(this, a); check(); };
    }

    // ═══════════════ 按钮 ═══════════════

    function addButton() {
        if (!document.body) { setTimeout(addButton, 100); return; }
        const btn = document.createElement('button');
        btn.textContent = '📖 展开';
        Object.assign(btn.style, {
            position: 'fixed', bottom: '12px', right: '12px', zIndex: '99999',
            padding: '8px 14px', backgroundColor: '#ff4500', color: '#fff',
            border: 'none', borderRadius: '20px', cursor: 'pointer',
            fontSize: '13px', fontWeight: '600',
            boxShadow: '0 2px 10px rgba(0,0,0,0.3)',
            opacity: '0.6', transition: 'all 0.2s',
        });
        btn.ontouchstart = btn.onmouseenter = () => { btn.style.opacity = '1'; };
        btn.ontouchend = btn.onmouseleave = () => { btn.style.opacity = '0.6'; };
        btn.onclick = () => {
            btn.textContent = '⏳';
            startScan();
            setTimeout(() => {
                btn.textContent = '✅';
                setTimeout(() => { btn.textContent = '📖 展开'; }, 2000);
            }, 2000);
        };
        document.body.appendChild(btn);
    }

    // ═══════════════ 启动 ═══════════════

    function init() {
        expandAll();
        startObserver();
        watchRoute();
        addButton();

        const wait = setInterval(() => {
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
