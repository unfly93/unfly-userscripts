// ==UserScript==
// @name         One-click download of Pixiv series novels
// @name:zh-CN   Pixiv 系列小说一键打包下载（TXT）
// @namespace    https://greasyfork.org/users/100108
// @version      1.5
// @description  Batch-downloads all accessible chapters of a Pixiv novel series as a single UTF-8 TXT file with normal, reverse, or auto-sorted order. Fork of DreamNya's script (GF #448366).
// @description:zh-CN  一键并发抓取 Pixiv 系列小说全部可访问章节并导出为 UTF-8 TXT，支持正序、倒序与按章节编号自动排序。基于 DreamNya 原作 (GF #448366) 修改。
// @author       unfly
// @match        https://www.pixiv.net/novel/series/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=pixiv.net
// @homepageURL  https://github.com/unfly93/unfly-userscripts
// @supportURL   https://github.com/unfly93/unfly-userscripts/issues
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM_download
// @connect      pixiv.net
// @license      MIT
// ==/UserScript==
//
// Copyright (c) DreamNya (original script: https://greasyfork.org/scripts/448366)
// Modified by unfly (https://github.com/unfly93/unfly-userscripts)
// Licensed under the MIT License (see LICENSES/MIT.txt).

// ===== 配置 =====
const CONCURRENCY = 3
const REQUEST_DELAY = 150
const MAX_RETRIES = 2

// ===== 工具函数 =====
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function safeJsonParse(text) {
	try {
		return JSON.parse(text)
	} catch {
		return null
	}
}

async function GMget(url, retries = MAX_RETRIES) {
	for (let attempt = 0; attempt <= retries; attempt++) {
		try {
			const res = await new Promise((resolve, reject) => {
				GM_xmlhttpRequest({
					method: "GET",
					url: url,
					timeout: 15000,
					onload: resolve,
					onerror: () => reject(new Error(`网络请求失败: ${url}`)),
					ontimeout: () => reject(new Error(`请求超时: ${url}`))
				})
			})
			if (res.status === 429 && attempt < retries) {
				await sleep(1500 * (attempt + 1))
				continue
			}
			return res
		} catch (err) {
			if (attempt === retries) throw err
			await sleep(1500)
		}
	}
}

async function mapWithConcurrency(items, limit, asyncFn) {
	const results = new Array(items.length)
	let cursor = 0
	async function worker() {
		while (cursor < items.length) {
			const i = cursor++
			results[i] = await asyncFn(items[i], i)
			if (REQUEST_DELAY > 0 && cursor < items.length) {
				await sleep(REQUEST_DELAY)
			}
		}
	}
	await Promise.all(Array.from({ length: limit }, worker))
	return results
}

function getSeriesID() {
	const match = location.pathname.match(/^\/novel\/series\/(\d+)/)
	return match ? match[1] : null
}

function cleanPixivContent(text) {
	return text
		.replace(/\[newpage\]/gi, "\n\n")
		.replace(/\[chapter:([^\]]+)\]/gi, "\n$1\n")
		.replace(/\[\[rb:([^>\]]+?)\s*>\s*[^\]]+\]\]/gi, "$1")
		.replace(/\[\[jumpuri:([^>\]]+?)\s*>\s*[^\]]+\]\]/gi, "$1")
		.replace(/\n{3,}/g, "\n\n")
		.trim()
}

// ===== 数据获取（全部走 API） =====
async function getSeriesInfo(ID) {
	const res = await GMget(`https://www.pixiv.net/ajax/novel/series/${ID}`)
	const data = safeJsonParse(res.responseText)
	if (res.status !== 200 || !data || !data.body) {
		throw new Error(`获取系列信息失败 (HTTP ${res.status}): ${data?.message || '响应异常'}`)
	}
	return data.body
}

async function getCharpterList(ID) {
	const res = await GMget(`https://www.pixiv.net/ajax/novel/series/${ID}/content_titles`)
	const data = safeJsonParse(res.responseText)
	if (res.status !== 200 || !data || !data.body) {
		throw new Error(`获取章节列表失败 (HTTP ${res.status}): ${data?.message || '响应异常'}`)
	}
	return data.body
}

async function getCharpterContent(charpter) {
	const res = await GMget(`https://www.pixiv.net/ajax/novel/${charpter.id}`)
	const data = safeJsonParse(res.responseText)
	if (res.status !== 200 || !data) {
		throw new Error(`请求章节 ${charpter.id} 失败 (HTTP ${res.status})`)
	}
	const body = data.body
	if (!body || !body.content) {
		throw new Error(`章节 ${charpter.id} 无内容（可能无权限或已删除）`)
	}
	return charpter.title + "\n" + cleanPixivContent(body.content)
}

