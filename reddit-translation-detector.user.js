// ==UserScript==
// @name         Reddit Chinese Translation Detector
// @version      1.4
// @description  fork from https://greasyfork.org/zh-CN/scripts/543406-reddit-chinese-translation-detector
// @author       unfly
// @match        https://www.reddit.com/*
// @exclude      https://www.reddit.com/login*
// @exclude      https://www.reddit.com/register*
// @grant        GM_xmlhttpRequest
// @connect      www.reddit.com
// @license      MIT
// @homepage     https://greasyfork.org/zh-CN/scripts/594736-reddit-chinese-translation-detector
// @supportURL   https://github.com/unfly93/unfly-userscripts/issues
// @run-at       document-end
// @namespace    https://greasyfork.org/users/100108
// @downloadURL  https://update.greasyfork.org/scripts/594736/Reddit%20Chinese%20Translation%20Detector.user.js
// @updateURL    https://update.greasyfork.org/scripts/594736/Reddit%20Chinese%20Translation%20Detector.meta.js
// ==/UserScript==

(function() {
    'use strict';
    const isEnabled = true;
    const POST_PATH_RE = /^(\/r\/[^/]+\/comments\/[^/]+)/;
    const TRIED_PREFIX = 'rcd_tried:';
    let hideTimer = null;
    let checkTimer = null;
    let activeReq = null;

    const style = document.createElement('style');
    style.textContent = `#translation-status-container{position:fixed;bottom:10px;right:10px;z-index:2147483647;background:rgba(30,30,30,0.92);padding:4px 8px;border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,.5);font-family:Arial,sans-serif;font-size:13px;border:1px solid #444;user-select:none;pointer-events:none;opacity:0;transition:opacity .3s ease}#translation-status-text{color:#ddd;white-space:nowrap}.status-checking{color:#f0ad4e}.status-available{color:#5cb85c}.status-unavailable{color:#d9534f}@media(max-width:768px){#translation-status-container{bottom:5px;right:5px;padding:3px 6px;font-size:11px}}`;
    document.head.appendChild(style);

    function showContainer(container) {
        container.style.opacity = '1';
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => { container.style.opacity = '0'; }, 5000);
    }

    function abortActiveReq() {
        if (activeReq && typeof activeReq.abort === 'function') {
            activeReq.abort();
        }
        activeReq = null;
    }

    function getPostKey(pathname) {
        const m = pathname.match(POST_PATH_RE);
        return m ? m[1] : null;
    }

    function hasTried(postKey) {
        try {
            return sessionStorage.getItem(TRIED_PREFIX + postKey) === '1';
        } catch (e) {
            return false;
        }
    }

    function markTried(postKey) {
        try {
            sessionStorage.setItem(TRIED_PREFIX + postKey, '1');
        } catch (e) {}
    }

    function createStatusDisplay() {
        const old = document.getElementById('translation-status-container');
        if (old) old.remove();
        const c = document.createElement('div');
        c.id = 'translation-status-container';
        const s = document.createElement('span');
        s.id = 'translation-status-text';
        c.appendChild(s);
        document.body.appendChild(c);
        return { container: c, statusEl: s };
    }

    function addTranslationParam(url) {
        const u = new URL(url);
        u.searchParams.delete('tl');
        u.searchParams.set('tl', 'zh-hans');
        return u.toString();
    }

    function checkTranslation(el, container) {
        if (!isEnabled) return;
        abortActiveReq();

        const postKey = getPostKey(window.location.pathname);
        if (!postKey) {
            clearTimeout(hideTimer);
            container.style.opacity = '0';
            return;
        }

        const cur = window.location.href;
        const u = new URL(cur);
        if (u.searchParams.get('tl') === 'zh-hans') {
            markTried(postKey);
            el.textContent = '已翻译';
            el.className = 'status-available';
            showContainer(container);
            return;
        }

        // 已尝试过跳转但被官方弹回默认页，或用户主动切回原文，不再重复跳转
        if (hasTried(postKey)) {
            el.textContent = '无中文版本';
            el.className = 'status-unavailable';
            showContainer(container);
            return;
        }

        el.textContent = '检测中...';
        el.className = 'status-checking';
        showContainer(container);

        const transUrl = addTranslationParam(cur);

        activeReq = GM_xmlhttpRequest({
            method: 'GET',
            url: transUrl,
            timeout: 15000,
            onload: function(r) {
                activeReq = null;
                if (window.location.href !== cur) return;
                try {
                    const fu = r.finalUrl || transUrl;
                    const fuo = new URL(fu);
                    const hp = fuo.searchParams.get('tl') === 'zh-hans' && r.status === 200;
                    const pc = r.responseText || '';
                    const np = fu.includes('/no_think') || pc.includes('/no_think');
                    const ne = r.status === 0 || pc.includes('ERR_TUNNEL_CONNECTION_FAILED') || pc.includes('net::ERR_');
                    const pp = pc.includes('shreddit-post') || pc.includes('data-testid="post-container"') || pc.includes('class="Post"');
                    const hasZhLang = /<html[^>]*\blang=["']zh(?:-hans|-cn)?["']/i.test(pc);
                    const hasTransTag = pc.includes('>Translated<') || pc.includes('data-is-translated="true"') || pc.includes('已翻译');

                    if (hp && !np && !ne && pp && (hasZhLang || hasTransTag)) {
                        markTried(postKey);
                        window.location.replace(transUrl);
                    } else {
                        markTried(postKey);
                        el.textContent = '无中文版本';
                        el.className = 'status-unavailable';
                        showContainer(container);
                    }
                } catch (e) {
                    el.textContent = '检测失败';
                    el.className = 'status-unavailable';
                    showContainer(container);
                }
            },
            onerror: function() {
                activeReq = null;
                if (window.location.href !== cur) return;
                el.textContent = '检测失败';
                el.className = 'status-unavailable';
                showContainer(container);
            },
            ontimeout: function() {
                activeReq = null;
                if (window.location.href !== cur) return;
                el.textContent = '检测超时';
                el.className = 'status-unavailable';
                showContainer(container);
            }
        });
    }

    function watchRoute(onRouteChange) {
        let lastUrl = location.href;
        const check = () => {
            if (location.href !== lastUrl) {
                lastUrl = location.href;
                onRouteChange();
            }
        };
        window.addEventListener('popstate', check);
        if (window.navigation) window.navigation.addEventListener('navigatesuccess', check);
        const _push = history.pushState;
        const _replace = history.replaceState;
        history.pushState = function(...args) { _push.apply(this, args); check(); };
        history.replaceState = function(...args) { _replace.apply(this, args); check(); };
    }

    function init() {
        if (!document.body) { setTimeout(init, 100); return; }
        const { container, statusEl } = createStatusDisplay();

        const scheduleCheck = (delay) => {
            clearTimeout(checkTimer);
            abortActiveReq();
            checkTimer = setTimeout(() => checkTranslation(statusEl, container), delay);
        };

        scheduleCheck(250);
        watchRoute(() => scheduleCheck(250));
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
