import { stageFor, type Candidate } from './types';

export const SCRIPT_STAGES = {
  contact: 'Первый контакт',
  unreachable: 'Нет контакта',
  interview: 'Собеседование',
  training: 'Обучение',
  expectedHire: 'Ожидается приём',
  hired: 'Приём в штат',
  declined: 'Отказ',
} as const;

export type ScriptStage = keyof typeof SCRIPT_STAGES;
export type ScriptQuestion = { id: string; text: string };
export type DirectoryRecord = {
  kind: 'directory'; direction: string; city: string; company: string;
  branch: string; address: string; director: string; phone: string; salary: string; notes: string;
};
export type ScriptRecord = {
  kind: 'script'; format: 'script' | 'text'; title: string; direction: string;
  stage: ScriptStage; text: string; questions: ScriptQuestion[];
};
export type BonusRecord = { kind: 'bonus'; direction: string; effectiveFrom: string; rate: number };
export type KnowledgeEntry = (DirectoryRecord | ScriptRecord | BonusRecord) & { id: string; version: number };
export type KnowledgeSource = { title: string; body: string };
export type KnowledgeData = { entries: KnowledgeEntry[]; posts: KnowledgeSource[]; references?: { cities: string[]; directions: string[] } };
export type BonusSummary = {
  recruiters: { id: string; name: string }[];
  groups: { direction: string; rate: number | null; count: number }[];
  total: number;
};

const STANDARD_QUESTIONS: Record<ScriptStage, string[]> = {
  contact: ['Уточнили, удобно ли кандидату говорить?', 'Обсудили условия работы и ответили на вопросы?', 'Согласовали следующий шаг?'],
  unreachable: ['Зафиксировали попытку связи?', 'Запланировали повторный контакт, если он нужен?'],
  interview: ['Подтвердили дату, время и адрес собеседования?', 'Ответили на вопросы кандидата о встрече?', 'Уточнили итог встречи или следующий шаг?'],
  training: ['Согласовали дату и условия обучения?', 'Ответили на вопросы об обучении?'],
  expectedHire: ['Согласовали ожидаемую дату приёма?', 'Уточнили, какие документы или согласования остались до оформления?'],
  hired: ['Подтвердили дату выхода на работу?', 'Ответили на оставшиеся вопросы по оформлению?'],
  declined: ['Уточнили причину отказа?', 'Закрыли оставшиеся вопросы с кандидатом?'],
};

export function scriptStage(candidate: Partial<Candidate>): ScriptStage {
  if (candidate.workflowStage) {
    const stages: Record<string, ScriptStage> = { 'Отказ': 'declined', 'Принят': 'hired', 'Ожидается приём': 'expectedHire', 'Обучение': 'training', 'Собеседование': 'interview', 'Нет контакта': 'unreachable' };
    return stages[candidate.workflowStage] || 'contact';
  }
  const result = stageFor(candidate.result || '', candidate.contact);
  if (candidate.internshipRejected || result === 'Отказ') return 'declined';
  if (result === 'Ожидается приём') return 'expectedHire';
  if (candidate.hired || result === 'Принят') return 'hired';
  if (candidate.training || result === 'Обучение') return 'training';
  if (candidate.attended || candidate.invited || candidate.interviewAt || result === 'Собеседование') return 'interview';
  if (candidate.result && result === 'Нет контакта') return 'unreachable';
  return 'contact';
}

export function standardQuestions(stage: ScriptStage): ScriptQuestion[] {
  return STANDARD_QUESTIONS[stage].map((text, index) => ({ id: `std:${stage}:${index + 1}`, text }));
}

const DIRECTORY_FIELDS = {
  company: 'ТОО', branch: 'Представительство', address: 'Адрес',
  director: 'Директор', phone: 'Телефон директора', salary: 'Заработная плата', notes: 'Информация',
} as const;

export function directoryDetails(entry: DirectoryRecord, keys: (keyof typeof DIRECTORY_FIELDS)[] = Object.keys(DIRECTORY_FIELDS) as (keyof typeof DIRECTORY_FIELDS)[]) {
  return keys.filter(key => entry[key]).map(key => ({ label: DIRECTORY_FIELDS[key], value: entry[key] }));
}

const KZT = new Intl.NumberFormat('ru-KZ', { style: 'currency', currency: 'KZT', maximumFractionDigits: 2 });
export function money(tiyn: number): string { return KZT.format(tiyn / 100); }

