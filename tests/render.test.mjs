import { loadSite } from './helpers.mjs';

const site = loadSite();
await new Promise((r) => setTimeout(r, 50));

const body = () => site.body();
const chips = () => site.chips();
const countRows = () => (body().match(/<tr data-show=/g) || []).length;
const rows = site.api().getRows();
const posohRows = rows.filter((r) => r.showKey === 'posoh').length;
const btn = site.sandbox.document.getElementById('btnUpdate');

const checks = [];
const push = (name, pass, extra = '') => checks.push([name, pass, extra]);

push('строк 87', rows.length === 87 && countRows() === 87, `${countRows()}`);
push('колонок 7 в каждой строке', (body().match(/<td/g) || []).length === rows.length * 7);
push('нет отдельной колонки «Неделя»', !body().includes('>Неделя<'));
push('дата со днём недели', body().includes('19 декабря, сб'));
push('колонка называется «Сайт ТЮЗа»', body().includes('>оригинал<'));

/* режим «Ссылки для соцсетей» */
site.modeInput.value = 'social';
site.api().render();
const soc = site.social();
const allShows = { finist: true, posoh: true };
const vkText = site.api().socialText(allShows, 'vk');
const tgText = site.api().socialText(allShows, 'tg');

push('два блока для соцсетей', soc.includes('Для ВКонтакте') && soc.includes('Для Телеграма'));
push('в соцрежиме таблица скрыта', site.sandbox.document.getElementById('grid').hidden === true);
push('в ВК-блоке короткие ссылки', vkText.includes('11:00 vk.cc/'));
push('ВК: заголовок и хвост', vkText.startsWith('🎟 Есть места!') && vkText.includes('#тюзекб #культураекб'));
push('ВК: без неразрывных пробелов', !vkText.includes('\u00a0'));
push('ВК: купон и касса', vkText.includes('🍭 Подарок по купону') && vkText.includes('550 ₽'));
push('ВК: призыв к подборке', vkText.includes('👇 Подборка актуальна на момент публикации!'));
push('ТГ: жирный заголовок', tgText.startsWith('🎟 **Есть места!**'));
push('ТГ: неразрывные пробелы', tgText.includes('\u00a0ТЮЗе') && tgText.includes('по\u00a0купону'));
push('ТГ: markdown-ссылки', tgText.includes('[11:00](https://uraltuz.ru/sales/showhall.php?showid='));
push('ТГ: жирные даты', tgText.includes('**19 ДЕКАБРЯ • СБ**'));
push('ТГ: месяцы', tgText.includes('**ДЕКАБРЬ**') && tgText.includes('**ЯНВАРЬ**'));
push('ТГ: без цитат', !tgText.includes('> '));
const day23 = tgText.indexOf('23 ДЕКАБРЯ');
const pos23 = tgText.indexOf('Волшебный посох', day23);
const fin23 = tgText.indexOf('Финист', day23);
push('в дне с двумя спектаклями Посох первый', pos23 > -1 && pos23 < fin23, `${pos23}/${fin23}`);
push('пустая строка между спектаклями', tgText.includes('\n\nФинист — Ясный сокол'));
push('ТГ: купон в конце', tgText.trim().endsWith('+7(343)388-07-32'));
site.modeInput.value = 'all';
site.api().render();
push('в обычном режиме соцблок скрыт', site.sandbox.document.getElementById('social').hidden === true);

/* кнопка копирования не должна падать ни при каком раскладе */
const fakeBtn = { textContent: 'Скопировать', classList: { add() {}, remove() {} } };
let copyThrew = false;
try {
  site.api().copyPlan('проверка', fakeBtn, null);
  site.api().copyPlan('проверка', fakeBtn, '<b>жирный</b>');
} catch (e) {
  copyThrew = e.message;
}
push('копирование не выбрасывает исключений', copyThrew === false, copyThrew);
push('нет колонки «Зал»', !body().includes('>Зал<'));
push('есть колонка «Спектакль»', body().includes('Волшебный посох') && body().includes('Финист'));
push('дата словами', body().includes('19 декабря') && body().includes('2 января'));
push('первая дата жирная, вторая нет',
  body().includes('class="date first">19 декабря') && body().includes('class="date">19 декабря'));
push('сначала ВК, потом обычная ссылка',
  body().indexOf('vk.cc/d4Qvlx') < body().indexOf('showhall.php?showid=196'));
push('в href настоящий адрес', body().includes('sales/showhall.php?showid=196&amp;userid=0'));
push('иконка копирования у каждой ссылки', (body().match(/class="copy"/g) || []).length === rows.length * 2,
  (body().match(/class="copy"/g) || []).length);
push('время знает спектакль', body().includes('time t-1100 s-fin') || body().includes('time t-1100 s-posoh'));
push('статус «надо актуализировать»', body().includes('надо актуализировать'));
push('цвета времени 11:00 / 14:30 / 17:00',
  body().includes('time t-1100') && body().includes('time t-1430') && body().includes('time t-1700'));
