// ==UserScript==
// @name         Reddit Chinese Translation Detector
// @name:zh-CN   Reddit 中文翻译检测器-修复版
// @version      1.2
// @description  Detect and navigate to Chinese translated Reddit posts. Automatically checks if Reddit posts support ?tl=zh-hans parameter and provides one-click switching.
// @description:zh-CN  检测并导航到 Reddit 的中文翻译帖子。自动检查 Reddit 帖子是否支持切换参数。
// @description:zh-TW  检测并导航到 Reddit 的中文翻译贴文。自动检查 Reddit 贴文是否支援切换参数。
// @author       unfly
// @match        https://www.reddit.com/*
// @exclude      https://www.reddit.com/login*
// @exclude      https://www.reddit.com/register*
// @grant        GM_xmlhttpRequest
// @connect      www.reddit.com
// @license      MIT
// @homepage     https://github.com/unfly93/unfly-userscripts
// @supportURL   https://github.com/unfly93/unfly-userscripts/issues
// @run-at       document-end
// @namespace    https://greasyfork.org/users/100108
// ==/UserScript==

(function() {
    'use strict';
    const isEnabled = true;
    let hideTimer = null;
    let checkTimer = null;

    const style = document.createElement('style');
    style.textContent = `#translation-status-container{position:fixed;bottom:10px;left:10px;z-index:2147483647;background:rgba(30,30,30,0.92);padding:4px 8px;border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,.5);font-family:Arial,sans-serif;font-size:13px;border:1px solid #444;user-select:none;pointer-events:none;transition:opacity .3s ease}#translation-status-text{color:#ddd;white-space:nowrap}.status-checking{color:#f0ad4e}.status-available{color:#5cb85c}.status-unavailable{color:#d9534f}@media(max-width:768px){#translation-status-container{bottom:5px;left:5px;padding:3px 6px;font-size:11px}}`;
    document.head.appendChild(style);

    function showContainer(container) {
        container.style.opacity = '1';
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => { container.style.opacity = '0'; }, 5000);
    }

    function createStatusDisplay() {
        const old = document.getElementById('translation-status-container');
        if (old) old.remove();
        const c = document.createElement('div');
        c.id = 'translation-status-container';
        const s = document.createElement('span');
        s.id = 'translation-status-text';
        s.textContent = '检测中...';
        s.className = 'status-checking';
        c.appendChild(s);
        document.body.appendChild(c);
        showContainer(c);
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
        showContainer(container);

        const cur = window.location.href;
        const u = new URL(cur);
        if (u.searchParams.get('tl') === 'zh-hans') { el.textContent = '已翻译'; el.className = 'status-available'; return; }
        if (!/^\/r\/[^\/]+\/comments\/[^\/]+/.test(window.location.pathname)) { el.textContent = '仅限帖子页'; el.className = 'status-unavailable'; return; }
        el.textContent = '检测中...'; el.className = 'status-checking';
        const transUrl = addTranslationParam(cur);
        GM_xmlhttpRequest({
            method: 'GET', url: transUrl, timeout: 15000,
            onload: function(r) {
                try {
                    const fu = r.finalUrl || transUrl;
                    const fuo = new URL(fu);
                    const hp = fuo.searchParams.get('tl') === 'zh-hans' && r.status === 200;
                    const pc = r.responseText;
                    const np = fu.includes('/no_think') || pc.includes('/no_think') || pc.includes('no_think');
                    const ne = r.status === 0 || pc.includes('ERR_TUNNEL_CONNECTION_FAILED') || pc.includes('net::ERR_');
                    const pp = pc.includes('data-testid="post-container"') || pc.includes('class="Post"') || (pc.includes('post-title') && pc.includes('Comments'));
                    const ti = pc.includes('>Translated<') || pc.includes('翻译') || pc.includes('translated');
                    const la = pc.includes('lang="zh"') || pc.includes('lang="zh-CN"') || pc.includes('lang="zh-Hans"');
                    if (hp && !np && !ne && pp && (ti || la || pc.includes('tl=zh-hans'))) {
                        window.location.href = transUrl;
                    } else {
                        el.textContent = '无中文版本'; el.className = 'status-unavailable';
                    }
                } catch(e) { el.textContent = '检测失败'; el.className = 'status-unavailable'; }
            },
            onerror: function() { el.textContent = '检测失败'; el.className = 'status-unavailable'; },
            ontimeout: function() { el.textContent = '检测超时'; el.className = 'status-unavailable'; }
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
            checkTimer = setTimeout(() => checkTranslation(statusEl, container), delay);
        };

        scheduleCheck(3000);
        watchRoute(() => scheduleCheck(1500));
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
