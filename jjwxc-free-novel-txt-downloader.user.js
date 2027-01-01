// ==UserScript==
// @name         晋江免费小说 TXT 下载器 (轻量版·不支持VIP)
// @name:en      JJWXC Free Novel TXT Downloader (Lite, No VIP)
// @namespace    https://greasyfork.org/users/100108
// @version      2.0
// @description  轻量抓取晋江免费/公众章节并导出为干净排版的 UTF-8 TXT（可选作者有话说，不支持 VIP 章节）。支持正序/倒序、分批下载与按书记忆进度、并发控制、HTTP 429 冷却重试与自动降速、防误关提示、上次下载日志及可拖拽折叠面板。基于 humanalergy 原作 (GF #596163) 修改，已获作者同意按 MIT 发布。
// @description:en  Lightweight exporter for JJWXC free/public chapters as clean UTF-8 TXT (optional author notes, no VIP chapters). Supports normal/reverse order, batch slicing with per-book progress memory, concurrency control, HTTP 429 cooldown/slowdown toggles, unload guard, last download log viewer, and draggable collapsible panel. Fork of humanalergy's script (GF #596163, published under MIT with author permission).
// @author       unfly
// @match        *://www.jjwxc.net/onebook.php?novelid=*
// @match        *://my.jjwxc.net/onebook.php?novelid=*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=jjwxc.net
// @homepageURL  https://github.com/unfly93/unfly-userscripts
// @supportURL   https://github.com/unfly93/unfly-userscripts/issues
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @connect      www.jjwxc.net
// @connect      my.jjwxc.net
// @license      MIT
// ==/UserScript==
//
// Copyright (c) humanalergy (original script: https://greasyfork.org/scripts/596163)
// Modified by unfly (https://github.com/unfly93/unfly-userscripts)
// Published under the MIT License with original author permission (see LICENSES/MIT.txt).