push('кнопка по умолчанию «Актуализировать»', btn.textContent === 'Актуализировать', btn.textContent);
push('счётчика «проверено» больше нет', !chips().includes('проверено'), chips());
push('нет старой формулировки «с местами рядом»', !body().includes('с местами рядом'));
push('есть неразрывные пробелы в названии', body().includes('Финист\u00a0— Ясный сокол и\u00a0Горыныч Змей'));
push('версия 25', site.api().version === '25');

/* главный принцип: DSeat в HTML есть -> места есть, даже если атрибуты не разобрались */
const brokenParsed = {
  ok: true, error: null, title: 'Финист', hall: 'Большой',
  when: { iso: '2027-01-03', time: '11:00' },
  seats: [], totalPlaces: 3, bestRun: null, adjacentStruct: false,
};
const forced = site.api().makeResult({ parsed: brokenParsed, dseat: 2, bytes: 5000 });
push('DSeat без разобранных мест -> «есть места»', forced.state === 'ok' && forced.seats === 2, JSON.stringify(forced));
push('рядом не найдено -> adjacent false', forced.adjacent === false);

const adjacentParsed = Object.assign({}, brokenParsed, { adjacentStruct: true });
const near = site.api().makeResult({ parsed: adjacentParsed, dseat: 2, bytes: 5000 });
push('структурное соседство подхвачено', near.adjacent === true);

// фильтр по спектаклю
site.showInputs[0].checked = false;
site.api().render();
push('снятая галочка скрывает «Волшебный посох»', countRows() === rows.length - posohRows, countRows());
site.showInputs[0].checked = true;
site.api().render();
push('галочка возвращает строки', countRows() === rows.length, countRows());

// режим «Есть места рядом» — календарь
site.modeInput.value = 'pairs';
site.api().render();
push('календарь показан, таблица скрыта',
  site.sandbox.document.getElementById('grid').hidden === true &&
  site.sandbox.document.getElementById('calendar').hidden === false);
push('в календаре два спектакля',
  (site.calendar().match(/cal-show/g) || []).length === 2,
  (site.calendar().match(/cal-show/g) || []).length);
push('без проверки всё серое', !site.calendar().includes('cal-time has'));

site.modeInput.value = 'all';
site.api().render();
push('«все» показывает всё', countRows() === rows.length, countRows());

// результат, привязанный по содержимому
const api = site.api();
api.results['72'] = {
  state: 'ok', seats: 4, adjacent: true, minPrice: 800,
  title: 'Финист-Ясный сокол и Горыныч Змей', iso: '2026-12-22', time: '14:30',
  checkedAt: '2026-12-11T12:00:00Z',
};
api.render();
push('результат отрисован', body().includes('4 места'));
push('надпись «есть рядом»', body().includes('4 места, есть рядом'));
push('ссылка переехала в строку 22.12 14:30', api.binding()[8] === '72', api.binding()[8]);
push('после проверки счётчик не появился', !chips().includes('проверено'), chips());

site.modeInput.value = 'pairs';
api.render();
const cal = site.calendar();
push('в календаре жирное время', cal.includes('cal-time has'));
push('день с местами рядом выделен', cal.includes('cal-day has'));
push('в календаре есть дата 22', cal.includes('>22<'));
push('заголовки дней недели ПН..ВС', cal.includes('>ПН<') && cal.includes('>ВС<'));
push('сетка по неделям целиком (28 + 21 день)',
  (cal.match(/class="cal-day/g) || []).length === 49,
  (cal.match(/class="cal-day/g) || []).length);
push('дни без спектаклей остались в сетке (31 и 1)', cal.includes('>31<') && cal.includes('>1<'));
push('есть подписи месяцев ДЕК и ЯНВ', cal.includes('>ДЕК<') && cal.includes('>ЯНВ<'));
push('в заголовках календаря есть возраст', cal.includes('(6+)') && cal.includes('(4+)'));
site.modeInput.value = 'all';
api.render();

push('нет null/undefined', !body().includes('null') && !body().includes('undefined'));

// сборка адреса своего прокси
const target = 'https://example.ru/page?a=1';
const bp = api.buildProxy;
push('прокси: базовый адрес', bp('https://p.workers.dev', target) ===
  'https://p.workers.dev?url=' + encodeURIComponent(target), bp('https://p.workers.dev', target));
push('прокси: с ?url=', bp('https://p.workers.dev/?url=', target) ===
  'https://p.workers.dev/?url=' + encodeURIComponent(target));
push('прокси: с {url}', bp('https://p.workers.dev/?t={url}', target) ===
  'https://p.workers.dev/?t=' + encodeURIComponent(target));
push('прокси: со своими параметрами', bp('https://p.workers.dev/api?key=1', target) ===
  'https://p.workers.dev/api?key=1&url=' + encodeURIComponent(target));

let failed = 0;
for (const [name, pass, extra] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : ` (got ${extra})`}`);
  if (!pass) failed += 1;
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
