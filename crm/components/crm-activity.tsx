'use client';

import { useEffect, useState } from 'react';
import { appPath } from '@/lib/base-path';
import { localToday } from '@/lib/types';

type Additions = {
  additions: { day: string; actor: string; kind: 'create' | 'import'; total: number }[];
  dictionaryAdds: { id: number; day: string; actor: string; action: string }[];
};

const dictionaryNames: Record<string, string> = {
  cities: 'Города', companies: 'ТОО', directions: 'Направления', sources: 'Источники',
  results: 'Результаты разговора', refusalReasons: 'Причины отказа',
};

function displayAction(action: string) {
  const match = /^Справочник (\w+): add (.+)$/.exec(action);
  return match ? `${dictionaryNames[match[1]] || match[1]} · ${match[2]}` : action;
}

export default function CrmActivity() {
  const [month, setMonth] = useState(localToday().slice(0, 7));
  const [report, setReport] = useState<Additions | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!month) return;
    const controller = new AbortController();
    fetch(appPath(`/api/crm-activity?month=${encodeURIComponent(month)}`), { signal: controller.signal })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'Не удалось открыть отчёт');
        setReport(body);
      })
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [month]);

  const manual = report?.additions.reduce((sum, row) => sum + (row.kind === 'create' ? row.total : 0), 0) ?? 0;
  const imports = report?.additions.reduce((sum, row) => sum + (row.kind === 'import' ? row.total : 0), 0) ?? 0;

  return <section className="panel crm-additions">
    <div className="panel-heading">
      <div><h2>Добавления в CRM</h2><p>Карточки и новые значения справочников по дате записи в системе.</p></div>
      <label className="field">Месяц<input type="month" value={month} min="1900-01" max="2200-12" onChange={e => {
        setReport(null);
        setError('');
        setMonth(e.target.value);
      }}/></label>
    </div>
    {error && <p className="error-message" role="alert">{error}</p>}
    {!month ? <p>Выберите месяц.</p> : !report && !error ? <p role="status">Загружаем данные…</p> : null}
    {report && <>
      <div className="crm-addition-counts">
        <span><strong>{manual}</strong> создано вручную</span>
        <span><strong>{imports}</strong> добавлено импортом</span>
        <span><strong>{report.dictionaryAdds.length}</strong> значений справочников</span>
      </div>
      <h3>Добавление карточек</h3>
      {report.additions.length ? <div className="table-scroll"><table><thead><tr><th>Дата</th><th>Сотрудник</th><th>Способ</th><th>Карточки</th></tr></thead><tbody>
        {report.additions.map(row => <tr key={JSON.stringify([row.day, row.actor, row.kind])}><td>{row.day}</td><td>{row.actor}</td><td>{row.kind === 'import' ? 'Импорт' : 'Вручную'}</td><td>{row.total}</td></tr>)}
      </tbody></table></div> : <p className="muted">За этот месяц карточек не добавляли.</p>}
      <h3>Пополнения справочников</h3>
      {report.dictionaryAdds.length ? <div className="table-scroll"><table><thead><tr><th>Дата</th><th>Сотрудник</th><th>Значение</th></tr></thead><tbody>
        {report.dictionaryAdds.map(row => <tr key={row.id}><td>{row.day}</td><td>{row.actor}</td><td>{displayAction(row.action)}</td></tr>)}
      </tbody></table></div> : <p className="muted">За этот месяц новые значения не добавляли.</p>}
    </>}
  </section>;
}
