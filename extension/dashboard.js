"use strict";

const elements = Object.fromEntries([
  "source", "header-note", "result-step", "preview", "preview-status", "selection", "search-summary", "search-notice", "selection-actions",
  "select-all", "clear-selection", "resume-list", "run-controls", "limit", "max-pages",
  "run-summary", "start", "stop", "run-metrics", "pages", "processed", "attempted",
  "collected", "skipped", "run-status", "download", "import", "report-file", "file-status",
  "viewer", "filter", "filter-status", "results-table", "record-list", "viewer-nav",
  "viewer-prev", "viewer-next", "viewer-page",
].map((id) => [id, document.getElementById(id)]));

let items = [];
let choices = [];
let pageKey = null;
let hasNext = false;
let active = null;
const records = new Map();
const expanded = new Set();
const sectionSearch = new WeakMap();
const viewerPageSize = 50;
let viewerPage = 0;
let viewerPending = false;

const fields = ["ФИО", "Должность", "Город", "Зарплата", "Опыт", "Последнее место работы", "Телефон", "Email", "Мессенджеры"];
const fullDetailStatuses = new Set(["Страница резюме прочитана", "Полное резюме прочитано"]);

const source = new URLSearchParams(location.search).get("tab") || "";
const tabId = /^\d+$/.test(source) && Number.isSafeInteger(Number(source)) ? Number(source) : null;
if (tabId === null) {
  elements.preview.disabled = true;
  if (location.hash === "#viewer") {
    elements.source.hidden = true;
    elements["result-step"].hidden = true;
    elements["header-note"].textContent = "Откройте Excel-отчёт расширения, чтобы искать по списку и читать собранные резюме.";
  } else {
    status("preview-status", "Откройте поиск резюме на hh.kz и запустите панель через значок расширения.", true);
  }
}

function status(id, message, isError = false) {
  const target = elements[id];
  const text = String(message ?? "");
  if (target.textContent !== text) target.textContent = text;
  target.hidden = !text;
  target.classList.toggle("error", isError);
}

function setActive(task) {
  active = task;
  const busy = Boolean(task);
  elements.preview.disabled = busy || tabId === null;
  elements.limit.disabled = busy;
  elements["max-pages"].disabled = busy;
  elements.import.disabled = busy;
  for (const choice of choices) choice.disabled = busy;
  elements.stop.hidden = task?.kind !== "run";
  elements.stop.disabled = task?.controller?.signal.aborted ?? false;
  updateSelection();
}

function selectedItems() {
  return items.filter((_, index) => choices[index].checked);
}

