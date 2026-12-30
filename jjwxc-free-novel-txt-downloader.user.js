// ==UserScript==
// @name         JJWXC Free Novel TXT Downloader (Lite, No VIP)
// @name:zh-CN   晋江免费小说 TXT 下载器 (轻量版·不支持VIP)
// @namespace    https://greasyfork.org/users/100108
// @version      1.3.2
// @description  Lightweight exporter for JJWXC free/public chapters as clean UTF-8 TXT (optional author notes, no VIP chapters). Fork of humanalergy's script (GF #596163, published under MIT with author permission).
// @description:zh-CN  轻量抓取晋江免费/公众章节并导出为干净排版的 UTF-8 TXT（可选作者有话说，不支持 VIP 章节）。基于 humanalergy 原作 (GF #596163) 修改，已获作者同意按 MIT 发布。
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

    const DELAY_MS = 1200;
    const MAX_RETRY = 2;

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

    function getFreeChapters() {
        const chapters = [];
        const seen = new Set();
        const scope = document.querySelector('#oneboolt') || document;
        const links = Array.from(scope.querySelectorAll('a[href*="chapterid="]'));

        for (const a of links) {
            const href = a.getAttribute('href');
            if (!href || !href.includes('novelid=')) continue;

            const tr = a.closest('tr');
            if (tr) {
                const trText = tr.textContent || '';
                const isVipOrLocked =
                    /\[\s*VIP\s*\]/i.test(trText) ||
                    /\[\s*锁\s*\]/.test(trText) ||
                    Boolean(tr.querySelector('img[src*="vip"], img[src*="lock"]'));
                if (isVipOrLocked) continue;
            }

            const url = normalizeUrl(href);
            const title = (a.textContent || '').replace(/\s+/g, ' ').trim();
            if (!url || !title || seen.has(url)) continue;
            seen.add(url);
            chapters.push({ title, url });
        }
        return chapters;
    }

    function fetchHtmlGM(url) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url,
                responseType: 'arraybuffer',
                headers: { Referer: location.href },
                onload: (res) => {
                    let html = '';
                    if (res.response) {
                        try {
                            html = new TextDecoder('gb18030').decode(res.response);
                        } catch {
                            html = new TextDecoder('gbk', { fatal: false }).decode(res.response);
                        }
                    } else {
                        html = res.responseText || '';
                    }
                    resolve({ status: res.status, finalUrl: res.finalUrl || url, html });
                },
                onerror: (err) => reject(new Error(err?.error || 'GM_xmlhttpRequest error')),
                ontimeout: () => reject(new Error('timeout')),
            });
        });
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

    async function fetchChapterWithRetry(ch, idx, includeAuthorNote) {
        for (let attempt = 0; attempt <= MAX_RETRY; attempt++) {
            try {
                const { status, finalUrl, html } = await fetchHtmlGM(ch.url);
                const parsed = parseChapterText(html, includeAuthorNote);

                if (status >= 400 || !parsed.ok) {
                    const preview = html.replace(/\s+/g, ' ').slice(0, 140);
                    return [
                        `\n\n====================`,
                        `#${idx + 1} ${ch.title} [HTTP ${status} | ok=${parsed.ok} | fallback=${parsed.usedFallback} | fontCipher=${parsed.hasFontCipher}]`,
                        `url: ${ch.url}`,
                        `finalUrl: ${finalUrl}`,
                        `pageTitle: ${parsed.pageTitle}`,
                        `preview: ${preview}`,
                        `====================\n`,
                    ].join('\n');
                }

                const note = parsed.hasFontCipher ? ' [含字体加密]' : '';
                return `\n\n====================\n#${idx + 1} ${ch.title}${note}\n====================\n\n${parsed.text}`;
            } catch (err) {
                if (attempt === MAX_RETRY) {
                    return `\n\n====================\n#${idx + 1} ${ch.title} [失败: ${err.message}]\n====================\n\n${ch.url}\n`;
                }
                await sleep(1200 * (attempt + 1));
            }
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

    function injectPanel() {
        if (document.getElementById('jj-txt-panel')) return;

        const initialCount = getFreeChapters().length;

        const panel = document.createElement('div');
        panel.id = 'jj-txt-panel';
        Object.assign(panel.style, {
            position: 'fixed',
            right: '20px',
            bottom: '24px',
            zIndex: '2147483647',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            padding: '10px',
            borderRadius: '12px',
            background: '#1f242d',
            color: '#fff',
            boxShadow: '0 6px 20px rgba(0,0,0,0.3)',
            font: '13px/1.35 system-ui, sans-serif',
            minWidth: '175px',
        });

        const noteLabel = document.createElement('label');
        Object.assign(noteLabel.style, {
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '12px',
            color: '#e2e8f0',
            cursor: 'pointer',
            userSelect: 'none',
        });
        const noteCheckbox = document.createElement('input');
        noteCheckbox.type = 'checkbox';
        noteCheckbox.checked = true;
        noteLabel.append(noteCheckbox, '包含作者有话说');

        const allBtn = document.createElement('button');
        allBtn.id = 'jj-txt-all';
        allBtn.textContent = '导出全部免费 TXT';
        Object.assign(allBtn.style, {
            padding: '8px 12px',
            border: '0',
            borderRadius: '8px',
            background: '#e74c3c',
            color: '#fff',
            fontWeight: '600',
            cursor: 'pointer',
        });

        const status = document.createElement('div');
        status.textContent = initialCount > 0 ? `就绪（${initialCount} 章免费）` : '未检测到目录';
        status.style.color = '#cbd5e1';
        status.style.fontSize = '12px';

        panel.append(allBtn, noteLabel, status);
        document.body.appendChild(panel);

        async function run() {
            const chapters = getFreeChapters();
            if (!chapters.length) {
                status.textContent = '未识别到免费章节';
                return;
            }

            const book = getBookInfo();
            const includeAuthorNote = noteCheckbox.checked;

            allBtn.disabled = noteCheckbox.disabled = true;
            const chunks = [
                `${book.title} - ${book.author}\n来源: ${location.href}\n章节数: ${chapters.length}\n`,
            ];
            if (book.intro) chunks.push(`\n简介：\n${book.intro}\n`);

            for (let i = 0; i < chapters.length; i++) {
                status.textContent = `抓取 ${i + 1}/${chapters.length}：${chapters[i].title.slice(0, 10)}`;
                chunks.push(await fetchChapterWithRetry(chapters[i], i, includeAuthorNote));
                if (i < chapters.length - 1) {
                    await sleep(DELAY_MS + Math.random() * 400);
                }
            }

            downloadTxt(`${cleanFileName(book.title)} - ${cleanFileName(book.author)}.txt`, chunks.join(''));
            status.textContent = `完成（${chapters.length} 章）`;
            allBtn.disabled = noteCheckbox.disabled = false;
        }

        allBtn.addEventListener('click', run);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', injectPanel);
    } else {
        injectPanel();
    }
})();
