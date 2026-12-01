/* SPDX-License-Identifier: AGPL-3.0-or-later */

const params = new URLSearchParams(window.location.search);
const choices = document.getElementById('choices');
const status = document.querySelector('[role="status"]');
const buttons = [...choices.querySelectorAll('button')];
const i18n = globalThis.chrome?.i18n ?? browser.i18n;
document.documentElement.lang = i18n.getUILanguage();
buttons[0].textContent = i18n.getMessage('general_saveTo', ['Zotero']);
buttons[1].textContent = i18n.getMessage('academate_save');

if (params.has('notice')) {
	document.body.classList.add('notice');
	showError(params.get('notice'));
}
else {
	choices.hidden = false;
	choices.addEventListener('click', async event => {
		let destination = event.target.dataset.destination;
		if (!destination) return;
		for (let button of buttons) button.disabled = true;
		status.hidden = true;
		try {
			let result = await browser.runtime.sendMessage({
				type: 'academate-choose-destination',
				tabId: Number(params.get('tabId')),
				destination,
			});
			if (result?.ok) window.close();
			else showError(result?.error);
		}
		catch (error) {
			console.error(error);
			showError();
		}
		finally {
			for (let button of buttons) button.disabled = false;
		}
	});
}

function showError(key) {
	status.textContent = (key?.startsWith('academate_') && i18n.getMessage(key))
		|| i18n.getMessage('academate_openFailed');
	status.hidden = false;
}
