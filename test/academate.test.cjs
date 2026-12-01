const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { pathToFileURL } = require('node:url');
const { runInNewContext } = require('node:vm');

function connector(servers) {
	const Zotero = { isFirefox: false };
	const requests = [];
	const tabs = [];
	const preferences = {};
	const browser = {
		storage: { local: {
			get: async key => ({ [key]: preferences[key] }),
			set: async values => Object.assign(preferences, values),
		} },
		tabs: { create: async properties => tabs.push(properties) },
	};
	async function fetch(url, options) {
		requests.push({ url: String(url), credentials: options.credentials });
		const { origin, pathname } = new URL(url);
		const { product, web } = servers[origin] ?? {};
		if (pathname === '/api/v1/runtime/capabilities' && web) {
			return Response.json({
				schema_version: 1, edition: 'SERVER', identity_mode: 'AUTHENTICATED',
				installation_mode: 'SINGLE_USER', setup_state: 'READY',
				capabilities: {
					auth_ui: true, automatic_owner_session: false, registration: false, invitations: false,
					user_management: false, group_management: false, workspace_switching: false,
					system_status: true, desktop_supervisor: false,
				},
				version: { app: '0.1.10', api: 'v1' },
			});
		}
		return pathname === '/api/v2/server/info' && product ? Response.json({
			server_id: 'test-server', product, version: '0.1.10', api_versions: ['v1', 'v2'],
			setup_state: 'READY', installation_mode: 'SINGLE_USER',
		}) : new Response(null, { status: 404 });
	}
	const source = new URL('../src/browserExt/academate.js', pathToFileURL(__filename));
	runInNewContext(readFileSync(source, 'utf8'), { Zotero, browser, fetch, URL, AbortController, setTimeout, clearTimeout });
	return { academate: Zotero.AcadeMate, requests, tabs };
}

test('extracts the same arXiv identifier from an abstract page and its PDF', () => {
	const { academate } = connector({});
	assert.equal(academate.getArxivID('https://arxiv.org/abs/1706.03762v7'), '1706.03762v7');
	assert.equal(academate.getArxivID('https://arxiv.org/pdf/1706.03762v7.pdf#page=2'), '1706.03762v7');
	assert.equal(academate.getArxivID('https://export.arxiv.org/pdf/hep-th/9901001v2'), 'hep-th/9901001v2');
	assert.equal(academate.getArxivID('https://example.org/pdf/1706.03762v7.pdf'), null);
});

test('detects the default local AcadeMate and opens its version-specific import page', async () => {
	const { academate, requests, tabs } = connector({
		'https://127.0.0.1:8443': { product: 'AcadeMate Paper Server', web: true },
	});
	await academate.save({ url: 'https://arxiv.org/pdf/1706.03762v7.pdf', windowId: 4 });
	assert.deepEqual(requests, [
		{ url: 'https://127.0.0.1:8443/api/v2/server/info', credentials: 'omit' },
		{ url: 'https://127.0.0.1:8443/api/v1/runtime/capabilities', credentials: 'omit' },
	]);
	assert.equal(tabs[0].url, 'https://127.0.0.1:8443/arxiv/1706.03762v7');
	assert.equal(tabs[0].windowId, 4);
});

test('remembers a custom web origin after one connection', async () => {
	const { academate, requests, tabs } = connector({
		'https://reader.example.org:8543': { product: 'AcadeMate Paper Server', web: true },
	});
	await academate.connect('https://reader.example.org:8543/library?view=favorites');
	await academate.save({ url: 'https://arxiv.org/abs/1706.03762', windowId: 4 });
	assert.deepEqual(requests, [
		{ url: 'https://reader.example.org:8543/api/v2/server/info', credentials: 'omit' },
		{ url: 'https://reader.example.org:8543/api/v1/runtime/capabilities', credentials: 'omit' },
	]);
	assert.equal(tabs[0].url, 'https://reader.example.org:8543/arxiv/1706.03762');
});

test('rejects a custom website that is not AcadeMate and leaves the connected destination intact', async () => {
	const { academate, tabs } = connector({
		'https://reader.example.org': { product: 'AcadeMate Paper Server', web: true },
		'https://other.example.org': { product: 'Other Service', web: true },
	});
	await academate.connect('https://reader.example.org/library');
	await assert.rejects(academate.connect('https://other.example.org/'));
	await academate.save({ url: 'https://arxiv.org/abs/1706.03762', windowId: 4 });
	assert.equal(tabs[0].url, 'https://reader.example.org/arxiv/1706.03762');
});

test('rejects the native API origin as a web save destination', async () => {
	const { academate } = connector({
		'https://127.0.0.1:9443': { product: 'AcadeMate Paper Server', web: false },
	});
	await assert.rejects(academate.connect('https://127.0.0.1:9443/api/v2/server/info'));
});
