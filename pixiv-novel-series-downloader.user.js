// ==UserScript==
// @name         One-click download of Pixiv series novels
// @name:zh-CN   Pixiv 系列小说一键打包下载（TXT）
// @namespace    https://greasyfork.org/users/100108
// @version      1.7
// @description  Batch-downloads all accessible chapters of a Pixiv novel series as a single UTF-8 TXT file with normal, reverse, or auto-sorted order. Supports SPA navigation, batch slicing with per-series progress memory, optional illustration download, configurable concurrency, HTTP 429 cooldown/slowdown toggles, and draggable panel. Fork of DreamNya's script (GF #448366).
// @description:zh-CN  一键并发抓取 Pixiv 系列小说可访问章节并导出为 UTF-8 TXT，支持正序/倒序/按章号排序（含中文数字及前中后篇）、SPA 路由识别、分批下载与按系列记忆进度、可选插图同步下载与标记保留、并发数与 HTTP 429 冷却重试/自动降速开关、不可访问章节提示及可拖拽记忆面板。基于 DreamNya 原作 (GF #448366) 修改。
// @author       unfly
// @match        https://www.pixiv.net/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=pixiv.net
// @homepageURL  https://github.com/unfly93/unfly-userscripts
// @supportURL   https://github.com/unfly93/unfly-userscripts/issues
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM_download
// @grant        window.onurlchange
// @connect      pixiv.net
// @connect      i.pximg.net
// @license      MIT
// ==/UserScript==
//
// Copyright (c) DreamNya (original script: https://greasyfork.org/scripts/448366)
// Modified by unfly (https://github.com/unfly93/unfly-userscripts)
// Licensed under the MIT License (see LICENSES/MIT.txt).

// ===== 配置 =====
const BASE_REQUEST_DELAY = 400
const SLOWDOWN_STEP_MS = 400
const MAX_REQUEST_DELAY = 2000
const MAX_NETWORK_RETRIES = 2
const MAX_429_RETRIES = 5
const SETTINGS_KEY = 'pixiv_novel_dl_settings_v1'
const PROGRESS_KEY = 'pixiv_novel_dl_progress_v1'
const LAST_LOG_KEY = 'pixiv_novel_dl_last_log_v1'
const MAX_LAST_LOG_CHARS = 50000
const MAX_PROGRESS_ENTRIES = 200
const DEFAULT_SETTINGS = {
	order: 'normal',
	concurrency: 2,
	batchSize: '',
	retryOn429: true,
	cooldown429Sec: 30,
	autoSlowdownOn429: true,
	downloadImages: false,
	collapsed: false,
	posLeft: null,
	posTop: null
}

// ===== 设置与进度持久化 =====
function clampInt(val, min, max, fallback) {
	const n = parseInt(val, 10)
	if (Number.isNaN(n)) return fallback
	return Math.min(max, Math.max(min, n))
}

function normalizePos(val) {
	if (val === null || val === undefined || val === '') return null
	const n = Number(val)
	return Number.isFinite(n) ? Math.round(n) : null
}

function normalizeSettings(raw) {
	const s = { ...DEFAULT_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) }
	if (!['normal', 'reverse', 'auto'].includes(s.order)) {
		s.order = DEFAULT_SETTINGS.order
	}
	s.concurrency = clampInt(s.concurrency, 1, 5, DEFAULT_SETTINGS.concurrency)
	s.cooldown429Sec = clampInt(s.cooldown429Sec, 5, 600, DEFAULT_SETTINGS.cooldown429Sec)
	s.retryOn429 = Boolean(s.retryOn429)
	s.autoSlowdownOn429 = Boolean(s.autoSlowdownOn429)
	s.downloadImages = Boolean(s.downloadImages)
	s.collapsed = Boolean(s.collapsed)
	s.posLeft = normalizePos(s.posLeft)
	s.posTop = normalizePos(s.posTop)
	if (s.batchSize === '' || s.batchSize === null || s.batchSize === undefined) {
		s.batchSize = ''
	} else {
		const b = parseInt(s.batchSize, 10)
		s.batchSize = Number.isNaN(b) || b <= 0 ? '' : String(b)
	}
	return s
}

function loadSettings() {
	try {
		const raw = localStorage.getItem(SETTINGS_KEY)
		if (!raw) return { ...DEFAULT_SETTINGS }
		return normalizeSettings(JSON.parse(raw))
	} catch {
		return { ...DEFAULT_SETTINGS }
	}
}

function saveSettings(partial) {
	const next = normalizeSettings({ ...loadSettings(), ...partial })
	try {
		localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
	} catch {
		// 忽略隐私模式或配额限制导致的写入失败
	}
	return next
}

function loadAllProgress() {
	try {
		const raw = localStorage.getItem(PROGRESS_KEY)
		const parsed = raw ? JSON.parse(raw) : {}
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
	} catch {
		return {}
	}
}

function loadSeriesProgress(seriesID) {
	if (!seriesID) return 1
	const all = loadAllProgress()
	const val = parseInt(all[seriesID], 10)
	return Number.isNaN(val) || val < 1 ? 1 : val
}

function saveSeriesProgress(seriesID, startChapter) {
	if (!seriesID) return
	const all = loadAllProgress()
	const safeStart = clampInt(startChapter, 1, 999999, 1)
	if (safeStart <= 1) {
		delete all[seriesID]
	} else {
		delete all[seriesID]
		all[seriesID] = safeStart
		const keys = Object.keys(all)
		while (keys.length > MAX_PROGRESS_ENTRIES) {
			delete all[keys.shift()]
		}
	}
	try {
		localStorage.setItem(PROGRESS_KEY, JSON.stringify(all))
	} catch {
		// 忽略写入失败
	}
}

function loadLastLog() {
	try {
		const raw = localStorage.getItem(LAST_LOG_KEY)
		return typeof raw === 'string' ? raw : ''
	} catch {
		return ''
	}
}

function saveLastLog(text) {
	try {
		const str = String(text || '')
		const trimmed = str.length > MAX_LAST_LOG_CHARS ? str.slice(-MAX_LAST_LOG_CHARS) : str
		localStorage.setItem(LAST_LOG_KEY, trimmed)
	} catch {
		// 忽略写入失败
	}
}

// ===== 工具函数 =====
function createAbortError() {
	const err = new Error('已手动停止下载')
	err.name = 'AbortError'
	return err
}

function isAbortError(err) {
	return Boolean(err && err.name === 'AbortError')
}

function sleep(ms, signal) {
	if (signal?.aborted) return Promise.reject(createAbortError())
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			if (signal) signal.removeEventListener('abort', onAbort)
			resolve()
		}, ms)
		function onAbort() {
			clearTimeout(timer)
			reject(createAbortError())
		}
		if (signal) {
			signal.addEventListener('abort', onAbort, { once: true })
		}
	})
}