(function () {
    'use strict';
    if (window.self !== window.top) return;

    // ===== 配置 =====
    const BASE_REQUEST_DELAY = 1000;
    const JITTER_MS = 300;
    const SLOWDOWN_STEP_MS = 600;
    const MAX_REQUEST_DELAY = 3500;
    const MAX_NETWORK_RETRIES = 2;
    const MAX_429_RETRIES = 5;
    const MAX_SKIPPED_LOG_ITEMS = 15;
    const SETTINGS_KEY = 'jjwxc_novel_dl_settings_v1';
    const PROGRESS_KEY = 'jjwxc_novel_dl_progress_v1';
    const LAST_LOG_KEY = 'jjwxc_novel_dl_last_log_v1';
    const MAX_LAST_LOG_CHARS = 50000;
    const MAX_PROGRESS_ENTRIES = 200;
    const DEFAULT_SETTINGS = {
        order: 'normal',
        concurrency: 1,
        batchSize: '',
        includeAuthorNote: true,
        retryOn429: true,
        cooldown429Sec: 30,
        autoSlowdownOn429: true,
        collapsed: false,
        posLeft: null,
        posTop: null,
    };

    // ===== 设置、进度与日志持久化 =====
    function clampInt(val, min, max, fallback) {
        const n = parseInt(val, 10);
        if (Number.isNaN(n)) return fallback;
        return Math.min(max, Math.max(min, n));
    }

    function normalizePos(val) {
        if (val === null || val === undefined || val === '') return null;
        const n = Number(val);
        return Number.isFinite(n) ? Math.round(n) : null;
    }

    function normalizeSettings(raw) {
        const s = { ...DEFAULT_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) };
        if (!['normal', 'reverse'].includes(s.order)) {
            s.order = DEFAULT_SETTINGS.order;
        }
        s.concurrency = clampInt(s.concurrency, 1, 3, DEFAULT_SETTINGS.concurrency);
        s.cooldown429Sec = clampInt(s.cooldown429Sec, 5, 600, DEFAULT_SETTINGS.cooldown429Sec);
        s.includeAuthorNote = Boolean(s.includeAuthorNote);
        s.retryOn429 = Boolean(s.retryOn429);
        s.autoSlowdownOn429 = Boolean(s.autoSlowdownOn429);
        s.collapsed = Boolean(s.collapsed);
        s.posLeft = normalizePos(s.posLeft);
        s.posTop = normalizePos(s.posTop);
        if (s.batchSize === '' || s.batchSize === null || s.batchSize === undefined) {
            s.batchSize = '';
        } else {
            const b = parseInt(s.batchSize, 10);
            s.batchSize = Number.isNaN(b) || b <= 0 ? '' : String(b);
        }
        return s;
    }

    function loadSettings() {
        try {
            const raw = localStorage.getItem(SETTINGS_KEY);
            if (!raw) return { ...DEFAULT_SETTINGS };
            return normalizeSettings(JSON.parse(raw));
        } catch {
            return { ...DEFAULT_SETTINGS };
        }
    }

    function saveSettings(partial) {
        const next = normalizeSettings({ ...loadSettings(), ...partial });
        try {
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
        } catch {
            // 忽略隐私模式或配额限制导致的写入失败
        }
        return next;
    }

    function getNovelId() {
        try {
            return new URL(location.href).searchParams.get('novelid') || '';
        } catch {
            const m = location.search.match(/[?&]novelid=(\d+)/);
            return m ? m[1] : '';
        }
    }

    function loadAllProgress() {
        try {
            const raw = localStorage.getItem(PROGRESS_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch {
            return {};
        }
    }

    function loadBookProgress(novelId) {
        if (!novelId) return 1;
        const all = loadAllProgress();
        const val = parseInt(all[novelId], 10);
        return Number.isNaN(val) || val < 1 ? 1 : val;
    }

    function saveBookProgress(novelId, startChapter) {
        if (!novelId) return;
        const all = loadAllProgress();
        const safeStart = clampInt(startChapter, 1, 999999, 1);
        if (safeStart <= 1) {
            delete all[novelId];
        } else {
            delete all[novelId];
            all[novelId] = safeStart;
            const keys = Object.keys(all);
            while (keys.length > MAX_PROGRESS_ENTRIES) {
                delete all[keys.shift()];
            }
        }
        try {
            localStorage.setItem(PROGRESS_KEY, JSON.stringify(all));
        } catch {
            // 忽略写入失败
        }
    }

    function loadLastLog() {
        try {
            const raw = localStorage.getItem(LAST_LOG_KEY);
            return typeof raw === 'string' ? raw : '';
        } catch {
            return '';
        }
    }

    function saveLastLog(text) {
        try {
            const str = String(text || '');
            const trimmed = str.length > MAX_LAST_LOG_CHARS ? str.slice(-MAX_LAST_LOG_CHARS) : str;
            localStorage.setItem(LAST_LOG_KEY, trimmed);
        } catch {
            // 忽略写入失败
        }
    }

    // ===== 工具函数 =====
    function createAbortError() {
        const err = new Error('已手动停止导出');
        err.name = 'AbortError';
        return err;
    }

    function isAbortError(err) {
        return Boolean(err && err.name === 'AbortError');
    }

    function sleep(ms, signal) {
        if (signal?.aborted) return Promise.reject(createAbortError());
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                if (signal) signal.removeEventListener('abort', onAbort);
                resolve();
            }, ms);
            function onAbort() {
                clearTimeout(timer);
                reject(createAbortError());
            }
            if (signal) {
                signal.addEventListener('abort', onAbort, { once: true });
            }
        });
    }

    function parseRetryAfterSeconds(responseHeaders) {
        if (!responseHeaders || typeof responseHeaders !== 'string') return null;
        const match = responseHeaders.match(/^retry-after:\s*(\d+)\s*$/im);
        if (!match) return null;
        const sec = parseInt(match[1], 10);
        return Number.isNaN(sec) || sec <= 0 ? null : sec;
    }

    function createCooldownGate() {
        let until = 0;
        let lastLoggedUntil = 0;

        async function waitIfCooling(signal) {
            while (Date.now() < until) {
                const remainMs = until - Date.now();
                await sleep(Math.min(500, remainMs), signal);
            }
        }

        async function triggerCooldown(seconds, onLog, onStatus, signal) {
            const target = Date.now() + seconds * 1000;
            if (target > until) {
                until = target;
            }
            if (until > lastLoggedUntil) {
                lastLoggedUntil = until;
                const totalSec = Math.max(1, Math.ceil((until - Date.now()) / 1000));
                onLog?.(`⏳ 触发 HTTP 429 限速，全局冷却 ${totalSec} 秒后自动重试...`);
            }
            while (Date.now() < until) {
                const remainMs = until - Date.now();
                const remainSec = Math.max(1, Math.ceil(remainMs / 1000));
                onStatus?.(`⏳ 冷却 ${remainSec}s`);
                await sleep(Math.min(1000, remainMs), signal);
            }
        }

        return { waitIfCooling, triggerCooldown };
    }

    function createRateState(autoSlowdownOn429, onLog) {
        let delayMs = BASE_REQUEST_DELAY;
        let lastBumpAt = 0;

        return {
            getDelayMs() {
                return delayMs;
            },
            on429() {
                if (!autoSlowdownOn429) return;
                const now = Date.now();
                if (now - lastBumpAt < 3000) return;
                if (delayMs >= MAX_REQUEST_DELAY) return;
                lastBumpAt = now;
                delayMs = Math.min(MAX_REQUEST_DELAY, delayMs + SLOWDOWN_STEP_MS);
                onLog?.(`🐢 触发 429，请求间隔已自动降速至 ${delayMs}ms`);
            },
        };
    }

    async function mapWithConcurrency(items, limit, asyncFn, signal, getDelayMs) {
        const results = new Array(items.length);
        let cursor = 0;
        const workerCount = Math.max(1, Math.min(limit, items.length));

        async function worker() {
            while (cursor < items.length) {
                if (signal?.aborted) throw createAbortError();
                const i = cursor++;
                results[i] = await asyncFn(items[i], i);
                if (cursor < items.length) {
                    const baseDelay = typeof getDelayMs === 'function' ? getDelayMs() : BASE_REQUEST_DELAY;
                    const delay = baseDelay + Math.random() * JITTER_MS;
                    if (delay > 0) await sleep(delay, signal);
                }
            }
        }

        await Promise.all(Array.from({ length: workerCount }, worker));
        return results;
    }

    function normalizeUrl(raw) {
        if (!raw) return '';
        const fixed = raw.startsWith('//')
            ? `${location.protocol}${raw}`
            : raw.replace(/^http:\/\//i, 'https://');
        return new URL(fixed, location.origin).href;
    }

    function cleanFileName(str) {
        return (str || 'jjwxc_novel').replace(/[\\/:*?"<>|]/g, '_').trim();
    }

    // ===== 晋江页面解析 =====
    function getBookInfo() {
        const titleEl =
            document.querySelector('h1 span[itemprop="name"]') ||
            document.querySelector('h1') ||
            document.querySelector('.bigtitle');
        const authorEl =
            document.querySelector('span[itemprop="author"]') ||
            document.querySelector('.authorname') ||
            document.querySelector('a[href*="oneauthor.php"]');
        const introEl = document.querySelector('#novelintro');

        const rawTitle = titleEl ? titleEl.textContent.trim() : document.title;
        return {
            title: rawTitle.replace(/《|》|_晋江文学城.*| - 晋江文学城.*/g, '').trim() || '晋江小说',
            author: authorEl ? authorEl.textContent.trim() : '佚名',
            intro: introEl ? extractLines(introEl, false).join('\n') : '',
        };
    }

    function getChapterCatalog() {
        const freeChapters = [];
        const skippedChapters = [];
        const seen = new Set();
        const scope = document.querySelector('#oneboolt') || document;
        const links = Array.from(scope.querySelectorAll('a[href*="chapterid="]'));
        let catalogIndex = 0;

        for (const a of links) {
            const href = a.getAttribute('href');
            if (!href || !href.includes('novelid=')) continue;

            const url = normalizeUrl(href);
            const title = (a.textContent || '').replace(/\s+/g, ' ').trim();
            if (!url || !title || seen.has(url)) continue;
            seen.add(url);
            catalogIndex++;

            const tr = a.closest('tr');
            if (tr) {
                const trText = tr.textContent || '';
                const isVip = /\[\s*VIP\s*\]/i.test(trText) || Boolean(tr.querySelector('img[src*="vip"]'));
                const isLocked = /\[\s*锁\s*\]/.test(trText) || Boolean(tr.querySelector('img[src*="lock"]'));
                if (isVip || isLocked) {
                    const reason = isVip && isLocked ? 'VIP/锁' : (isVip ? 'VIP' : '锁');
                    skippedChapters.push({ idx: catalogIndex, title, reason });
                    continue;
                }
            }

            freeChapters.push({ title, url });
        }

        return { freeChapters, skippedChapters };
    }

    function decodeHtmlResponse(res) {
        if (res.response) {
            try {
                return new TextDecoder('gb18030').decode(res.response);
            } catch {
                return new TextDecoder('gbk', { fatal: false }).decode(res.response);
            }
        }
        return res.responseText || '';
    }

    async function fetchHtmlGM(url, opts = {}) {
        const {
            retryOn429 = true,
            cooldown429Sec = DEFAULT_SETTINGS.cooldown429Sec,
            cooldownGate = null,
            rateState = null,
            onLog = null,
            onStatus = null,
            signal = null,
        } = opts;

        let networkAttempt = 0;
        let rateLimitAttempt = 0;

        while (true) {
            if (signal?.aborted) throw createAbortError();
            if (cooldownGate) await cooldownGate.waitIfCooling(signal);

            try {
                const res = await new Promise((resolve, reject) => {
                    let settled = false;
                    let req = null;
                    const onAbort = () => {
                        if (settled) return;
                        settled = true;
                        try { req?.abort?.(); } catch { /* ignore */ }
                        reject(createAbortError());
                    };
                    if (signal) {
                        if (signal.aborted) {
                            reject(createAbortError());
                            return;
                        }
                        signal.addEventListener('abort', onAbort, { once: true });
                    }
                    const cleanup = () => {
                        if (signal) signal.removeEventListener('abort', onAbort);
                    };

                    req = GM_xmlhttpRequest({
                        method: 'GET',
                        url,
                        timeout: 20000,
                        responseType: 'arraybuffer',
                        headers: { Referer: location.href },
                        onload: (r) => {
                            if (settled) return;
                            settled = true;
                            cleanup();
                            resolve(r);
                        },
                        onerror: (err) => {
                            if (settled) return;
                            settled = true;
                            cleanup();
                            reject(new Error(err?.error || 'GM_xmlhttpRequest error'));
                        },
                        ontimeout: () => {
                            if (settled) return;
                            settled = true;
                            cleanup();
                            reject(new Error('timeout'));
                        },
                    });
                });

                if (res.status === 429) {
                    rateState?.on429?.();
                    if (!retryOn429) {
                        return { status: res.status, finalUrl: res.finalUrl || url, html: decodeHtmlResponse(res) };
                    }
                    if (rateLimitAttempt < MAX_429_RETRIES) {
                        rateLimitAttempt++;
                        const retryAfterSec = parseRetryAfterSeconds(res.responseHeaders) || 0;
                        const waitSec = Math.max(cooldown429Sec, retryAfterSec);
                        if (cooldownGate) {
                            await cooldownGate.triggerCooldown(waitSec, onLog, onStatus, signal);
                        } else {
                            onLog?.(`⏳ 触发 HTTP 429 限速，冷却 ${waitSec} 秒后自动重试...`);
                            await sleep(waitSec * 1000, signal);
                        }
                        continue;
                    }
                }

                return { status: res.status, finalUrl: res.finalUrl || url, html: decodeHtmlResponse(res) };
            } catch (err) {
                if (isAbortError(err) || signal?.aborted) throw createAbortError();
                if (networkAttempt >= MAX_NETWORK_RETRIES) throw err;
                networkAttempt++;
                await sleep(1200 * networkAttempt, signal);
            }
        }
    }

    function normalizeLine(s) {
        return s
            .replace(/@无限好文，尽在晋江文学城/g, '')
            .replace(/\u3000/g, '')
            .replace(/\u00a0/g, ' ')
            .replace(/[ \t]+/g, ' ')
            .trim();
    }

    function extractLines(el, unescapeBr) {
        const clone = el.cloneNode(true);
        clone.querySelectorAll('script, style, iframe, ins, button, input, select').forEach((n) => n.remove());
        clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
        clone.querySelectorAll('p, div, li, h1, h2, h3, h4, h5, h6, tr').forEach((blk) => {
            blk.before('\n');
            blk.after('\n');
        });

        let raw = clone.textContent || '';
        if (unescapeBr) {
            raw = raw.replace(/<\/?br\s*\/?>/gi, '\n');
        }

        return raw
            .replace(/\r\n?/g, '\n')
            .split('\n')
            .map(normalizeLine)
            .filter(Boolean);
    }

    function isNoiseLine(line) {
        return (
            /^\[(添加书签|推荐给朋友|投诉)\]$/.test(line) ||
            /^插入书签$/.test(line) ||
            /^投诉.*有害$/.test(line) ||
            /^(投诉数据造假|投诉伪更|其他|文章收藏|为收藏文章分类)$/.test(line) ||
            /^(\+新增收藏类别|新增|取消|定制收藏类别.*|查看收藏列表)$/.test(line) ||
            /^(作者有话说|显示所有文的作话|请稍候)$/.test(line) ||
            /^displayyrt\(/.test(line) ||
            /^感谢灌溉营养液的小天使/.test(line) ||
            /^投出(火箭炮|手榴弹|深水鱼雷|浅水炸弹|地雷)的小天使/.test(line)
        );
    }

    function extractAuthorNote(doc) {
        const wrap = doc.querySelector('#note_danmu_wrapper');
        if (!wrap) return [];

        const clone = wrap.cloneNode(true);
        clone.querySelectorAll('#saybody_title_label, script, style, button, input, select').forEach((n) => n.remove());

        // Remove compact footer UI labels inside #note_danmu_wrapper
        clone.querySelectorAll('span, a, div').forEach((el) => {
            if (el.querySelectorAll('br').length > 0) return;
            const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
            if (txt.length <= 50 && (
                /^(作者有话说|显示所有文的作话|请稍候|插入书签)$/.test(txt) ||
                /^第\s*\d+\s*章(\s+.*)?$/.test(txt)
            )) {
                el.remove();
            }
        });

        return extractLines(clone, true).filter(
            (line) => !isNoiseLine(line) && !/^第\s*\d+\s*章\s+/.test(line)
        );
    }

    function parseChapterText(html, includeAuthorNote) {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const pageTitle = (doc.querySelector('title')?.textContent || '').trim();
        const hasFontCipher = /static\.jjwxc\.net\/tmp\/fonts\/.*?woff2/i.test(html);

        // Primary: exact prose container observed on current JJWXC pages
        const exactBody = doc.querySelector('#paragraph_comment_content');
        let usedFallback = false;
        let bodyLines = [];

        if (exactBody) {
            bodyLines = extractLines(exactBody, false);
        } else {
            usedFallback = true;
            const fallback =
                doc.querySelector('.noveltext') ||
                doc.querySelector('#oneboolt tr:nth-child(2) td:first-child') ||
                doc.querySelector('.novelbody');

            if (!fallback) {
                return { ok: false, pageTitle, hasFontCipher, usedFallback, text: '' };
            }

            const clone = fallback.cloneNode(true);
            [
                '#note_danmu_wrapper', '#favoriteshow_3', '#message',
                '#favorite_2', '#invite', '.favorite_novel',
                '.showFavoritClassBtn', '.divbutton', '#click_div',
            ].forEach((sel) => clone.querySelectorAll(sel).forEach((el) => el.remove()));

            bodyLines = extractLines(clone, false).filter((line) => !isNoiseLine(line));
        }

        let text = bodyLines.join('\n\n');
        if (includeAuthorNote) {
            const noteLines = extractAuthorNote(doc);
            if (noteLines.length > 0) {
                text += `\n\n---\n作者有话说：\n${noteLines.join('\n')}`;
            }
        }

        return { ok: bodyLines.length > 0, pageTitle, hasFontCipher, usedFallback, text };
    }

    async function fetchChapter(ch, displayNum, includeAuthorNote, reqOpts) {
        try {
            const { status, finalUrl, html } = await fetchHtmlGM(ch.url, reqOpts);
            const parsed = parseChapterText(html, includeAuthorNote);

            if (status >= 400 || !parsed.ok) {
                const preview = html.replace(/\s+/g, ' ').slice(0, 140);
                return {
                    ok: false,
                    hasFontCipher: parsed.hasFontCipher,
                    text: [
                        `\n\n====================`,
                        `#${displayNum} ${ch.title} [HTTP ${status} | ok=${parsed.ok} | fallback=${parsed.usedFallback} | fontCipher=${parsed.hasFontCipher}]`,
                        `url: ${ch.url}`,
                        `finalUrl: ${finalUrl}`,
                        `pageTitle: ${parsed.pageTitle}`,
                        `preview: ${preview}`,
                        `====================\n`,
                    ].join('\n'),
                    error: `HTTP ${status} | ok=${parsed.ok}`,
                };
            }

            const note = parsed.hasFontCipher ? ' [含字体加密]' : '';
            return {
                ok: true,
                hasFontCipher: parsed.hasFontCipher,
                text: `\n\n====================\n#${displayNum} ${ch.title}${note}\n====================\n\n${parsed.text}`,
            };
        } catch (err) {
            if (isAbortError(err)) throw err;
            return {
                ok: false,
                hasFontCipher: false,
                text: `\n\n====================\n#${displayNum} ${ch.title} [失败: ${err.message}]\n====================\n\n${ch.url}\n`,
                error: err.message,
            };
        }
    }

    function downloadTxt(filename, content) {
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 3000);
    }

    // ===== 主流程 =====
    async function runExport(options) {
        const {
            order,
            concurrency,
            startChapter,
            batchSize,
            includeAuthorNote,
            retryOn429,
            cooldown429Sec,
            autoSlowdownOn429,
            signal,
            onLog,
            onProgress,
            onStatus,
        } = options;

        const { freeChapters, skippedChapters } = getChapterCatalog();
        if (skippedChapters.length > 0) {
            onLog?.(`⚠️ 跳过 ${skippedChapters.length} 章 VIP/锁定章节（不支持导出）：`);
            skippedChapters.slice(0, MAX_SKIPPED_LOG_ITEMS).forEach((s) => {
                onLog?.(`  - 第${s.idx}项 [${s.reason}]：${s.title}`);
            });
            if (skippedChapters.length > MAX_SKIPPED_LOG_ITEMS) {
                onLog?.(`  ... 等共 ${skippedChapters.length} 章`);
            }
        }

        if (!freeChapters.length) {
            throw new Error('未识别到免费章节');
        }

        const book = getBookInfo();
        const tasks = freeChapters.slice();
        if (order === 'reverse') tasks.reverse();

        const startIdx = Math.max(0, (startChapter || 1) - 1);
        if (startIdx >= tasks.length) {
            throw new Error(`起始章节 (${startChapter}) 超过免费章节总数 (${tasks.length})`);
        }
        const endIdx = batchSize > 0 ? Math.min(tasks.length, startIdx + batchSize) : tasks.length;
        const batchTasks = tasks.slice(startIdx, endIdx).map((ch, i) => ({
            ch,
            displayNum: startIdx + i + 1,
        }));
        const isBatched = startIdx > 0 || endIdx < tasks.length;

        const cooldownGate = createCooldownGate();
        const rateState = createRateState(autoSlowdownOn429, onLog);
        const reqOpts = { retryOn429, cooldown429Sec, cooldownGate, rateState, onLog, onStatus, signal };

        const orderText = order === 'reverse' ? '倒序' : '正序';
        const retryText = retryOn429 ? `冷却${cooldown429Sec}s重试` : '跳过不重试';
        const slowdownText = autoSlowdownOn429 ? '开' : '关';
        onLog?.(`书名：${book.title} - ${book.author}`);
        onLog?.(
            `模式：${orderText} | 范围：第 ${startIdx + 1} ~ ${endIdx} 章（共 ${batchTasks.length} / ${tasks.length} 章免费）`
        );
        onLog?.(`并发：${concurrency} | 429：${retryText} / 降速:${slowdownText} | 作话：${includeAuthorNote ? '含' : '不含'}`);

        let done = 0;
        let failedCount = 0;
        let cipherCount = 0;

        const results = await mapWithConcurrency(
            batchTasks,
            concurrency,
            async ({ ch, displayNum }) => {
                const res = await fetchChapter(ch, displayNum, includeAuthorNote, reqOpts);
                done++;
                if (!res.ok) {
                    failedCount++;
                    onLog?.(`⚠️ 章节异常：#${displayNum} ${ch.title} (${res.error || '解析失败'})`);
                }
                if (res.hasFontCipher) {
                    cipherCount++;
                }
                onProgress?.(done, batchTasks.length);
                return res.text;
            },
            signal,
            () => rateState.getDelayMs()
        );

        if (signal?.aborted) throw createAbortError();

        const header = [
            `${book.title} - ${book.author}`,
            `来源: ${location.href}`,
            `模式: ${orderText}`,
            `章节范围: 第 ${startIdx + 1} ~ ${endIdx} 章（本批 ${batchTasks.length} / 共 ${tasks.length} 章免费）`,
            '',
        ].join('\n');
        const chunks = [header];
        if (book.intro) chunks.push(`\n简介：\n${book.intro}\n`);
        chunks.push(...results);

        const orderPrefix = order === 'reverse' ? '倒序-' : '';
        const filename = isBatched
            ? `${cleanFileName(book.title)} - ${cleanFileName(book.author)}（${orderPrefix}第${startIdx + 1}-${endIdx}章）.txt`
            : `${cleanFileName(book.title)} - ${cleanFileName(book.author)}${order === 'reverse' ? '（倒序）' : ''}.txt`;

        downloadTxt(filename, chunks.join(''));

        const notes = [];
        if (failedCount > 0) notes.push(`${failedCount} 章异常已占位`);
        if (cipherCount > 0) notes.push(`${cipherCount} 章含字体加密`);
        const noteSuffix = notes.length > 0 ? `（${notes.join('，')}）` : '';
        onLog?.(`✅ 完成！共导出 ${batchTasks.length} 章${noteSuffix} → ${filename}\n（点击此日志框可关闭）`);

        return {
            totalFree: tasks.length,
            sliceStart: startIdx + 1,
            sliceEnd: endIdx,
            fetchedCount: batchTasks.length,
            failedCount,
            cipherCount,
            hasMore: endIdx < tasks.length,
            nextStart: endIdx + 1,
        };
    }

    // ===== UI（默认左下角，可拖拽记忆位置，紧凑可折叠悬浮面板） =====
    function injectPanel() {
        if (document.getElementById('jj-txt-wrapper')) return;

        if (!document.getElementById('jj-txt-style')) {
            const style = document.createElement('style');
            style.id = 'jj-txt-style';
            style.textContent = `
                .jj-txt-num::-webkit-outer-spin-button,
                .jj-txt-num::-webkit-inner-spin-button {
                    -webkit-appearance: none;
                    margin: 0;
                }
                .jj-txt-num {
                    -moz-appearance: textfield;
                    appearance: textfield;
                }
            `;
            document.head.appendChild(style);
        }

        const settings = loadSettings();
        const novelId = getNovelId();
        const initialCatalog = getChapterCatalog();

        const wrapper = document.createElement('div');
        wrapper.id = 'jj-txt-wrapper';
        Object.assign(wrapper.style, {
            position: 'fixed',
            left: '20px',
            bottom: '24px',
            zIndex: '2147483647',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: '8px',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
        });

        const logEl = document.createElement('div');
        logEl.title = '导出完成后点击可关闭';
        Object.assign(logEl.style, {
            width: '320px',
            maxHeight: '36vh',
            overflowY: 'auto',
            padding: '10px 12px',
            backgroundColor: 'rgba(18,18,22,0.92)',
            color: '#7ee787',
            border: '1px solid rgba(255,255,255,0.14)',
            borderRadius: '10px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
            fontSize: '12px',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            lineHeight: '1.5',
            display: 'none',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-all',
            boxSizing: 'border-box',
            cursor: 'pointer',
        });

        const collapsedBtn = document.createElement('button');
        collapsedBtn.type = 'button';
        collapsedBtn.textContent = '⬇ 晋江TXT';
        collapsedBtn.title = '点击展开，按住拖动可调整位置';
        Object.assign(collapsedBtn.style, {
            padding: '10px 16px',
            backgroundColor: '#e74c3c',
            color: '#fff',
            border: 'none',
            borderRadius: '999px',
            fontSize: '13px',
            fontWeight: '600',
            cursor: 'pointer',
            boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
            display: 'none',
            userSelect: 'none',
            touchAction: 'none',
        });

        const card = document.createElement('div');
        Object.assign(card.style, {
            width: '272px',
            backgroundColor: '#18181c',
            color: '#f0f0f5',
            border: '1px solid rgba(255,255,255,0.14)',
            borderRadius: '12px',
            padding: '12px',
            boxShadow: '0 8px 28px rgba(0,0,0,0.48)',
            fontSize: '12px',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
        });

        // 头部（可拖拽，双击重置位置）
        const header = document.createElement('div');
        header.title = '按住拖动位置，双击重置到左下角';
        Object.assign(header.style, {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            cursor: 'move',
            userSelect: 'none',
            touchAction: 'none',
        });
        const titleEl = document.createElement('span');
        titleEl.textContent = '📖 晋江TXT (免费)';
        Object.assign(titleEl.style, {
            fontSize: '13px',
            fontWeight: '700',
            color: '#ffffff',
        });
        const headerActions = document.createElement('div');
        Object.assign(headerActions.style, {
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
        });
        const logToggleBtn = document.createElement('button');
        logToggleBtn.type = 'button';
        logToggleBtn.textContent = '日志';
        logToggleBtn.title = '查看/隐藏上次下载日志';
        Object.assign(logToggleBtn.style, {
            height: '24px',
            padding: '0 7px',
            backgroundColor: 'rgba(255,255,255,0.08)',
            color: '#d0d0d8',
            border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: '6px',
            fontSize: '11px',
            lineHeight: '1',
            cursor: 'pointer',
        });
        const collapseBtn = document.createElement('button');
        collapseBtn.type = 'button';
        collapseBtn.textContent = '—';
        collapseBtn.title = '折叠面板';
        Object.assign(collapseBtn.style, {
            width: '24px',
            height: '24px',
            padding: '0',
            backgroundColor: 'rgba(255,255,255,0.08)',
            color: '#d0d0d8',
            border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: '6px',
            fontSize: '13px',
            lineHeight: '1',
            cursor: 'pointer',
        });
        headerActions.append(logToggleBtn, collapseBtn);
        header.append(titleEl, headerActions);

        function createNumberInput(val, { min, max, placeholder = '', width = '48px' }) {
            const input = document.createElement('input');
            input.type = 'number';
            input.className = 'jj-txt-num';
            input.min = String(min);
            if (max !== undefined) input.max = String(max);
            if (placeholder) input.placeholder = placeholder;
            input.value = val !== undefined && val !== null ? String(val) : '';
            Object.assign(input.style, {
                width,
                height: '26px',
                padding: '2px 6px',
                backgroundColor: '#26262c',
                color: '#f5f5fa',
                border: '1px solid rgba(255,255,255,0.2)',
                borderRadius: '6px',
                fontSize: '12px',
                textAlign: 'center',
                outline: 'none',
                boxSizing: 'border-box',
            });
            return input;
        }

        function createLabel(text) {
            const span = document.createElement('span');
            span.textContent = text;
            span.style.color = '#b8b8c6';
            span.style.whiteSpace = 'nowrap';
            return span;
        }

        function createCheckboxItem(labelText, checked) {
            const label = document.createElement('label');
            Object.assign(label.style, {
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer',
                color: '#d0d0dc',
                fontSize: '12px',
                whiteSpace: 'nowrap',
            });
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = checked;
            Object.assign(checkbox.style, {
                margin: '0',
                cursor: 'pointer',
                accentColor: '#e74c3c',
            });
            const textEl = document.createElement('span');
            textEl.textContent = labelText;
            label.append(checkbox, textEl);
            return { label, checkbox };
        }

        // Row 1: 排序（正序 / 倒序）
        const orderGroup = document.createElement('div');
        Object.assign(orderGroup.style, {
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '4px',
            backgroundColor: '#232329',
            padding: '3px',
            borderRadius: '8px',
            border: '1px solid rgba(255,255,255,0.08)',
        });

        let currentOrder = settings.order;
        const orderOptions = [
            { value: 'normal', label: '正序' },
            { value: 'reverse', label: '倒序' },
        ];
        const orderButtons = {};

        function updateOrderButtons() {
            orderOptions.forEach(({ value }) => {
                const btn = orderButtons[value];
                const active = currentOrder === value;
                btn.style.backgroundColor = active ? '#e74c3c' : 'transparent';
                btn.style.color = active ? '#ffffff' : '#b8b8c6';
                btn.style.fontWeight = active ? '600' : '400';
            });
        }

        orderOptions.forEach(({ value, label }) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = label;
            Object.assign(btn.style, {
                height: '26px',
                padding: '0 4px',
                border: 'none',
                borderRadius: '6px',
                fontSize: '12px',
                cursor: 'pointer',
                transition: 'background 0.15s, color 0.15s',
            });
            btn.addEventListener('click', () => {
                currentOrder = value;
                saveSettings({ order: value });
                updateOrderButtons();
            });
            orderButtons[value] = btn;
            orderGroup.appendChild(btn);
        });
        updateOrderButtons();

        // Row 2: 并发与分批
        const paramsBox = document.createElement('div');
        Object.assign(paramsBox.style, {
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
        });

        const concurrencyRow = document.createElement('div');
        Object.assign(concurrencyRow.style, {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '6px',
        });
        const concurrencyLeft = document.createElement('div');
        Object.assign(concurrencyLeft.style, { display: 'flex', alignItems: 'center', gap: '6px' });
        const concurrencyInput = createNumberInput(settings.concurrency, { min: 1, max: 3, width: '48px' });
        concurrencyLeft.append(createLabel('并发数'), concurrencyInput);
        const concurrencyHint = createLabel('建议 1');
        concurrencyHint.style.fontSize = '11px';
        concurrencyHint.style.color = '#7c7c8c';
        concurrencyRow.append(concurrencyLeft, concurrencyHint);

        const batchRow = document.createElement('div');
        Object.assign(batchRow.style, {
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            flexWrap: 'nowrap',
        });
        const startInput = createNumberInput(loadBookProgress(novelId), { min: 1, width: '48px' });
        const batchInput = createNumberInput(settings.batchSize, { min: 1, placeholder: '全部', width: '54px' });
        batchRow.append(
            createLabel('从第'),
            startInput,
            createLabel('章起，下'),
            batchInput,
            createLabel('章')
        );

        paramsBox.append(concurrencyRow, batchRow);

        // Row 3: 429 策略与作者有话说开关
        const optionsBox = document.createElement('div');
        Object.assign(optionsBox.style, {
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            paddingTop: '6px',
            borderTop: '1px solid rgba(255,255,255,0.08)',
        });

        const cooldownRow = document.createElement('div');
        Object.assign(cooldownRow.style, {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '6px',
        });
        const { label: retryLabel, checkbox: retryCheckbox } = createCheckboxItem('429 冷却重试', settings.retryOn429);
        const cooldownRight = document.createElement('div');
        Object.assign(cooldownRight.style, { display: 'flex', alignItems: 'center', gap: '4px' });
        const cooldownInput = createNumberInput(settings.cooldown429Sec, { min: 5, max: 600, width: '48px' });
        cooldownRight.append(cooldownInput, createLabel('秒'));
        cooldownRow.append(retryLabel, cooldownRight);

        const toggleRow = document.createElement('div');
        Object.assign(toggleRow.style, {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '6px',
        });
        const { label: slowdownLabel, checkbox: slowdownCheckbox } = createCheckboxItem('429 自动降速', settings.autoSlowdownOn429);
        const { label: noteLabel, checkbox: noteCheckbox } = createCheckboxItem('含作者有话说', settings.includeAuthorNote);
        toggleRow.append(slowdownLabel, noteLabel);

        optionsBox.append(cooldownRow, toggleRow);

        function syncCooldownInputState() {
            const enabled = retryCheckbox.checked;
            cooldownInput.disabled = !enabled;
            cooldownInput.style.opacity = enabled ? '1' : '0.45';
        }
        syncCooldownInputState();

        // Row 4: 操作按钮与状态提示
        const actionRow = document.createElement('div');
        Object.assign(actionRow.style, {
            display: 'flex',
            gap: '6px',
            marginTop: '2px',
        });
        const startBtn = document.createElement('button');
        startBtn.id = 'jj-txt-all';
        startBtn.type = 'button';
        startBtn.textContent = '⬇ 开始导出';
        Object.assign(startBtn.style, {
            flex: '1',
            height: '34px',
            padding: '0 10px',
            backgroundColor: '#e74c3c',
            color: '#fff',
            border: 'none',
            borderRadius: '8px',
            fontSize: '13px',
            fontWeight: '600',
            cursor: 'pointer',
            transition: 'background 0.15s',
        });
        startBtn.addEventListener('mouseenter', () => {
            if (!running) startBtn.style.backgroundColor = '#cf3f30';
        });
        startBtn.addEventListener('mouseleave', () => {
            if (!running) startBtn.style.backgroundColor = '#e74c3c';
        });

        const stopBtn = document.createElement('button');
        stopBtn.type = 'button';
        stopBtn.textContent = '停止';
        Object.assign(stopBtn.style, {
            width: '56px',
            height: '34px',
            padding: '0 8px',
            backgroundColor: '#4b5563',
            color: '#fff',
            border: 'none',
            borderRadius: '8px',
            fontSize: '13px',
            fontWeight: '600',
            cursor: 'pointer',
            display: 'none',
        });
        actionRow.append(startBtn, stopBtn);

        const status = document.createElement('div');
        const freeCount = initialCatalog.freeChapters.length;
        const skipCount = initialCatalog.skippedChapters.length;
        if (freeCount > 0) {
            status.textContent = `就绪（${freeCount} 章免费` + (skipCount > 0 ? `，跳过 ${skipCount} VIP/锁` : '') + '）';
        } else {
            status.textContent = skipCount > 0 ? `未检测到免费章（共 ${skipCount} VIP/锁）` : '未检测到目录';
        }
        Object.assign(status.style, {
            color: '#9ca3af',
            fontSize: '11px',
            textAlign: 'center',
        });

        card.append(header, orderGroup, paramsBox, optionsBox, actionRow, status);
        wrapper.append(logEl, card, collapsedBtn);
        document.body.appendChild(wrapper);

        // 位置与拖拽逻辑
        let customPos = (settings.posLeft !== null && settings.posTop !== null)
            ? { left: settings.posLeft, top: settings.posTop }
            : null;

        function updateLogPlacement() {
            if (!customPos) {
                wrapper.style.alignItems = 'flex-start';
                if (wrapper.firstElementChild !== logEl) wrapper.insertBefore(logEl, wrapper.firstElementChild);
                return;
            }
            const rect = wrapper.getBoundingClientRect();
            const centerX = rect.left + rect.width / 2;
            const centerY = rect.top + rect.height / 2;
            wrapper.style.alignItems = centerX > window.innerWidth / 2 ? 'flex-end' : 'flex-start';
            if (centerY < window.innerHeight / 2) {
                if (wrapper.lastElementChild !== logEl) wrapper.appendChild(logEl);
            } else {
                if (wrapper.firstElementChild !== logEl) wrapper.insertBefore(logEl, wrapper.firstElementChild);
            }
        }

        function applyPosition(clamp = false) {
            if (!customPos) {
                wrapper.style.left = '20px';
                wrapper.style.bottom = '24px';
                wrapper.style.top = 'auto';
                wrapper.style.right = 'auto';
                updateLogPlacement();
                return;
            }
            let { left, top } = customPos;
            if (clamp) {
                const rect = wrapper.getBoundingClientRect();
                const maxLeft = Math.max(8, window.innerWidth - Math.max(rect.width, 80) - 8);
                const maxTop = Math.max(8, window.innerHeight - Math.max(rect.height, 40) - 8);
                left = Math.min(maxLeft, Math.max(8, left));
                top = Math.min(maxTop, Math.max(8, top));
                customPos = { left, top };
            }
            wrapper.style.left = `${Math.round(left)}px`;
            wrapper.style.top = `${Math.round(top)}px`;
            wrapper.style.bottom = 'auto';
            wrapper.style.right = 'auto';
            updateLogPlacement();
        }

        function resetPosition() {
            customPos = null;
            saveSettings({ posLeft: null, posTop: null });
            applyPosition(false);
        }

        let suppressCollapsedClick = false;
        function attachDrag(handle, { isCollapsedPill = false } = {}) {
            let dragging = false;
            let moved = false;
            let startX = 0;
            let startY = 0;
            let originLeft = 0;
            let originTop = 0;

            handle.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                if (!isCollapsedPill && headerActions.contains(e.target)) return;
                const rect = wrapper.getBoundingClientRect();
                dragging = true;
                moved = false;
                startX = e.clientX;
                startY = e.clientY;
                originLeft = rect.left;
                originTop = rect.top;
                try { handle.setPointerCapture(e.pointerId); } catch { /* ignore */ }
            });

            handle.addEventListener('pointermove', (e) => {
                if (!dragging) return;
                const dx = e.clientX - startX;
                const dy = e.clientY - startY;
                if (!moved && Math.hypot(dx, dy) > 4) moved = true;
                if (!moved) return;
                customPos = { left: originLeft + dx, top: originTop + dy };
                applyPosition(true);
            });

            const onPointerEnd = (e) => {
                if (!dragging) return;
                dragging = false;
                try { handle.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
                if (moved && customPos) {
                    saveSettings({ posLeft: Math.round(customPos.left), posTop: Math.round(customPos.top) });
                    if (isCollapsedPill) {
                        suppressCollapsedClick = true;
                        setTimeout(() => { suppressCollapsedClick = false; }, 50);
                    }
                }
            };

            handle.addEventListener('pointerup', onPointerEnd);
            handle.addEventListener('pointercancel', onPointerEnd);
        }

        attachDrag(header);
        attachDrag(collapsedBtn, { isCollapsedPill: true });
        header.addEventListener('dblclick', (e) => {
            if (headerActions.contains(e.target)) return;
            resetPosition();
        });
        window.addEventListener('resize', () => {
            if (customPos) applyPosition(true);
        });

        let isCollapsed = settings.collapsed;
        function applyCollapsed() {
            card.style.display = isCollapsed ? 'none' : 'flex';
            collapsedBtn.style.display = isCollapsed ? 'inline-block' : 'none';
            applyPosition(true);
        }
        applyCollapsed();

        collapseBtn.addEventListener('click', () => {
            isCollapsed = true;
            saveSettings({ collapsed: true });
            applyCollapsed();
        });
        collapsedBtn.addEventListener('click', () => {
            if (suppressCollapsedClick) return;
            isCollapsed = false;
            saveSettings({ collapsed: false });
            applyCollapsed();
        });

        // 控件持久化
        concurrencyInput.addEventListener('change', () => {
            const v = clampInt(concurrencyInput.value, 1, 3, DEFAULT_SETTINGS.concurrency);
            concurrencyInput.value = String(v);
            saveSettings({ concurrency: v });
        });
        batchInput.addEventListener('change', () => {
            const raw = batchInput.value.trim();
            if (!raw) {
                saveSettings({ batchSize: '' });
                return;
            }
            const v = parseInt(raw, 10);
            if (Number.isNaN(v) || v <= 0) {
                batchInput.value = '';
                saveSettings({ batchSize: '' });
            } else {
                batchInput.value = String(v);
                saveSettings({ batchSize: String(v) });
            }
        });
        startInput.addEventListener('change', () => {
            const v = clampInt(startInput.value, 1, 999999, 1);
            startInput.value = String(v);
            if (novelId) saveBookProgress(novelId, v);
        });
        retryCheckbox.addEventListener('change', () => {
            syncCooldownInputState();
            saveSettings({ retryOn429: retryCheckbox.checked });
        });
        cooldownInput.addEventListener('change', () => {
            const v = clampInt(cooldownInput.value, 5, 600, DEFAULT_SETTINGS.cooldown429Sec);
            cooldownInput.value = String(v);
            saveSettings({ cooldown429Sec: v });
        });
        slowdownCheckbox.addEventListener('change', () => {
            saveSettings({ autoSlowdownOn429: slowdownCheckbox.checked });
        });
        noteCheckbox.addEventListener('change', () => {
            saveSettings({ includeAuthorNote: noteCheckbox.checked });
        });

        // 导出状态与防误关
        let running = false;
        let abortController = null;
        let resetTimer = null;

        function onBeforeUnload(e) {
            e.preventDefault();
            e.returnValue = '小说正在导出中，确定要离开页面吗？';
            return e.returnValue;
        }

        logEl.addEventListener('click', () => {
            if (!running) logEl.style.display = 'none';
        });

        logToggleBtn.addEventListener('click', () => {
            if (logEl.style.display !== 'none') {
                logEl.style.display = 'none';
                return;
            }
            if (!logEl.textContent.trim()) {
                logEl.textContent = loadLastLog() || '暂无下载日志记录（点击此日志框可关闭）';
            }
            logEl.style.display = 'block';
            updateLogPlacement();
            logEl.scrollTop = logEl.scrollHeight;
        });

        stopBtn.addEventListener('click', () => {
            if (abortController && !abortController.signal.aborted) {
                abortController.abort();
                stopBtn.disabled = true;
                stopBtn.textContent = '...';
            }
        });

        function setControlsDisabled(disabled) {
            concurrencyInput.disabled = disabled;
            startInput.disabled = disabled;
            batchInput.disabled = disabled;
            retryCheckbox.disabled = disabled;
            cooldownInput.disabled = disabled || !retryCheckbox.checked;
            slowdownCheckbox.disabled = disabled;
            noteCheckbox.disabled = disabled;
            orderOptions.forEach(({ value }) => { orderButtons[value].disabled = disabled; });
            startBtn.disabled = disabled;
            startBtn.style.opacity = disabled ? '0.85' : '1';
            stopBtn.style.display = disabled ? 'inline-block' : 'none';
            stopBtn.disabled = false;
            stopBtn.textContent = '停止';
        }

        async function run() {
            if (running) return;
            if (resetTimer) {
                clearTimeout(resetTimer);
                resetTimer = null;
            }

            const concurrency = clampInt(concurrencyInput.value, 1, 3, DEFAULT_SETTINGS.concurrency);
            const startChapter = clampInt(startInput.value, 1, 999999, 1);
            const rawBatch = batchInput.value.trim();
            const batchSize = rawBatch ? Math.max(0, parseInt(rawBatch, 10) || 0) : 0;
            const includeAuthorNote = noteCheckbox.checked;
            const retryOn429 = retryCheckbox.checked;
            const cooldown429Sec = clampInt(cooldownInput.value, 5, 600, DEFAULT_SETTINGS.cooldown429Sec);
            const autoSlowdownOn429 = slowdownCheckbox.checked;

            concurrencyInput.value = String(concurrency);
            startInput.value = String(startChapter);
            batchInput.value = batchSize > 0 ? String(batchSize) : '';
            cooldownInput.value = String(cooldown429Sec);
            saveSettings({
                order: currentOrder,
                concurrency,
                batchSize: batchInput.value,
                includeAuthorNote,
                retryOn429,
                cooldown429Sec,
                autoSlowdownOn429,
            });

            running = true;
            abortController = new AbortController();
            window.addEventListener('beforeunload', onBeforeUnload);
            setControlsDisabled(true);
            startBtn.textContent = '⏳ 准备中...';
            logEl.style.display = 'block';
            logEl.textContent = '';
            updateLogPlacement();

            const logs = [];
            const log = (msg) => {
                logs.push(msg);
                logEl.textContent = logs.join('\n');
                logEl.scrollTop = logEl.scrollHeight;
                console.log('[JJWXC-TXT]', msg);
            };
            const setProgress = (done, total) => {
                startBtn.textContent = `⏳ ${done}/${total}`;
                status.textContent = `抓取中 ${done}/${total}`;
            };
            const setStatus = (text) => {
                startBtn.textContent = text;
                status.textContent = text;
            };

            try {
                const result = await runExport({
                    order: currentOrder,
                    concurrency,
                    startChapter,
                    batchSize,
                    includeAuthorNote,
                    retryOn429,
                    cooldown429Sec,
                    autoSlowdownOn429,
                    signal: abortController.signal,
                    onLog: log,
                    onProgress: setProgress,
                    onStatus: setStatus,
                });
                startBtn.textContent = '✅ 完成';
                status.textContent = `完成（${result.fetchedCount} 章` + (result.failedCount > 0 ? `，异常 ${result.failedCount}` : '') + '）';

                if (batchSize > 0 && result.hasMore) {
                    startInput.value = String(result.nextStart);
                    saveBookProgress(novelId, result.nextStart);
                    log(`📌 已记忆进度并自动顺延至第 ${result.nextStart} 章，可直接点击继续下一批。`);
                } else if (!result.hasMore && loadBookProgress(novelId) > 1) {
                    saveBookProgress(novelId, 1);
                    startInput.value = '1';
                    log('🎉 已到达本系列末尾，下次起始进度已重置为第 1 章。');
                }
            } catch (err) {
                if (isAbortError(err)) {
                    log('⏹ 已手动停止导出\n（点击此日志框可关闭）');
                    startBtn.textContent = '⏹ 已停止';
                    status.textContent = '已手动停止';
                } else {
                    console.error(err);
                    log('❌ ' + err.message + '\n（点击此日志框可关闭）');
                    startBtn.textContent = '❌ 失败';
                    status.textContent = err.message;
                }
            } finally {
                if (logs.length > 0) saveLastLog(logs.join('\n'));
                running = false;
                abortController = null;
                window.removeEventListener('beforeunload', onBeforeUnload);
                setControlsDisabled(false);
                startBtn.style.backgroundColor = '#e74c3c';
                resetTimer = setTimeout(() => {
                    startBtn.textContent = '⬇ 开始导出';
                    resetTimer = null;
                }, 2500);
            }
        }

        startBtn.addEventListener('click', run);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', injectPanel);
    } else {
        injectPanel();
    }
})();
