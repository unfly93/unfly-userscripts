// ==UserScript==
// @name         Reddit Chinese Translation Detector
// @version      1.7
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
    const CJK_RE = /[\u4e00-\u9fff]/;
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

    function normalizeTitle(str) {
        return (str || '').replace(/\s+/g, ' ').trim();
    }

    function extractStrictPostTitle(doc) {
        const shreddit = doc.querySelector('shreddit-post');
        if (shreddit) {
            const attrTitle = shreddit.getAttribute('post-title');
            if (attrTitle) return normalizeTitle(attrTitle);
        }
        const slotH1 = doc.querySelector('h1[slot="title"]');
        if (slotH1 && slotH1.textContent) return normalizeTitle(slotH1.textContent);
        return '';
    }

    function hasOfficialZhTranslation(doc, currentTitle) {
        const post = doc.querySelector('shreddit-post');
        if (!post) return false;

        // 1. 官方翻译属性直判（最可靠）
        const tl = (post.getAttribute('translation-language') || '').toLowerCase();
        if (post.hasAttribute('is-post-translated') && tl.startsWith('zh')) {
            return true;
        }

        // 2. 严格标题比对兜底
        const fetchedTitle = extractStrictPostTitle(doc);
        return Boolean(
            fetchedTitle &&
            fetchedTitle !== currentTitle &&
            CJK_RE.test(fetchedTitle)
        );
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

        if (hasTried(postKey)) {
            el.textContent = '无中文版本';
            el.className = 'status-unavailable';
            showContainer(container);
            return;
        }

        const currentTitle = extractStrictPostTitle(document);
        if (currentTitle && /[\u4e00-\u9fff]{2,}/.test(currentTitle)) {
            markTried(postKey);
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
                    const okUrl = fuo.searchParams.get('tl') === 'zh-hans' && r.status === 200;
                    const html = r.responseText || '';

                    if (!okUrl || !html || fu.includes('/no_think')) {
                        markTried(postKey);
                        el.textContent = '无中文版本';
                        el.className = 'status-unavailable';
                        showContainer(container);
                        return;
                    }

                    const doc = new DOMParser().parseFromString(html, 'text/html');
                    markTried(postKey);

                    if (hasOfficialZhTranslation(doc, currentTitle)) {
                        window.location.replace(transUrl);
                    } else {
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

        scheduleCheck(300);
        watchRoute(() => scheduleCheck(300));
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
