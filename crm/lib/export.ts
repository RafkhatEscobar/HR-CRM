import {can,canExportTeam} from './access-types';
import {candidateMatchesQuery} from './candidate-search';
import { listFavorites } from './favorites';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { ApiError, listCandidates, validDate } from './store';
import { candidateStage, isReserve, localToday } from './types';
import { isReportMetric, matchesReportSelections, reportFilterFields, reportSelection, reportSummaryRows, reportMetricChoices, type ReportFilterSelections } from './report-filters';
import type { Metric } from './recruitment-report';
import type { Candidate, User } from './types';

type Cell = { cell: string; style: string; value: string | null; formula: string | null };
type Template = { sheetName: string; columns: Record<string, string>[]; rows: { row: number; attributes: Record<string, string>; cells: Cell[] }[]; styles: Record<string, string[]>; merges: string[]; dataRowStyle: { cells: { column: string; style: string }[] } };
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
function escape(value: unknown): string { return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;'); }
function textCell(ref: string, value: unknown, style = '20'): string { return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`; }
function numberCell(ref: string, value: number | null | undefined, style = '20'): string { return value == null ? `<c r="${ref}" s="${style}"/>` : `<c r="${ref}" s="${style}"><v>${value}</v></c>`; }
function serialDate(value: string | undefined): number | undefined { return value && validDate(value) ? (Date.parse(`${value}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86400000 : undefined; }
function serialTime(value: string): number | undefined { const match = value.match(/T(\d{2}):(\d{2})/); return match ? (Number(match[1]) * 60 + Number(match[2])) / 1440 : undefined; }
function flag(value: boolean | undefined): number | undefined { return value ? 1 : undefined; }
function ensureCandidateNameBorders(template: Template): void {
  const borders = template.styles.borders;
  let borderId = borders.findIndex(border => ['left', 'right', 'top', 'bottom'].every(side => new RegExp(`<(?:[A-Za-z_][\\w.-]*:)?${side}\\b[^>]*\\bstyle="(?!none")[^"]+"`).test(border)));
  if (borderId < 0) {
    borderId = borders.length;
    borders.push(`<border>${['left', 'right', 'top', 'bottom'].map(side => `<${side} style="thin"><color auto="1"/></${side}>`).join('')}<diagonal/></border>`);
  }
  // Repair the exported style copy, retaining its font, fill and alignment.
  // The template file and all candidate records remain untouched.
  const names = new Set([
    ...template.dataRowStyle.cells.filter(cell => cell.column === 'F').map(cell => cell.style),
    ...template.rows.flatMap(row => row.cells.filter(cell => /^F\d+$/.test(cell.cell)).map(cell => cell.style)),
  ]);
  for (const name of names) {
    const index = Number(name);
    let style = template.styles.cellXfs[index];
    style = /\bborderId="/.test(style) ? style.replace(/\bborderId="[^"]*"/, `borderId="${borderId}"`) : style.replace(/(<(?:[A-Za-z_][\w.-]*:)?xf)\b/, `$1 borderId="${borderId}"`);
    style = /\bapplyBorder="/.test(style) ? style.replace(/\bapplyBorder="[^"]*"/, 'applyBorder="1"') : style.replace(/(<(?:[A-Za-z_][\w.-]*:)?xf)\b/, '$1 applyBorder="1"');
    template.styles.cellXfs[index] = style;
  }
}
export function filteredCandidates(actor: User, params: URLSearchParams): Candidate[] {
  if(!can(actor,'export'))throw new ApiError('Выгрузка Excel запрещена',403);
  const from = params.get('from') || '';
  const to = params.get('to') || '';
  if (from && !validDate(from) || to && !validDate(to) || from && to && from > to) throw new ApiError('Укажите корректный период отчёта');
  const selections = Object.fromEntries(reportFilterFields.map(key => [key, reportSelection(params, key)])) as ReportFilterSelections;
  for (const key of reportFilterFields) {
    if (selections[key].length > 1000 || selections[key].some(value => value.length > 300)) throw new ApiError('Слишком много значений в фильтрах отчёта');
  }
  const teamExport = canExportTeam(actor);
  if (!teamExport && selections.recruiterId.some(id => id !== actor.id)) throw new ApiError('Вы можете выгружать только свою воронку', 403);
  if (!teamExport) selections.recruiterId = [actor.id];
  const search = (params.get('search') || '').trim();
  const scope=params.get('scope')||'',month=localToday().slice(0,7);
  if(scope&&!['candidates','archive','reserve','favorites'].includes(scope))throw new ApiError('Неизвестный раздел выгрузки');
  const favorites=scope==='favorites'?new Set(listFavorites(actor).map(f=>f.candidateId)):null;
  return listCandidates(actor).filter(c => (!favorites||favorites.has(c.id)) && (scope!=='candidates'||c.callDate.slice(0,7)===month) && (scope!=='archive'||c.callDate.slice(0,7)<month) && (scope!=='reserve'||isReserve(c)) && (!from || c.callDate >= from) && (!to || c.callDate <= to) && matchesReportSelections(c, selections) && (!search || candidateMatchesQuery(c,search)));
}
export function selectedReportMetrics(params: URLSearchParams): Metric[] | undefined {
  const values = [...new Set(params.getAll('metric').map(value => value.trim()).filter(Boolean))];
  if (values.some(value => !isReportMetric(value))) throw new ApiError('Выберите показатели отчёта из списка');
  return values.length ? values as Metric[] : undefined;
}

export function buildWorkbook(candidates: Candidate[], group: 'day' | 'month' = 'day', metrics?: readonly Metric[], range = { from: '', to: '' }): Uint8Array {
  const template = JSON.parse(readFileSync(path.resolve(process.cwd(), 'data/export-template.json'), 'utf8').replace(/^\uFEFF/, '')) as Template;
  ensureCandidateNameBorders(template);
  const includeExpectedHire = candidates.some(candidate => candidate.expectedHireDate || candidateStage(candidate) === 'Ожидается приём');
  const lastColumn = includeExpectedHire ? 'V' : 'U';
  const last = Math.max(3, candidates.length + 2);
  const totals: Record<string, number> = { H: candidates.filter(c => serialDate(c.callDate) !== undefined).length, I: candidates.filter(c => c.contact).length, M: candidates.filter(c => c.invited).length, N: candidates.filter(c => c.attended).length, O: candidates.filter(c => c.questionnaire).length, P: candidates.filter(c => c.training).length, Q: candidates.filter(c => c.internshipRejected).length, R: candidates.filter(c => c.hired).length, S: candidates.filter(c => c.hireDate).length };
  const topRows = template.rows.map(row => `<row r="${row.row}"${row.row === 2 ? ' ht="101.25" customHeight="1"' : ''}>${row.cells.map(cell => {
    if (cell.formula) {
      const col = cell.cell.replace(/\d/g, ''), subtotal = `SUBTOTAL(${col === 'H' || col === 'S' ? 2 : 9},${col}3:${col}${last})`, total = totals[col] || 0;
      return `<c r="${cell.cell}" s="${cell.style}"${total ? '' : ' t="str"'}><f>${escape(`IF(${subtotal}=0,"",${subtotal})`)}</f><v>${total || ''}</v></c>`;
    }
    return cell.value == null ? numberCell(cell.cell, undefined, cell.style) : textCell(cell.cell, cell.value, cell.style);
  }).join('')}${includeExpectedHire && row.row === 2 ? textCell('V2', 'Ожидаемая дата приёма', '14') : ''}</row>`).join('');
  const styles = Object.fromEntries(template.dataRowStyle.cells.map(c => [c.column, c.style]));
  styles.V = styles.S;
  const rows = candidates.map((c, index) => {
    const row = index + 3;
    const values: Record<string, string | number | undefined> = { A: c.recruiterName, B: c.city, C: c.company, D: c.direction, E: c.source, F: c.name, G: c.phone, H: serialDate(c.callDate), I: flag(c.contact), J: c.result, K: serialDate(c.interviewAt?.slice(0, 10)), L: serialTime(c.interviewAt || ''), M: flag(c.invited), N: flag(c.attended), O: flag(c.questionnaire), P: flag(c.training), Q: flag(c.internshipRejected), R: flag(c.hired), S: serialDate(c.hireDate), T: c.refusalReason, U: c.comment };
    if (includeExpectedHire) values.V = serialDate(c.expectedHireDate);
    return `<row r="${row}">${Object.entries(values).map(([col, value]) => typeof value === 'number' || value === undefined ? numberCell(`${col}${row}`, value, styles[col]) : textCell(`${col}${row}`, value, styles[col])).join('')}</row>`;
  }).join('');
  const cols = template.columns.filter(c => Number(c.min) <= 21).flatMap(c => {
    const min = Number(c.min), max = Math.min(21, Number(c.max));
    if (min > 8 || max < 8) return [{ min, max, width: c.width }];
    return [
      ...(min < 8 ? [{ min, max: 7, width: c.width }] : []),
      { min: 8, max: 8, width: '11' },
      ...(max > 8 ? [{ min: 9, max, width: c.width }] : []),
    ];
  }).map(c => `<col min="${c.min}" max="${c.max}" width="${c.width}" customWidth="1"/>`).join('') + (includeExpectedHire ? '<col min="22" max="22" width="22" customWidth="1"/>' : '');
  const main = `${XML}<worksheet xmlns="${NS}"><dimension ref="A1:${lastColumn}${Math.max(2, candidates.length + 2)}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${cols}</cols><sheetData>${topRows}${rows}</sheetData><autoFilter ref="A2:${lastColumn}${Math.max(2, candidates.length + 2)}"/>${template.merges.length ? `<mergeCells count="${template.merges.length}">${template.merges.map(ref => `<mergeCell ref="${escape(ref)}"/>`).join('')}</mergeCells>` : ''}</worksheet>`;
  const summary = new Map<string, { period: string; name: string; count: number; contact: number; interview: number; training: number; hired: number; rejected: number }>();
  for (const c of candidates) {
    const period = group === 'month' ? c.callDate.slice(0, 7) : c.callDate;
    const key = `${period}:${c.recruiterId}`;
    const row = summary.get(key) || { period, name: c.recruiterName, count: 0, contact: 0, interview: 0, training: 0, hired: 0, rejected: 0 };
    row.count++; row.contact += c.contact ? 1 : 0; row.interview += c.invited || c.interviewAt ? 1 : 0; row.training += c.training ? 1 : 0; row.hired += c.hired===true && candidateStage(c)==='Принят' ? 1 : 0; row.rejected += c.internshipRejected || candidateStage(c) === 'Отказ' ? 1 : 0;
    summary.set(key, row);
  }
  const customRows = metrics?.length ? reportSummaryRows(candidates, group, range) : null;
  const headers = [group === 'month' ? 'Месяц' : 'Дата обзвона', 'Рекрутер', ...(customRows && metrics
    ? metrics.map(key => reportMetricChoices.find(([metric]) => metric === key)![1])
    : ['Всего кандидатов', 'Контакт', 'Приглашены на собеседование', 'Обучение', 'Приняты', 'Отказы', 'Конверсия в найм'])];
  const summaryValues: (string | number)[][] = customRows && metrics
    ? customRows.map(item => [item.period, item.recruiterName, ...metrics.map(key => item.totals[key])])
    : [...summary.values()].sort((a, b) => a.period.localeCompare(b.period) || a.name.localeCompare(b.name))
      .map(item => [item.period, item.name, item.count, item.contact, item.interview, item.training, item.hired, item.rejected, item.count ? item.hired / item.count : 0]);
  const summaryRows = summaryValues.map((values, index) => {
    const row = index + 2;
    return `<row r="${row}">${values.map((v, col) => typeof v === 'number' ? numberCell(`${String.fromCharCode(65 + col)}${row}`, customRows ? v : v || undefined, !customRows && col === 8 ? '32' : '20') : textCell(`${String.fromCharCode(65 + col)}${row}`, v)).join('')}</row>`;
  }).join('');
  const summaryXml = `${XML}<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="16" customWidth="1"/><col min="2" max="2" width="40" customWidth="1"/><col min="3" max="${headers.length}" width="20" customWidth="1"/></cols><sheetData><row r="1" ht="36" customHeight="1">${headers.map((h, col) => textCell(`${String.fromCharCode(65 + col)}1`, h, '14')).join('')}</row>${summaryRows}</sheetData><autoFilter ref="A1:${String.fromCharCode(64 + headers.length)}${Math.max(1, summaryValues.length + 1)}"/></worksheet>`;
  const styleOrder = ['numFmts', 'fonts', 'fills', 'borders', 'cellStyleXfs', 'cellXfs', 'cellStyles', 'dxfs', 'tableStyles', 'colors'];
  const styleXml = `${XML}<styleSheet xmlns="${NS}">${styleOrder.map(key => {
    const nodes = [...(template.styles[key] || [])];
    if (key === 'cellXfs') nodes.push(`<xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`);
    return `<${key}${key === 'colors' ? '' : ` count="${nodes.length}"`}>${nodes.join('')}</${key}>`;
  }).join('')}</styleSheet>`;
  const files: Record<string, Uint8Array> = {};
  const add = (name: string, xml: string) => { files[name] = strToU8(xml); };
  add('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`);
  add('_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  add('xl/workbook.xml', `${XML}<workbook xmlns="${NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escape(template.sheetName)}" sheetId="1" r:id="rId1"/><sheet name="Сводка" sheetId="2" r:id="rId2"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`);
  add('xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  add('xl/worksheets/sheet1.xml', main); add('xl/worksheets/sheet2.xml', summaryXml); add('xl/styles.xml', styleXml);
  return zipSync(files, { level: 6 });
}
