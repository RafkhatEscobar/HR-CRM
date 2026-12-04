'use client';

import {useMemo, useRef, useState} from 'react';
import {AlertCircle, CalendarDays, Check, ChevronDown, Download, FileSpreadsheet, Filter, LoaderCircle, RotateCcw, Search, SlidersHorizontal, X} from 'lucide-react';
import {can, canExportTeam} from '@/lib/access-types';
import {appPath} from '@/lib/base-path';
import {candidateMatchesQuery} from '@/lib/candidate-search';
import {dateScopeRange, type DateScopeMode} from '@/lib/date-scope';
import {availableReportYears, reportRecruiters, type Metric} from '@/lib/recruitment-report';
import {matchesReportSelections, reportFilterFields, reportMetricChoices, reportSummaryRows, type ReportFilterField, type ReportFilterSelections} from '@/lib/report-filters';
import {hasCandidateIssues, localToday, STAGES, type Bootstrap, type Candidate} from '@/lib/types';
import styles from './report-center.module.css';

export type ReportFilters = {
  from?: string; to?: string; recruiterId?: string; city?: string; direction?: string; result?: string; stage?: string;
  recruiterIds?: string[]; cities?: string[]; directions?: string[]; results?: string[]; stages?: string[];
  metrics?: Metric[]; search?: string; scope?: string; group?: 'day' | 'month';
};

type ReportPeriod = DateScopeMode | 'year';
type Option = {value: string; label: string};
const number = (value: number) => value.toLocaleString('ru-RU');
const defaultMetrics: Metric[] = ['interviews', 'hires', 'expectedHires', 'processed', 'contact'];
const quickPeriods: {value: ReportPeriod; label: string}[] = [
  {value: 'today', label: 'За сегодня'}, {value: 'last7', label: 'За последнюю неделю'},
  {value: 'currentMonth', label: 'За месяц'}, {value: 'custom', label: 'Свои даты'},
];
const selectionKeys = {recruiterId: 'recruiterIds', city: 'cities', direction: 'directions', result: 'results', stage: 'stages'} as const;

function initialSelections(filters: ReportFilters): ReportFilterSelections {
  return Object.fromEntries(reportFilterFields.map(field => [field,
    [...new Set([...(filters[selectionKeys[field]] || []), filters[field] || ''].map(value => value.trim()).filter(Boolean))],
  ])) as ReportFilterSelections;
}

