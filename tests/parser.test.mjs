import { loadParser, fixtureText } from './helpers.mjs';

const P = loadParser();
const checks = [];
const push = (name, pass, extra = '') => checks.push([name, pass, extra]);

const active = P.parseShow(fixtureText('fixture-active.html'));
push('спектакль распознан', active.title === 'Финист-Ясный сокол и Горыныч Змей', active.title);
push('зал = Большой', active.hall === 'Большой', active.hall);
push('дата 20.12.2026 11:00', active.when?.dateText === '20.12.2026' && active.when?.time === '11:00', JSON.stringify(active.when));
push('день недели ВС', P.weekdayOf(active.when?.iso) === 'ВС', P.weekdayOf(active.when?.iso));
push('19 доступных мест', active.seats.length === 19, active.seats.length);
push('всего мест 650', active.totalPlaces === 650, active.totalPlaces);
push('цены прочитаны', active.seats.every((s) => typeof s.price === 'number'));
push('ряд 13: 10 подряд', active.bestRun?.row === 13 && active.bestRun.length === 10, JSON.stringify(active.bestRun));
push('пара соседних мест найдена', active.pairsSideBySide === 13, active.pairsSideBySide);
push('ok = true', active.ok === true, active.error);

const soldout = P.parseShow(fixtureText('fixture-soldout.html'));
push('всё продано: 0 мест', soldout.seats.length === 0, soldout.seats.length);
push('всё продано: страница валидна', soldout.ok === true && soldout.bestRun === null);
push('всё продано: 650 закрытых', soldout.soldOrClosed === 650, soldout.soldOrClosed);

const garbage = P.parseShow('<html><body>нет тут ничего</body></html>');
push('мусор даёт ошибку', garbage.ok === false && Boolean(garbage.error), garbage.error);

/* разметка из письма: два пробела после «место:», onclick, bgcolor */
const sample = [
  '<html><body>',
  '<h1>Волшебный посох</h1>',
  '<h2>Малый<br>30 декабря 2026 в 11:00</h2>',
  '<table id="tSeats"><tr>',
  '<td class="DSeat" bgcolor="#00C314" style="width: 19px; height: 19px; background-color: #00C314; border: 1px solid #00C314" onclick="seatClick1(this,10,0)" title="ряд: 12, место:  8, цена: 1200 руб., возможна скидка" id="317"> 8</td>',
  '<td class="LSeat" style="width: 19px" title="ряд: 12, место:  9" id="318"></td>',
  '</tr></table></body></html>',
].join('');
const one = P.parseShow(sample);
push('фрагмент из письма: место найдено', one.seats.length === 1, one.seats.length);
push('ряд 12, место 8', one.seats[0]?.row === 12 && one.seats[0]?.seat === 8, JSON.stringify(one.seats[0]));
push('цена 1200', one.seats[0]?.price === 1200, one.seats[0]?.price);
push('сосед LSeat не считается местом', one.soldOrClosed === 1 && one.seats.length === 1);
push('зал и дата из фрагмента', one.hall === 'Малый' && one.when?.time === '11:00', `${one.hall} ${one.when?.time}`);

/* соседство по структуре таблицы — без разбора названий */
const twoInRow = '<html><body><h1>Тест</h1><table id="tSeats"><tr>' +
  '<td class="DSeat"></td><td class="DSeat"></td><td class="LSeat"></td></tr></table></body></html>';
push('две DSeat подряд -> есть рядом', P.parseShow(twoInRow).adjacentStruct === true);

const apart = '<html><body><h1>Тест</h1><table id="tSeats"><tr>' +
  '<td class="DSeat"></td><td class="USeat"></td><td class="DSeat"></td></tr></table></body></html>';
push('DSeat через проход -> рядом нет', P.parseShow(apart).adjacentStruct === false);

const separated = '<html><body><h1>Тест</h1><table id="tSeats"><tr>' +
  '<td class="DSeat"></td><td class="LSeat"></td><td class="DSeat"></td></tr></table></body></html>';
push('DSeat через занятое место -> рядом нет', P.parseShow(separated).adjacentStruct === false);

push('summarize: места', P.summarize(active).state === 'ok');
push('summarize: пусто', P.summarize(soldout).state === 'none');
push('plural 1', P.plural(1, 'место', 'места', 'мест') === 'место');
push('plural 3', P.plural(3, 'место', 'места', 'мест') === 'места');
push('plural 11', P.plural(11, 'место', 'места', 'мест') === 'мест');

let failed = 0;
for (const [name, pass, extra] of checks) {
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : ` (got ${extra})`}`);
  if (!pass) failed += 1;
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
