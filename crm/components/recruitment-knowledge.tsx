'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { BookOpen, Bot, Calculator, Check, ClipboardList, Copy, MapPin, Plus, Search, X } from 'lucide-react';
import { can } from '@/lib/access-types';
import { appPath } from '@/lib/base-path';
import {
  SCRIPT_STAGES, directoryDetails, knowledgeAnswer, knowledgeMatches, money, scriptStage, standardQuestions,
  type BonusSummary, type KnowledgeData, type KnowledgeEntry, type KnowledgeSource, type ScriptStage,
} from '@/lib/recruitment-knowledge-model';
import { localToday, type Candidate, type Dictionaries, type User } from '@/lib/types';
import styles from './recruitment-knowledge.module.css';

const API = appPath('/api/knowledge');
const EMPTY: KnowledgeData = { entries: [], posts: [] };

async function knowledgeApi<T>(query = '', body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(API + query, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store', signal,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Не удалось загрузить данные базы знаний.');
  return data as T;
}

function useKnowledge() {
  const [data, setData] = useState<KnowledgeData | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void knowledgeApi<KnowledgeData>('', undefined, controller.signal).then(setData).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [attempt]);
  function retry() { setError(''); setAttempt(value => value + 1); }
  return { data, setData, error, retry };
}

function KnowledgeLookup({ data, context }: { data: KnowledgeData; context?: { direction?: string; city?: string } }) {
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const results: KnowledgeSource[] = submitted ? knowledgeAnswer(data, submitted, context) : [];
  return <div className={styles.lookup}>
    <label className="field">Вопрос к базе знаний
      <input value={query} maxLength={300} placeholder="Например, какой адрес офиса в Алматы?" onChange={event => setQuery(event.target.value)} onKeyDown={event => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); setSubmitted(query.trim()); }
      }} />
    </label>
    <button type="button" className="button secondary" disabled={!query.trim()} onClick={() => setSubmitted(query.trim())}><Search size={16} />Найти ответ</button>
    {submitted && <div className={styles.answers} aria-live="polite">
      <small className="muted">Источники по запросу «{submitted}»</small>
      {results.length ? results.map((result, index) => <article className={styles.answer} key={`${result.title}:${index}`}>
        <strong>{result.title}</strong><p>{result.body}</p>
      </article>) : <p className="muted">В базе пока нет подходящего ответа. Уточните направление, город или тему вопроса.</p>}
    </div>}
  </div>;
}

export function CandidateAssistant({ candidate, onChecksChange, readOnly = false }: {
  candidate: Partial<Candidate>; onChecksChange: (checks: Record<string, boolean>) => void; readOnly?: boolean;
}) {
  const { data, error, retry } = useKnowledge();
  const [checkError, setCheckError] = useState('');
  const [stageSelection, setStageSelection] = useState<ScriptStage | ''>('');
  const currentStage = scriptStage(candidate);
  const stage = stageSelection || currentStage;
  const checks = candidate.scriptChecks || {};
  const scripts = data?.entries.filter(entry => entry.kind === 'script') || [];
  const applicable = scripts.filter(script => script.stage === stage && (!script.direction || script.direction === candidate.direction));
  const questions = applicable.flatMap(script => script.questions);
  const checklist = questions.length ? questions : standardQuestions(stage);
  const completed = checklist.filter(question => checks[question.id]).length;
  function toggle(id: string, checked: boolean) {
    setCheckError('');
    const validIds = data && new Set([
      ...scripts.flatMap(script => script.questions.map(question => question.id)),
      ...(Object.keys(SCRIPT_STAGES) as ScriptStage[]).flatMap(stage => standardQuestions(stage).map(question => question.id)),
    ]);
    const updated = Object.fromEntries(Object.entries(checks).filter(([key, value]) => value && key !== id && (!validIds || validIds.has(key))));
    if (checked && Object.keys(updated).length >= 100) { setCheckError('В карточке можно сохранить до 100 отметок. Снимите одну из предыдущих отметок.'); return; }
    if (checked) updated[id] = true;
    onChecksChange(updated);
  }
  return <details className={styles.candidateAssistant} open={!candidate.id}>
    <summary><Bot size={19} /><strong>Помощник по скрипту</strong><span>{SCRIPT_STAGES[stage]} · {completed} из {checklist.length} закрыто</span></summary>
    <div className={styles.assistantBody}>
      <p className="muted">Отметьте пройденные шаги и вопросы, которые закрыли с кандидатом.</p>
      <label className="field">Чек-лист этапа<select value={stageSelection} onChange={event => { setStageSelection(event.target.value as ScriptStage | ''); setCheckError(''); }}>
        <option value="">Текущий этап · {SCRIPT_STAGES[currentStage]}</option>
        {(Object.keys(SCRIPT_STAGES) as ScriptStage[]).map(value => <option key={value} value={value}>{SCRIPT_STAGES[value]}</option>)}
      </select></label>
      {applicable.filter(script => script.text).map(script => <details className={styles.scriptDetail} key={script.id}><summary>{script.title}</summary><p>{script.text}</p></details>)}
      <fieldset className={styles.checklist} aria-label={`Чек-лист этапа «${SCRIPT_STAGES[stage]}»`} disabled={readOnly || (!data && !error)}>
        {checklist.map(question => <label key={question.id}>
          <input type="checkbox" checked={Boolean(checks[question.id])} onChange={event => toggle(question.id, event.target.checked)} />{question.text}
        </label>)}
      </fieldset>
      {checkError && <div role="alert" className="error-message">{checkError}</div>}
      {error ? <div role="alert" className="error-message">{error} <button type="button" className="text-button" onClick={retry}>Повторить</button></div>
        : data ? <KnowledgeLookup data={data} context={candidate} /> : <p className="muted">Загружаем материалы базы знаний…</p>}
    </div>
  </details>;
}

