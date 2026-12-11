/*
 * parser.js — разбор страницы зала ТЮЗа.
 * Обычный (не модульный) скрипт: работает и по file://, и из Node через vm.
 * Наружу отдаёт window.TyuzParser.
 *
 * Разметка (проверено на живой странице):
 *   <h1>Название спектакля</h1>
 *   <h2>Зал<br>20 декабря 2026 в 11:00</h2>
 *   <td class="USeat">                       — пустая клетка, не место
 *   <td class="LSeat" title="ряд: 20, место: 1">   — место недоступно
 *   <td class="DSeat" title="ряд: 20, место: 14, цена: 800 руб.">14</td> — можно купить
 */
(function (root) {
  'use strict';

  var ENTITIES = {
    '&nbsp;': ' ', '&amp;': '&', '&quot;': '"', '&#39;': "'", '&apos;': "'",
    '&laquo;': '«', '&raquo;': '»', '&mdash;': '—', '&ndash;': '–',
    '&lt;': '<', '&gt;': '>', '&hellip;': '…', '&times;': '×'
  };

  function unescapeHtml(input) {
    return String(input).replace(/&[a-zA-Z#0-9]+;/g, function (m) {
      var key = m.toLowerCase();
      return ENTITIES[key] !== undefined ? ENTITIES[key] : m;
    });
  }

  function toText(input) {
    return unescapeHtml(String(input).replace(/<[^>]*>/g, ' '))
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  var MONTHS = {
    'января': 1, 'февраля': 2, 'марта': 3, 'апреля': 4, 'мая': 5, 'июня': 6,
    'июля': 7, 'августа': 8, 'сентября': 9, 'октября': 10, 'ноября': 11, 'декабря': 12
  };

  function pad(n) { return String(n).length < 2 ? '0' + n : String(n); }

  function parseDateTime(text) {
    var m = String(text).match(/(\d{1,2})\s+([а-яё]+)\s+(\d{4})\s*(?:в|,)?\s*(\d{1,2}:\d{2})/i);
    if (!m) return null;
    var day = Number(m[1]);
    var month = MONTHS[m[2].toLowerCase()] || null;
    var year = Number(m[3]);
    return {
      day: day, month: month, year: year, time: m[4],
      iso: month ? year + '-' + pad(month) + '-' + pad(day) : null,
      dateText: month ? pad(day) + '.' + pad(month) + '.' + year : day + ' ' + m[2] + ' ' + year
    };
  }

  var WEEKDAYS = ['ВС', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ'];

  function weekdayOf(iso) {
    if (!iso) return '';
    var d = new Date(iso + 'T12:00:00');
    return isNaN(d.getTime()) ? '' : WEEKDAYS[d.getDay()];
  }

  function priceFromTitle(title) {
    var m = title.match(/цена\s*:\s*([\d\s\u00a0]+)\s*руб/i);
    if (!m) return null;
    var n = Number(String(m[1]).replace(/[^\d]/g, ''));
    return isFinite(n) && n > 0 ? n : null;
  }

  /**
   * Есть ли два свободных места подряд — по структуре таблицы.
   * Не требует разбора title: смотрим строки зала и ищем две DSeat-ячейки,
   * между которыми нет другой ячейки места (USeat-разделитель считается разрывом).
   */
  function hasAdjacentSeats(source) {
    var rows = String(source).match(/<tr[\s\S]*?<\/tr>/gi) || [];
    for (var r = 0; r < rows.length; r += 1) {
      var cells = rows[r].match(/<td\b[^>]*>/gi) || [];
      var run = 0;
      for (var c = 0; c < cells.length; c += 1) {
        if (/DSeat/.test(cells[c])) {
          run += 1;
          if (run >= 2) return true;
        } else if (/Seat/.test(cells[c])) {
          run = 0;
        }
      }
    }
    return false;
  }

  function parseShow(html) {
    var source = String(html || '');

    var h1Raw = (source.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '';
    var h2Raw = (source.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i) || [])[1] || '';

    var title = h1Raw ? toText(h1Raw) : null;

    var h2Parts = h2Raw.split(/<br\s*\/?>/i).map(toText).filter(Boolean);
    var hall = null;
    var whenText = '';
    if (h2Parts.length >= 2) {
      hall = h2Parts[0];
      whenText = h2Parts.slice(1).join(' ');
    } else if (h2Parts.length === 1) {
      whenText = h2Parts[0];
    }
    var when = parseDateTime(whenText) || parseDateTime(toText(h2Raw));

    var seats = [];
    var seen = {};
    var totalPlaces = 0;
    var soldOrClosed = 0;

    var tagRe = /<td\b([^>]*)>/gi;
    var m;
    while ((m = tagRe.exec(source)) !== null) {
      var attrs = m[1];
      var classM = attrs.match(/class\s*=\s*"([^"]*)"/i);
      if (!classM) continue;
      var classes = classM[1];

      if (/\bLSeat\b/.test(classes)) { soldOrClosed += 1; totalPlaces += 1; continue; }
      if (!/\bDSeat\b/.test(classes)) continue;

      totalPlaces += 1;
      var titleAttr = (attrs.match(/title\s*=\s*"([^"]*)"/i) || [])[1] || '';
      var rm = titleAttr.match(/ряд\s*:\s*(\d+)\s*,\s*место\s*:\s*(\d+)/i);
      if (!rm) continue;
      var row = Number(rm[1]);
      var seat = Number(rm[2]);
      var key = row + ':' + seat;
      if (seen[key]) continue;
      seen[key] = true;
      var colorM = attrs.match(/bgcolor\s*=\s*"([^"]+)"/i);
      seats.push({ row: row, seat: seat, price: priceFromTitle(titleAttr), color: colorM ? colorM[1] : null });
    }

    seats.sort(function (a, b) { return (a.row - b.row) || (a.seat - b.seat); });

    var byRow = {};
    for (var i = 0; i < seats.length; i += 1) {
      var r = seats[i].row;
      if (!byRow[r]) byRow[r] = [];
      byRow[r].push(seats[i].seat);
    }

    var groups = [];
    Object.keys(byRow).map(Number).sort(function (a, b) { return a - b; }).forEach(function (rowNum) {
      var list = byRow[rowNum].sort(function (a, b) { return a - b; });
      var run = [list[0]];
      for (var k = 1; k < list.length; k += 1) {
        if (list[k] === list[k - 1] + 1) {
          run.push(list[k]);
        } else {
          if (run.length >= 2) groups.push({ row: rowNum, seats: run.slice(), length: run.length });
          run = [list[k]];
        }
      }
      if (run.length >= 2) groups.push({ row: rowNum, seats: run.slice(), length: run.length });
    });
    groups.sort(function (a, b) { return (b.length - a.length) || (a.row - b.row); });

    var hasHallTable = /id\s*=\s*"tSeats"/i.test(source);
    var error = null;
    if (!hasHallTable) {
      error = /время\s+сеанса\s+истекло|сеанс\s+не\s+найден|ошибка/i.test(source)
        ? 'страница вернула ошибку вместо схемы зала'
        : 'в ответе нет схемы зала';
    } else if (!title) {
      error = 'не удалось прочитать название спектакля';
    }

    return {
      ok: !error,
      error: error,
      title: title,
      hall: hall,
      when: when,
      seats: seats,
      totalPlaces: totalPlaces,
      soldOrClosed: soldOrClosed,
      groups: groups,
      bestRun: groups.length ? groups[0] : null,
      adjacentStruct: hasAdjacentSeats(source),
      pairsSideBySide: groups.reduce(function (acc, g) { return acc + (g.length - 1); }, 0)
    };
  }

  function plural(n, one, few, many) {
    var a = Math.abs(n) % 100;
    var b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }

  function summarize(parsed) {
    if (!parsed || parsed.error) {
      return { state: 'error', text: 'ошибка', count: 0, detail: parsed ? parsed.error : 'нет данных' };
    }
    var n = parsed.seats.length;
    if (n === 0) {
      return { state: 'none', text: 'нет мест', count: 0, detail: 'всё занято или не в продаже' };
    }
    var prices = parsed.seats.map(function (s) { return s.price; }).filter(function (p) { return p != null; });
    var minPrice = prices.length ? Math.min.apply(null, prices) : null;
    return { state: 'ok', text: n + ' ' + plural(n, 'место', 'места', 'мест'), count: n, minPrice: minPrice };
  }

  /* ---------------- кодировка ----------------
     Сервер отдаёт страницу в UTF-8 (charset=utf-8 в заголовке), но некоторые
     прокси перекодируют её в windows-1251, поэтому поддерживаем оба варианта.
     Признак — кириллические «ряд:»/«место:»: ASCII-метки вроде tSeats
     переживают любую однобайтовую декодировку и ничего не доказывают. */

  var CP1251_HIGH =
    'ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏђ‘’“”•–—\u0000™љ›њќћџ' +
    '\u00a0ЎўЈ¤Ґ¦§Ё©Є«¬\u00ad®Ї' +
    '°±Ііґµ¶·ё№є»јЅѕї';

  function decodeCp1251Fallback(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 1) {
      var b = bytes[i];
      if (b < 0x80) {
        out += String.fromCharCode(b);
      } else if (b < 0xc0) {
        var ch = CP1251_HIGH.charAt(b - 0x80);
        out += ch && ch !== '\u0000' ? ch : String.fromCharCode(b);
      } else {
        out += String.fromCharCode(0x410 + (b - 0xc0));
      }
    }
    return out;
  }

  function toBytes(input) {
    if (input instanceof Uint8Array) return input;
    return new Uint8Array(input);
  }

  function looksDecoded(s) { return /ряд\s*:/.test(s) || /место\s*:/.test(s); }
  function cyrillicCount(s) { return (s.match(/[а-яё]/gi) || []).length; }

  /** Все правдоподобные варианты декодирования одних и тех же байт. */
  function decodeCandidates(input) {
    var bytes = toBytes(input);
    var out = [];
    function add(s) { if (s && out.indexOf(s) === -1) out.push(s); }

    try { add(new TextDecoder('utf-8').decode(bytes)); } catch (e) { /* нет декодера */ }
    try { add(new TextDecoder('windows-1251').decode(bytes)); } catch (e) { /* нет декодера */ }
    add(decodeCp1251Fallback(bytes));
    return out;
  }

  function decodeBody(input) {
    var candidates = decodeCandidates(input);
    for (var i = 0; i < candidates.length; i += 1) {
      if (looksDecoded(candidates[i])) return candidates[i];
    }
    candidates.sort(function (a, b) { return cyrillicCount(b) - cyrillicCount(a); });
    return candidates[0] || '';
  }

  root.TyuzParser = {
    parseShow: parseShow,
    summarize: summarize,
    plural: plural,
    weekdayOf: weekdayOf,
    parseDateTime: parseDateTime,
    decodeBody: decodeBody,
    decodeCandidates: decodeCandidates,
    decodeCp1251Fallback: decodeCp1251Fallback,
    toText: toText
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