function safeJsonParse(text) {
	try {
		return JSON.parse(text)
	} catch {
		return null
	}
}

function parseRetryAfterSeconds(responseHeaders) {
	if (!responseHeaders || typeof responseHeaders !== 'string') return null
	const match = responseHeaders.match(/^retry-after:\s*(\d+)\s*$/im)
	if (!match) return null
	const sec = parseInt(match[1], 10)
	return Number.isNaN(sec) || sec <= 0 ? null : sec
}

function createCooldownGate() {
	let until = 0
	let lastLoggedUntil = 0

	async function waitIfCooling(signal) {
		while (Date.now() < until) {
			const remainMs = until - Date.now()
			await sleep(Math.min(500, remainMs), signal)
		}
	}

	async function triggerCooldown(seconds, onLog, onStatus, signal) {
		const target = Date.now() + seconds * 1000
		if (target > until) {
			until = target
		}
		if (until > lastLoggedUntil) {
			lastLoggedUntil = until
			const totalSec = Math.max(1, Math.ceil((until - Date.now()) / 1000))
			onLog?.(`⏳ 触发 HTTP 429 限速，全局冷却 ${totalSec} 秒后自动重试...`)
		}
		while (Date.now() < until) {
			const remainMs = until - Date.now()
			const remainSec = Math.max(1, Math.ceil(remainMs / 1000))
			onStatus?.(`⏳ 冷却 ${remainSec}s`)
			await sleep(Math.min(1000, remainMs), signal)
		}
	}

	function isCooling() {
		return Date.now() < until
	}

	return { waitIfCooling, triggerCooldown, isCooling }
}

function createRateState(autoSlowdownOn429, onLog) {
	let delayMs = BASE_REQUEST_DELAY
	let lastBumpAt = 0

	return {
		getDelayMs() {
			return delayMs
		},
		on429() {
			if (!autoSlowdownOn429) return
			const now = Date.now()
			// 3 秒窗口内合并同一波并发 429，避免一次性连升多档
			if (now - lastBumpAt < 3000) return
			if (delayMs >= MAX_REQUEST_DELAY) return
			lastBumpAt = now
			delayMs = Math.min(MAX_REQUEST_DELAY, delayMs + SLOWDOWN_STEP_MS)
			onLog?.(`🐢 触发 429，请求间隔已自动降速至 ${delayMs}ms`)
		}
	}
}

async function GMget(url, opts = {}) {
	const {
		retryOn429 = true,
		cooldown429Sec = DEFAULT_SETTINGS.cooldown429Sec,
		cooldownGate = null,
		rateState = null,
		onLog = null,
		onStatus = null,
		signal = null,
		responseType = null,
		headers = null
	} = opts

	let networkAttempt = 0
	let rateLimitAttempt = 0

	while (true) {
		if (signal?.aborted) throw createAbortError()
		if (cooldownGate) await cooldownGate.waitIfCooling(signal)

		try {
			const res = await new Promise((resolve, reject) => {
				let settled = false
				let req = null
				const onAbort = () => {
					if (settled) return
					settled = true
					try { req?.abort?.() } catch { /* ignore */ }
					reject(createAbortError())
				}
				if (signal) {
					if (signal.aborted) {
						reject(createAbortError())
						return
					}
					signal.addEventListener('abort', onAbort, { once: true })
				}
				const cleanup = () => {
					if (signal) signal.removeEventListener('abort', onAbort)
				}
				const reqConfig = {
					method: "GET",
					url: url,
					timeout: 20000,
					onload: (r) => {
						if (settled) return
						settled = true
						cleanup()
						resolve(r)
					},
					onerror: () => {
						if (settled) return
						settled = true
						cleanup()
						reject(new Error(`网络请求失败: ${url}`))
					},
					ontimeout: () => {
						if (settled) return
						settled = true
						cleanup()
						reject(new Error(`请求超时: ${url}`))
					}
				}
				if (responseType) reqConfig.responseType = responseType
				if (headers) reqConfig.headers = headers
				req = GM_xmlhttpRequest(reqConfig)
			})

			if (res.status === 429) {
				rateState?.on429?.()
				if (!retryOn429) return res
				if (rateLimitAttempt < MAX_429_RETRIES) {
					rateLimitAttempt++
					const retryAfterSec = parseRetryAfterSeconds(res.responseHeaders) || 0
					const waitSec = Math.max(cooldown429Sec, retryAfterSec)
					if (cooldownGate) {
						await cooldownGate.triggerCooldown(waitSec, onLog, onStatus, signal)
					} else {
						onLog?.(`⏳ 触发 HTTP 429 限速，冷却 ${waitSec} 秒后自动重试...`)
						await sleep(waitSec * 1000, signal)
					}
					continue
				}
				return res
			}
			return res
		} catch (err) {
			if (isAbortError(err) || signal?.aborted) throw createAbortError()
			if (networkAttempt >= MAX_NETWORK_RETRIES) throw err
			networkAttempt++
			await sleep(1500, signal)
		}
	}
}

async function mapWithConcurrency(items, limit, asyncFn, signal, getDelayMs) {
	const results = new Array(items.length)
	let cursor = 0
	const workerCount = Math.max(1, Math.min(limit, items.length))
	async function worker() {
		while (cursor < items.length) {
			if (signal?.aborted) throw createAbortError()
			const i = cursor++
			results[i] = await asyncFn(items[i], i)
			const delay = typeof getDelayMs === 'function' ? getDelayMs() : BASE_REQUEST_DELAY
			if (delay > 0 && cursor < items.length) {
				await sleep(delay, signal)
			}
		}
	}
	await Promise.all(Array.from({ length: workerCount }, worker))
	return results
}

function getSeriesID() {
	const match = location.pathname.match(/^\/(?:en\/)?novel\/series\/(\d+)/)
	return match ? match[1] : null
}

function inferImageExt(url, mimeType) {
	if (typeof url === 'string') {
		const m = url.match(/\.(jpg|jpeg|png|gif|webp)(?:\?|$)/i)
		if (m) return m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase()
	}
	if (typeof mimeType === 'string') {
		if (mimeType.includes('png')) return 'png'
		if (mimeType.includes('webp')) return 'webp'
		if (mimeType.includes('gif')) return 'gif'
	}
	return 'jpg'
}

