import {candidateStage, type Candidate} from './types';

/** The index contains candidate values only, never data from another account. */
export function normalizeCandidateQuery(value:string):string {
  return value.normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s+/g,' ').trim();
}

function phoneVariants(value:string):string[] {
  const digits=value.replace(/\D/g,'');
  return digits.length===11 && /^[78]/.test(digits) ? [digits,(digits[0]==='8'?'7':'8')+digits.slice(1)] : [digits];
}

function searchableDate(value:string|undefined):string {
  if(!value)return '';
  const match=value.match(/^(\d{4})-(\d{2})-(\d{2})(.*)$/);
  return match ? `${value} ${match[3]}.${match[2]}.${match[1]}${match[4].replace('T',' ')} ${match[1]}${match[2]}${match[3]} ${match[3]}${match[2]}${match[1]}` : value;
}

export function getCandidateSearchText(candidate:Candidate):string {
  const imported=candidate as Candidate & {importOriginal?:Record<string,string>;importIssues?:string[]};
  const fields:unknown[]=[
    candidate.name,candidate.phone,...phoneVariants(candidate.phone||''),candidate.recruiterName,
    candidate.city,candidate.company,candidate.direction,candidate.source,candidate.result,
    candidate.refusalReason,candidate.comment,candidateStage(candidate),candidate.contact?'контакт да':'нет контакта',
    searchableDate(candidate.callDate),searchableDate(candidate.interviewAt),searchableDate(candidate.hireDate),searchableDate(candidate.expectedHireDate),
    candidate.invited?'приглашен пригласили на собеседование':'',candidate.attended?'пришел на собеседование':'',
    candidate.questionnaire?'анкета заполнена заполнил анкету':'',candidate.training?'вышел на обучение':'',
    candidate.internshipRejected?'отказ от стажировки':'',candidate.hired?'принят в штат':'',
    ...(imported.importIssues?.length?Object.values(imported.importOriginal||{}):[]),...(imported.importIssues||[]),
  ];
  const values=fields.filter((value):value is string=>typeof value==='string'&&Boolean(value));
  return normalizeCandidateQuery(values.flatMap(value=>/^[+\d\s().-]+$/.test(value)&&/\d/.test(value)?[value,value.replace(/\D/g,'')]:[value]).join(' '));
}

export function candidateQueryTokens(query:string):string[] {
  const normalized=normalizeCandidateQuery(query.slice(0,200));
  if(!normalized)return [];
  // A pasted telephone is a single value despite spaces, parentheses and dashes.
  if(/^[+\d\s().-]+$/.test(normalized)&&/\d/.test(normalized))return [normalized.replace(/\D/g,'')];
  return normalized.split(' ').filter(Boolean);
}

export function candidateSearchTextMatches(text:string,query:string):boolean {
  const tokens=candidateQueryTokens(query);
  return tokens.length>0&&tokens.every(token=>text.includes(token));
}

export function candidateMatchesQuery(candidate:Candidate,query:string):boolean {
  return candidateSearchTextMatches(getCandidateSearchText(candidate),query);
}

/** Returns ranges in the original displayed value, including phone punctuation. */
export function candidateSearchHighlight(value:string,query:string,phone=false):{text:string;match:boolean}[] {
  const normalized=normalizeCandidateQuery(value),tokens=candidateQueryTokens(query),ranges:[number,number][]=[];
  if(phone){
    const positions=[...value.matchAll(/\d/g)].map(match=>match.index!);
    for(const token of tokens.filter(token=>/^\d+$/.test(token))){
      for(const digits of phoneVariants(value)){
        const start=digits.indexOf(token);
        if(start>=0&&positions[start]!==undefined&&positions[start+token.length-1]!==undefined){ranges.push([positions[start],positions[start+token.length-1]+1]);break;}
      }
    }
  }
  for(const token of tokens){
    const start=normalized.indexOf(token);
    if(start>=0)ranges.push([start,start+token.length]);
  }
  if(!ranges.length)return [{text:value,match:false}];
  const marks=new Set<number>();for(const [from,to] of ranges)for(let i=from;i<Math.min(to,value.length);i++)marks.add(i);
  const result:{text:string;match:boolean}[]=[];
  for(let i=0;i<value.length;i++){
    const match=marks.has(i),previous=result.at(-1);
    if(previous?.match===match)previous.text+=value[i];else result.push({text:value[i],match});
  }
  return result;
}
