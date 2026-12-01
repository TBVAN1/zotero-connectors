import { background } from '../support/utils.mjs';

const paper = 'https://arxiv.org/abs/1706.03762v7';
const importURL = 'https://127.0.0.1:8443/arxiv/1706.03762v7';

describe('AcadeMate save destinations', function () {
	let page;
	let tabId;

	async function openChooser() {
		let popup = await background(tabId => browser.action.getPopup({ tabId }), tabId);
		assert.include(popup, 'academate/chooser.html');
		let extension = (await browser.extensions()).get(new URL(popup).hostname);
		let target = browser.waitForTarget(target => target.url() === popup, { timeout: 4000 });
		await page.triggerExtensionAction(extension);
		return (await target).asPage();
	}

	beforeEach(async function () {
		page = await browser.newPage();
		await page.setRequestInterception(true);
		page.on('request', request => request.respond({
			contentType: 'text/html', body: '<title>arXiv paper</title>',
		}));
		await page.goto(paper);
		tabId = await background(async url => {
			await Zotero.Prefs.set('firstUse', true);
			await browser.storage.local.remove('academateOrigin');
			let [tab] = await browser.tabs.query({ url });
			await Zotero.Connector_Browser._updateExtensionUI(tab);
			return tab.id;
		}, paper);
	});

	afterEach(async function () {
		await page.close();
	});

	it('registers the page context menu for an arXiv paper', async function () {
		await background(() => browser.contextMenus.update('zotero-context-menu-academate-save', { enabled: true }));
	});

	it('registers the Safari popup and page menu before Zotero first use', async function () {
		let popup = await background(async tabId => {
			let isSafari = Zotero.isSafari;
			try {
				Zotero.isSafari = true;
				await browser.action.setPopup({ tabId, popup: '' });
				await browser.contextMenus.removeAll();
				await Zotero.Connector_Browser._updateExtensionUI(await browser.tabs.get(tabId));
				await browser.contextMenus.update('zotero-context-menu-academate-save', { enabled: true });
				return browser.action.getPopup({ tabId });
			}
			finally {
				Zotero.isSafari = isSafari;
			}
		}, tabId);
		assert.include(popup, 'academate/chooser.html');
	});

	it('offers both toolbar destinations and opens AcadeMate on selection', async function () {
		await background(importURL => {
			let originalFetch = globalThis.fetch;
			sinon.stub(globalThis, 'fetch').callsFake((url, options) => {
				if (url === 'https://127.0.0.1:8443/api/v2/server/info') {
					return Promise.resolve(Response.json({
						server_id: 'test-server', product: 'AcadeMate Paper Server',
						version: '0.1.10', api_versions: ['v1', 'v2'],
						setup_state: 'READY', installation_mode: 'SINGLE_USER',
					}));
				}
				if (url === 'https://127.0.0.1:8443/api/v1/runtime/capabilities') {
					return Promise.resolve(Response.json({ version: { app: '0.1.10', api: 'v1' } }));
				}
				return originalFetch(url, options);
			});
		let create = browser.tabs.create;
		globalThis.acadeMateImportRequest = new Promise(resolve => {
			sinon.stub(browser.tabs, 'create').callsFake(properties => {
				if (properties.url === importURL) {
					resolve(properties.url);
					return Promise.resolve();
				}
				return create(properties);
			});
			});
		}, importURL);

		try {
			let chooser = await openChooser();
			assert.exists(await chooser.$('button[data-destination="zotero"]'));
			await chooser.click('button[data-destination="academate"]');
			assert.equal(await background(() => globalThis.acadeMateImportRequest), importURL);
		}
		finally {
			await background(() => {
				browser.tabs.create.restore();
				globalThis.fetch.restore();
				delete globalThis.acadeMateImportRequest;
			});
		}
	});

	it('calls the original Zotero first-use flow when chosen from the toolbar', async function () {
		await background(() => {
			let send = Zotero.Messaging.sendMessage;
			globalThis.acadeMateZoteroAction = new Promise(resolve => {
				sinon.stub(Zotero.Messaging, 'sendMessage').callsFake((name, args, tab, ...rest) => {
					if (name === 'firstUse') {
						resolve(tab.url);
						return Promise.resolve();
					}
					return send(name, args, tab, ...rest);
				});
			});
		});
		try {
			let chooser = await openChooser();
			await chooser.click('button[data-destination="zotero"]');
			assert.equal(await background(() => globalThis.acadeMateZoteroAction), paper);
		}
		finally {
			await background(() => {
				Zotero.Messaging.sendMessage.restore();
				delete globalThis.acadeMateZoteroAction;
			});
		}
	});

	it('keeps the original toolbar action on an unrelated page', async function () {
		await page.goto('https://example.org/paper');
		let popup = await background(async tabId => {
			await Zotero.Connector_Browser._updateExtensionUI(await browser.tabs.get(tabId));
			return browser.action.getPopup({ tabId });
		}, tabId);
		assert.equal(popup, '');
	});
});