function nonnegativeInteger(input) {
  const value = input.valueAsNumber;
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function updateSelection() {
  const count = selectedItems().length;
  const limit = nonnegativeInteger(elements.limit);
  const maxPages = nonnegativeInteger(elements["max-pages"]);
  const valid = limit !== null && maxPages !== null;
  elements["select-all"].disabled = Boolean(active) || count === items.length;
  elements["clear-selection"].disabled = Boolean(active) || count === 0;
  elements.start.disabled = Boolean(active) || !pageKey || count === 0 || !valid;
  elements.download.disabled = records.size === 0;
  let pageSummary = "Только текущая страница.";
  if (hasNext && maxPages !== 1) {
    pageSummary = maxPages === 0 ? "Далее — до конца выдачи." : `Всего — до ${maxPages} стр.`;
  }
  elements["run-summary"].textContent = valid
    ? `Выбрано на этой странице: ${count}. ${pageSummary} Лимит новых открытий: ${limit}.`
    : `Выбрано на этой странице: ${count}. Укажите целое неотрицательное число в каждом поле.`;
}

function resetPreview() {
  items = [];
  choices = [];
  pageKey = null;
  hasNext = false;
  elements.selection.hidden = true;
  elements["resume-list"].replaceChildren();
  status("preview-status", "");
  updateSelection();
}

function resumeLink(value) {
  try {
    const url = new URL(value);
    const hhDomain = url.hostname === "hh.kz" || url.hostname.endsWith(".hh.kz");
    if (url.protocol === "https:" && hhDomain && !url.port && !url.username && !url.password && /^\/resume\/[^/]+\/?$/.test(url.pathname)) {
      return url.href;
    }
  } catch {
    // A result can have no site link.
  }
  return null;
}

function renderPreview(preview) {
  items = preview.items;
  choices = [];
  pageKey = preview.pageKey;
  hasNext = preview.hasNext;
  const list = document.createDocumentFragment();
  for (const [index, item] of items.entries()) {
    const row = document.createElement("div");
    row.className = "resume";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.id = `candidate-${index}`;
    choices.push(checkbox);
    const label = document.createElement("label");
    label.htmlFor = checkbox.id;
    label.textContent = item.title || "Резюме без названия";
    if (item.area) {
      const area = document.createElement("small");
      area.textContent = item.area;
      label.append(area);
    }
    if (item.alreadyOpen) {
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = "Контакты уже открыты";
      label.append(badge);
    }
    row.append(checkbox, label);
    const href = resumeLink(item.url);
    if (href) {
      const link = document.createElement("a");
      link.href = href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Резюме";
      row.append(link);
    }
    list.append(row);
  }
  elements["resume-list"].replaceChildren(list);
  const opened = items.filter((item) => item.alreadyOpen).length;
  elements["search-summary"].textContent = items.length
    ? `Карточек на странице: ${items.length}. Контакты уже открыты: ${opened}.`
    : "На странице не найдено карточек резюме.";
  elements["search-notice"].textContent = preview.notice || "";
  elements["search-notice"].hidden = !preview.notice;
  for (const id of ["selection-actions", "resume-list", "run-controls"]) {
    elements[id].hidden = items.length === 0;
  }
  elements.selection.hidden = false;
}

function renderProgress(progress) {
  if (progress.record) addRecord(progress.record);
  for (const record of progress.records ?? []) addRecord(record);
  for (const id of ["pages", "processed", "attempted", "skipped"]) {
    if (progress[id] != null) elements[id].textContent = progress[id];
  }
  updateRecordCount();
  if (progress.record || progress.records?.length) scheduleViewer();
  if (progress.message && !active?.controller?.signal.aborted) status("run-status", progress.message);
}

function addRecord(record) {
  if (typeof record?.id !== "string" || !record.id || !Array.isArray(record.summary)) return;
  const previous = records.get(record.id);
  if (!previous) {
    records.set(record.id, record);
    return;
  }
  const sections = record.sections ?? [];
  const oldSections = previous.sections ?? [];
  const full = fullDetailStatuses.has(record.detailStatus);
  const previousFull = fullDetailStatuses.has(previous.detailStatus);
  const useOldDetails = previousFull && !full ||
    full === previousFull && oldSections.length > sections.length ||
    sections.length === 0 && oldSections.length > 0;
  const hadContact = previous.summary.slice(6, 9).some(Boolean);
  const hasContact = record.summary.slice(6, 9).some(Boolean);
  records.set(record.id, {
    ...record,
    url: record.url || previous.url,
    photo: record.photo || previous.photo,
    employment: record.employment?.length ? record.employment : previous.employment,
    pdfBase64: record.pdfBase64 || previous.pdfBase64,
    pdfOrigin: record.pdfOrigin || previous.pdfOrigin,
    assetsChecked: record.assetsChecked || previous.assetsChecked,
    summary: previous.summary.map((value, index) => record.summary[index] || value),
    contactStatus: hadContact && !hasContact ? previous.contactStatus : record.contactStatus,
    detailStatus: useOldDetails ? previous.detailStatus : record.detailStatus,
    sections: useOldDetails ? oldSections : sections,
  });
}

function updateRecordCount() {
  elements.collected.textContent = records.size;
  elements.download.disabled = records.size === 0;
}

function createText(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function fillDetail(container, record) {
  container.append(createText("p", record.detailStatus || "Статус чтения неизвестен"));
  const metadata = document.createElement("dl");
  for (const [index, label] of fields.entries()) {
    const value = record.summary[index];
    if (value) metadata.append(createText("dt", label), createText("dd", value));
  }
  container.append(metadata);
  for (const section of record.sections ?? []) {
    if (!section?.text) continue;
    container.append(createText("h3", section.title || "Дополнительные сведения"), createText("p", section.text));
  }
  const href = resumeLink(record.url || record.summary[9]);
  if (href) {
    const link = createText("a", "Открыть исходное резюме на hh.kz");
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    container.append(link);
  }
}

function recordRows(record, index) {
  const row = document.createElement("tr");
  const [name, title, area] = record.summary;
  const cells = [name, title, area, record.contactStatus].map((value) => createText("td", value || "—"));
  const action = document.createElement("td");
  const toggle = createText("button", "Показать детали");
  toggle.type = "button";
  toggle.className = "secondary record-toggle";
  toggle.setAttribute("aria-controls", `record-details-${index}`);
  toggle.setAttribute("data-resume-id", record.id);
  action.append(toggle);
  row.append(...cells, action);

  const detail = document.createElement("tr");
  detail.id = `record-details-${index}`;
  detail.className = "detail-row";
  const detailCell = document.createElement("td");
  detailCell.colSpan = 5;
  detail.append(detailCell);
  let loaded = false;
  function showDetail(open) {
    detail.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open ? "Скрыть детали" : "Показать детали";
    if (open && !loaded) {
      fillDetail(detailCell, record);
      loaded = true;
    }
  }
  toggle.addEventListener("click", () => {
    if (expanded.has(record.id)) expanded.delete(record.id);
    else expanded.add(record.id);
    showDetail(expanded.has(record.id));
  });
  showDetail(expanded.has(record.id));
  return { row, detail, toggle };
}

function renderViewer() {
  elements.viewer.hidden = records.size === 0;
  if (records.size === 0) return;
  const query = elements.filter.value.toLocaleLowerCase("ru").trim();
  const terms = query.split(/\s+/).filter(Boolean);
  const filtered = [];
  for (const record of records.values()) {
    if (terms.length > 0) {
      const phoneDigits = String(record.summary[6] ?? "").replace(/\D/g, "");
      const text = `${record.summary.slice(0, fields.length).join(" ")} ${phoneDigits}`.toLocaleLowerCase("ru");
      const remaining = terms.filter((term) => !text.includes(term));
      if (remaining.length) {
        if (!sectionSearch.has(record)) {
          const sectionText = (record.sections ?? []).map((section) => `${section.title} ${section.text}`).join(" ");
          sectionSearch.set(record, sectionText.toLocaleLowerCase("ru"));
        }
        const detailText = sectionSearch.get(record);
        if (!remaining.every((term) => detailText.includes(term))) continue;
      }
    }
    filtered.push(record);
  }
  const pageCount = Math.ceil(filtered.length / viewerPageSize);
  viewerPage = Math.min(viewerPage, Math.max(0, pageCount - 1));
  const first = viewerPage * viewerPageSize;
  const list = document.createDocumentFragment();
  const focusedId = document.activeElement?.getAttribute("data-resume-id");
  let nextFocus;
  filtered.slice(first, first + viewerPageSize).forEach((record, index) => {
    const { row, detail, toggle } = recordRows(record, first + index);
    if (record.id === focusedId) nextFocus = toggle;
    list.append(row, detail);
  });
  elements["record-list"].replaceChildren(list);
  nextFocus?.focus({ preventScroll: true });
  elements["filter-status"].textContent = `Найдено: ${filtered.length} из ${records.size}.`;
  elements["results-table"].hidden = pageCount === 0;
  elements["viewer-nav"].hidden = pageCount <= 1;
  elements["viewer-prev"].disabled = viewerPage === 0;
  elements["viewer-next"].disabled = viewerPage + 1 >= pageCount;
  elements["viewer-page"].textContent = `Страница ${viewerPage + 1} из ${pageCount}`;
}

function scheduleViewer() {
  if (viewerPending) return;
  viewerPending = true;
  setTimeout(() => {
    viewerPending = false;
    renderViewer();
  }, 120);
}

elements.filter.addEventListener("input", () => {
  viewerPage = 0;
  renderViewer();
});
elements["viewer-prev"].addEventListener("click", () => {
  if (viewerPage > 0) viewerPage -= 1;
  renderViewer();
});
elements["viewer-next"].addEventListener("click", () => {
  viewerPage += 1;
  renderViewer();
});

elements.import.addEventListener("click", () => {
  if (!active) elements["report-file"].click();
});

elements["report-file"].addEventListener("change", async () => {
  const input = elements["report-file"];
  const file = input.files?.[0];
  input.value = "";
  if (!file || active) return;
  setActive({ kind: "import" });
  status("file-status", "Открываю отчёт…");
  try {
    const imported = globalThis.hhXlsx.readReport(new Uint8Array(await file.arrayBuffer()));
    for (const record of imported) { addRecord(record); await hhArchive.put(records.get(record.id)); }
    updateRecordCount();
    viewerPage = 0;
    elements.filter.value = "";
    renderViewer();
    status("file-status", `В отчёте ${imported.length} резюме. Всего в списке ${records.size}.`);
  } catch {
    status("file-status", "Не удалось открыть файл. Выберите неизменённый отчёт XLSX, который скачали из расширения.", true);
  } finally {
    setActive(null);
  }
});

elements.preview.addEventListener("click", async () => {
  if (active || tabId === null) return;
  resetPreview();
  setActive({ kind: "preview" });
  status("preview-status", "Читаю список с вкладки hh.kz…");
  try {
    const preview = await globalThis.hhSession.preview({ tabId });
    renderPreview(preview);
    status("preview-status", "Список загружен. На этом шаге квота не расходуется.");
  } catch (error) {
    status("preview-status", error.message || "Не удалось загрузить список резюме.", true);
  } finally {
    setActive(null);
  }
});

function selectAll(checked) {
  if (active) return;
  for (const choice of choices) choice.checked = checked;
  updateSelection();
}

elements["select-all"].addEventListener("click", () => selectAll(true));
elements["clear-selection"].addEventListener("click", () => selectAll(false));
elements["resume-list"].addEventListener("change", updateSelection);
elements.limit.addEventListener("input", updateSelection);
elements["max-pages"].addEventListener("input", updateSelection);

elements.start.addEventListener("click", async () => {
  if (active || elements.start.disabled) return;
  const selection = selectedItems();
  const limit = nonnegativeInteger(elements.limit);
  const maxPages = nonnegativeInteger(elements["max-pages"]);
  const mayNavigate = hasNext && maxPages !== 1;
  const controller = new AbortController();
  setActive({ kind: "run", controller });
  elements["run-metrics"].hidden = false;
  status("file-status", "");
  renderProgress({ pages: 0, processed: 0, attempted: 0, skipped: 0, message: "Обрабатываю выбранные резюме…" });
  try {
    const result = await globalThis.hhSession.collect({
      tabId, pageKey, items: selection, limit, maxPages, signal: controller.signal,
      onProgress: renderProgress,
      knownIds: [...records.values()].filter(r => fullDetailStatuses.has(r.detailStatus) && r.summary.slice(6,9).some(Boolean) && r.assetsChecked).map(r => r.id),
      onRecord: async record => { await archiveReady; addRecord(record); const saved=records.get(record.id); await hhArchive.put(saved); await hhCrm.autoSend(saved); },
      beforeOpen: async (id, search) => { await archiveReady; return hhArchive.journal(id, search); },
    });
    renderProgress(result);
    status("run-status", result.message || (controller.signal.aborted ? "Сбор остановлен." : "Сбор завершён."));
  } catch (error) {
    status("run-status", error.message || "Сбор прервался. Можно скачать собранные строки.", !controller.signal.aborted);
  } finally {
    if (mayNavigate) {
      resetPreview();
      status("preview-status", "Для нового запуска загрузите список с текущей страницы hh.kz.");
    }
    setActive(null);
    renderViewer();
  }
});

elements.stop.addEventListener("click", () => {
  if (active?.kind !== "run") return;
  active.controller.abort();
  elements.stop.disabled = true;
  status("run-status", "Останавливаю сбор. Текущая операция может завершиться…");
});

elements.download.addEventListener("click", () => {
  if (elements.download.disabled) return;
  try {
    const workbook = globalThis.hhXlsx.makeReport([...records.values()]);
    const blob = new Blob([workbook], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const href = URL.createObjectURL(blob);
    const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Qyzylorda" }).format(new Date());
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = `hh-kz-resumes-${date}.xlsx`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(href), 30000);
    status("file-status", "Excel-файл передан в загрузки браузера.");
  } catch {
    status("file-status", "Не удалось создать Excel-файл.", true);
  }
});


const archiveReady = (async () => {
  setActive({ kind: "restore" });
  try {
    for (const record of await hhArchive.all()) addRecord(record);
    updateRecordCount(); renderViewer();
    if (records.size) status("file-status", `Восстановлено из архива браузера: ${records.size} резюме.`);
  } catch (error) {
    status("file-status", `Архив недоступен: ${error.message}`, true);
    throw error;
  } finally { setActive(null); }
})();
archiveReady.catch(() => {});

document.getElementById("archive-download").addEventListener("click", async () => {
  try {
    await archiveReady;
    const blob = new Blob([JSON.stringify({format:"hh-candidates", version:1, exportedAt:new Date().toISOString(), records:[...records.values()], openings:await hhArchive.openings()})], {type:"application/json"});
    const url=URL.createObjectURL(blob), a=document.createElement("a");
    a.href=url; a.download=`hh-candidates-${new Date().toISOString().slice(0,10)}.json`; a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
    status("file-status", "Архив кандидатов передан в загрузки.");
  } catch(error) { status("file-status", error.message, true); }
});
document.getElementById("archive-import").addEventListener("click", () => {
  if(!active) document.getElementById("archive-file").click();
});
document.getElementById("archive-file").addEventListener("change", async event => {
  const file=event.target.files?.[0]; event.target.value="";
  if(!file || active) return;
  setActive({kind:"import"});
  try {
    await archiveReady;
    const data=JSON.parse(await file.text());
    if(data.format!=="hh-candidates" || data.version!==1 || !Array.isArray(data.records)) throw new Error("Неизвестный формат архива");
    for(const record of data.records) {
      hhArchive.validate(record);
    }
    for(const record of data.records) { addRecord(record); await hhArchive.put(records.get(record.id)); }
    updateRecordCount(); renderViewer();
    status("file-status", `Архив открыт. Резюме: ${records.size}.`);
  } catch(error) { status("file-status", error.message, true); }
  finally {setActive(null);}
});


document.getElementById("crm-connect").addEventListener("click", async()=>{
  try { await hhCrm.connect(document.getElementById("crm-url").value); }
  catch(error){hhCrm.notice(error.message,true);}
});
document.getElementById("crm-sync").addEventListener("click", async()=>{
  if(active)return;
  setActive({kind:"sync"});
  try {await archiveReady;await hhCrm.sendAll([...records.values()]);}
  catch(error){hhCrm.notice(error.message,true);}
  finally{setActive(null);}
});
