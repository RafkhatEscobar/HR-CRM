'use client';

import {useEffect, useMemo, useState, type ReactNode} from 'react';
import {BarChart3, CalendarDays, CheckCheck, Clock3, Download, FileSpreadsheet, Phone, SlidersHorizontal, Trophy, Users, type LucideIcon} from 'lucide-react';
import {can} from '@/lib/access-types';
import {isArrivalDate} from '@/lib/arrival-dates';
import {dateScopeRange} from '@/lib/date-scope';
import {availableReportYears, calendarWeek, cohortMetrics, groupByRecruiter, monthRange, recruitmentMetrics, reportEntries, reportRecruiters, reportTotals, type Metric, type RecruitmentEntry} from '@/lib/recruitment-report';
import {candidateStage, localToday, type Bootstrap, type Candidate} from '@/lib/types';
import {CandidateDetails} from './analytics-overview';
import {MonthPlans} from './recruitment-plans';
import type {ReportFilters} from './report-center';
import styles from './recruitment-analytics.module.css';

type Props = {data: Bootstrap; onOpen: (candidate: Candidate) => void};
type ReportMode = 'today' | 'last7' | 'currentMonth' | 'day' | 'week' | 'month' | 'year' | 'custom';
type Totals = ReturnType<typeof reportTotals>;
type MetricColumn = readonly [keyof Totals, string];
type MetricRow = {id: string; name: string; totals: Totals};
const metricChoices = [...recruitmentMetrics, ...cohortMetrics];
const defaultMetricKeys: Metric[] = ['interviews', 'hires', 'expectedHires', 'processed', 'contact', 'arrivals'];
const modes: {id: ReportMode; label: string}[] = [
  {id: 'day', label: 'День'}, {id: 'week', label: 'Неделя'}, {id: 'month', label: 'Месяц'}, {id: 'year', label: 'Год'}, {id: 'custom', label: 'Свои даты'},
];
const presets: {id: ReportMode; label: string}[] = [
  {id: 'today', label: 'За сегодня'}, {id: 'last7', label: 'За последнюю неделю'}, {id: 'currentMonth', label: 'За месяц'},
];
const metricPresentation: Partial<Record<Metric, {icon: LucideIcon; tone: string; note: string}>> = {
  interviews: {icon: CalendarDays, tone: 'blue', note: 'По дате встречи'},
  hires: {icon: CheckCheck, tone: 'green', note: 'По дате оформления'},
  expectedHires: {icon: Clock3, tone: 'amber', note: 'По планируемой дате'},
  processed: {icon: Users, tone: 'slate', note: 'По дате обзвона'},
  contact: {icon: Phone, tone: 'slate', note: 'В выборке обзвона'},
  arrivals: {icon: Users, tone: 'slate', note: 'Фактические визиты'},
};
const number = new Intl.NumberFormat('ru-RU');
const shortDate = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'short', timeZone: 'UTC'});
const fullDate = new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});
const weekDay = new Intl.DateTimeFormat('ru-RU', {weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC'});
const monthName = new Intl.DateTimeFormat('ru-RU', {month: 'long', timeZone: 'UTC'});
const dateObject = (value: string) => new Date(`${value}T00:00:00Z`);
const hireColumns: [keyof Candidate, string][] = [
  ['name', 'Ф.И.О. кандидата'], ['hireDate', 'Дата приёма'], ['city', 'Город'], ['company', 'Наименование ТОО'], ['direction', 'Направление'],
];

function periodLabel(from: string, to: string): string {
  if (from === to) return fullDate.format(dateObject(from));
  const first = from.slice(0, 4) === to.slice(0, 4) ? shortDate : fullDate;
  return `${first.format(dateObject(from))} — ${fullDate.format(dateObject(to))}`;
}

function RecruiterSelect({data, owner, onChange}: {data: Bootstrap; owner: string; onChange: (id: string) => void}) {
  const recruiters = useMemo(() => reportRecruiters(data), [data]);
  if (!can(data.user, 'viewAll')) return null;
  return <label className="field">Рекрутер
    <select value={owner} onChange={event => onChange(event.target.value)}>
      <option value="">Все рекрутеры</option>
      {recruiters.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select>
  </label>;
}

function MetricChart({bars, title, description, controls}: {bars: {id: string; name: string; value: number}[]; title: string; description: string; controls: ReactNode}) {
  const scale = Math.max(1, ...bars.map(bar => bar.value));
  const hasEvents = bars.some(bar => bar.value > 0);
  return <section className={`panel ${styles.chartPanel}`}>
    <div className="panel-heading"><div><span className={styles.eyebrow}>Динамика подбора</span><h2>{title}</h2><p>{description}</p></div>{controls}</div>
    {hasEvents ? <ul className={styles.bars} aria-label={title}>
      {bars.map(bar => <li key={bar.id}>
        <span>{bar.name}</span><span className={styles.track} aria-hidden="true"><i style={{width: `${bar.value / scale * 100}%`}}/></span>
        <strong>{number.format(bar.value)}</strong>
      </li>)}
    </ul> : <div className={styles.chartEmpty}><span><BarChart3 size={28}/></span><h3>Пока нет событий для диаграммы</h3><p>Выберите другой период или показатель. Строки с нулевыми значениями показаны в сводке ниже.</p></div>}
  </section>;
}

function MetricsTable({title, description, heading, columns, total, rows}: {
  title: string; description: string; heading: string; columns: readonly MetricColumn[]; total?: Totals; rows: MetricRow[];
}) {
  return <section className={`panel ${styles.tablePanel}`}>
    <div className="panel-heading"><div><h2>{title}</h2><p>{description}</p></div><span className={styles.rowCount}>Строк · {number.format(rows.length)}</span></div>
    <div className={`table-scroll ${styles.tableScroll}`}><table aria-label={title}>
      <thead><tr><th scope="col">{heading}</th>{columns.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}</tr></thead>
      <tbody>
        {total && <tr className={styles.total}><th scope="row">Итого</th>{columns.map(([key]) => <td key={key} data-primary={['interviews', 'hires', 'expectedHires'].includes(key)}>{number.format(total[key])}</td>)}</tr>}
        {rows.map(row => <tr key={row.id}><th scope="row">{row.name}</th>{columns.map(([key]) => <td key={key} data-primary={['interviews', 'hires', 'expectedHires'].includes(key)}>{number.format(row.totals[key])}</td>)}</tr>)}
      </tbody>
    </table></div>
    {!rows.length && <p className={styles.empty}>За выбранный период нет данных для разбивки.</p>}
  </section>;
}

function ReportCandidates({entries, title, onOpen}: {entries: RecruitmentEntry[]; title: string; onOpen: Props['onOpen']}) {
  const [page, setPage] = useState(1);
  const visiblePage = Math.min(page, Math.max(1, Math.ceil(entries.length / 25)));
  const start = (visiblePage - 1) * 25;
  return <section className={`panel ${styles.tablePanel} ${styles.candidatePanel}`}>
    <div className="panel-heading"><div><h2>{title} <span className="count-pill">{number.format(entries.length)}</span></h2>
      <p>События за выбранный период и текущий результат разговора. Дата обзвона может относиться к более раннему периоду.</p></div></div>
    {entries.length ? <>
      <div className={`table-scroll ${styles.tableScroll}`}><table aria-label={title}>
        <thead><tr>{['Кандидат', 'Рекрутер', 'Направление', 'Дата обзвона', 'Контакт', 'Результат разговора', 'Собеседование', 'Приходы за период', 'Приём', 'Ожидается приём'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{entries.slice(start, start + 25).map(({candidate, called, arrived, hired, interview, expectedHire, undatedArrival}) => <tr key={candidate.id}>
          <th scope="row"><button className="text-button" type="button" onClick={() => onOpen(candidate)}>{candidate.name || 'Без имени'}</button></th>
          <td>{candidate.recruiterName}</td>
          <td>{candidate.direction || '—'}</td>
          <td>{candidate.callDate || '—'}</td>
          <td>{called ? candidate.contact ? 'Да' : 'Нет' : '—'}</td>
          <td>{candidate.result || '—'}</td>
          <td>{interview ? candidate.interviewAt.replace('T', ' ') : '—'}</td>
          <td>{arrived.length ? `${number.format(arrived.length)} · ${arrived.join(', ')}` : undatedArrival ? 'Есть отметка, дата не указана' : '—'}</td>
          <td>{hired ? candidate.hireDate : '—'}</td>
          <td>{expectedHire ? candidate.expectedHireDate : '—'}</td>
        </tr>)}</tbody>
      </table></div>
      {entries.length > 25 && <div className="pagination"><span>{start + 1}–{Math.min(start + 25, entries.length)} из {entries.length}</span><div>
        <button className="button secondary" type="button" disabled={visiblePage === 1} onClick={() => setPage(visiblePage - 1)}>Назад</button>
        <button className="button secondary" type="button" disabled={start + 25 >= entries.length} onClick={() => setPage(visiblePage + 1)}>Далее</button>
      </div></div>}
    </> : <p className={styles.empty}>За выбранный период нет кандидатов.</p>}
  </section>;
}

function FunnelOutcomes({candidates}: {candidates: Candidate[]}) {
  const outcomes = new Map<string, number>();
  for (const candidate of candidates) {
    const result = candidate.result || 'Результат не указан';
    outcomes.set(result, (outcomes.get(result) || 0) + 1);
  }
  const results = [...outcomes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru'));
  return <section className={`panel ${styles.outcomePanel}`}>
    <div className="panel-heading"><div><h2>Результаты разговоров</h2><p>Последний результат каждой карточки с обзвоном в выбранном месяце.</p></div></div>
    {results.length ? <dl className={styles.outcomes}>{results.map(([result, value]) => <div key={result}><dt>{result}</dt><dd>{number.format(value)}</dd></div>)}</dl>
      : <p className={styles.empty}>За выбранный месяц нет результатов разговоров.</p>}
  </section>;
}

export function RecruitmentAnalytics({data, onOpen, onExport}: Props & {onExport?: (filters: ReportFilters) => void}) {
  const today = localToday();
  const [mode, setMode] = useState<ReportMode>('today');
  const [day, setDay] = useState(today);
  const [week, setWeek] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [year, setYear] = useState(today.slice(0, 4));
  const [customFrom, setCustomFrom] = useState(`${today.slice(0, 7)}-01`);
  const [customTo, setCustomTo] = useState(today);
  const [owner, setOwner] = useState('');
  const [direction, setDirection] = useState('');
  const [metricKeys, setMetricKeys] = useState<Metric[]>(defaultMetricKeys);
  const [preferenceOwner, setPreferenceOwner] = useState('');
  const [chartMetric, setChartMetric] = useState<Metric>('interviews');
  const [chartGroup, setChartGroup] = useState<'auto' | 'recruiter' | 'direction'>('auto');
  const [details, setDetails] = useState<Candidate[] | null>(null);

  useEffect(() => {
    let selected = defaultMetricKeys;
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(`hr-report-metrics:${data.user.id}`) || 'null');
      if (Array.isArray(saved)) {
        const valid = metricChoices.filter(([key]) => saved.includes(key)).map(([key]) => key);
        if (valid.length) selected = valid;
      }
    } catch { /* Use the standard report when browser storage is unavailable. */ }
    setMetricKeys(selected);
    setPreferenceOwner(data.user.id);
  }, [data.user.id]);
  useEffect(() => {
    if (preferenceOwner !== data.user.id) return;
    try { localStorage.setItem(`hr-report-metrics:${data.user.id}`, JSON.stringify(metricKeys)); }
    catch { /* The current report remains usable without browser storage. */ }
  }, [metricKeys, preferenceOwner, data.user.id]);

  const directions = useMemo(() => [...new Set([...data.dictionaries.directions, ...data.candidates.map(candidate => candidate.direction)])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ru')), [data.dictionaries.directions, data.candidates]);
  const candidates = useMemo(() => data.candidates.filter(candidate => (!owner || candidate.recruiterId === owner) && (!direction || candidate.direction === direction)), [data.candidates, owner, direction]);
  const selectedMetrics = useMemo(() => metricChoices.filter(([key]) => metricKeys.includes(key)), [metricKeys]);
  const years = useMemo(() => availableReportYears(data.candidates, today.slice(0, 4)), [data.candidates, today]);
  const weekDays = useMemo(() => calendarWeek(week), [week]);
  const selectedYear = years.includes(year) ? year : years[0];
  const selectedRange = mode === 'today' || mode === 'last7' || mode === 'currentMonth' || mode === 'custom'
    ? dateScopeRange(mode, {day, month, monthFrom: month, monthTo: month, from: customFrom, to: customTo}, today) : null;
  const from = selectedRange ? selectedRange.from : mode === 'year' ? `${selectedYear}-01-01` : mode === 'month' ? `${month}-01` : mode === 'week' ? weekDays[0] : day;
  const to = selectedRange ? selectedRange.to : mode === 'year' ? `${selectedYear}-12-31` : mode === 'month' && isArrivalDate(from) ? monthRange(month).to : mode === 'week' ? weekDays.at(-1) : from;
  const validRange = isArrivalDate(from) && isArrivalDate(to) && from <= to;
  const monthlyMode = mode === 'month' || mode === 'currentMonth';
  const selectedMonth = mode === 'currentMonth' ? today.slice(0, 7) : month;
  const entries = useMemo(() => validRange && from && to ? reportEntries(candidates, {from, to}) : [], [candidates, validRange, from, to]);
  const totals = useMemo(() => reportTotals(entries, {from: from || '', to: to || ''}), [entries, from, to]);
  const byRecruiter = useMemo(() => {
    const groups = new Map(groupByRecruiter(entries, entry => entry.candidate).map(group => [group.id, group]));
    for (const person of data.users) {
      if ((person.role === 'recruiter' && person.active || person.id === data.user.id && !can(data.user, 'viewAll')) && (!owner || owner === person.id) && !groups.has(person.id)) {
        groups.set(person.id, {id: person.id, name: person.name, rows: []});
      }
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru')).map(group => ({
      ...group, totals: reportTotals(group.rows, {from: from || '', to: to || ''}),
    }));
  }, [entries, from, to, data.users, data.user, owner]);
  const byDirection = useMemo(() => {
    const groups = new Map<string, RecruitmentEntry[]>();
    if (direction) groups.set(direction, []);
    for (const entry of entries) {
      const name = entry.candidate.direction || 'Не указано';
      const group = groups.get(name) || [];
      group.push(entry);
      groups.set(name, group);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b, 'ru')).map(([name, rows]) => ({
      id: name, name, totals: reportTotals(rows, {from: from || '', to: to || ''}),
    }));
  }, [entries, direction, from, to]);
  const byMonth = useMemo(() => mode === 'year' ? Array.from({length: 12}, (_, index) => {
    const id = `${selectedYear}-${String(index + 1).padStart(2, '0')}`;
    const range = monthRange(id);
    return {id, name: monthName.format(dateObject(range.from)), totals: reportTotals(reportEntries(candidates, range), range)};
  }) : [], [mode, selectedYear, candidates]);
  const byDay = useMemo(() => {
    const days = mode === 'week' ? weekDays : mode === 'last7' && validRange && from ? Array.from({length: 7}, (_, index) => {
      const date = dateObject(from);
      date.setUTCDate(date.getUTCDate() + index);
      return date.toISOString().slice(0, 10);
    }) : [];
    return days.map(date => {
    const range = {from: date, to: date};
    return {id: date, name: weekDay.format(dateObject(date)), totals: reportTotals(reportEntries(candidates, range), range)};
    });
  }, [mode, weekDays, candidates, validRange, from]);
  const undated = entries.reduce((count, entry) => count + Number(entry.undatedArrival), 0);
  const undatedExpected = candidates.filter(candidate => candidateStage(candidate) === 'Ожидается приём' && !isArrivalDate(candidate.expectedHireDate)).length;
  const monthlyCandidates = monthlyMode ? entries.filter(entry => entry.called).map(entry => entry.candidate) : [];
  const exportAllowed = Boolean(onExport && can(data.user, 'export') && validRange && from && to);
  const dailyChart = mode === 'week' || mode === 'last7';
  const chartRows = chartGroup === 'direction' ? byDirection : chartGroup === 'recruiter' ? byRecruiter : dailyChart ? byDay : mode === 'year' ? byMonth : byRecruiter;
  const chartHeading = chartGroup === 'direction' ? 'по направлениям' : chartGroup === 'recruiter' ? 'по рекрутерам' : dailyChart ? 'по дням недели' : mode === 'year' ? 'по месяцам' : 'по рекрутерам';
  const chartLabel = metricChoices.find(([key]) => key === chartMetric)?.[1] || '';

  return <div className={styles.report}>
    <section className={`panel ${styles.filterPanel}`}>
      <div className={`panel-heading ${styles.heroHeading}`}><div className={styles.heroTitle}><span className={styles.heroIcon}><BarChart3 size={23}/></span><div><span className={styles.eyebrow}>Аналитика подбора</span><h2>{can(data.user, 'viewAll') ? 'Результаты команды' : 'Мои результаты'}</h2><p>Встречи, оформление и работа с кандидатами в одном отчёте.</p></div></div>
        {exportAllowed && <button className="button primary" type="button" onClick={() => onExport?.({from, to, recruiterId: owner, direction, metrics: selectedMetrics.map(([key]) => key), group: monthlyMode || mode === 'year' ? 'month' : 'day'})}><Download size={16}/> Выгрузить отчёт</button>}
      </div>
      <div className={styles.quickPeriods} aria-label="Быстрый период">{presets.map(item => <button type="button" key={item.id} aria-pressed={mode === item.id} onClick={() => setMode(item.id)}>{item.label}</button>)}</div>
      <div className={styles.filters}>
        <div className={styles.dateFilters}><span className={styles.filterLabel}>Настроить период</span><div className={styles.controls}>
        <div className={`segmented ${styles.periodModes}`} aria-label="Вид отчёта">{modes.map(item => <button type="button" key={item.id} aria-pressed={mode === item.id} className={mode === item.id ? 'selected' : ''} onClick={() => setMode(item.id)}>{item.label}</button>)}</div>
        {mode === 'day' && <label className="field">Дата отчёта<input type="date" value={day} onChange={event => setDay(event.target.value)}/></label>}
        {mode === 'week' && <label className="field">Любая дата недели<input type="date" value={week} onChange={event => setWeek(event.target.value)}/></label>}
        {mode === 'month' && <label className="field">Месяц<input type="month" value={month} onChange={event => setMonth(event.target.value)}/></label>}
        {mode === 'year' && <label className="field">Год<select value={selectedYear} onChange={event => setYear(event.target.value)}>{years.map(value => <option key={value}>{value}</option>)}</select></label>}
        {mode === 'custom' && <><label className="field">С даты<input type="date" value={customFrom} onChange={event => setCustomFrom(event.target.value)}/></label><label className="field">По дату включительно<input type="date" value={customTo} onChange={event => setCustomTo(event.target.value)}/></label></>}
        </div></div>
        <div className={styles.scopeFilters}>
        <RecruiterSelect data={data} owner={owner} onChange={setOwner}/>
        <label className="field">Направление<select value={direction} onChange={event => setDirection(event.target.value)}>
          <option value="">Все направления</option>{directions.map(value => <option key={value}>{value}</option>)}
        </select></label>
        </div>
      </div>
      {validRange && from && to && <div className={styles.period}><span><CalendarDays size={15}/>{periodLabel(from, to)}</span><span className={styles.scopePill}>{direction || 'Все направления'}</span><span className={styles.scopePill}>{can(data.user, 'viewAll') ? owner ? reportRecruiters(data).find(([id]) => id === owner)?.[1] || 'Выбранный рекрутер' : 'Вся команда' : 'Моя воронка'}</span></div>}
      <details className={styles.settings}><summary><SlidersHorizontal size={14}/> Настроить показатели</summary>
        <fieldset className={styles.metricChoices}><legend>Карточки показателей и столбцы сводки</legend>{metricChoices.map(([key, label]) => <label key={key}>
          <input type="checkbox" checked={metricKeys.includes(key)} disabled={metricKeys.length === 1 && metricKeys.includes(key)} onChange={event => setMetricKeys(current => event.target.checked ? [...current, key] : current.filter(value => value !== key))}/>{label}
        </label>)}</fieldset>
      </details>
      <details className={styles.method}><summary>Как считаются показатели</summary><p>Собеседования считаются по дате встречи, приёмы по фактической дате оформления. «Ожидается приём» показывает текущие ожидания по плановой дате приёма. Обзвоны считаются по дате обзвона, приходы по фактическим датам. В выгрузке можно отдельно настроить выборку карточек по датам обзвона.</p></details>
    </section>
    {!validRange || !from || !to ? <p className="error-message" role="alert">{selectedRange?.error || 'Выберите корректный период. Дата начала должна быть не позже даты окончания.'}</p> : <>
      <div className={styles.metrics} aria-label="Показатели за период">{selectedMetrics.map(([key, label]) => {
        const presentation = metricPresentation[key];
        const Icon = presentation?.icon || BarChart3;
        return <section className={`panel ${styles.metric}`} data-tone={presentation?.tone || 'slate'} key={key}>
          <div className={styles.metricTop}><span>{label}</span><span className={styles.metricIcon}><Icon size={19}/></span></div>
          <strong>{number.format(totals[key])}</strong><small>{presentation?.note || 'В выборке обзвона'}</small>
        </section>;
      })}</div>
      {undated > 0 && <p className={styles.notice} role="status">У {number.format(undated)} карточек с обзвоном за этот период есть отметка о приходе без фактической даты. Они учитываются в этапах месячной воронки и ждут уточнения даты для отчёта о приходах.</p>}
      {undatedExpected > 0 && <p className={styles.notice} role="status">У {number.format(undatedExpected)} ожидаемых приёмов не указана плановая дата. Уточните её в карточке, чтобы включить кандидатов в отчёт за нужный период.</p>}
      <MetricChart bars={chartRows.map(row => ({id: row.id, name: row.name, value: row.totals[chartMetric]}))} title={`${chartLabel} ${chartHeading}`} description="Выбранный период и фильтры применяются ко всей диаграмме." controls={
        <div className={styles.chartControls}>
          <label className="field">Показатель диаграммы<select value={chartMetric} onChange={event => setChartMetric(event.target.value as Metric)}>{metricChoices.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label className="field">Группировка диаграммы<select value={chartGroup} onChange={event => setChartGroup(event.target.value as typeof chartGroup)}>
            <option value="auto">По периоду отчёта</option><option value="recruiter">По рекрутерам</option><option value="direction">По направлениям</option>
          </select></label>
        </div>
      }/>
      {dailyChart && <>
        <MetricsTable title="Активность по дням недели" description="В строке «Итого» каждый кандидат с приходами учитывается один раз. Ранний обзвон определяется относительно начала выбранного периода или дня." heading="День" columns={selectedMetrics} total={totals} rows={byDay}/>
      </>}
      {mode === 'year' && <MetricsTable title="Сводка по месяцам" description="Кандидат, приходивший в нескольких месяцах, учитывается один раз в итоговой строке. Ранний обзвон определяется относительно начала каждого периода." heading="Месяц" columns={selectedMetrics} total={totals} rows={byMonth}/>}
      <MetricsTable title={can(data.user, 'viewAll') ? 'Сводка по рекрутерам' : 'Моя сводка'} description={can(data.user, 'viewAll') ? 'Все рекрутеры в одном списке. Сотрудники без событий за период показаны с нулевыми значениями.' : 'Ваши результаты за выбранный период. Дополнительные этапы считаются по выборке обзвона.'} heading="Рекрутер" columns={selectedMetrics} total={totals} rows={byRecruiter}/>
      <MetricsTable title="Подбор по направлениям" description="Собеседования, приёмы и ожидаемые приёмы по выбранным направлениям и датам событий." heading="Направление" columns={selectedMetrics} total={totals} rows={byDirection}/>
      {monthlyMode && <MonthPlans data={data} month={selectedMonth} owner={owner} direction={direction}/>}
      {monthlyMode && <>
        <MetricsTable title="Месячная воронка" description="Этапы относятся к кандидатам с датой обзвона в выбранном месяце. Итоги отражают текущее состояние их карточек." heading="Рекрутер" columns={cohortMetrics} total={totals} rows={byRecruiter.filter(row => row.totals.processed > 0)}/>
        <FunnelOutcomes candidates={monthlyCandidates}/>
        <section className="panel"><div className="panel-heading"><div><h2>Карточки месячной воронки</h2><p>Все поля карточек по дате обзвона за выбранный месяц.</p></div><div className={styles.actions}>
          <button className="button secondary" type="button" onClick={() => setDetails(monthlyCandidates)}><FileSpreadsheet size={16}/> Все данные · {number.format(monthlyCandidates.length)}</button>
        </div></div></section>
      </>}
      {mode !== 'week' && mode !== 'year' && <ReportCandidates key={`${mode}:${from}:${owner}:${direction}`} entries={entries} title={from === to ? 'Кандидаты за день' : 'События по кандидатам за период'} onOpen={onOpen}/>}
    </>}
    {details && <CandidateDetails title="Карточки месячной воронки" rows={details} close={() => setDetails(null)} onOpen={candidate => {setDetails(null); onOpen(candidate);}}/>}
  </div>;
}

export default RecruitmentAnalytics;

export function TopRecruiters({data, onOpen}: Props) {
  const [month, setMonth] = useState(localToday().slice(0, 7));
  const [details, setDetails] = useState<{name: string; rows: Candidate[]} | null>(null);
  if (data.user.role === 'recruiter' || !can(data.user, 'viewAll')) return null;
  const validMonth = isArrivalDate(`${month}-01`);
  const entries = validMonth ? reportEntries(data.candidates, monthRange(month)) : [];
  const nonRecruiters = new Set(data.users.filter(user => user.role !== 'recruiter').map(user => user.id));
  const hires = entries.filter(entry => entry.hired && !nonRecruiters.has(entry.candidate.recruiterId)).map(entry => entry.candidate);
  const ranking = groupByRecruiter(hires, candidate => candidate).sort((a, b) => b.rows.length - a.rows.length || a.name.localeCompare(b.name, 'ru'));
  const positions = new Map<number, number>();
  ranking.forEach((group, index) => {
    if (!positions.has(group.rows.length)) positions.set(group.rows.length, index + 1);
  });
  return <div className={styles.report}>
    <section className="panel">
      <div className="panel-heading"><div><h2><Trophy size={20}/> Топ рекрутеров</h2><p>Рейтинг по фактическим приёмам в штат за выбранный месяц.</p></div></div>
      <div className={styles.controls}><label className="field">Месяц приёма<input type="month" value={month} onChange={event => setMonth(event.target.value)}/></label></div>
      {!validMonth ? <p className={styles.notice} role="alert">Выберите месяц.</p> : ranking.length ? <div className="table-scroll"><table aria-label="Рейтинг рекрутеров по приёмам">
        <thead><tr><th scope="col">Место</th><th scope="col">Рекрутер</th><th scope="col">Приёмы в штат</th></tr></thead>
        <tbody>{ranking.map(group => <tr key={group.id}>
          <td>{positions.get(group.rows.length)}</td><th scope="row">{group.name}</th>
          <td><button className="text-button" type="button" aria-label={`${group.name}, приёмы: ${group.rows.length}`} onClick={() => setDetails(group)}>{number.format(group.rows.length)}</button></td>
        </tr>)}</tbody>
      </table></div> : <p className={styles.empty}>За выбранный месяц у рекрутеров нет приёмов.</p>}
    </section>
    {details && <CandidateDetails title={`Приёмы в штат · ${details.name}`} rows={details.rows} columns={hireColumns} close={() => setDetails(null)} onOpen={candidate => {setDetails(null); onOpen(candidate);}}/>}
  </div>;
}
