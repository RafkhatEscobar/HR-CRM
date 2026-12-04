import { localToday } from './types';

export type DateScopeMode = 'all' | 'today' | 'last7' | 'currentMonth' | 'day' | 'month' | 'months' | 'custom';
export type DateScopeValues = {day:string;month:string;monthFrom:string;monthTo:string;from:string;to:string};
export type DateScopeRange = {from:string;to:string;error:string};

function isDay(value:string):boolean {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'1900-01-01'||value>'2200-12-31')return false;
  const date=new Date(value+'T12:00:00Z');
  return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value;
}
function isMonth(value:string):boolean {return /^\d{4}-(0[1-9]|1[0-2])$/.test(value)&&isDay(value+'-01');}
function monthEnd(value:string):string {
  const [year,month]=value.split('-').map(Number);
  return new Date(Date.UTC(year,month,0,12)).toISOString().slice(0,10);
}
export function dateScopeRange(mode:DateScopeMode,values:DateScopeValues,today=localToday()):DateScopeRange {
  const bad=(error:string)=>({from:'',to:'',error});
  if(mode==='all')return {from:'',to:'',error:''};
  if(mode==='today'||mode==='last7'||mode==='currentMonth') {
    if(!isDay(today))return bad('Не удалось определить текущую дату.');
    if(mode==='today')return {from:today,to:today,error:''};
    if(mode==='currentMonth')return {from:today.slice(0,7)+'-01',to:monthEnd(today.slice(0,7)),error:''};
    const first=new Date(today+'T12:00:00Z');
    first.setUTCDate(first.getUTCDate()-6);
    const from=first.toISOString().slice(0,10);
    return isDay(from)?{from,to:today,error:''}:bad('Период выходит за доступный диапазон дат.');
  }
  if(mode==='day')return isDay(values.day)?{from:values.day,to:values.day,error:''}:bad('Выберите корректную дату.');
  if(mode==='month')return isMonth(values.month)?{from:values.month+'-01',to:monthEnd(values.month),error:''}:bad('Выберите месяц.');
  if(mode==='months') {
    if(!isMonth(values.monthFrom)||!isMonth(values.monthTo))return bad('Выберите первый и последний месяц.');
    if(values.monthFrom>values.monthTo)return bad('Первый месяц должен быть раньше последнего.');
    return {from:values.monthFrom+'-01',to:monthEnd(values.monthTo),error:''};
  }
  if(!isDay(values.from)||!isDay(values.to))return bad('Укажите начало и конец периода.');
  return values.from<=values.to?{from:values.from,to:values.to,error:''}:bad('Дата начала должна быть раньше даты окончания.');
}