// ===== 正文清洗与插图提取 =====
function cleanAndExtractImages(rawText, body, chapterNum) {
	const chStr = String(chapterNum).padStart(3, '0')
	const embedded = body && typeof body === 'object' ? (body.textEmbeddedImages || {}) : {}
	const images = []
	let imgIndex = 0

	// 按原文出现顺序统一提取 uploadedimage 与 pixivimage，并保留标准插图标记
	let text = String(rawText || '').replace(
		/\[(uploadedimage|pixivimage):(\d+)(?:-(\d+))?\]/gi,
		(_, kindRaw, id, pageRaw) => {
			imgIndex++
			const imgStr = String(imgIndex).padStart(2, '0')
			const kind = kindRaw.toLowerCase() === 'uploadedimage' ? 'uploaded' : 'pixiv'
			let url = null
			let page = 1
			if (kind === 'uploaded') {
				const entry = embedded[id]
				url = entry?.urls?.original || entry?.urls?.['1200x1200'] || entry?.urls?.['480mw'] || null
			} else {
				page = pageRaw ? Math.max(1, parseInt(pageRaw, 10) || 1) : 1
			}
			images.push({ chapterNum, chStr, imgIndex, imgStr, type: kind, id, page, url })
			return `\n[插图：第${chStr}章-图${imgStr}]\n`
		}
	)

	// 清理其他无用 Pixiv 标记
	text = text
		.replace(/\[newpage\]/gi, "\n\n")
		.replace(/\[chapter:([^\]]+)\]/gi, "\n$1\n")
		.replace(/\[\[rb:([^>\]]+?)\s*>\s*[^\]]+\]\]/gi, "$1")
		.replace(/\[\[jumpuri:([^>\]]+?)\s*>\s*[^\]]+\]\]/gi, "$1")
		.replace(/\[jump:\d+\]/gi, "")
		.replace(/\n{3,}/g, "\n\n")
		.trim()

	return { text, images }
}

// ===== 数据获取（全部走 API） =====
async function getSeriesInfo(ID, reqOpts) {
	const res = await GMget(`https://www.pixiv.net/ajax/novel/series/${ID}`, reqOpts)
	const data = safeJsonParse(res.responseText)
	if (res.status !== 200 || !data || !data.body) {
		throw new Error(`获取系列信息失败 (HTTP ${res.status}): ${data?.message || '响应异常'}`)
	}
	return data.body
}

async function getCharpterList(ID, reqOpts) {
	const res = await GMget(`https://www.pixiv.net/ajax/novel/series/${ID}/content_titles`, reqOpts)
	const data = safeJsonParse(res.responseText)
	if (res.status !== 200 || !data || !data.body) {
		throw new Error(`获取章节列表失败 (HTTP ${res.status}): ${data?.message || '响应异常'}`)
	}
	return data.body
}

async function getCharpterContent(charpter, chapterNum, reqOpts) {
	const res = await GMget(`https://www.pixiv.net/ajax/novel/${charpter.id}`, reqOpts)
	const data = safeJsonParse(res.responseText)
	if (res.status !== 200 || !data) {
		throw new Error(`请求章节 ${charpter.id} 失败 (HTTP ${res.status})`)
	}
	const body = data.body
	if (!body || !body.content) {
		throw new Error(`章节 ${charpter.id} 无内容（可能无权限或已删除）`)
	}
	const { text, images } = cleanAndExtractImages(body.content, body, chapterNum)
	return {
		text: charpter.title + "\n" + text,
		images
	}
}

async function resolvePixivIllustUrl(illustId, page, reqOpts, illustCache) {
	let pages = illustCache.get(illustId)
	if (!pages) {
		const res = await GMget(`https://www.pixiv.net/ajax/illust/${illustId}/pages`, reqOpts)
		const data = safeJsonParse(res.responseText)
		if (res.status !== 200 || !data || !Array.isArray(data.body)) {
			throw new Error(`获取插图 ${illustId} 页面列表失败 (HTTP ${res.status})`)
		}
		pages = data.body
		illustCache.set(illustId, pages)
	}
	const target = pages[Math.max(0, page - 1)]
	return target?.urls?.original || target?.urls?.regular || null
}

async function downloadImageBlob(url, reqOpts) {
	const res = await GMget(url, {
		...reqOpts,
		responseType: 'blob',
		headers: { Referer: 'https://www.pixiv.net/' }
	})
	if (res.status !== 200 || !res.response) {
		throw new Error(`下载插图失败 (HTTP ${res.status})`)
	}
	return res.response
}

function gmDownloadBlob(blob, filename) {
	return new Promise((resolve) => {
		const blobUrl = URL.createObjectURL(blob)
		let settled = false
		const finish = (ok) => {
			if (settled) return
			settled = true
			setTimeout(() => URL.revokeObjectURL(blobUrl), 1500)
			resolve(ok)
		}
		try {
			GM_download({
				url: blobUrl,
				name: filename,
				onload: () => finish(true),
				onerror: () => finish(false),
				ontimeout: () => finish(false)
			})
		} catch {
			finish(false)
		}
	})
}