const VIEWS = {
  directory: 'Направления и офисы', script: 'Скрипты и тексты', bonus: 'Бонусы', assistant: 'Помощник', materials: 'Материалы команды',
} as const;
type View = keyof typeof VIEWS;
type RecordView = KnowledgeEntry['kind'];

function newEntry(kind: RecordView, direction: string): KnowledgeEntry {
  const base = { id: '', version: 0, direction };
  if (kind === 'directory') return { ...base, kind, city: '', company: '', branch: '', address: '', director: '', phone: '', salary: '', notes: '' };
  if (kind === 'script') return { ...base, kind, format: 'script', title: '', stage: 'contact', text: '', questions: [] };
  return { ...base, kind, effectiveFrom: localToday(), rate: 0 };
}

function ReferenceSelect({ label, values, value, onChange, required, empty }: {
  label: string; values: string[]; value: string; onChange: (value: string) => void; required?: boolean; empty?: string;
}) {
  const choices = value && !values.includes(value) ? [value, ...values] : values;
  return <label className="field">{label}<select value={value} required={required} onChange={event => onChange(event.target.value)}>
    <option value="">{empty || 'Выберите значение'}</option>{choices.map(choice => <option key={choice} value={choice}>{choice}</option>)}
  </select></label>;
}

function KnowledgeEditor({ entry, dictionaries, onSaved, onClose }: {
  entry: KnowledgeEntry; dictionaries: Dictionaries; onSaved: (data: KnowledgeData) => void; onClose: () => void;
}) {
  const [draft, setDraft] = useState(entry);
  const [questions, setQuestions] = useState(entry.kind === 'script' ? entry.questions.map(question => question.text).join('\n') : '');
  const [rate, setRate] = useState(entry.kind === 'bonus' ? String(entry.rate / 100) : '');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  async function mutate(action: 'save' | 'delete') {
    setBusy(true);
    setError('');
    try {
      const payload = draft.kind === 'script' ? { ...draft, questions: questions.split(/\r?\n/).map(line => line.trim()).filter(Boolean) }
        : draft.kind === 'bonus' ? { ...draft, rate: Math.round(Number(rate) * 100) } : draft;
      onSaved(await knowledgeApi<KnowledgeData>('', { ...payload, action }));
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); void mutate('save'); }
  return <form className={`panel ${styles.editor}`} onSubmit={submit}>
    <header className={styles.sectionHeader}><h3>{entry.id ? 'Редактирование записи' : 'Новая запись'}</h3><button type="button" className="icon-button" onClick={onClose} aria-label="Закрыть редактор"><X size={20} /></button></header>
    <div className={styles.fields}>
      <ReferenceSelect label="Направление" required={draft.kind !== 'script'} empty={draft.kind === 'script' ? 'Все направления' : undefined} values={dictionaries.directions} value={draft.direction} onChange={direction => setDraft({ ...draft, direction })} />
      {draft.kind === 'directory' && <>
        <ReferenceSelect label="Город" empty="Общая информация" values={dictionaries.cities} value={draft.city} onChange={city => setDraft({ ...draft, city })} />
        <ReferenceSelect label="ТОО" empty="Не указано" values={dictionaries.companies} value={draft.company} onChange={company => setDraft({ ...draft, company })} />
        <label className="field">Представительство<input maxLength={300} value={draft.branch} onChange={event => setDraft({ ...draft, branch: event.target.value })} /></label>
        <label className="field">Адрес<input maxLength={500} value={draft.address} onChange={event => setDraft({ ...draft, address: event.target.value })} /></label>
        <label className="field">Ф.И.О. директора<input maxLength={300} value={draft.director} onChange={event => setDraft({ ...draft, director: event.target.value })} /></label>
        <label className="field">Телефон директора<input type="tel" maxLength={40} value={draft.phone} onChange={event => setDraft({ ...draft, phone: event.target.value })} /></label>
        <label className="field">Заработная плата<input maxLength={1000} value={draft.salary} onChange={event => setDraft({ ...draft, salary: event.target.value })} placeholder="Оклад, премии и условия" /></label>
        <label className={`field ${styles.full}`}>Информация о направлении<textarea rows={3} maxLength={5000} value={draft.notes} onChange={event => setDraft({ ...draft, notes: event.target.value })} /></label>
      </>}
      {draft.kind === 'script' && <>
        <label className="field">Тип<select value={draft.format} onChange={event => setDraft({ ...draft, format: event.target.value as 'script' | 'text' })}><option value="script">Скрипт</option><option value="text">Готовый текст</option></select></label>
        <label className="field">Заголовок<input required maxLength={200} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} /></label>
        <label className="field">Этап<select value={draft.stage} onChange={event => setDraft({ ...draft, stage: event.target.value as ScriptStage })}>
          {Object.entries(SCRIPT_STAGES).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
        </select></label>
        <label className={`field ${styles.full}`}>Текст<textarea required={draft.format === 'text'} rows={4} maxLength={10000} value={draft.text} onChange={event => setDraft({ ...draft, text: event.target.value })} /></label>
        {draft.format === 'script' && <label className={`field ${styles.full}`}>Вопросы для помощника<textarea rows={4} maxLength={8000} value={questions} onChange={event => setQuestions(event.target.value)} placeholder="Каждый вопрос с новой строки" /><small className="muted">До 20 вопросов. Они появятся в карточке кандидата на выбранном этапе.</small></label>}
      </>}
      {draft.kind === 'bonus' && <>
        <label className="field">Дата начала действия<input type="date" required min="1900-01-01" max="2200-12-31" value={draft.effectiveFrom} onChange={event => setDraft({ ...draft, effectiveFrom: event.target.value })} /></label>
        <label className="field">За одного принятого в штат, ₸<input type="number" required min={0} max={10000000} step="0.01" value={rate} onChange={event => setRate(event.target.value)} /></label>
      </>}
    </div>
    {error && <div className="error-message" role="alert">{error}</div>}
    <div className={styles.editorActions}>
      {entry.id && <button type="button" className="button danger" disabled={busy} onClick={() => confirmDelete ? void mutate('delete') : setConfirmDelete(true)}>{confirmDelete ? 'Подтвердить удаление' : 'Удалить'}</button>}
      <button type="submit" className="button primary" disabled={busy}><Check size={16} />{busy ? 'Сохраняем…' : 'Сохранить'}</button>
    </div>
  </form>;
}

