import { loadParser, fixtureBytes } from './helpers.mjs';
import { readFileSync } from 'node:fs';

const P = loadParser();
const checks = [];
const push = (name, pass, extra = '') => checks.push([name, pass, extra]);

const cp1251 = fixtureBytes('fixture-cp1251.html');
const utf8 = Array.from(readFileSync(new URL('fixture-active.html', import.meta.url)));

const decoded = P.decodeBody(cp1251);
push('cp1251: «ряд:» читается', decoded.includes('ряд:'));
push('cp1251: название спектакля', decoded.includes('Финист-Ясный сокол'));

const manual = P.decodeCp1251Fallback(cp1251);
push('ручной декодер: «ряд:»', manual.includes('ряд:'));
push('ручной декодер: «Большой»', manual.includes('Большой'));

const parsed = P.parseShow(decoded);
push('сквозной разбор: 19 мест', parsed.seats.length === 19, parsed.seats.length);
push('сквозной разбор: ряд 13 подряд', parsed.bestRun?.row === 13 && parsed.bestRun.length === 10);

const parsedUtf = P.parseShow(P.decodeBody(utf8));
push('UTF-8 после прокси: 19 мест', parsedUtf.seats.length === 19, parsedUtf.seats.length);

const cands = P.decodeCandidates(cp1251);
push('вариантов декодирования >= 2', cands.length >= 2, cands.length);
push('среди вариантов есть читаемый', cands.some((s) => s.includes('ряд:')));

// полная таблица cp1251: каждый байт верхней половины
const map = JSON.parse(readFileSync(new URL('cp1251-map.json', import.meta.url), 'utf8'));
const wrong = [];
for (const [byte, char] of Object.entries(map)) {
  const got = P.decodeCp1251Fallback(Uint8Array.from([Number(byte)]));
  if (got !== char) wrong.push(`0x${Number(byte).toString(16)}: ждали «${char}», получили «${got}»`);
}
push(`таблица cp1251 целиком (${Object.keys(map).length} символов)`, wrong.length === 0, wrong.slice(0, 3).join('; '));

let failed = 0;
for (const [name, pass, extra] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass || !extra ? '' : ` (${extra})`}`);
  if (!pass) failed += 1;
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