function FilterSelect({label, allLabel, options, selected, onChange}: {
  label: string; allLabel: string; options: Option[]; selected: string[]; onChange: (values: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const details = useRef<HTMLDetailsElement>(null);
  const visible = options.filter(option => option.label.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru')));
  function toggle(value: string) {
    onChange(selected.includes(value) ? selected.filter(item => item !== value) : [...selected, value]);
  }
  return <div className={styles.filterField}>
    <span className={styles.fieldLabel}>{label}</span>
    <details ref={details} name="hr-report-filters" className={styles.select}
      onBlur={event => {if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.removeAttribute('open');}}
      onKeyDown={event => {if (event.key === 'Escape') {event.preventDefault(); details.current?.removeAttribute('open'); details.current?.querySelector('summary')?.focus();}}}>
      <summary aria-label={label}>
        <span>{selected.length ? `Выбрано ${selected.length}` : allLabel}</span>
        {selected.length > 0 && <b>{selected.length}</b>}<ChevronDown size={15}/>
      </summary>
      <div className={styles.popover}>
        <label className={styles.optionSearch}><Search size={15}/><input value={query}
          aria-label={`Поиск в фильтре «${label}»`} placeholder="Найти значение"
          onChange={event => setQuery(event.target.value)}/></label>
        <div className={styles.selectActions}>
          <button type="button" onClick={() => onChange([])}>Все значения</button>
          <button type="button" onClick={() => {details.current?.removeAttribute('open'); setQuery('');}}>Готово</button>
        </div>
        <div className={styles.options}>
          {visible.map(option => <label key={option.value}>
            <input type="checkbox" checked={selected.includes(option.value)} onChange={() => toggle(option.value)}/>
            <span>{option.label}</span>
          </label>)}
          {!visible.length && <p>Значения не найдены.</p>}
        </div>
      </div>
    </details>
    {selected.length > 0 && <div className={styles.chips}>{selected.map(value => <button type="button" key={value}
      title={`Убрать ${options.find(option => option.value === value)?.label || value}`} onClick={() => toggle(value)}>
      <span>{options.find(option => option.value === value)?.label || value}</span><X size={11}/>
    </button>)}</div>}
  </div>;
}

export default function ReportCenter({data, onOpen, initialFilters = {}}: {
  data: Bootstrap; onOpen: (candidate: Candidate) => void; initialFilters?: ReportFilters;
}) {
  const today = localToday();
  const {user} = data;
  const chooseRecruiter = canExportTeam(user);
  const exportAllowed = can(user, 'export');
  const [period, setPeriod] = useState<ReportPeriod>(initialFilters.from || initialFilters.to ? 'custom' : 'today');
  const [values, setValues] = useState({day: today, month: today.slice(0, 7), monthFrom: today.slice(0, 7), monthTo: today.slice(0, 7), from: initialFilters.from || today, to: initialFilters.to || today});
  const [year, setYear] = useState(today.slice(0, 4));
  const [selections, setSelections] = useState<ReportFilterSelections>(() => initialSelections(initialFilters));
  const [metrics, setMetrics] = useState<Metric[]>(() => {
    const selected = reportMetricChoices.filter(([key]) => initialFilters.metrics?.includes(key)).map(([key]) => key);
    return selected.length ? selected : defaultMetrics;
  });
  const [group, setGroup] = useState<'day' | 'month'>(initialFilters.group || 'day');
  const [search, setSearch] = useState(initialFilters.search?.trim() || '');
  const [favoritesOnly, setFavoritesOnly] = useState(initialFilters.scope === 'favorites');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const activeSelections = useMemo(() => ({...selections, recruiterId: chooseRecruiter ? selections.recruiterId : [user.id]}), [selections, chooseRecruiter, user.id]);
  const candidates = useMemo(() => chooseRecruiter ? data.candidates : data.candidates.filter(candidate => candidate.recruiterId === user.id), [chooseRecruiter, data.candidates, user.id]);
  const years = useMemo(() => availableReportYears(candidates, today.slice(0, 4)), [candidates, today]);
  const selectedYear = years.includes(year) ? year : years[0];
  const range = period === 'year' ? {from: `${selectedYear}-01-01`, to: `${selectedYear}-12-31`, error: ''} : dateScopeRange(period, values, today);
  const recruiters = useMemo(() => chooseRecruiter ? reportRecruiters(data) : [], [chooseRecruiter, data]);
  const favoriteIds = useMemo(() => new Set(data.favorites.filter(item => Date.parse(item.expiresAt) > Date.now()).map(item => item.candidateId)), [data.favorites]);
  const rows = useMemo(() => range.error ? [] : candidates.filter(candidate =>
    (!range.from || candidate.callDate >= range.from) && (!range.to || candidate.callDate <= range.to)
    && matchesReportSelections(candidate, activeSelections)
    && (!search || candidateMatchesQuery(candidate, search))
    && (!favoritesOnly || favoriteIds.has(candidate.id))),
  [candidates, range.from, range.to, range.error, activeSelections, search, favoritesOnly, favoriteIds]);
  const summary = useMemo(() => reportSummaryRows(rows, group, {from: range.from, to: range.to}), [rows, group, range.from, range.to]);
  const selectedMetrics = reportMetricChoices.filter(([key]) => metrics.includes(key));
  const incomplete = rows.filter(hasCandidateIssues).length;
  const filterCount = reportFilterFields.reduce((count, field) => count + (field === 'recruiterId' && !chooseRecruiter ? 0 : selections[field].length), 0) + Number(Boolean(search)) + Number(favoritesOnly);
  const optionValues = (field: 'city' | 'direction' | 'result' | 'stage', dictionary: string[]) =>
    [...new Set([...dictionary, ...candidates.map(candidate => field === 'stage' ? '' : candidate[field]), ...selections[field]])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ru')).map(value => ({value, label: value}));
  const ownerOptions = [...recruiters.map(([value, label]) => ({value, label})),
    ...selections.recruiterId.filter(id => !recruiters.some(([value]) => value === id)).map(value => ({value, label: 'Выбранный рекрутер'}))];

  function changeDate(key: keyof typeof values, value: string) {
    setValues(previous => ({...previous, [key]: value})); setSaved(false);
  }
  function changeSelection(field: ReportFilterField, selected: string[]) {
    setSelections(previous => ({...previous, [field]: selected})); setSaved(false);
  }
  function selectPeriod(next: ReportPeriod) {
    setPeriod(next); if (next === 'year') setGroup('month'); setSaved(false);
  }
  function resetFilters() {
    setSelections(initialSelections({})); setSearch(''); setFavoritesOnly(false); setSaved(false);
  }
  async function download() {
    if (range.error || busy || !exportAllowed) return;
    setBusy(true); setError(''); setSaved(false);
    try {
      const params = new URLSearchParams({group});
      if (range.from) params.set('from', range.from);
      if (range.to) params.set('to', range.to);
      for (const field of reportFilterFields) for (const value of activeSelections[field]) params.append(field, value);
      for (const [metric] of selectedMetrics) params.append('metric', metric);
      if (search) params.set('search', search);
      if (favoritesOnly) params.set('scope', 'favorites');
      const response = await fetch(appPath('/api/export?') + params, {cache: 'no-store'});
      if (!response.ok) {const result = await response.json(); throw Error(result.error || 'Не удалось выгрузить Excel');}
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url; link.download = `Воронка-HR_${range.from || 'все-даты'}${range.to && range.to !== range.from ? '_' + range.to : ''}.xlsx`; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000); setSaved(true);
    } catch (reason) {setError(reason instanceof Error ? reason.message : 'Не удалось выгрузить Excel');}
    finally {setBusy(false);}
  }

  return <section className={`panel ${styles.report}`}>
    <header className={styles.header}>
      <span className={styles.headerIcon}><FileSpreadsheet size={24}/></span>
      <div><span className={styles.eyebrow}>ВЫГРУЗКА ДАННЫХ</span><h2>Соберите нужный отчёт</h2>
        <p>{chooseRecruiter ? 'Несколько рекрутеров, направлений и результатов в одном Excel.' : 'Выберите период, направления и результаты для выгрузки своей воронки.'}</p>
      </div>
      <span className={styles.formatBadge}>XLSX</span>
    </header>

    <div className={styles.periodSection}>
      <div className={styles.sectionLabel}><CalendarDays size={16}/><h3>Период отчёта</h3><span>По дате обзвона</span></div>
      <div className={styles.presets} aria-label="Быстрый период выгрузки">{quickPeriods.map(item => <button type="button" key={item.value}
        aria-pressed={period === item.value} className={period === item.value ? styles.selectedPreset : ''} onClick={() => selectPeriod(item.value)}>{item.label}</button>)}</div>
      <div className={styles.dateControls}>
        <label className="field">Другой период<select aria-label="Период выгрузки" value={period} onChange={event => selectPeriod(event.target.value as ReportPeriod)}>
          <option value="today">За сегодня</option><option value="last7">За последнюю неделю</option><option value="currentMonth">За месяц</option>
          <option value="all">Все даты</option><option value="day">Один день</option><option value="month">Выбрать месяц</option><option value="months">Несколько месяцев</option><option value="year">Календарный год</option><option value="custom">Произвольный период</option>
        </select></label>
        {period === 'day' && <label className="field">Дата<input type="date" value={values.day} onChange={event => changeDate('day', event.target.value)}/></label>}
        {period === 'month' && <label className="field">Месяц<input type="month" value={values.month} onChange={event => changeDate('month', event.target.value)}/></label>}
        {period === 'months' && <><label className="field">С месяца<input type="month" value={values.monthFrom} onChange={event => changeDate('monthFrom', event.target.value)}/></label><label className="field">По месяц<input type="month" value={values.monthTo} onChange={event => changeDate('monthTo', event.target.value)}/></label></>}
        {period === 'year' && <label className="field">Год<select value={selectedYear} onChange={event => {setYear(event.target.value); setSaved(false);}}>{years.map(value => <option key={value}>{value}</option>)}</select></label>}
        {period === 'custom' && <><label className="field">С даты<input type="date" value={values.from} onChange={event => changeDate('from', event.target.value)}/></label><label className="field">По дату включительно<input type="date" value={values.to} onChange={event => changeDate('to', event.target.value)}/></label></>}
        <label className="field">Группировка сводки<select value={group} onChange={event => {setGroup(event.target.value as 'day' | 'month'); setSaved(false);}}><option value="day">По дням{chooseRecruiter ? ' и рекрутерам' : ''}</option><option value="month">По месяцам{chooseRecruiter ? ' и рекрутерам' : ''}</option></select></label>
      </div>
      {!range.error && <p className={styles.range}>{range.from ? `${range.from.split('-').reverse().join('.')} — ${range.to.split('-').reverse().join('.')}` : 'За всё время'}{period === 'last7' && ' · Сегодня и шесть предыдущих дней'}{period === 'currentMonth' && ' · Текущий календарный месяц'}</p>}
    </div>

    <div className={styles.filterSection}>
      <div className={styles.sectionLabel}><Filter size={16}/><h3>Кого включить</h3><span>Можно отметить несколько значений</span>
        {filterCount > 0 && <button type="button" className="text-button" onClick={resetFilters}><RotateCcw size={13}/>Сбросить {filterCount}</button>}
      </div>
      <div className={styles.filterGrid}>
        {chooseRecruiter && <FilterSelect label="Рекрутеры" allLabel="Все рекрутеры" options={ownerOptions} selected={selections.recruiterId} onChange={selected => changeSelection('recruiterId', selected)}/>}
        <FilterSelect label="Направления" allLabel="Все направления" options={optionValues('direction', data.dictionaries.directions)} selected={selections.direction} onChange={selected => changeSelection('direction', selected)}/>
        <FilterSelect label="Города" allLabel="Все города" options={optionValues('city', data.dictionaries.cities)} selected={selections.city} onChange={selected => changeSelection('city', selected)}/>
        <FilterSelect label="Результаты разговора" allLabel="Все результаты" options={optionValues('result', data.dictionaries.results)} selected={selections.result} onChange={selected => changeSelection('result', selected)}/>
        <FilterSelect label="Этапы воронки" allLabel="Все этапы" options={optionValues('stage', [...STAGES, 'Обучение'])} selected={selections.stage} onChange={selected => changeSelection('stage', selected)}/>
      </div>
      <div className={styles.extraFilters}><label className={styles.search}><Search size={16}/><input aria-label="Поиск кандидата в отчёте" placeholder="Ф.И.О., телефон или комментарий" value={search} onChange={event => {setSearch(event.target.value); setSaved(false);}}/></label>
        <label className={styles.favoriteFilter}><input type="checkbox" checked={favoritesOnly} onChange={event => {setFavoritesOnly(event.target.checked); setSaved(false);}}/>Только мои избранные</label>
      </div>
      <p className={styles.hint}>Внутри фильтра подойдут любые отмеченные значения. Между фильтрами условия применяются вместе.</p>
    </div>

    <details className={styles.metricSettings}>
      <summary><SlidersHorizontal size={16}/><span>Показатели в сводке Excel</span><b>{metrics.length}</b><ChevronDown size={15}/></summary>
      <p>Строки сгруппированы по датам обзвона. События учитываются по выбранному периоду для этих карточек.</p>
      <fieldset className={styles.metricOptions}><legend className={styles.visuallyHidden}>Показатели сводки</legend>{reportMetricChoices.map(([key, label]) => <label key={key}>
        <input type="checkbox" checked={metrics.includes(key)} disabled={metrics.length === 1 && metrics.includes(key)} onChange={event => {
          setMetrics(current => event.target.checked ? [...current, key] : current.filter(metric => metric !== key)); setSaved(false);
        }}/><span>{label}</span>
      </label>)}</fieldset>
    </details>

    {range.error && <p className={`error-message ${styles.message}`} role="alert">{range.error}</p>}
    <div className={styles.downloadBar}>
      <div className={styles.readyCount}><strong>{number(rows.length)}</strong><span>карточек в отчёте</span></div>
      {chooseRecruiter && <div className={styles.secondaryCount}><strong>{number(new Set(rows.map(candidate => candidate.recruiterId)).size)}</strong><span>рекрутеров</span></div>}
      {incomplete > 0 && <span className={styles.incomplete}><AlertCircle size={15}/>{number(incomplete)} требуют проверки</span>}
      <button type="button" className="button primary" disabled={busy || !!range.error || !exportAllowed} onClick={() => void download()}>
        {busy ? <LoaderCircle size={16} className="spin"/> : <Download size={16}/>} {busy ? 'Готовлю файл…' : 'Скачать Excel'}
      </button>
    </div>
    {error && <p className={`error-message ${styles.message}`} role="alert">{error}</p>}
    {saved && <p className={styles.saved} role="status"><Check size={16}/>Выгрузка Excel скачана.</p>}

    <div className={styles.previewHeader}><h3>Предпросмотр сводки</h3><span>Те же фильтры и показатели, что в файле</span></div>
    <div className="table-scroll"><table aria-label="Предпросмотр сводки Excel"><thead><tr><th>Период</th><th>Рекрутер</th>{selectedMetrics.map(([key, label]) => <th key={key}>{label}</th>)}</tr></thead>
      <tbody>{summary.map(item => <tr key={item.period + '|' + item.recruiterId}><td>{item.period}</td><td>{item.recruiterName}</td>{selectedMetrics.map(([key]) => <td key={key}>{number(item.totals[key])}</td>)}</tr>)}</tbody>
    </table>{!summary.length && !range.error && <p className={styles.empty}>За выбранный период карточек нет. Измените даты или фильтры.</p>}</div>
    {rows.length > 0 && <details className={styles.records}><summary>Карточки, которые попадут в Excel <b>{number(rows.length)}</b><ChevronDown size={15}/></summary>
      <div className={styles.cardList}>{rows.slice(0, 100).map(candidate => <button type="button" key={candidate.id} onClick={() => onOpen(candidate)}>
        <span><strong>{candidate.name || 'Без имени'}</strong><small>{candidate.phone || 'Нет телефона'} · {candidate.city || 'Город не указан'}</small></span>
        <span><small>{candidate.callDate || 'Без даты'} · {candidate.recruiterName}</small>{hasCandidateIssues(candidate) && <b className="hr-urgent-text">Срочно исправить</b>}</span>
      </button>)}</div>{rows.length > 100 && <p className={styles.empty}>Показаны первые 100 карточек. В Excel будут все {number(rows.length)}.</p>}
    </details>}
  </section>;
}