function BonusCalculator({ user, version }: { user: User; version: number }) {
  const [month, setMonth] = useState(localToday().slice(0, 7));
  const [recruiterId, setRecruiterId] = useState('');
  const [loaded, setResult] = useState<{ result: BonusSummary; version: number } | null>(null);
  const [error, setError] = useState('');
  const [recruiters, setRecruiters] = useState<BonusSummary['recruiters']>([]);
  useEffect(() => {
    if (!month) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ month, recruiterId });
    void knowledgeApi<BonusSummary>('?' + params, undefined, controller.signal).then(data => {
      setResult({ result: data, version }); setRecruiters(data.recruiters);
    }).catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [month, recruiterId, version]);
  const result = loaded?.version === version ? loaded.result : null;
  function resetResult() { setResult(null); setError(''); }
  return <section className={`panel ${styles.calculator}`}>
    <header className={styles.sectionHeader}><h3><Calculator size={19} />Расчёт по приёмам</h3></header>
    <div className={styles.fields}>
      <label className="field">Месяц приёма<input type="month" min="1900-01" max="2200-12" value={month} onChange={event => { resetResult(); setMonth(event.target.value); }} /></label>
      {can(user, 'viewAll') && <label className="field">Рекрутер<select value={recruiterId} onChange={event => { resetResult(); setRecruiterId(event.target.value); }}>
        <option value="">Все доступные рекрутеры</option>{recruiters.map(recruiter => <option key={recruiter.id} value={recruiter.id}>{recruiter.name}</option>)}
      </select></label>}
    </div>
    <p className="muted">Расчёт учитывает подтверждённые приёмы и ставку, действовавшую на дату приёма. Для старых карточек без даты приёма используется дата обзвона.</p>
    {error && <div role="alert" className="error-message">{error}</div>}
    {result ? <div aria-live="polite">
      {result.groups.length > 0 ? <div className="table-scroll"><table className={styles.bonusTable}>
        <thead><tr><th scope="col">Направление</th><th scope="col">Приёмы</th><th scope="col">Ставка</th><th scope="col">Сумма</th></tr></thead>
        <tbody>{result.groups.map(group => <tr key={JSON.stringify([group.direction, group.rate])}><th scope="row">{group.direction}</th><td>{group.count}</td><td>{group.rate === null ? 'Нет ставки' : money(group.rate)}</td><td>{group.rate === null ? '—' : money(group.rate * group.count)}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row" colSpan={3}>Итого по заданным ставкам</th><td>{money(result.total)}</td></tr></tfoot>
      </table></div> : <p className="muted">За выбранный месяц приёмов нет.</p>}
    </div> : month && !error && <p className="muted">Считаем приёмы…</p>}
  </section>;
}

function KnowledgeCard({ entry, onEdit }: { entry: KnowledgeEntry; onEdit?: () => void }) {
  const [copyStatus, setCopyStatus] = useState('');
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setCopyStatus('Скопировано'); }
    catch { setCopyStatus('Выделите текст и скопируйте его вручную.'); }
  }
  const title = entry.kind === 'script' ? entry.title : entry.direction;
  return <article className={`panel ${styles.card}`}>
    <header className={styles.sectionHeader}><h3>{title}</h3>{onEdit && <button type="button" className="text-button" onClick={onEdit}>Редактировать</button>}</header>
    {entry.kind === 'directory' && <>
      <p className={styles.metadata}><MapPin size={15} />{entry.city || 'Общая информация'}</p>
      <dl>{directoryDetails(entry).map(detail => <div key={detail.label}><dt>{detail.label}</dt><dd>{detail.value}</dd></div>)}</dl>
    </>}
    {entry.kind === 'script' && <>
      <p className={styles.metadata}>{entry.format === 'text' ? 'Готовый текст' : 'Скрипт'} · {SCRIPT_STAGES[entry.stage]} · {entry.direction || 'Все направления'}</p>
      {entry.text && <><p className={styles.prewrap}>{entry.text}</p><button type="button" className="button secondary" onClick={() => void copy(entry.text)}><Copy size={15} />Копировать текст</button><span className={styles.copyStatus} role="status">{copyStatus}</span></>}
      {entry.questions.length > 0 && <details className={styles.scriptDetail}><summary>Вопросы для помощника · {entry.questions.length}</summary><ul>{entry.questions.map(question => <li key={question.id}>{question.text}</li>)}</ul></details>}
    </>}
    {entry.kind === 'bonus' && <><p><strong>{money(entry.rate)}</strong> за приём в штат</p><p className="muted">С {entry.effectiveFrom}</p></>}
  </article>;
}

