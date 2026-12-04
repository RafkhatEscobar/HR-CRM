'use strict';

const extension = globalThis.browser ?? globalThis.chrome;
const openButton = document.getElementById('open');
const viewButton = document.getElementById('view');
const errorMessage = document.getElementById('error');

async function openPanel(viewOnly) {
  openButton.disabled = true;
  viewButton.disabled = true;
  errorMessage.hidden = true;
  try {
    const dashboard = new URL(extension.runtime.getURL('dashboard.html'));
    if (viewOnly) {
      dashboard.hash = 'viewer';
    } else {
      const [tab] = await extension.tabs.query({ active: true, currentWindow: true });
      if (!Number.isInteger(tab?.id) || (tab.url && !/^https:\/\/(?:[a-z0-9-]+\.)*hh\.kz\/search\/resume\/?(?:[?#]|$)/i.test(tab.url))) {
        errorMessage.textContent = 'Откройте страницу поиска по базе резюме hh.kz, затем нажмите значок расширения в этой вкладке.';
        errorMessage.hidden = false;
        return;
      }
      dashboard.searchParams.set('tab', tab.id);
    }
    await extension.tabs.create({ url: dashboard.href });
    window.close();
  } catch {
    errorMessage.textContent = 'Не удалось открыть вкладку выгрузки. Попробуйте ещё раз.';
    errorMessage.hidden = false;
  } finally {
    openButton.disabled = false;
    viewButton.disabled = false;
  }
}

openButton.addEventListener('click', () => openPanel(false));
viewButton.addEventListener('click', () => openPanel(true));
