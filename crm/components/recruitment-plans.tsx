'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { RefreshCw, Save, Target } from 'lucide-react';
import { appPath } from '@/lib/base-path';
import { monthRange, reportEntries, reportTotals } from '@/lib/recruitment-report';
import { planMetrics, type PlanTargets, type RecruitmentPlan, type RecruitmentPlansData } from '@/lib/recruitment-plan-types';
import type { Bootstrap } from '@/lib/types';
import styles from './recruitment-plans.module.css';

type Props = { data: Bootstrap; month: string; owner: string; direction: string };
const number = new Intl.NumberFormat('ru-RU');
const validMonth = (month: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month);

async function readPlans(month: string, signal: AbortSignal): Promise<RecruitmentPlansData> {
  const response = await fetch(appPath(`/api/recruitment-plans?month=${encodeURIComponent(month)}`), {
    cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'Не удалось загрузить планы.');
  return body;
}

function PlanTargetForm({ plan, month, recruiterId, direction, onSave }: {
  plan?: RecruitmentPlan;
  month: string;
  recruiterId: string;
  direction: string;
  onSave: (plan: RecruitmentPlan) => void;
}) {
  const [targets, setTargets] = useState(() => ({
    interviews: String(plan?.targets.interviews ?? 0),
    hires: String(plan?.targets.hires ?? 0),
    expectedHires: String(plan?.targets.expectedHires ?? 0),
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(appPath('/api/recruitment-plans'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month, recruiterId, direction, version: plan?.version || 0,
          targets: { interviews: Number(targets.interviews), hires: Number(targets.hires), expectedHires: Number(targets.expectedHires) },
        }),
        signal: AbortSignal.timeout(15000),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Не удалось сохранить план.');
      onSave(body.plan);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  return <form onSubmit={save} className={styles.targetForm}>
    <div className={styles.fields}>
      {planMetrics.map(([metric, label]) => <label className="field" key={metric}>{label}
        <input type="number" min="0" max="1000000" step="1" required value={targets[metric]} disabled={busy}
          onChange={event => setTargets({ ...targets, [metric]: event.target.value })}/>
      </label>)}
      <button className="button primary" type="submit" disabled={busy || !recruiterId || !direction}>
        <Save size={15}/>{busy ? 'Сохраняю…' : 'Сохранить план'}
      </button>
    </div>
    {error && <p className="error-message" role="alert">{error}</p>}
  </form>;
}

function PlanEditor({ data, month, owner, direction, plans, onSave }: Props & {
  plans: RecruitmentPlan[];
  onSave: (plan: RecruitmentPlan) => void;
}) {
  const recruiters = data.users.filter(user => user.role === 'recruiter' && user.active);
  const [recruiterId, setRecruiterId] = useState(() => recruiters.some(user => user.id === owner) ? owner : recruiters[0]?.id || '');
  const [selectedDirection, setDirection] = useState(direction);
  const plan = plans.find(item => item.recruiterId === recruiterId && item.direction === selectedDirection);
  const directions = [...new Set([...data.dictionaries.directions, ...plans.filter(item => item.recruiterId === recruiterId).map(item => item.direction)])];
  return <div className={styles.editor}>
    <h3>Задать план на {month}</h3>
    <div className={styles.fields}>
      <label className="field">Рекрутер<select value={recruiterId} onChange={event => setRecruiterId(event.target.value)}>
        {!recruiters.length && <option value="">Нет активных рекрутеров</option>}
        {recruiters.map(user => <option key={user.id} value={user.id}>{user.name}</option>)}
      </select></label>
      <label className="field">Направление<select value={selectedDirection} onChange={event => setDirection(event.target.value)}>
        <option value="">Выберите направление</option>
        {directions.map(value => <option key={value}>{value}</option>)}
      </select></label>
    </div>
    <PlanTargetForm key={`${month}:${recruiterId}:${selectedDirection}:${plan?.version || 0}`} plan={plan}
      month={month} recruiterId={recruiterId} direction={selectedDirection} onSave={onSave}/>
  </div>;
}

function PlanProgress({ actual, target }: { actual: number; target?: number }) {
  return <div className={styles.progress}>
    <span><strong>{number.format(actual)}</strong> / {target === undefined ? '—' : number.format(target)}</span>
    {target !== undefined && target > 0 && <>
      <progress max={target} value={Math.min(actual, target)} aria-label={`Выполнено ${actual} из ${target}`}/>
      <small>{number.format(Math.round(actual / target * 100))}%</small>
    </>}
  </div>;
}

export function MonthPlans({ data, month, owner, direction }: Props) {
  const [loaded, setLoaded] = useState<(RecruitmentPlansData & { actorId: string }) | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<{ actorId: string; month: string; text: string } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const readGeneration = useRef(0);
  const valid = validMonth(month);
  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    const generation = ++readGeneration.current;
    setError('');
    setSaved(null);
    readPlans(month, controller.signal).then(result => {
      if (!controller.signal.aborted && generation === readGeneration.current) setLoaded({ ...result, actorId: data.user.id });
    }).catch(failure => {
      if (!controller.signal.aborted && generation === readGeneration.current) setError((failure as Error).message);
    });
    return () => controller.abort();
  }, [month, data.user.id, valid, refresh]);

  const current = loaded?.month === month && loaded.actorId === data.user.id ? loaded : null;
  const savedMessage = saved?.month === month && saved.actorId === data.user.id ? saved.text : '';
  const range = useMemo(() => valid ? monthRange(month) : null, [month, valid]);
  const candidates = useMemo(() => data.candidates.filter(candidate =>
    (data.user.role !== 'recruiter' || candidate.recruiterId === data.user.id)
    && (!owner || candidate.recruiterId === owner)), [data.candidates, data.user.id, data.user.role, owner]);
  const facts = useMemo(() => {
    const groups = new Map<string, { recruiterId: string; recruiterName: string; direction: string; candidates: typeof candidates }>();
    for (const candidate of candidates) {
      if (direction && candidate.direction !== direction) continue;
      const key = JSON.stringify([candidate.recruiterId, candidate.direction]);
      const group = groups.get(key) || { recruiterId: candidate.recruiterId, recruiterName: candidate.recruiterName, direction: candidate.direction, candidates: [] };
      group.candidates.push(candidate);
      groups.set(key, group);
    }
    return new Map([...groups].map(([key, group]) => [key, {
      ...group, actual: range ? reportTotals(reportEntries(group.candidates, range), range) : null,
    }]));
  }, [candidates, direction, range]);
  const rows = useMemo(() => {
    const groups = new Map<string, { recruiterId: string; recruiterName: string; direction: string; actual: PlanTargets; plan?: RecruitmentPlan }>();
    for (const [key, fact] of facts) {
      if (fact.actual && (fact.actual.interviews || fact.actual.hires || fact.actual.expectedHires)) {
        groups.set(key, { ...fact, actual: fact.actual });
      }
    }
    for (const plan of current?.plans || []) {
      if ((owner && plan.recruiterId !== owner) || (direction && plan.direction !== direction)) continue;
      const key = JSON.stringify([plan.recruiterId, plan.direction]);
      groups.set(key, {
        ...plan, plan,
        actual: facts.get(key)?.actual || { interviews: 0, hires: 0, expectedHires: 0 },
      });
    }
    return [...groups.values()].sort((a, b) => a.recruiterName.localeCompare(b.recruiterName, 'ru') || a.direction.localeCompare(b.direction, 'ru'));
  }, [current, facts, owner, direction]);
  const overall = current?.overallHirePlans.filter(plan => !owner || plan.recruiterId === owner) || [];

  function savedPlan(plan: RecruitmentPlan) {
    readGeneration.current += 1;
    setLoaded(previous => previous?.month === plan.month && previous.actorId === data.user.id ? {
      ...previous,
      plans: [...previous.plans.filter(item => item.recruiterId !== plan.recruiterId || item.direction !== plan.direction), plan],
    } : previous);
    setSaved({ actorId: data.user.id, month: plan.month, text: `План сохранён · ${plan.recruiterName} · ${plan.direction}` });
  }

  if (!valid) return null;
  return <section className="panel">
    <div className="panel-heading"><div><h2><Target size={19}/> План на месяц по направлениям</h2>
      <p>Факт / план за {month}. Ожидаемые приёмы считаются по планируемой дате у кандидатов, которые сейчас ожидают оформления.</p>
    </div><button className="button secondary" type="button" onClick={() => setRefresh(value => value + 1)}><RefreshCw size={14}/> Обновить планы</button></div>
    {error && <p className={`error-message ${styles.message}`} role="alert">{error}</p>}
    {savedMessage && <p className={styles.message} role="status">{savedMessage}</p>}
    {!current ? !error && <p className={styles.message}>Загружаю планы…</p> : <>
      {rows.length ? <div className="table-scroll"><table aria-label="План и факт по рекрутерам и направлениям">
        <thead><tr><th scope="col">Рекрутер</th><th scope="col">Направление</th>
          {planMetrics.map(([key, label]) => <th scope="col" key={key}>{label} · факт / план</th>)}
        </tr></thead>
        <tbody>{rows.map(row => <tr key={JSON.stringify([row.recruiterId, row.direction])}>
          <th scope="row">{row.recruiterName}</th><td>{row.direction || 'Не указано'}</td>
          {planMetrics.map(([key]) => <td key={key}><PlanProgress actual={row.actual[key]} target={row.plan?.targets[key]}/></td>)}
        </tr>)}</tbody>
      </table></div> : <p className={styles.message}>За этот месяц в выбранной группе пока нет планов и результатов.</p>}
      {current.canEdit && <PlanEditor key={`${month}:${owner}:${direction}`} data={data} month={month} owner={owner}
        direction={direction} plans={current.plans} onSave={savedPlan}/>}
      {!direction && overall.length > 0 && <div className={styles.overall}>
        <h3>Общий план приёмов</h3>
        <p>Ранее заданные общие планы из «Нагруженности» показаны отдельно от планов по направлениям.</p>
        <div className="table-scroll"><table aria-label="Общий план приёмов из нагруженности">
          <thead><tr><th scope="col">Рекрутер</th><th scope="col">Приёмы · факт / план</th></tr></thead>
          <tbody>{overall.map(plan => <tr key={plan.recruiterId}><th scope="row">{plan.recruiterName}</th><td>
            <PlanProgress target={plan.target} actual={range ? reportTotals(reportEntries(candidates.filter(candidate => candidate.recruiterId === plan.recruiterId), range), range).hires : 0}/>
          </td></tr>)}</tbody>
        </table></div>
      </div>}
    </>}
  </section>;
}