const normalize = (value: string) => value.toLocaleLowerCase('ru').replaceAll('ё', 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function knowledgeMatches(value: string, query: string): boolean {
  const terms = normalize(query).split(' ').filter(Boolean);
  const normalized = normalize(value);
  return terms.every(term => normalized.includes(term));
}

function mentionsCity(question: string, city: string): boolean {
  const name = normalize(city);
  if (question.includes(` ${name} `)) return true;
  if (name.length < 5 || !/\p{Script=Cyrillic}$/u.test(name)) return false;
  const stem = name.replace(/[аяьй]$/u, '');
  return ['е', 'и', 'у', 'ю', 'а', 'я', 'ы', 'ом', 'ем'].some(ending => question.includes(` ${stem}${ending} `));
}

export function knowledgeAnswer(data: KnowledgeData, query: string, context: {city?: string; direction?: string} = {}): KnowledgeSource[] {
  const question = normalize(query);
  if (!question) return [];
  const directory = data.entries.filter(entry => entry.kind === 'directory');
  const wantedFields: (keyof typeof DIRECTORY_FIELDS)[] = [];
  if (/директор|телефон|номер|контакт|фио|ф и о|руководител/.test(question)) wantedFields.push('director', 'phone');
  if (/адрес|офис|филиал|представительств|расположен|где находит/.test(question)) wantedFields.push('company', 'branch', 'address');
  if (/зарплат|заработ|оклад|сколько плат|доход/.test(question)) wantedFields.push('salary');
  const knownCities = new Set([...(data.references?.cities || []), ...directory.map(entry => entry.city)]);
  const knownDirections = new Set([...(data.references?.directions || []), ...data.entries.map(entry => entry.direction)]);
  const mentionedCities = [...knownCities].filter(city => city && mentionsCity(` ${question} `, city));
  const mentionedDirections = [...knownDirections].filter(direction => direction && ` ${question} `.includes(` ${normalize(direction)} `));
  const longestDirection = mentionedDirections.sort((left, right) => right.length - left.length)[0];
  const city = mentionedCities[0] || context.city;
  const direction = longestDirection || context.direction;
  const inDirection = (value: string) => !direction || !value || value === direction;
  const directorySources = directory.filter(entry => inDirection(entry.direction) && (!city || entry.city === city || !entry.city && !wantedFields.includes('address')))
    .filter(entry => wantedFields.length || mentionedCities.length || longestDirection || knowledgeMatches(Object.values(entry).join(' '), question))
    .flatMap(entry => {
      const body = directoryDetails(entry, wantedFields.length ? wantedFields : undefined).map(detail => `${detail.label} — ${detail.value}`).join('\n');
      return body ? [{ title: [entry.direction, entry.city].filter(Boolean).join(' · '), body }] : [];
    });
  if (wantedFields.length && directorySources.length) return directorySources.slice(0, 5);
  if (/бонус|преми/.test(question)) {
    const bonusSources = data.entries.filter(entry => entry.kind === 'bonus').filter(entry => inDirection(entry.direction))
      .sort((left, right) => right.effectiveFrom.localeCompare(left.effectiveFrom))
      .map(entry => ({ title: `Бонус · ${entry.direction}`, body: `${money(entry.rate)} за приём в штат с ${entry.effectiveFrom}` }));
    if (bonusSources.length) return bonusSources.slice(0, 5);
  }
  const scriptQuery = /скрипт|шаблон|как сказ|как напис|что сказ|что напис/.test(question);
  const stage = /недозвон|нет контакта|не дозвонил/.test(question) ? 'unreachable' : /собеседован|интервью/.test(question) ? 'interview' : /обучен|стажиров/.test(question) ? 'training'
    : /прием|выход на работ|оформлен/.test(question) ? 'hired' : /отказ/.test(question) ? 'declined' : /звон|первый контакт/.test(question) ? 'contact' : undefined;
  const scriptSources = data.entries.filter(entry => entry.kind === 'script')
    .filter(entry => inDirection(entry.direction) && (scriptQuery && (!stage || entry.stage === stage) || knowledgeMatches(`${entry.title} ${entry.text}`, question)))
    .map(entry => ({ title: entry.title, body: entry.text || entry.questions.map(item => item.text).join('\n') }));
  const terms = question.split(' ').filter(term => term.length > 3 && !['какой', 'какая', 'какие', 'сколько', 'можно', 'нужно', 'найти', 'подскажите', 'какова'].includes(term));
  const postSources = data.posts.map(post => ({ post, score: terms.filter(term => normalize(`${post.title} ${post.body}`).includes(term)).length }))
    .filter(item => item.score > 0).sort((left, right) => right.score - left.score).map(item => item.post);
  return [...scriptSources, ...postSources, ...(wantedFields.length ? [] : directorySources)].slice(0, 5);
}
