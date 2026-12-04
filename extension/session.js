'use strict';

(() => {
  const extension = globalThis.browser ?? globalThis.chrome;
  const headers = Object.freeze([
    'ФИО', 'Должность', 'Город', 'Зарплата', 'Опыт', 'Последнее место работы',
    'Телефон', 'Email', 'Мессенджеры', 'Резюме',
  ]);
  const fields = ['name', 'title', 'area', 'salary', 'experience', 'lastJob', 'phone', 'email', 'messengers'];
  const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

  async function inject(tabId, script, input) {
    let frames;
    try {
      frames = await extension.scripting.executeScript({ target: { tabId }, func: script, args: [input] });
    } catch {
      throw new Error('Не удалось прочитать вкладку. Проверьте, что расширению разрешена работа на hh.kz.');
    }
    const result = frames?.[0]?.result;
    if (!result || typeof result !== 'object') throw new Error('Вкладка hh.kz перестала отвечать.');
    return result;
  }

  async function preview({ tabId }) {
    const result = await inject(tabId, hhPage, { kind: 'preview' });
    if (!Array.isArray(result.items)) throw new Error(result.stop || 'Не удалось загрузить карточки.');
    return result;
  }

  function nextOf(currentAddress, targetAddress) {
    try {
      const current = new URL(currentAddress);
      const target = new URL(targetAddress);
      if (current.protocol !== 'https:' || current.origin !== target.origin || target.username || target.password ||
          !/^(?:[a-z0-9-]+\.)*hh\.kz$/i.test(current.hostname) || !/^\/search\/resume\/?$/.test(target.pathname)) return false;
      const currentPage = Number(current.searchParams.get('page') || 0);
      if (target.searchParams.get('page') !== String(currentPage + 1)) return false;
      for (const url of [current, target]) {
        for (const key of [...url.searchParams.keys()]) {
          if (/^(?:page|from|hhtm\w*|utm_\w+|search_session_id)$/i.test(key)) url.searchParams.delete(key);
        }
        url.searchParams.sort();
      }
      return current.search === target.search;
    } catch {
      return false;
    }
  }

  async function advance(tabId, pageKey, signal) {
    let result;
    try {
      result = await inject(tabId, hhPage, { kind: 'next', pageKey });
    } catch {
      // A click can replace the document before its return value reaches the panel.
    }
    if (result?.finished || signal?.aborted) return null;
    if (result?.stop) throw new Error(result.stop);
    if (result?.nextUrl) {
      if (!nextOf(pageKey, result.nextUrl)) throw new Error('Ссылка на следующую страницу меняет фильтры поиска.');
      const tab = await extension.tabs.get(tabId);
      if (tab.pendingUrl || (tab.url && tab.url.split('#')[0] !== pageKey)) {
        throw new Error('Вкладка поиска изменилась до перехода. Загрузите список заново.');
      }
      if (signal?.aborted) return null;
      await extension.tabs.update(tabId, { url: result.nextUrl });
    }

    const until = Date.now() + 16000;
    while (!signal?.aborted && Date.now() < until) {
      const tab = await extension.tabs.get(tabId);
      if (tab.status !== 'loading') {
        const next = await preview({ tabId }).catch(() => null);
        if (next?.pageKey && next.pageKey !== pageKey) {
          if (!nextOf(pageKey, next.pageKey)) throw new Error('Выдача изменилась. Проверьте текущую страницу и фильтры hh.kz.');
          if (next.items.length) return next;
        }
      }
      await delay(350);
    }
    if (signal?.aborted) return null;
    throw new Error('Следующая страница не загрузилась. Проверьте вкладку hh.kz.');
  }

  function resumeUrl(address, id) {
    try {
      const url = new URL(address);
      const match = /^\/resume\/([A-Za-z0-9_-]{1,60})\/?$/.exec(url.pathname);
      if (url.protocol === 'https:' && !url.port && !url.username && !url.password &&
          /^(?:[a-z0-9-]+\.)*hh\.kz$/i.test(url.hostname) && match && match[1] === id) {
        url.hash = '';
        return url.href;
      }
    } catch {
      return null;
    }
    return null;
  }

  function isAccessPage(address) {
    try {
      const url = new URL(address);
      return url.protocol === 'https:' && /^(?:[a-z0-9-]+\.)*hh\.kz$/i.test(url.hostname) &&
        /^\/(?:account\/login|login|auth|captcha|access_denied)(?:\/|$)/i.test(url.pathname);
    } catch {
      return false;
    }
  }

  async function readDetails(worker, item, signal) {
    const url = resumeUrl(item.detailUrl, item.id) || resumeUrl(item.url, item.id);
    if (!url || worker.disabled || signal?.aborted) return null;
    const previousId = worker.resumeId;
    try {
      if (worker.tabId != null) {
        const tab = await extension.tabs.get(worker.tabId).catch(() => null);
        if (!resumeUrl(tab?.url, previousId)) {
          worker.disabled = true;
          return null;
        }
      }
      if (signal?.aborted) return null;
      if (worker.tabId == null) {
        const tab = await extension.tabs.create({ url, active: false });
        worker.tabId = tab.id;
      } else {
        await extension.tabs.update(worker.tabId, { url });
      }
      worker.resumeId = item.id;
      worker.previousId = previousId;

      const until = Date.now() + 12000;
      let tried = false;
      while (!signal?.aborted && Date.now() < until) {
        const tab = await extension.tabs.get(worker.tabId);
        if (tab.status !== 'loading' && resumeUrl(tab.url, item.id)) {
          const detail = await inject(worker.tabId, hhDetail, { id: item.id });
          if (!detail.retryable || tried) { const assets=await inject(worker.tabId, hhAssets, {id:item.id}).catch(()=>({})); return {...detail,...assets}; }
          tried = true;
        } else if (tab.status === 'complete' && tab.url && tab.url !== 'about:blank' &&
                   !resumeUrl(tab.url, previousId) && !tab.pendingUrl) {
          worker.disabled = true;
          worker.stopError = isAccessPage(tab.url) ? 'HH требует вход или проверку. Откройте вкладку HH и продолжите после проверки.' : 'Страница резюме недоступна. Проверьте вкладку HH перед продолжением.';
          return null;
        }
        await delay(tried ? 700 : 250);
      }
    } catch {
      worker.disabled = true;
    }
    if (!signal?.aborted) worker.disabled = true;
    return null;
  }

  async function closeDetailTab(worker) {
    if (worker.tabId == null) return;
    try {
      const tab = await extension.tabs.get(worker.tabId);
      if (resumeUrl(tab.url, worker.resumeId) || resumeUrl(tab.pendingUrl, worker.resumeId) || tab.url === 'about:blank' ||
          (tab.status === 'loading' && resumeUrl(tab.url, worker.previousId)) ||
          (worker.disabled && tab.active === false && isAccessPage(tab.url))) {
        await extension.tabs.remove(worker.tabId);
      }
    } catch {
      // The user or browser may already have closed the temporary tab.
    }
  }

  function mergeRecord(item, result, detail, interrupted) {
    const summary = [...result.row];
    const patch = detail?.summaryPatch || {};
    for (const [index, key] of fields.entries()) {
      const value = patch[key];
      if (typeof value !== 'string' || !value.trim()) continue;
      if (index >= 6) {
        summary[index] = [...new Set([summary[index], value].flatMap(text => (text || '').split('\n')).map(text => text.trim()).filter(Boolean))].join('\n');
      } else if (key === 'name' || !summary[index]) {
        summary[index] = value;
      }
    }
    const sections = Array.isArray(detail?.sections) ? detail.sections : [];
    const detailStatus = detail?.detailStatus === 'ok' ? 'Полное резюме прочитано' :
      detail?.detailStatus === 'partial' || sections.length ? 'Резюме прочитано частично' :
        interrupted ? 'Чтение не завершено' : 'Доступна только карточка';
    const contactStatus = result.contactStatus === 'Требуют проверки' ? result.contactStatus :
      (summary[6] || summary[7] || summary[8]) ? 'Открыты' : result.contactStatus || 'Не найдены';
    return { id: item.id, url: item.url, summary, contactStatus, detailStatus, sections, employment:detail?.employment, photo:detail?.photo, pdfBase64:detail?.pdfBase64, pdfOrigin:detail?.pdfOrigin, pdfError:detail?.pdfError, assetsChecked:detail?.assetsChecked };
  }

  async function collect({ tabId, pageKey, items, limit, maxPages, signal, onProgress, onRecord, beforeOpen, knownIds = [] }) {
    if (!pageKey || !Number.isSafeInteger(limit) || limit < 0 || !Number.isSafeInteger(maxPages) || maxPages < 0) {
      throw new Error('Загрузите список и укажите целые неотрицательные лимиты.');
    }
    const state = { records: [], attempted: 0, skipped: 0, processed: 0, pages: 0, message: '' };
    const selection = new Set(items.map(item => item.id));
    const seen = new Set(knownIds);
    const worker = {};
    const report = (message, record) => onProgress?.({
      attempted: state.attempted, skipped: state.skipped, processed: state.processed, pages: state.pages, message, record,
    });

    async function processPage(page) {
      const queue = state.pages === 1 ? page.items.filter(item => selection.has(item.id)) : page.items;
      for (const item of queue) {
        if (signal?.aborted) break;
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        let allowOpen = state.attempted < limit;
        let result;
        try {
          if (allowOpen && beforeOpen) allowOpen = await beforeOpen(item.id, page.pageKey);
          result = await inject(tabId, hhPage, { kind: 'step', pageKey: page.pageKey, id: item.id, allowOpen });
        } catch (error) {
          if (allowOpen) state.attempted += 1;
          throw new Error(`${error.message}${allowOpen ? ' Проверьте последнее открытие: оно могло выполниться.' : ''}`);
        }
        if (result.attempted) state.attempted += 1;
        let record;
        if (Array.isArray(result.row)) {
          report(`Страница ${state.pages}. Чтение резюме…`);
          const detail = result.stop || signal?.aborted ? null : await readDetails(worker, item, signal);
          record = mergeRecord(item, result, detail, Boolean(result.stop || signal?.aborted));
          await onRecord?.(record);
          state.records.push(record);
        } else {
          state.skipped += 1;
        }
        state.processed += 1;
        report(result.stop || `Страница ${state.pages}. Обрабатываются резюме…`, record);
        if (result.stop || worker.stopError) throw new Error(result.stop || worker.stopError);
        if (!signal?.aborted) await delay(300);
      }
    }

    async function run() {
      try {
        let page = await preview({ tabId });
        if (page.pageKey !== pageKey) throw new Error('Страница изменилась. Загрузите список резюме заново.');
        if (!page.items.some(item => selection.has(item.id))) throw new Error('Выбранные резюме больше не видны на текущей странице.');
        while (page && !signal?.aborted) {
          state.pages += 1;
          report(`Обрабатывается страница ${state.pages}…`);
          await processPage(page);
          if (signal?.aborted || (maxPages && state.pages >= maxPages) || !page.hasNext) break;
          report('Загружается следующая страница выдачи…');
          page = await advance(tabId, page.pageKey, signal);
        }
        state.message = signal?.aborted ? 'Сбор остановлен.' : 'Сбор завершён.';
      } catch (error) {
        state.message = `Сбор остановлен. ${error.message}`;
      } finally {
        await closeDetailTab(worker);
      }
      state.message += state.records.length ? ' Собранные резюме можно просмотреть и скачать.' : ' За этот запуск строки не добавлены.';
      return state;
    }

    if (!navigator.locks) return run();
    return navigator.locks.request(`hh-kz-collect-${tabId}`, { ifAvailable: true }, lock => {
      if (lock) return run();
      return { ...state, message: 'В другой панели уже идёт сбор с этой вкладки hh.kz.' };
    });
  }

  globalThis.hhSession = Object.freeze({ headers, preview, collect });
})();
