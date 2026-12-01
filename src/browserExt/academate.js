/* SPDX-License-Identifier: AGPL-3.0-or-later */

Zotero.AcadeMate = new function () {
	const localOrigin = 'https://127.0.0.1:8443';
	const originKey = 'academateOrigin';
	const arxivHosts = ['arxiv.org', 'www.arxiv.org', 'export.arxiv.org'];
	const arxivPath = /^\/(?:abs|pdf)\/((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})(?:v[1-9]\d*)?)(?:\.pdf)?\/?$/i;

	this.getArxivID = function (url) {
		let page = parseURL(url);
		if (!page || !['http:', 'https:'].includes(page.protocol) || !arxivHosts.includes(page.hostname)) {
			return null;
		}
		return arxivPath.exec(page.pathname)?.[1] ?? null;
	};

	this.connect = async function (url) {
		let page = parseURL(url);
		if (page?.protocol !== 'https:' || page.username || page.password || !await isAcadeMate(page.origin)) {
			throw new Error('academate_invalidServer');
		}
		await browser.storage.local.set({ [originKey]: page.origin });
	};

	this.save = async function (tab) {
		let id = this.getArxivID(tab.url);
		if (!id) {
			throw new Error('academate_unsupportedPage');
		}
		let { [originKey]: origin } = await browser.storage.local.get(originKey);
		if (!origin) {
			if (!await isAcadeMate(localOrigin)) {
				throw new Error('academate_localUnavailable');
			}
			origin = localOrigin;
		}
		let createProperties = { url: `${origin}/arxiv/${id}`, windowId: tab.windowId };
		if (Zotero.isFirefox && tab.cookieStoreId) {
			createProperties.cookieStoreId = tab.cookieStoreId;
		}
		await browser.tabs.create(createProperties);
	};

	function parseURL(url) {
		try {
			return new URL(url);
		}
		catch (_) {
			return null;
		}
	}

	async function isAcadeMate(origin) {
		let controller = new AbortController();
		let timer = setTimeout(() => controller.abort(), 3500);
		let options = { credentials: 'omit', redirect: 'error', signal: controller.signal };
		try {
			let response = await fetch(`${origin}/api/v2/server/info`, options);
			if (!response.ok) return false;
			let info = await response.json();
			if (info.product !== 'AcadeMate Paper Server'
					|| !Array.isArray(info.api_versions) || !info.api_versions.includes('v2')) return false;
			// The native API port also serves server/info. Only the web reader serves this route.
			let web = await fetch(`${origin}/api/v1/runtime/capabilities`, options);
			return web.ok && (await web.json()).version?.api === 'v1';
		}
		catch (_) {
			return false;
		}
		finally {
			clearTimeout(timer);
		}
	}
};