// ===== 自动排序（含中文数字与前中后篇子权重） =====
function parseChineseNum(str) {
	const digits = { '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 }
	const units = { '十': 10, '百': 100, '千': 1000, '万': 10000 }
	let total = 0
	let section = 0
	let number = 0
	let hasAny = false

	for (const ch of str) {
		if (Object.prototype.hasOwnProperty.call(digits, ch)) {
			number = digits[ch]
			hasAny = true
		} else if (Object.prototype.hasOwnProperty.call(units, ch)) {
			const unit = units[ch]
			hasAny = true
			if (unit === 10000) {
				section = (section + number) * unit
				total += section
				section = 0
			} else {
				if (number === 0 && unit === 10 && section === 0) {
					number = 1
				}
				section += number * unit
			}
			number = 0
		} else {
			return null
		}
	}

	if (!hasAny) return null
	return total + section + number
}

function getPartSubRank(title) {
	if (/(?:前[篇編编]|上[篇卷册冊]|[\(（\[【\s]上[\)）\]】]?$|[（(]上[）)]|[\s\-_]上$)/.test(title)) {
		return 1
	}
	if (/(?:中[篇編编卷册冊]|[\(（\[【\s]中[\)）\]】]?$|[（(]中[）)]|[\s\-_]中$)/.test(title)) {
		return 2
	}
	if (/(?:[后後][篇編编]|下[篇卷册冊]|[\(（\[【\s][下后後][\)）\]】]?$|[（(][下后後][）)]|[\s\-_][下后後]$)/.test(title)) {
		return 3
	}
	return 0
}

// 返回值：{ rank, num, sub }
//   rank: 0 = 无编号（序章/番外，排最前），1 = 有编号（按 num 升序），2 = 无法识别（兜底放最后）
//   sub: 同章分篇权重。0 = 默认，1 = 前/上，2 = 中，3 = 后/下
function sortKey(title) {
	const normalized = title.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
	const sub = getPartSubRank(normalized)
	let m

	// 1. 开头数字： "1 xxx" / "01. xxx" / "1、xxx" / "#1 xxx"
	m = normalized.match(/^\s*#?(\d+)(?:[\s.、:：\-]|$)/)
	if (m) return { rank: 1, num: parseInt(m[1], 10), sub }

	// 2. 第N章/话/卷/回（阿拉伯数字）： "第3章" / "第 12 话"
	m = normalized.match(/第\s*(\d+)\s*[话章节卷回]/)
	if (m) return { rank: 1, num: parseInt(m[1], 10), sub }

	// 3. 第N章/话/卷/回（中文数字）： "第一百九十八章" / "第十二话"
	m = normalized.match(/第\s*([零〇一二两三四五六七八九十百千万]+)\s*[话章节卷回]/)
	if (m) {
		const num = parseChineseNum(m[1])
		if (num !== null) return { rank: 1, num, sub }
	}

	// 4. Ep.N / ep N / #N
	m = normalized.match(/(?:Ep\.?|#)\s*(\d+)/i)
	if (m) return { rank: 1, num: parseInt(m[1], 10), sub }

	// 5. 无编号（序章/番外/前言/序/外传/特典等）：归为最前分组
	if (/序|前章|前言|序盘|外传|番外|特典|prologue|prolog|introduction/i.test(normalized)) {
		return { rank: 0, num: 0, sub }
	}

	// 兜底：无法识别，放最后
	return { rank: 2, num: 0, sub }
}

// ===== 主流程 =====
// order: 'normal' | 'reverse' | 'auto'
async function runDownload(seriesID, options = {}) {
	const {
		order = 'normal',
		concurrency = DEFAULT_SETTINGS.concurrency,
		startChapter = 1,
		batchSize = 0,
		retryOn429 = DEFAULT_SETTINGS.retryOn429,
		cooldown429Sec = DEFAULT_SETTINGS.cooldown429Sec,
		autoSlowdownOn429 = DEFAULT_SETTINGS.autoSlowdownOn429,
		downloadImages = DEFAULT_SETTINGS.downloadImages,
		signal = null,
		onLog,
		onProgress,
		onStatus
	} = options

	const cooldownGate = createCooldownGate()
	const rateState = createRateState(autoSlowdownOn429, onLog)
	const reqOpts = { retryOn429, cooldown429Sec, cooldownGate, rateState, onLog, onStatus, signal }

	const orderText = { normal: '正序', reverse: '倒序', auto: '按章号排序（序章置顶，含中文数字及前中后篇）' }
	onLog?.(`模式：${orderText[order] || orderText.normal}`)

	onLog?.("正在获取系列信息...")
	const info = await getSeriesInfo(seriesID, reqOpts)
	const novelName = info.title
	const safeName = novelName.replace(/[\\/:*?"<>|]/g, '_')
	onLog?.(`系列：${novelName}（共 ${info.total} 章）`)

	onLog?.("正在获取章节列表...")
	const charpters = await getCharpterList(seriesID, reqOpts)
	onLog?.(`实际可列章节：${charpters.length}`)

	const unavailable = charpters
		.map((c, idx) => ({ c, idx: idx + 1 }))
		.filter(({ c }) => c.available !== true)
	if (unavailable.length > 0) {
		onLog?.(`⚠️ 发现 ${unavailable.length} 章不可访问（无权限/已删除），已自动跳过：`)
		unavailable.forEach(({ c, idx }) => {
			onLog?.(`  - 第${idx}项：${c.title || '(无标题)'} (ID: ${c.id})`)
		})
	}

	const tasks = charpters
		.map((c) => ({ c }))
		.filter(({ c }) => c.available === true)

	if (tasks.length === 0) {
		throw new Error('没有可访问的章节')
	}

	if (order === 'reverse') {
		tasks.reverse()
	} else if (order === 'auto') {
		tasks.forEach((t) => { t.key = sortKey(t.c.title) })
		tasks.sort((a, b) => {
			if (a.key.rank !== b.key.rank) return a.key.rank - b.key.rank
			if (a.key.num !== b.key.num) return a.key.num - b.key.num
			if (a.key.sub !== b.key.sub) return a.key.sub - b.key.sub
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

	const startIdx = Math.max(0, (startChapter || 1) - 1)
	if (startIdx >= tasks.length) {
		throw new Error(`起始章节 (${startChapter}) 超过可访问章节总数 (${tasks.length})`)
	}
	const endIdx = batchSize > 0 ? Math.min(tasks.length, startIdx + batchSize) : tasks.length
	const batchTasks = tasks.slice(startIdx, endIdx).map((t, i) => ({
		c: t.c,
		chapterNum: startIdx + i + 1
	}))
	const isBatched = startIdx > 0 || endIdx < tasks.length
	const retryText = retryOn429 ? `冷却${cooldown429Sec}s重试` : '跳过不重试'
	const slowdownText = autoSlowdownOn429 ? '开' : '关'

	onLog?.(
		`范围：第 ${startIdx + 1} ~ ${endIdx} 章，共 ${batchTasks.length} / ${tasks.length} 章 | ` +
		`并发 ${concurrency} | 429：${retryText} / 降速:${slowdownText}`
	)

	let done = 0
	let failedCount = 0
	const chapterResults = await mapWithConcurrency(batchTasks, concurrency, async ({ c, chapterNum }) => {
		try {
			const res = await getCharpterContent(c, chapterNum, reqOpts)
			done++
			onProgress?.(done, batchTasks.length)
			return res
		} catch (err) {
			if (isAbortError(err)) throw err
			failedCount++
			done++
			onProgress?.(done, batchTasks.length)
			onLog?.(`⚠️ 跳过失败章节：${c.title} (${err.message})`)
			return {
				text: `${c.title}\n[抓取失败：${err.message}]`,
				images: []
			}
		}
	}, signal, () => rateState.getDelayMs())

	if (signal?.aborted) throw createAbortError()

	const contents = chapterResults.map((r) => r.text)
	const allImages = chapterResults.flatMap((r) => r.images)
	const allText = contents.join("\n\n")

	onLog?.("正在导出 TXT 文件...")
	const orderPrefixMap = { normal: '', reverse: '倒序-', auto: '自动排序-' }
	const orderPrefix = orderPrefixMap[order] || ''
	const filename = isBatched
		? `${safeName}（${orderPrefix}第${startIdx + 1}-${endIdx}章）.txt`
		: `${safeName}（${orderPrefix}${contents.length}章）.txt`
	const txtBlob = new Blob([allText], { type: "text/plain;charset=utf-8" })
	await gmDownloadBlob(txtBlob, filename)

	let imgOk = 0
	let imgFail = 0
	if (downloadImages && allImages.length > 0) {
		onLog?.(`🖼️ 检测到 ${allImages.length} 张插图，开始下载...`)
		const illustCache = new Map()
		const imgConcurrency = Math.min(concurrency, 2)
		let imgDone = 0

		await mapWithConcurrency(allImages, imgConcurrency, async (img) => {
			try {
				let targetUrl = img.url
				if (!targetUrl && img.type === 'pixiv') {
					targetUrl = await resolvePixivIllustUrl(img.id, img.page, reqOpts, illustCache)
				}
				if (!targetUrl) {
					throw new Error(`未找到插图地址 (${img.type}:${img.id})`)
				}
				const blob = await downloadImageBlob(targetUrl, reqOpts)
				const ext = inferImageExt(targetUrl, blob.type)
				const imgFilename = `${safeName}_插图/第${img.chStr}章-图${img.imgStr}.${ext}`
				const saved = await gmDownloadBlob(blob, imgFilename)
				if (!saved) {
					throw new Error('浏览器保存插图失败')
				}
				imgOk++
			} catch (err) {
				if (isAbortError(err)) throw err
				imgFail++
				onLog?.(`⚠️ 插图跳过：第${img.chStr}章-图${img.imgStr} (${err.message})`)
			} finally {
				imgDone++
				onStatus?.(`🖼️ 插图 ${imgDone}/${allImages.length}`)
			}
		}, signal, () => rateState.getDelayMs())

		if (signal?.aborted) throw createAbortError()
		onLog?.(`🖼️ 插图下载完成：成功 ${imgOk} 张` + (imgFail > 0 ? `，失败 ${imgFail} 张` : ''))
	} else if (downloadImages && allImages.length === 0) {
		onLog?.('🖼️ 本批章节未检测到插图。')
	}

	const failNote = failedCount > 0 ? `（其中 ${failedCount} 章抓取失败已占位）` : ''
	const imgNote = downloadImages && allImages.length > 0 ? `，插图 ${imgOk}/${allImages.length}` : ''
	onLog?.(`✅ 完成！共导出 ${contents.length} 章${failNote}${imgNote} → ${filename}\n（点击此日志框可关闭）`)

	return {
		totalAvailable: tasks.length,
		sliceStart: startIdx + 1,
		sliceEnd: endIdx,
		fetchedCount: contents.length,
		failedCount,
		hasMore: endIdx < tasks.length,
		nextStart: endIdx + 1
	}
}

// ===== UI（默认左下角，可拖拽记忆位置，紧凑可折叠悬浮面板） =====
(function initUI() {
	if (document.getElementById('pixiv-novel-dl-wrapper')) return

	// 移除 number 输入框右侧微调箭头，避免遮挡占位文字或数字
	if (!document.getElementById('pixiv-novel-dl-style')) {
		const style = document.createElement('style')
		style.id = 'pixiv-novel-dl-style'
		style.textContent = `
			.pixiv-novel-dl-num::-webkit-outer-spin-button,
			.pixiv-novel-dl-num::-webkit-inner-spin-button {
				-webkit-appearance: none;
				margin: 0;
			}
			.pixiv-novel-dl-num {
				-moz-appearance: textfield;
				appearance: textfield;
			}
		`
		document.head.appendChild(style)
	}

	const settings = loadSettings()

	const wrapper = document.createElement('div')
	wrapper.id = 'pixiv-novel-dl-wrapper'
	Object.assign(wrapper.style, {
		position: 'fixed',
		left: '20px',
		bottom: '24px',
		zIndex: '99999',
		display: 'none',
		flexDirection: 'column',
		alignItems: 'flex-start',
		gap: '8px',
		fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'
	})

	// 日志框（根据面板所在上下半屏动态置于上方或下方）
	const logEl = document.createElement('div')
	logEl.title = '下载完成后点击可关闭'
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
		cursor: 'pointer'
	})

	// 折叠态胶囊按钮
	const collapsedBtn = document.createElement('button')
	collapsedBtn.type = 'button'
	collapsedBtn.textContent = '⬇ 小说打包'
	collapsedBtn.title = '点击展开，按住拖动可调整位置'
	Object.assign(collapsedBtn.style, {
		padding: '10px 16px',
		backgroundColor: '#0096fa',
		color: '#fff',
		border: 'none',
		borderRadius: '999px',
		fontSize: '13px',
		fontWeight: '600',
		cursor: 'pointer',
		boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
		display: 'none',
		userSelect: 'none',
		touchAction: 'none'
	})

	// 展开态卡片面板
	const card = document.createElement('div')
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
		gap: '10px'
	})

	// 头部（可拖拽句柄，双击重置到左下角）
	const header = document.createElement('div')
	header.title = '按住拖动位置，双击重置到左下角'
	Object.assign(header.style, {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'space-between',
		cursor: 'move',
		userSelect: 'none',
		touchAction: 'none'
	})
	const titleEl = document.createElement('span')
	titleEl.textContent = '📖 小说打包 (TXT)'
	Object.assign(titleEl.style, {
		fontSize: '13px',
		fontWeight: '700',
		color: '#ffffff'
	})
	const headerActions = document.createElement('div')
	Object.assign(headerActions.style, {
		display: 'flex',
		alignItems: 'center',
		gap: '4px'
	})
	const logToggleBtn = document.createElement('button')
	logToggleBtn.type = 'button'
	logToggleBtn.textContent = '日志'
	logToggleBtn.title = '查看/隐藏上次下载日志'
	Object.assign(logToggleBtn.style, {
		height: '24px',
		padding: '0 7px',
		backgroundColor: 'rgba(255,255,255,0.08)',
		color: '#d0d0d8',
		border: '1px solid rgba(255,255,255,0.12)',
		borderRadius: '6px',
		fontSize: '11px',
		lineHeight: '1',
		cursor: 'pointer'
	})
	const collapseBtn = document.createElement('button')
	collapseBtn.type = 'button'
	collapseBtn.textContent = '—'
	collapseBtn.title = '折叠面板'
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
		cursor: 'pointer'
	})
	headerActions.appendChild(logToggleBtn)
	headerActions.appendChild(collapseBtn)
	header.appendChild(titleEl)
	header.appendChild(headerActions)

	function createNumberInput(val, { min, max, placeholder = '', width = '48px' }) {
		const input = document.createElement('input')
		input.type = 'number'
		input.className = 'pixiv-novel-dl-num'
		input.min = String(min)
		if (max !== undefined) input.max = String(max)
		if (placeholder) input.placeholder = placeholder
		input.value = val !== undefined && val !== null ? String(val) : ''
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
			boxSizing: 'border-box'
		})
		return input
	}

	function createLabel(text) {
		const span = document.createElement('span')
		span.textContent = text
		span.style.color = '#b8b8c6'
		span.style.whiteSpace = 'nowrap'
		return span
	}

	function createCheckboxItem(labelText, checked) {
		const label = document.createElement('label')
		Object.assign(label.style, {
			display: 'flex',
			alignItems: 'center',
			gap: '5px',
			cursor: 'pointer',
			color: '#d0d0dc',
			fontSize: '12px',
			whiteSpace: 'nowrap'
		})
		const checkbox = document.createElement('input')
		checkbox.type = 'checkbox'
		checkbox.checked = checked
		Object.assign(checkbox.style, {
			margin: '0',
			cursor: 'pointer',
			accentColor: '#0096fa'
		})
		const textEl = document.createElement('span')
		textEl.textContent = labelText
		label.appendChild(checkbox)
		label.appendChild(textEl)
		return { label, checkbox }
	}

	// Row 1: 排序（三选一分段控件）
	const orderGroup = document.createElement('div')
	Object.assign(orderGroup.style, {
		display: 'grid',
		gridTemplateColumns: '1fr 1fr 1fr',
		gap: '4px',
		backgroundColor: '#232329',
		padding: '3px',
		borderRadius: '8px',
		border: '1px solid rgba(255,255,255,0.08)'
	})

	let currentOrder = settings.order
	const orderOptions = [
		{ value: 'normal', label: '正序' },
		{ value: 'reverse', label: '倒序' },
		{ value: 'auto', label: '按章号' }
	]
	const orderButtons = {}

	function updateOrderButtons() {
		orderOptions.forEach(({ value }) => {
			const btn = orderButtons[value]
			const active = currentOrder === value
			btn.style.backgroundColor = active ? '#0096fa' : 'transparent'
			btn.style.color = active ? '#ffffff' : '#b8b8c6'
			btn.style.fontWeight = active ? '600' : '400'
		})
	}

	orderOptions.forEach(({ value, label }) => {
		const btn = document.createElement('button')
		btn.type = 'button'
		btn.textContent = label
		Object.assign(btn.style, {
			height: '26px',
			padding: '0 4px',
			border: 'none',
			borderRadius: '6px',
			fontSize: '12px',
			cursor: 'pointer',
			transition: 'background 0.15s, color 0.15s'
		})
		btn.addEventListener('click', () => {
			currentOrder = value
			saveSettings({ order: value })
			updateOrderButtons()
		})
		orderButtons[value] = btn
		orderGroup.appendChild(btn)
	})
	updateOrderButtons()

	// Row 2: 并发与分批（起始章 + 单次章数）
	const paramsBox = document.createElement('div')
	Object.assign(paramsBox.style, {
		display: 'flex',
		flexDirection: 'column',
		gap: '6px'
	})

	const concurrencyRow = document.createElement('div')
	Object.assign(concurrencyRow.style, {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: '6px'
	})
	const concurrencyLeft = document.createElement('div')
	Object.assign(concurrencyLeft.style, { display: 'flex', alignItems: 'center', gap: '6px' })
	const concurrencyInput = createNumberInput(settings.concurrency, { min: 1, max: 5, width: '48px' })
	concurrencyLeft.appendChild(createLabel('并发数'))
	concurrencyLeft.appendChild(concurrencyInput)
	const concurrencyHint = createLabel('建议 1~2')
	concurrencyHint.style.fontSize = '11px'
	concurrencyHint.style.color = '#7c7c8c'
	concurrencyRow.appendChild(concurrencyLeft)
	concurrencyRow.appendChild(concurrencyHint)

	const batchRow = document.createElement('div')
	Object.assign(batchRow.style, {
		display: 'flex',
		alignItems: 'center',
		gap: '4px',
		flexWrap: 'nowrap'
	})
	const startInput = createNumberInput(1, { min: 1, width: '48px' })
	const batchInput = createNumberInput(settings.batchSize, { min: 1, placeholder: '全部', width: '54px' })
	batchRow.appendChild(createLabel('从第'))
	batchRow.appendChild(startInput)
	batchRow.appendChild(createLabel('章起，下'))
	batchRow.appendChild(batchInput)
	batchRow.appendChild(createLabel('章'))

	paramsBox.appendChild(concurrencyRow)
	paramsBox.appendChild(batchRow)

	// Row 3: 429 策略与插图开关
	const optionsBox = document.createElement('div')
	Object.assign(optionsBox.style, {
		display: 'flex',
		flexDirection: 'column',
		gap: '6px',
		paddingTop: '6px',
		borderTop: '1px solid rgba(255,255,255,0.08)'
	})

	const cooldownRow = document.createElement('div')
	Object.assign(cooldownRow.style, {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: '6px'
	})
	const { label: retryLabel, checkbox: retryCheckbox } = createCheckboxItem('429 冷却重试', settings.retryOn429)
	const cooldownRight = document.createElement('div')
	Object.assign(cooldownRight.style, { display: 'flex', alignItems: 'center', gap: '4px' })
	const cooldownInput = createNumberInput(settings.cooldown429Sec, { min: 5, max: 600, width: '48px' })
	cooldownRight.appendChild(cooldownInput)
	cooldownRight.appendChild(createLabel('秒'))
	cooldownRow.appendChild(retryLabel)
	cooldownRow.appendChild(cooldownRight)

	const toggleRow = document.createElement('div')
	Object.assign(toggleRow.style, {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: '6px'
	})
	const { label: slowdownLabel, checkbox: slowdownCheckbox } = createCheckboxItem('429 自动降速', settings.autoSlowdownOn429)
	const { label: imageLabel, checkbox: imageCheckbox } = createCheckboxItem('同时下载插图', settings.downloadImages)
	toggleRow.appendChild(slowdownLabel)
	toggleRow.appendChild(imageLabel)

	optionsBox.appendChild(cooldownRow)
	optionsBox.appendChild(toggleRow)

	function syncCooldownInputState() {
		const enabled = retryCheckbox.checked
		cooldownInput.disabled = !enabled
		cooldownInput.style.opacity = enabled ? '1' : '0.45'
	}
	syncCooldownInputState()

	// Row 4: 操作按钮
	const actionRow = document.createElement('div')
	Object.assign(actionRow.style, {
		display: 'flex',
		gap: '6px',
		marginTop: '2px'
	})
	const startBtn = document.createElement('button')
	startBtn.type = 'button'
	startBtn.textContent = '⬇ 开始下载'
	Object.assign(startBtn.style, {
		flex: '1',
		height: '34px',
		padding: '0 10px',
		backgroundColor: '#0096fa',
		color: '#fff',
		border: 'none',
		borderRadius: '8px',
		fontSize: '13px',
		fontWeight: '600',
		cursor: 'pointer',
		transition: 'background 0.15s'
	})
	startBtn.addEventListener('mouseenter', () => {
		if (!running) startBtn.style.backgroundColor = '#007ad9'
	})
	startBtn.addEventListener('mouseleave', () => {
		if (!running) startBtn.style.backgroundColor = '#0096fa'
	})

	const stopBtn = document.createElement('button')
	stopBtn.type = 'button'
	stopBtn.textContent = '停止'
	Object.assign(stopBtn.style, {
		width: '56px',
		height: '34px',
		padding: '0 8px',
		backgroundColor: '#d9442f',
		color: '#fff',
		border: 'none',
		borderRadius: '8px',
		fontSize: '13px',
		fontWeight: '600',
		cursor: 'pointer',
		display: 'none'
	})
	actionRow.appendChild(startBtn)
	actionRow.appendChild(stopBtn)

	// 组装
	card.appendChild(header)
	card.appendChild(orderGroup)
	card.appendChild(paramsBox)
	card.appendChild(optionsBox)
	card.appendChild(actionRow)

	wrapper.appendChild(logEl)
	wrapper.appendChild(card)
	wrapper.appendChild(collapsedBtn)
	document.body.appendChild(wrapper)

	// 位置与拖拽逻辑
	let customPos = (settings.posLeft !== null && settings.posTop !== null)
		? { left: settings.posLeft, top: settings.posTop }
		: null

	function updateLogPlacement() {
		if (!customPos) {
			wrapper.style.alignItems = 'flex-start'
			if (wrapper.firstElementChild !== logEl) wrapper.insertBefore(logEl, wrapper.firstElementChild)
			return
		}
		const rect = wrapper.getBoundingClientRect()
		const centerX = rect.left + rect.width / 2
		const centerY = rect.top + rect.height / 2
		wrapper.style.alignItems = centerX > window.innerWidth / 2 ? 'flex-end' : 'flex-start'
		if (centerY < window.innerHeight / 2) {
			if (wrapper.lastElementChild !== logEl) wrapper.appendChild(logEl)
		} else {
			if (wrapper.firstElementChild !== logEl) wrapper.insertBefore(logEl, wrapper.firstElementChild)
		}
	}

	function applyPosition(clamp = false) {
		if (!customPos) {
			wrapper.style.left = '20px'
			wrapper.style.bottom = '24px'
			wrapper.style.top = 'auto'
			wrapper.style.right = 'auto'
			updateLogPlacement()
			return
		}
		let { left, top } = customPos
		if (clamp && wrapper.style.display !== 'none') {
			const rect = wrapper.getBoundingClientRect()
			const maxLeft = Math.max(8, window.innerWidth - Math.max(rect.width, 80) - 8)
			const maxTop = Math.max(8, window.innerHeight - Math.max(rect.height, 40) - 8)
			left = Math.min(maxLeft, Math.max(8, left))
			top = Math.min(maxTop, Math.max(8, top))
			customPos = { left, top }
		}
		wrapper.style.left = `${Math.round(left)}px`
		wrapper.style.top = `${Math.round(top)}px`
		wrapper.style.bottom = 'auto'
		wrapper.style.right = 'auto'
		updateLogPlacement()
	}

	function resetPosition() {
		customPos = null
		saveSettings({ posLeft: null, posTop: null })
		applyPosition(false)
	}

	let suppressCollapsedClick = false
	function attachDrag(handle, { isCollapsedPill = false } = {}) {
		let dragging = false
		let moved = false
		let startX = 0
		let startY = 0
		let originLeft = 0
		let originTop = 0

		handle.addEventListener('pointerdown', (e) => {
			if (e.button !== 0) return
			if (!isCollapsedPill && headerActions.contains(e.target)) return
			const rect = wrapper.getBoundingClientRect()
			dragging = true
			moved = false
			startX = e.clientX
			startY = e.clientY
			originLeft = rect.left
			originTop = rect.top
			try { handle.setPointerCapture(e.pointerId) } catch { /* ignore */ }
		})

		handle.addEventListener('pointermove', (e) => {
			if (!dragging) return
			const dx = e.clientX - startX
			const dy = e.clientY - startY
			if (!moved && Math.hypot(dx, dy) > 4) {
				moved = true
			}
			if (!moved) return
			customPos = { left: originLeft + dx, top: originTop + dy }
			applyPosition(true)
		})

		const onPointerEnd = (e) => {
			if (!dragging) return
			dragging = false
			try { handle.releasePointerCapture(e.pointerId) } catch { /* ignore */ }
			if (moved && customPos) {
				saveSettings({ posLeft: Math.round(customPos.left), posTop: Math.round(customPos.top) })
				if (isCollapsedPill) {
					suppressCollapsedClick = true
					setTimeout(() => { suppressCollapsedClick = false }, 50)
				}
			}
		}

		handle.addEventListener('pointerup', onPointerEnd)
		handle.addEventListener('pointercancel', onPointerEnd)
	}

	attachDrag(header)
	attachDrag(collapsedBtn, { isCollapsedPill: true })
	header.addEventListener('dblclick', (e) => {
		if (headerActions.contains(e.target)) return
		resetPosition()
	})
	window.addEventListener('resize', () => {
		if (customPos) applyPosition(true)
	})

	// 折叠状态切换
	let isCollapsed = settings.collapsed
	function applyCollapsed() {
		card.style.display = isCollapsed ? 'none' : 'flex'
		collapsedBtn.style.display = isCollapsed ? 'inline-block' : 'none'
		applyPosition(true)
	}
	applyCollapsed()

	collapseBtn.addEventListener('click', () => {
		isCollapsed = true
		saveSettings({ collapsed: true })
		applyCollapsed()
	})
	collapsedBtn.addEventListener('click', () => {
		if (suppressCollapsedClick) return
		isCollapsed = false
		saveSettings({ collapsed: false })
		applyCollapsed()
	})

	// 输入变更持久化
	concurrencyInput.addEventListener('change', () => {
		const v = clampInt(concurrencyInput.value, 1, 5, DEFAULT_SETTINGS.concurrency)
		concurrencyInput.value = String(v)
		saveSettings({ concurrency: v })
	})
	batchInput.addEventListener('change', () => {
		const raw = batchInput.value.trim()
		if (!raw) {
			saveSettings({ batchSize: '' })
			return
		}
		const v = parseInt(raw, 10)
		if (Number.isNaN(v) || v <= 0) {
			batchInput.value = ''
			saveSettings({ batchSize: '' })
		} else {
			batchInput.value = String(v)
			saveSettings({ batchSize: String(v) })
		}
	})
	startInput.addEventListener('change', () => {
		const v = clampInt(startInput.value, 1, 999999, 1)
		startInput.value = String(v)
		const sid = getSeriesID()
		if (sid) saveSeriesProgress(sid, v)
	})
	retryCheckbox.addEventListener('change', () => {
		syncCooldownInputState()
		saveSettings({ retryOn429: retryCheckbox.checked })
	})
	cooldownInput.addEventListener('change', () => {
		const v = clampInt(cooldownInput.value, 5, 600, DEFAULT_SETTINGS.cooldown429Sec)
		cooldownInput.value = String(v)
		saveSettings({ cooldown429Sec: v })
	})
	slowdownCheckbox.addEventListener('change', () => {
		saveSettings({ autoSlowdownOn429: slowdownCheckbox.checked })
	})
	imageCheckbox.addEventListener('change', () => {
		saveSettings({ downloadImages: imageCheckbox.checked })
	})

	// 下载状态管理与防误关
	let running = false
	let abortController = null
	let resetTimer = null
	let lastSeriesID = null

	function onBeforeUnload(e) {
		e.preventDefault()
		e.returnValue = '小说正在下载中，确定要离开页面吗？'
		return e.returnValue
	}

	logEl.addEventListener('click', () => {
		if (!running) logEl.style.display = 'none'
	})

	logToggleBtn.addEventListener('click', () => {
		if (logEl.style.display !== 'none') {
			logEl.style.display = 'none'
			return
		}
		if (!logEl.textContent.trim()) {
			logEl.textContent = loadLastLog() || '暂无下载日志记录（点击此日志框可关闭）'
		}
		logEl.style.display = 'block'
		updateLogPlacement()
		logEl.scrollTop = logEl.scrollHeight
	})

	stopBtn.addEventListener('click', () => {
		if (abortController && !abortController.signal.aborted) {
			abortController.abort()
			stopBtn.disabled = true
			stopBtn.textContent = '...'
		}
	})

	function setControlsDisabled(disabled) {
		concurrencyInput.disabled = disabled
		startInput.disabled = disabled
		batchInput.disabled = disabled
		retryCheckbox.disabled = disabled
		cooldownInput.disabled = disabled || !retryCheckbox.checked
		slowdownCheckbox.disabled = disabled
		imageCheckbox.disabled = disabled
		orderOptions.forEach(({ value }) => { orderButtons[value].disabled = disabled })
		startBtn.disabled = disabled
		startBtn.style.opacity = disabled ? '0.85' : '1'
		stopBtn.style.display = disabled ? 'inline-block' : 'none'
		stopBtn.disabled = false
		stopBtn.textContent = '停止'
	}

	async function handleDownload() {
		if (running) return
		const seriesID = getSeriesID()
		if (!seriesID) {
			alert('未识别到系列小说ID，请确认当前页面是 Pixiv 系列小说页面')
			return
		}

		if (resetTimer) {
			clearTimeout(resetTimer)
			resetTimer = null
		}

		const concurrency = clampInt(concurrencyInput.value, 1, 5, DEFAULT_SETTINGS.concurrency)
		const startChapter = clampInt(startInput.value, 1, 999999, 1)
		const rawBatch = batchInput.value.trim()
		const batchSize = rawBatch ? Math.max(0, parseInt(rawBatch, 10) || 0) : 0
		const retryOn429 = retryCheckbox.checked
		const cooldown429Sec = clampInt(cooldownInput.value, 5, 600, DEFAULT_SETTINGS.cooldown429Sec)
		const autoSlowdownOn429 = slowdownCheckbox.checked
		const downloadImages = imageCheckbox.checked

		concurrencyInput.value = String(concurrency)
		startInput.value = String(startChapter)
		batchInput.value = batchSize > 0 ? String(batchSize) : ''
		cooldownInput.value = String(cooldown429Sec)
		saveSettings({
			order: currentOrder,
			concurrency,
			batchSize: batchInput.value,
			retryOn429,
			cooldown429Sec,
			autoSlowdownOn429,
			downloadImages
		})

		running = true
		abortController = new AbortController()
		window.addEventListener('beforeunload', onBeforeUnload)
		setControlsDisabled(true)
		startBtn.textContent = '⏳ 准备中...'
		logEl.style.display = 'block'
		logEl.textContent = ''
		updateLogPlacement()

		const logs = []
		const log = (msg) => {
			logs.push(msg)
			logEl.textContent = logs.join('\n')
			logEl.scrollTop = logEl.scrollHeight
			console.log('[PixivNovel]', msg)
		}
		const setProgress = (done, total) => {
			startBtn.textContent = `⏳ ${done}/${total}`
		}
		const setStatus = (text) => {
			startBtn.textContent = text
		}

		try {
			const result = await runDownload(seriesID, {
				order: currentOrder,
				concurrency,
				startChapter,
				batchSize,
				retryOn429,
				cooldown429Sec,
				autoSlowdownOn429,
				downloadImages,
				signal: abortController.signal,
				onLog: log,
				onProgress: setProgress,
				onStatus: setStatus
			})
			startBtn.textContent = '✅ 完成'
			if (batchSize > 0 && result.hasMore) {
				startInput.value = String(result.nextStart)
				saveSeriesProgress(seriesID, result.nextStart)
				log(`📌 已记忆进度并自动顺延至第 ${result.nextStart} 章，可直接点击继续下一批。`)
			} else if (!result.hasMore && loadSeriesProgress(seriesID) > 1) {
				saveSeriesProgress(seriesID, 1)
				startInput.value = '1'
				log('🎉 已到达本系列末尾，下次起始进度已重置为第 1 章。')
			}
		} catch (err) {
			if (isAbortError(err)) {
				log('⏹ 已手动停止下载\n（点击此日志框可关闭）')
				startBtn.textContent = '⏹ 已停止'
			} else {
				console.error(err)
				log('❌ ' + err.message + '\n（点击此日志框可关闭）')
				startBtn.textContent = '❌ 失败'
				setTimeout(() => alert('下载失败：' + err.message), 100)
			}
		} finally {
			if (logs.length > 0) saveLastLog(logs.join('\n'))
			running = false
			abortController = null
			window.removeEventListener('beforeunload', onBeforeUnload)
			setControlsDisabled(false)
			startBtn.style.backgroundColor = '#0096fa'
			resetTimer = setTimeout(() => {
				startBtn.textContent = '⬇ 开始下载'
				resetTimer = null
			}, 2500)
		}
	}

	startBtn.addEventListener('click', handleDownload)

	// SPA 路由监听与显隐同步
	function syncVisibility() {
		const sid = getSeriesID()
		wrapper.style.display = sid ? 'flex' : 'none'
		if (sid && sid !== lastSeriesID && !running) {
			startInput.value = String(loadSeriesProgress(sid))
			lastSeriesID = sid
		}
		if (sid) applyPosition(true)
	}

	syncVisibility()

	if (window.onurlchange === null) {
		window.addEventListener('urlchange', syncVisibility)
	}
	window.addEventListener('popstate', syncVisibility)

	const rawPushState = history.pushState
	history.pushState = function (...args) {
		const ret = rawPushState.apply(this, args)
		syncVisibility()
		return ret
	}
	const rawReplaceState = history.replaceState
	history.replaceState = function (...args) {
		const ret = rawReplaceState.apply(this, args)
		syncVisibility()
		return ret
	}
})()
