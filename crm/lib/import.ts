import {can} from '@/lib/access-types';
import { Unzip, UnzipInflate } from 'fflate';
import { randomUUID } from 'node:crypto';
import { ApiError, appendHistory, getDb, validateCandidate, validDate } from './store';
import type { Candidate, User } from './types';
import type { ImportResult } from './import-types';
export type { ImportResult } from './import-types';

type RawCell = { type: string; value: string; formula?:boolean };
type RawRow = { row: number; cells: Record<string, RawCell> };
type RawSheet={name:string;rows:RawRow[]};
function unescapeXml(value: string): string {
  return value.replace(/&#x([\da-f]+);|&#(\d+);|&(amp|lt|gt|quot|apos);/gi, (_match, hex: string | undefined, dec: string | undefined, named: string | undefined) => {
    if (hex || dec) { const code = parseInt(hex || dec!, hex ? 16 : 10); return code <= 0x10ffff ? String.fromCodePoint(code) : ''; }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[named!.toLowerCase()] || '';
  });
}
function attribute(xml: string, name: string): string { return xml.match(new RegExp(`(?:^|\\s)${name}=["']([^"']*)["']`))?.[1] || ''; }
function textNodes(xml: string): string { return [...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(match => unescapeXml(match[1])).join(''); }
function readWorkbook(bytes: Uint8Array): { sheets:RawSheet[];strings:string[];date1904:boolean } {
  const sheets:RawSheet[]=[];let workbookXml='';let relationships='';
  const strings: string[] = [];
  let totalExpanded = 0;
  let totalRows = 0;
  let entryCount = 0;
  let failure: Error | undefined;
  const unzip = new Unzip(file => {
    entryCount++;
    if (entryCount > 4000) throw new ApiError('В книге слишком много вложенных файлов');
    const isSheet = /^xl\/worksheets\/[^/]+\.xml$/.test(file.name);
    const isMeta=['xl/workbook.xml','xl/_rels/workbook.xml.rels'].includes(file.name);
    const isStrings = file.name === 'xl/sharedStrings.xml';
    if (!isSheet && !isStrings && !isMeta) return;
    if (isSheet && sheets.length >= 50) throw new ApiError('В книге слишком много листов');
    const rows: RawRow[] = [];
    if (isSheet) sheets.push({name:file.name,rows});
    let buffer = '';
    const decoder = new TextDecoder();
    file.ondata = (error, chunk, final) => {
      if (failure) return;
      if (error) { failure = error; return; }
      try {
        totalExpanded += chunk.length;
        if (totalExpanded > 1024 * 1024 * 1024) throw new ApiError('Распакованная книга превышает 1 ГБ');
        buffer += decoder.decode(chunk, { stream: !final });
        if(isMeta){if(buffer.length>2*1024*1024)throw new ApiError('Слишком большие метаданные');if(final){if(file.name==='xl/workbook.xml')workbookXml=buffer;else relationships=buffer;}} else if (isStrings) {
          let end: number;
          while ((end = buffer.indexOf('</si>')) !== -1) { const item = buffer.slice(0, end + 5); buffer = buffer.slice(end + 5); strings.push(textNodes(item)); if (strings.length > 300000) throw new ApiError('В книге слишком много строковых значений'); }
        } else {
          let end: number;
          while ((end = buffer.indexOf('</row>')) !== -1) {
            const xml = buffer.slice(0, end + 6); buffer = buffer.slice(end + 6);
            if (!/<(?:v|is)\b/.test(xml)) continue;
            const rowAttributes = [...xml.matchAll(/<row\b([^>]*?)(?<!\/)>(?!<\/row>)/g)].at(-1)?.[1];
            if (!rowAttributes) continue;
            const cells: Record<string, RawCell> = {};
            for (const match of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
              const ref = attribute(match[1], 'r');
              const column = ref.match(/^[A-Z]+/)?.[0];
              if (!column || column.length > 2) continue;
              const type = attribute(match[1], 't');
              const content = match[2] || '';
              const value = type === 'inlineStr' ? textNodes(content) : unescapeXml(content.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1] || '');
              if (value !== '') cells[column] = { type, value, formula: /<f\b/.test(content) };
            }
            if (Object.keys(cells).length) { rows.push({ row: Number(attribute(rowAttributes, 'r')), cells }); totalRows++; if (totalRows > 100000) throw new ApiError('Можно импортировать не более 100 000 заполненных строк'); }
          }
          // Self-closing, empty row tags may appear without a closing row tag.
          if (!buffer.includes('<row ') && buffer.length > 100000) buffer = buffer.slice(-1000);
        }
        if (buffer.length > 16 * 1024 * 1024) throw new ApiError('В книге слишком длинная XML-строка');
      } catch (caught) { failure = caught as Error; }
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  try {
    const chunk = 256 * 1024;
    for (let offset = 0; offset < bytes.length; offset += chunk) { unzip.push(bytes.subarray(offset, offset + chunk), offset + chunk >= bytes.length); if (failure) throw failure; }
  } catch (error) { if (error instanceof ApiError) throw error; throw new ApiError('Не удалось прочитать книгу Excel. Загрузите корректный .xlsx файл.'); }
  if (failure) throw failure;
  const names=new Map<string,string>();for(const match of relationships.matchAll(/<Relationship\b([^>]*?)\/?>(?:<\/Relationship>)?/g)){const attrs=match[1],target=attribute(attrs,'Target');names.set(attribute(attrs,'Id'),target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,''));}for(const match of workbookXml.matchAll(/<sheet\b([^>]*?)\/?>(?:<\/sheet>)?/g)){const attrs=match[1],target=names.get(attribute(attrs,'r:id'));const sheet=sheets.find(s=>s.name===target);if(sheet)sheet.name=unescapeXml(attribute(attrs,'name'));}return {sheets,strings,date1904:/<workbookPr\b[^>]*date1904=["'](?:1|true)["']/.test(workbookXml)};
}
function cellValue(cell: RawCell | undefined, strings: string[]): string {
  if (!cell) return '';
  if (cell.type === 's') return strings[Number(cell.value)] || '';
  return cell.value;
}
function dateValue(value: string, label: string, date1904=false): string {
  if (!value.trim()) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) { const date = value.slice(0, 10); if (validDate(date)) return date; }
  const dotted = value.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (dotted) { const date = `${dotted[3]}-${dotted[2].padStart(2, '0')}-${dotted[1].padStart(2, '0')}`; if (validDate(date)) return date; }
  if (/^\d+(\.\d+)?$/.test(value)) {
    const serial = Number(value);
    if (serial > 0 && serial < 110000) { const date = new Date((date1904?Date.UTC(1904,0,1):Date.UTC(1899,11,30)) + Math.floor(serial) * 86400000).toISOString().slice(0, 10); if (validDate(date)) return date; }
  }
  throw new ApiError(`Некорректная дата: ${label}`);
}
function timeValue(value: string): string {
  if (!value.trim()) return '';
  const match = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (match && Number(match[1]) < 24 && Number(match[2]) < 60) return `${match[1].padStart(2, '0')}:${match[2]}`;
  if (/^0(?:\.\d+)?$/.test(value)) { const minutes = Math.round(Number(value) * 1440); if (minutes < 1440) return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`; }
  throw new ApiError('Некорректное время собеседования');
}
function booleanValue(value: string, label: string, optional = true): boolean | undefined {
  if (value.trim() === '') return optional ? undefined : false;
  if (/^(1|да|true|x|х|✓|✔|yes)$/i.test(value.trim())) return true;
  if (/^(0|нет|false|no|-)$/i.test(value.trim())) return false;
  throw new ApiError(`Поле «${label}»: допустимы 1/0 или Да/Нет`);
}
export type ImportOptions = { dryRun?:boolean; updateExisting?:boolean; from?:string; to?:string; months?:string[]; recruiterId?:string };
type Owner = {id:string;name:string};
type ImportedFields = Omit<Candidate,'id'|'recruiterId'|'recruiterName'|'createdAt'|'updatedAt'|'version'>;
type Pending = {fields:ImportedFields;ownerName:string;ownerId?:string;sourceRow:number;sourceSheet:string};
const COLUMNS = Array.from({length:21},(_,index)=>String.fromCharCode(65+index));
const ownerKey = (value:string)=>value.normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е').trim().replace(/\s+/g,' ');

/** Import always appends independent cards. updateExisting is accepted only for old clients. */
export function importWorkbook(actor:User, bytes:Uint8Array, options:ImportOptions={}):ImportResult {
  if(!can(actor,'import')||!can(actor,'viewAll'))throw new ApiError('Импорт доступен руководителю и администратору',403);
  const from=options.from||'',to=options.to||'';
  if(from&&!validDate(from)||to&&!validDate(to)||from&&to&&from>to)throw new ApiError('Укажите корректный период импорта');
  if(options.months!==undefined&&(!Array.isArray(options.months)||options.months.length>1200||options.months.some(month=>typeof month!=='string'||!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)||!validDate(month+'-01'))))throw new ApiError('Укажите корректные месяцы импорта');
  const months=new Set(options.months||[]),dateFiltered=Boolean(from||to||months.size);
  if(bytes.length>64*1024*1024)throw new ApiError('Максимальный размер книги — 64 МБ',413);
  if(bytes[0]!==80||bytes[1]!==75)throw new ApiError('Загрузите файл Excel в формате .xlsx');
  const db=getDb(),owners=db.prepare('SELECT id,name FROM users WHERE deleted_at IS NULL').all() as Owner[];
  const selectedOwner=options.recruiterId?owners.find(owner=>owner.id===options.recruiterId):undefined;
  if(options.recruiterId&&!selectedOwner)throw new ApiError('Выбранный рекрутер не найден');
  const byName=new Map<string,Owner[]>();
  for(const owner of owners){const key=ownerKey(owner.name);byName.set(key,[...(byName.get(key)||[]),owner]);}
  const workbook=readWorkbook(bytes),pending:Pending[]=[];
  const result:ImportResult={imported:0,skipped:0,invalid:0,total:0,incomplete:0,excluded:0,errors:[],updated:0,toUpdate:0,warnings:[],sheets:[]};
  const allDates:string[]=[];let foundSheet=false;
  for(const bookSheet of workbook.sheets){
    const header=bookSheet.rows.find(row=>/ФИО.*специалиста|Ф\.И\.О.*специалиста/i.test(cellValue(row.cells.A,workbook.strings))&&/ФИО.*кандидата|Ф\.И\.О.*кандидата/i.test(cellValue(row.cells.F,workbook.strings)));
    if(!header)continue;
    const hasExpectedHireDate = /^Ожидаемая дата при[её]ма$/i.test(cellValue(header.cells.V, workbook.strings).trim());
    const columns = hasExpectedHireDate ? [...COLUMNS, 'V'] : COLUMNS;
    foundSheet=true;let sheetRows=0;
    for(const row of bookSheet.rows){
      if(row.row<=header.row)continue;
      const original=Object.fromEntries(columns.map(column=>[column,cellValue(row.cells[column],workbook.strings)]));
      const value=(column:string)=>original[column].trim();
      const populated=COLUMNS.filter(column=>value(column));
      if(!populated.length||populated.every(column=>row.cells[column]?.formula))continue;
      if(!value('F')&&!value('G')&&/^(?:итого|всего)(?:\s|:|$)/i.test(value('A')))continue;
      result.total++;sheetRows++;
      const issues:string[]=[];
      const issue=(message:string)=>{if(!issues.includes(message))issues.push(message);};
      const text=(column:string,label:string,required=false,max=300)=>{
        const raw=value(column),clean=raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'');
        if(required&&!clean)issue(`Заполните поле «${label}»`);
        if(raw!==clean)issue(`Поле «${label}» содержит недопустимые символы`);
        if(clean.length>max)issue(`Поле «${label}»: не более ${max} символов; исходное значение сохранено`);
        return clean.slice(0,max);
      };
      const parseDate=(column:string,label:string,required=false)=>{
        try{const date=dateValue(value(column),label,workbook.date1904);if(required&&!date)issue(`Заполните поле «${label}»`);return date;}
        catch{issue(`Некорректная дата: ${label}; исправьте исходное значение «${value(column)}»`);return '';}
      };
      const callDate=parseDate('H','Дата обзвона',true);
      if(selectedOwner&&ownerKey(value('A'))!==ownerKey(selectedOwner.name)||dateFiltered&&(!callDate||from&&callDate<from||to&&callDate>to||months.size&&!months.has(callDate.slice(0,7)))){result.excluded!++;continue;}
      const sourceOwner=text('A','Ф.И.О. специалиста',true),matching=byName.get(ownerKey(sourceOwner))||[];
      let ownerId=selectedOwner?.id||(matching.length===1?matching[0].id:undefined),ownerName=selectedOwner?.name||(matching.length===1?matching[0].name:sourceOwner);
      if(!sourceOwner||sourceOwner.length!==value('A').length||matching.length>1&&!selectedOwner){
        if(matching.length>1&&!selectedOwner)issue('В базе несколько специалистов с таким Ф.И.О.; проверьте ответственного');
        ownerId=actor.id;ownerName=actor.name;
      }
      const phoneRaw=text('G','Номер телефона',true,40);
      const phone=/^\d+(?:\.\d+)?[eE][+-]?\d+$/.test(phoneRaw)?String(Number(phoneRaw)):phoneRaw;
      if(phone&&(!/^[+\d\s()\-]+$/.test(phone)||!/^\d{10,15}$/.test(phone.replace(/\D/g,''))))issue('Укажите телефон из 10–15 цифр');
      const interviewDate=parseDate('K','Дата собеседования');
      let interviewTime='';try{interviewTime=timeValue(value('L'));}catch{issue('Некорректное время собеседования');}
      if(Boolean(interviewDate)!==Boolean(interviewTime))issue('Дата и время собеседования должны быть заполнены вместе');
      const flag=(column:string,label:string,optional=true)=>{try{return booleanValue(value(column),label,optional);}catch{issue(`Поле «${label}»: исправьте значение «${value(column)}»`);return optional?undefined:false;}};
      const fields:ImportedFields={
        name:text('F','Ф.И.О. кандидата',true,200),phone,
        city:text('B','Город',true),company:text('C','Наименование ТОО',true),direction:text('D','Направление',true),source:text('E','Источник резюме',true),callDate,
        contact:flag('I','Контакт',false)===true,result:text('J','Результат разговора',true),interviewAt:interviewDate&&interviewTime?`${interviewDate}T${interviewTime}`:'',
        invited:flag('M','Пригласили на собеседование'),attended:flag('N','Пришел на собеседование'),questionnaire:flag('O','Заполнил анкету'),training:flag('P','Вышел на обучение'),internshipRejected:flag('Q','Отказ от стажировки'),hired:flag('R','Принят в штат'),hireDate:parseDate('S','Дата приема'),
        refusalReason:text('T','Причина отказа',false,1000),comment:text('U','Комментарии',false,5000),
        expectedHireDate:hasExpectedHireDate ? parseDate('V','Ожидаемая дата приёма') : '',
        importSource:{sheet:bookSheet.name,row:row.row},importOriginal:original,
      };
      if(/собеседован|интервью/i.test(fields.result)&&!fields.interviewAt)issue('Для собеседования укажите дату и время');
      if((/отказ/i.test(fields.result)||fields.internshipRejected)&&!fields.refusalReason)issue('Укажите причину отказа');
      if((fields.hired||/принят|трудоустр|нанят/i.test(fields.result))&&!fields.hireDate)issue('Укажите дату приёма в штат');
      try{Object.assign(fields,validateCandidate(fields as Record<string,unknown>,fields as Candidate));}
      catch(error){issue(error instanceof Error?error.message:'Проверьте обязательные поля кандидата');}
      if(issues.length){
        fields.importIssues=issues;fields.hired=false;
        result.incomplete!++;result.invalid++;
        if(result.errors.length<50)result.errors.push({row:row.row,sheet:bookSheet.name,error:issues.join('; ')});
      }
      if(callDate)allDates.push(callDate);
      pending.push({fields,ownerId,ownerName,sourceRow:row.row,sourceSheet:bookSheet.name});
    }
    result.sheets!.push({name:bookSheet.name,rows:sheetRows});
  }
  if(!foundSheet)throw new ApiError('В книге не найден исходный шаблон из 21 колонки с ФИО специалиста в A и ФИО кандидата в F');
  const dates=allDates.sort();result.dateMin=dates[0];result.dateMax=dates.at(-1);
  if(options.dryRun)return {...result,ready:pending.length,preview:pending.slice(0,10).map(record=>({...record.fields,recruiterName:record.ownerName,row:record.sourceRow,sheet:record.sourceSheet,action:'add'}))};
  const now=new Date().toISOString(),createdOwners=new Map<string,Owner>();
  db.exec('BEGIN IMMEDIATE');
  try{
    const insertOwner=db.prepare("INSERT INTO users (id,name,login,role,active,created_at) VALUES (?,?,NULL,'recruiter',0,?)");
    const insertCandidate=db.prepare('INSERT INTO candidates (id,recruiter_id,call_date,data) VALUES (?,?,?,?)');
    for(const record of pending){
      let owner=record.ownerId?{id:record.ownerId,name:record.ownerName}:createdOwners.get(ownerKey(record.ownerName));
      if(!owner){owner={id:`imported-${randomUUID()}`,name:record.ownerName};insertOwner.run(owner.id,owner.name,now);createdOwners.set(ownerKey(owner.name),owner);}
      const candidate:Candidate={...record.fields,id:randomUUID(),recruiterId:owner.id,recruiterName:owner.name,createdAt:now,updatedAt:now,version:1};
      insertCandidate.run(candidate.id,candidate.recruiterId,candidate.callDate,JSON.stringify(candidate));
      appendHistory(db,candidate,actor.name,'import',`Импортировал(а) из Excel: ${record.sourceSheet}, строка ${record.sourceRow}${candidate.importIssues?.length?'. Требует исправления':''}`);
      result.imported++;
    }
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  return result;
}
