// ==UserScript==
// @name         Pixiv系列小说一键下载
// @version      1.2
// @description  打开Pixiv系列小说页面，点击按钮自动爬取并导出为.txt，支持正序/倒序/按标题数字自动排序
// @author       unfly
// @match        https://www.pixiv.net/novel/series/*
// @grant        GM_xmlhttpRequest
// @grant        GM_download
// @connect      pixiv.net
// @license      MIT
// @homepage     https://github.com/unfly93/unfly-userscripts
// @supportURL   https://github.com/unfly93/unfly-userscripts/issues
// @namespace    https://greasyfork.org/users/809466
// ==/UserScript==

// ===== 配置 =====
const CONCURRENCY = 3

// ===== 工具函数 =====
function GMget(url) {
	return new Promise((resolve, reject) => {
		GM_xmlhttpRequest({
			method: "GET",
			url: url,
			timeout: 15000,
			onload: resolve,
			onerror: () => reject(new Error(`网络请求失败: ${url}`)),
			ontimeout: () => reject(new Error(`请求超时: ${url}`))
		})
	})
}

async function mapWithConcurrency(items, limit, asyncFn) {
	const results = new Array(items.length)
	let cursor = 0
	async function worker() {
		while (cursor < items.length) {
			const i = cursor++
			results[i] = await asyncFn(items[i], i)
		}
	}
	await Promise.all(Array.from({ length: limit }, worker))
	return results
}

function getSeriesID() {
	const match = location.pathname.match(/^\/novel\/series\/(\d+)/)
	return match ? match[1] : null
}

// ===== 数据获取（全部走 API） =====
async function getSeriesInfo(ID) {
	const res = await GMget(`https://www.pixiv.net/ajax/novel/series/${ID}`)
	if (res.status != 200) {
		throw new Error(`获取系列信息失败: ${JSON.parse(res.responseText).message}`)
	}
	return JSON.parse(res.responseText).body
}

async function getCharpterList(ID) {
	const res = await GMget(`https://www.pixiv.net/ajax/novel/series/${ID}/content_titles`)
	if (res.status != 200) {
		throw new Error(`获取章节列表失败: ${JSON.parse(res.responseText).message}`)
	}
	return JSON.parse(res.responseText).body
}

async function getCharpterContent(charpter) {
	const res = await GMget(`https://www.pixiv.net/ajax/novel/${charpter.id}`)
	if (res.status != 200) {
		throw new Error(`请求章节 ${charpter.id} 失败: ${res.status}`)
	}
	const body = JSON.parse(res.responseText).body
	if (!body || !body.content) {
		throw new Error(`章节 ${charpter.id} 无内容（可能无权限或已删除）`)
	}
	return charpter.title + "\n" + body.content
}

// ===== 自动排序 =====
// 返回值：{ rank, num }
//   rank: 分组。0 = 无编号（序章/番外，排最前），1 = 有编号（按 num 数值排），2 = 完全识别不出（兜底放最后）
// 排序优先级：rank 小的在前；同 rank 时按 num 升序；num 相同按原标题字典序
function sortKey(title) {
	let m

	// ① 开头数字： "1 xxx" / "01 xxx"
	m = title.match(/^\s*(\d+)\s/)
	if (m) return { rank: 1, num: parseInt(m[1], 10) }

	// ② 第N章/话/卷： "第3章" / "第 12 话"
	m = title.match(/第\s*(\d+)\s*[话章节卷]/)
	if (m) return { rank: 1, num: parseInt(m[1], 10) }

	// ③ Ep.N / ep N
	m = title.match(/Ep\.?\s*(\d+)/i)
	if (m) return { rank: 1, num: parseInt(m[1], 10) }

	// ④ 无编号（序章/番外/前言/序/外传/特典等）：归为最前分组
	if (/序|前章|前言|序盘|外传|番外|特典|prologue|prolog|introduction/i.test(title)) {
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
	const contents = await mapWithConcurrency(tasks, CONCURRENCY, async ({ c }) => {
		const text = await getCharpterContent(c)
		done++
		onProgress?.(done, tasks.length)
		return text
	})

	const allText = contents.join("\n\n")

	onLog?.("正在导出文件...")
	const suffixMap = { normal: `${contents.length}章`, reverse: `倒序-${contents.length}章`, auto: `自动排序-${contents.length}章` }
	const safeName = novelName.replace(/[\\/:*?"<>|]/g, '_')
	const filename = `${safeName}（${suffixMap[order]}）.txt`
	GM_download(
		URL.createObjectURL(new Blob([allText], { type: "text/plain;charset=utf-8" })),
		filename
	)

	onLog?.(`✅ 完成！共导出 ${contents.length} 章 → ${filename}`)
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
		wordBreak: 'break-all'
	})
	document.body.appendChild(logEl)

	let running = false
	let activeBtn = null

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
			log('❌ ' + err.message)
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