export function RecruitmentKnowledge({ user, dictionaries, materials }: { user: User; dictionaries: Dictionaries; materials?: ReactNode }) {
  const { data, setData, error, retry } = useKnowledge();
  const [view, setView] = useState<View>('directory');
  const [direction, setDirection] = useState('');
  const [city, setCity] = useState('');
  const [query, setQuery] = useState('');
  const [editor, setEditor] = useState<KnowledgeEntry | null>(null);
  const canEdit = can(user, 'knowledge');
  const [bonusVersion, setBonusVersion] = useState(0);
  const recordView = view === 'directory' || view === 'script' || view === 'bonus';
  const entries = (data || EMPTY).entries.filter(entry => entry.kind === view && (!direction || !entry.direction || entry.direction === direction) && (!city || entry.kind !== 'directory' || !entry.city || entry.city === city) && knowledgeMatches(JSON.stringify(entry), query));
  function show(next: View) { if (next !== view) { setView(next); setCity(''); setQuery(''); setEditor(null); } }
  return <section className={styles.workspace} aria-label="База знаний">
    <div className={`panel ${styles.banner}`}><BookOpen size={28} /><div><h2>База знаний</h2><p>Контакты, условия работы, скрипты и правила расчёта бонусов.</p></div></div>
    <div className={styles.tabs} role="group" aria-label="Разделы базы знаний">
      {(Object.keys(VIEWS) as View[]).filter(item => item !== 'materials' || materials != null).map(item => <button type="button" key={item} aria-pressed={item === view} onClick={() => show(item)}>{VIEWS[item]}</button>)}
    </div>
    {view === 'materials' ? materials : error ? <div role="alert" className="error-message">{error} <button type="button" className="text-button" onClick={retry}>Повторить</button></div>
      : !data ? <p className="muted">Загружаем базу знаний…</p> : <>
        {view === 'assistant' && <section className={`panel ${styles.calculator}`}><header className={styles.sectionHeader}><h3><Bot size={20} />Помощник по базе знаний</h3></header><KnowledgeLookup data={data} /></section>}
        {view === 'bonus' && <BonusCalculator version={bonusVersion} user={user} />}
        {recordView && <>
          <div className={styles.filters}>
            <ReferenceSelect label="Направление" values={dictionaries.directions} value={direction} onChange={setDirection} empty="Все направления" />
            {view === 'directory' && <ReferenceSelect label="Город" values={dictionaries.cities} value={city} onChange={setCity} empty="Все города" />}
            <label className="field">Поиск<input value={query} onChange={event => setQuery(event.target.value)} placeholder="По содержанию" /></label>
            {canEdit && <button type="button" className="button primary" onClick={() => setEditor(newEntry(view, direction))}><Plus size={16} />{view === 'bonus' ? 'Добавить ставку' : view === 'script' ? 'Добавить материал' : 'Добавить сведения'}</button>}
          </div>
          {editor && canEdit && <KnowledgeEditor key={editor.id || editor.kind} entry={editor} dictionaries={dictionaries} onClose={() => setEditor(null)} onSaved={next => {
            setData(next); setEditor(null); if (view === 'bonus') setBonusVersion(version => version + 1);
          }} />}
          {!entries.length ? <div className={`panel ${styles.empty}`}><ClipboardList size={28} /><p>{data.entries.some(entry => entry.kind === view) ? 'По выбранным фильтрам записей нет.' : 'В этом разделе пока нет записей.'}</p>{canEdit && !data.entries.some(entry => entry.kind === view) && <small>Добавьте проверенные сведения, чтобы они появились у рекрутеров и в помощнике.</small>}</div>
            : <div className={styles.grid}>{entries.map(entry => <KnowledgeCard key={`${entry.id}:${entry.version}`} entry={entry} onEdit={canEdit ? () => setEditor(entry) : undefined} />)}</div>}
        </>}
      </>}
  </section>;
}