// ===== 自动排序 =====
// 返回值：{ rank, num }
//   rank: 分组。0 = 无编号（序章/番外，排最前），1 = 有编号（按 num 数值排），2 = 完全识别不出（兜底放最后）
// 排序优先级：rank 小的在前；同 rank 时按 num 升序；num 相同按原标题字典序
function sortKey(title) {
	const normalized = title.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
	let m

	// ① 开头数字： "1 xxx" / "01. xxx" / "1、xxx" / "#1 xxx"
	m = normalized.match(/^\s*#?(\d+)(?:[\s.、:：\-]|$)/)
	if (m) return { rank: 1, num: parseInt(m[1], 10) }

	// ② 第N章/话/卷/回： "第3章" / "第 12 话"
	m = normalized.match(/第\s*(\d+)\s*[话章节卷回]/)
	if (m) return { rank: 1, num: parseInt(m[1], 10) }

	// ③ Ep.N / ep N / #N
	m = normalized.match(/(?:Ep\.?|#)\s*(\d+)/i)
	if (m) return { rank: 1, num: parseInt(m[1], 10) }

	// ④ 无编号（序章/番外/前言/序/外传/特典等）：归为最前分组
	if (/序|前章|前言|序盘|外传|番外|特典|prologue|prolog|introduction/i.test(normalized)) {
		return { rank: 0, num: 0 }
	}

	// 兜底：无法识别，放最后
	return { rank: 2, num: 0 }
}

// ===== 主流程 =====
// order: 'normal' | 'reverse' | 'auto'
async function runDownload(seriesID, { order = 'normal', onLog, onProgress } = {}) {
	const orderText = { normal: '正序', reverse: '倒序', auto: '自动排序（按标题数字，序章在前）' }
	onLog?.(`模式：${orderText[order]}`)

	onLog?.("正在获取系列信息...")
	const info = await getSeriesInfo(seriesID)
	const novelName = info.title
	onLog?.(`系列：${novelName}（共 ${info.total} 章）`)

	onLog?.("正在获取章节列表...")
	const charpters = await getCharpterList(seriesID)
	onLog?.(`实际可列章节：${charpters.length}`)

	let tasks = charpters
		.map((c) => ({ c }))
		.filter(({ c }) => c.available === true)

	if (order === 'reverse') {
		tasks.reverse()
	} else if (order === 'auto') {
		tasks.forEach(t => { t.key = sortKey(t.c.title) })
		tasks.sort((a, b) => {
			if (a.key.rank !== b.key.rank) return a.key.rank - b.key.rank
			if (a.key.num !== b.key.num) return a.key.num - b.key.num
			return a.c.title.localeCompare(b.c.title)
		})
		const grouped = tasks.reduce((acc, t) => {
			acc[t.key.rank] = (acc[t.key.rank] || 0) + 1
			return acc
		}, {})
		onLog?.(
			`自动排序：${grouped[0] || 0} 个无编号（序章/番外，置顶）+ ${grouped[1] || 0} 个编号章节` +
			(grouped[2] ? ` + ${grouped[2]} 个未识别（置底）` : '')
		)
	}

	onLog?.(`有权限章节：${tasks.length}，开始并发抓取（并发 ${CONCURRENCY}）...`)

	let done = 0
	let failedCount = 0
	const contents = await mapWithConcurrency(tasks, CONCURRENCY, async ({ c }) => {
		try {
			const text = await getCharpterContent(c)
			done++
			onProgress?.(done, tasks.length)
			return text
		} catch (err) {
			failedCount++
			done++
			onProgress?.(done, tasks.length)
			onLog?.(`⚠️ 跳过失败章节：${c.title} (${err.message})`)
			return `${c.title}\n[抓取失败：${err.message}]`
		}
	})

	const allText = contents.join("\n\n")

	onLog?.("正在导出文件...")
	const suffixMap = { normal: `${contents.length}章`, reverse: `倒序-${contents.length}章`, auto: `自动排序-${contents.length}章` }
	const safeName = novelName.replace(/[\\/:*?"<>|]/g, '_')
	const filename = `${safeName}（${suffixMap[order]}）.txt`
	const blobUrl = URL.createObjectURL(new Blob([allText], { type: "text/plain;charset=utf-8" }))
	const revoke = () => setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)

	GM_download({
		url: blobUrl,
		name: filename,
		onload: revoke,
		onerror: revoke,
		ontimeout: revoke
	})

	const failNote = failedCount > 0 ? `（其中 ${failedCount} 章抓取失败已占位）` : ''
	onLog?.(`✅ 完成！共导出 ${contents.length} 章${failNote} → ${filename}\n（点击此日志框可关闭）`)
}

// ===== UI =====
(function addButton() {
	const container = document.createElement('div')
	Object.assign(container.style, {
		position: 'fixed',
		right: '20px',
		bottom: '40px',
		zIndex: '99999',
		display: 'flex',
		flexDirection: 'column',
		gap: '10px'
	})

	function createBtn(text, title, bgColor) {
		const b = document.createElement('button')
		b.textContent = text
		b.title = title
		Object.assign(b.style, {
			padding: '12px 22px',
			backgroundColor: bgColor,
			color: '#fff',
			border: 'none',
			borderRadius: '30px',
			fontSize: '15px',
			fontWeight: 'bold',
			cursor: 'pointer',
			boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
			transition: 'background 0.2s'
		})
		return b
	}

	const btnNormal = createBtn('⬇ 下载小说', '正序下载全部章节', '#0096fa')
	const btnReverse = createBtn('⬇ 倒序下载', '倒序下载全部章节', '#f0503e')
	const btnAuto = createBtn('🔢 自动排序下载', '按标题数字排序，序章/番外置顶', '#7e57c2')

	btnNormal.addEventListener('mouseenter', () => { btnNormal.style.backgroundColor = '#007ad9' })
	btnNormal.addEventListener('mouseleave', () => { btnNormal.style.backgroundColor = '#0096fa' })
	btnReverse.addEventListener('mouseenter', () => { btnReverse.style.backgroundColor = '#d9442f' })
	btnReverse.addEventListener('mouseleave', () => { btnReverse.style.backgroundColor = '#f0503e' })
	btnAuto.addEventListener('mouseenter', () => { btnAuto.style.backgroundColor = '#6a48ad' })
	btnAuto.addEventListener('mouseleave', () => { btnAuto.style.backgroundColor = '#7e57c2' })

	container.appendChild(btnNormal)
	container.appendChild(btnReverse)
	container.appendChild(btnAuto)
	document.body.appendChild(container)

	const logEl = document.createElement('div')
	logEl.title = '下载完成后点击可关闭'
	Object.assign(logEl.style, {
		position: 'fixed',
		right: '20px',
		bottom: '180px',
		width: '340px',
		maxHeight: '40vh',
		overflowY: 'auto',
		zIndex: '99998',
		padding: '10px 12px',
		backgroundColor: 'rgba(0,0,0,0.85)',
		color: '#0f0',
		borderRadius: '8px',
		fontSize: '12px',
		fontFamily: 'monospace',
		lineHeight: '1.5',
		display: 'none',
		whiteSpace: 'pre-wrap',
		wordBreak: 'break-all',
		cursor: 'pointer'
	})
	document.body.appendChild(logEl)

	let running = false
	let activeBtn = null

	logEl.addEventListener('click', () => {
		if (!running) logEl.style.display = 'none'
	})

	async function handleDownload(order) {
		if (running) return
		const seriesID = getSeriesID()
		if (!seriesID) {
			alert('未识别到系列小说ID，请确认当前页面是 Pixiv 系列小说页面')
			return
		}

		running = true
		activeBtn = order === 'reverse' ? btnReverse : (order === 'auto' ? btnAuto : btnNormal)
		btnNormal.disabled = btnReverse.disabled = btnAuto.disabled = true
		logEl.style.display = 'block'
		logEl.textContent = ''
		const logs = []
		const log = (msg) => {
			logs.push(msg)
			logEl.textContent = logs.join('\n')
			logEl.scrollTop = logEl.scrollHeight
			console.log('[PixivNovel]', msg)
		}
		const setProgress = (done, total) => {
			if (activeBtn) activeBtn.innerHTML = `⏳ ${done}/${total}`
		}

		try {
			await runDownload(seriesID, { order, onLog: log, onProgress: setProgress })
			if (activeBtn) activeBtn.textContent = '✅ 完成'
		} catch (err) {
			console.error(err)
			log('❌ ' + err.message + '\n（点击此日志框可关闭）')
			if (activeBtn) activeBtn.textContent = '❌ 失败'
			setTimeout(() => alert('下载失败：' + err.message), 100)
		} finally {
			running = false
			activeBtn = null
			btnNormal.disabled = btnReverse.disabled = btnAuto.disabled = false
			setTimeout(() => {
				btnNormal.innerHTML = '⬇ 下载小说'
				btnReverse.innerHTML = '⬇ 倒序下载'
				btnAuto.innerHTML = '🔢 自动排序下载'
			}, 2500)
		}
	}

	btnNormal.addEventListener('click', () => handleDownload('normal'))
	btnReverse.addEventListener('click', () => handleDownload('reverse'))
	btnAuto.addEventListener('click', () => handleDownload('auto'))
})()
