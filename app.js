/*
 * app.js — таблица сеансов и проверка мест.
 * Обычный скрипт: работает и при открытии файла двойным щелчком.
 */
(function () {
  'use strict';

  var VERSION = '26';
  var P = window.TyuzParser;
  var STORAGE_KEY = 'tyuz-seats-v' + VERSION;
  var PROXY_KEY = 'tyuz-proxy';

  /* Прокси вшит в код: менять и вставлять ничего не нужно.
     Блок «Прокси» нужен только если этот адрес когда-нибудь перестанет работать. */
  var DEFAULT_PROXY = 'https://tyuz-proxy.apadubb.workers.dev/';

  var HOST_TEXT = 'тюз.екатеринбург.рф';
  var REQUEST_TIMEOUT = 22000;
  var DELAY_BETWEEN = 100;

  var MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

  var PUBLIC_PROXIES = [
    { name: 'corsfix', build: function (u) { return 'https://proxy.corsfix.com/?' + u; } },
    { name: 'isomorphic', build: function (u) { return 'https://cors.isomorphic-git.org/' + u; } },
    { name: 'allorigins', build: function (u) { return 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u); } }
  ];

  var showsMeta = {};
  var rows = [];
  var links = [];
  var results = {};
  var rowLink = {};
  var rowKeyIndex = {};
  var linkByShowid = {};

  var running = false;
  var stopRequested = false;
  var startedAt = 0;
  var lastRunAt = 0;

  var els = {};

  /* ---------------- прокси ---------------- */

  function getCustomProxy() {
    try { return localStorage.getItem(PROXY_KEY) || ''; } catch (e) { return ''; }
  }

  function buildCustomProxy(custom, target) {
    var encoded = encodeURIComponent(target);
    if (custom.indexOf('{url}') !== -1) return custom.replace('{url}', encoded);
    if (/[?&]url=$/.test(custom)) return custom + encoded;
    var sep = custom.indexOf('?') === -1 ? '?' : '&';
    return custom + sep + 'url=' + encoded;
  }

  function proxies() {
    var list = [];
    var custom = (getCustomProxy() || DEFAULT_PROXY).trim();
    if (custom) {
      list.push({ name: 'свой', build: function (u) { return buildCustomProxy(custom, u); } });
    }
    return list.concat(PUBLIC_PROXIES);
  }

  /* ---------------- сопоставление ---------------- */

  function normalize(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/\([^)]*\)/g, '')
      .replace(/[^а-яёa-z0-9]/g, '');
  }

  function showKeyForTitle(title) {
    var n = normalize(title);
    if (!n) return null;
    var keys = Object.keys(showsMeta);
    for (var i = 0; i < keys.length; i += 1) {
      var meta = showsMeta[keys[i]];
      var probe = normalize(meta.match || meta.short || meta.title);
      if (probe && n.indexOf(probe) === 0) return keys[i];
    }
    return null;
  }

  function rowKeyOf(showKey, iso, time) { return showKey + '|' + iso + '|' + time; }

  function rebuildRowIndex() {
    rowKeyIndex = {};
    rows.forEach(function (row) { rowKeyIndex[rowKeyOf(row.showKey, row.iso, row.time)] = row.idx; });
  }

  function rebuildLinkIndex() {
    linkByShowid = {};
    links.forEach(function (link) { linkByShowid[String(link.showid)] = link; });
  }

  function buildBinding() {
    var map = {};
    var used = {};

    Object.keys(results).forEach(function (showid) {
      var res = results[showid];
      if (!res || !res.title || !res.iso || !res.time) return;
      var idx = rowKeyIndex[rowKeyOf(showKeyForTitle(res.title), res.iso, res.time)];
      if (idx === undefined || map[idx] !== undefined || used[showid]) return;
      map[idx] = showid;
      used[showid] = true;
    });

    links.forEach(function (link, i) {
      var id = String(link.showid);
      if (i >= rows.length || map[i] !== undefined || used[id]) return;
      map[i] = id;
      used[id] = true;
    });

    return map;
  }

  /* ---------------- кэш ---------------- */

  function loadCache() {
    try {
      var saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      var store = saved.results || {};
      Object.keys(store).forEach(function (id) {
        var item = store[id];
        if (item && item.state !== 'busy') results[id] = item;
      });
      lastRunAt = saved.finishedAt || 0;
    } catch (e) { /* нет кэша — не беда */ }
  }

  function saveCache() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        savedAt: Date.now(), finishedAt: lastRunAt, results: results
      }));
    } catch (e) { /* приватный режим */ }
  }

  /* ---------------- сеть ---------------- */

  function fetchWithTimeout(url) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, REQUEST_TIMEOUT);
    return fetch(url, { signal: ctrl.signal, cache: 'no-store', redirect: 'follow' })
      .then(function (res) { clearTimeout(timer); return res; },
            function (err) { clearTimeout(timer); throw err; });
  }

  function fetchShowHtml(url) {
    var list = proxies();
    var problems = [];
    var i = 0;

    function attempt() {
      if (stopRequested) return Promise.reject(new Error('остановлено'));
      if (i >= list.length) {
        var err = new Error('не удалось получить страницу');
        err.detail = problems.join(' · ');
        return Promise.reject(err);
      }
      var proxy = list[i];
      i += 1;

      return fetchWithTimeout(proxy.build(url)).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.arrayBuffer();
      }).then(function (buffer) {
        var bytes = buffer.byteLength || 0;
        var best = parseBest(buffer);
        if (!best || best.html.length < 500) throw new Error('пустой ответ, ' + bytes + ' байт');
        best.bytes = bytes;
        return best;
      }).catch(function (e) {
        problems.push(proxy.name + ': ' + ((e && e.message) || e));
        return attempt();
      });
    }

    return attempt();
  }

  /**
   * Пробуем все варианты декодирования и разбираем каждый.
   * Главный признак наличия мест — сама подстрока DSeat в HTML
   * (её видно, даже если кириллица в атрибутах не разобралась).
   */
  function parseBest(buffer) {
    var candidates = P.decodeCandidates(buffer);
    var best = null;
    for (var i = 0; i < candidates.length; i += 1) {
      var html = candidates[i];
      var parsed = P.parseShow(html);
      var dseat = (html.match(/DSeat/g) || []).length;
      var score = dseat * 100 + parsed.seats.length * 10 + (parsed.ok ? 1 : 0);
      if (!best || score > best.score) {
        best = { parsed: parsed, html: html, score: score, dseat: dseat, variant: i };
      }
    }
    return best;
  }

  /* ---------------- форматирование ---------------- */

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function formatDate(iso) {
    if (!iso) return '';
    var parts = iso.split('-');
    if (parts.length !== 3) return iso;
    var month = MONTHS[Number(parts[1]) - 1];
    return month ? (Number(parts[2]) + ' ' + month) : iso;
  }

  function clockTime(ts) {
    var d = new Date(ts);
    var h = d.getHours();
    var m = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  function lastRunText() {
    if (!lastRunAt) return '';
    var d = new Date(lastRunAt);
    var MON = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.',
      'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
    return 'Проверено ' + d.getDate() + ' ' + MON[d.getMonth()] + ' в ' + clockTime(lastRunAt);
  }

  /* ---------------- отрисовка ---------------- */

  function selectedShows() {
    var set = {};
    var inputs = document.querySelectorAll('[data-show]');
    for (var i = 0; i < inputs.length; i += 1) {
      if (inputs[i].checked) set[inputs[i].getAttribute('data-show')] = true;
    }
    return set;
  }

  function selectedMode() {
    var checked = document.querySelector('input[name="mode"]:checked');
    return checked ? checked.value : 'all';
  }

  function resultOf(row) {
    var showid = rowLink[row.idx];
    return showid ? results[showid] : null;
  }

  function rowVisible(row, shows, mode) {
    if (!shows[row.showKey]) return false;
    if (mode === 'all') return true;
    var res = resultOf(row);
    if (!res || res.state !== 'ok') return false;
    if (mode === 'pairs') return Boolean(res.adjacent);
    return true;
  }

  function statusCell(res) {
    if (!res) return '<span class="pending">надо актуализировать</span>';
    if (res.state === 'busy') return '<span class="pill pill-busy">проверяю…</span>';

    if (res.state === 'ok') {
      var text = res.seats + ' ' + P.plural(res.seats, 'место', 'места', 'мест');
      if (res.adjacent) {
        return '<span class="pill pill-ok">' + text + ', есть рядом</span>';
      }
      return '<span class="pill pill-plain">' + text + '</span>';
    }

    if (res.state === 'none') return '<span class="pill pill-none">нет мест</span>';

    var tipErr = escapeHtml(res.detail || res.error || '');
    return '<span class="pill pill-err" title="' + tipErr + '">ошибка</span>';
  }

  var TIME_CLASS = { '11:00': 't-1100', '14:00': 't-1400', '14:30': 't-1430', '17:00': 't-1700', '18:00': 't-1800' };

  var COPY_ICON =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="9" y="9" width="11" height="12" rx="2"/>' +
    '<path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>';

  function copyButton(url) {
    return '<button class="copy" type="button" data-copy="' + escapeHtml(url) +
      '" title="Скопировать ссылку" aria-label="Скопировать ссылку">' + COPY_ICON + '</button>';
  }

  function render() {
    var shows = selectedShows();
    var mode = selectedMode();

    if (mode === 'pairs') {
      renderCalendar(shows);
      if (els.grid) els.grid.hidden = true;
      if (els.social) els.social.hidden = true;
      if (els.calendar) els.calendar.hidden = false;
      renderChips();
      return;
    }

    if (mode === 'social') {
      renderSocial(shows);
      if (els.grid) els.grid.hidden = true;
      if (els.calendar) els.calendar.hidden = true;
      if (els.social) els.social.hidden = false;
      renderChips();
      return;
    }

    if (els.grid) els.grid.hidden = false;
    if (els.calendar) els.calendar.hidden = true;
    if (els.social) els.social.hidden = true;

    var parts = [];
    var prevDate = null;

    rows.forEach(function (row) {
      if (!rowVisible(row, shows, mode)) return;

      var showid = rowLink[row.idx];
      var link = showid ? linkByShowid[String(showid)] : null;
      var res = showid ? results[showid] : null;
      var meta = showsMeta[row.showKey] || {};
      var firstOfDate = row.iso !== prevDate;
      prevDate = row.iso;

      var vkCell = link && link.vk
        ? copyButton(link.vk) +
          '<a class="ticket" href="' + link.vk + '" target="_blank" rel="noopener">' +
          escapeHtml(link.vk.replace(/^https?:\/\//, '')) + '</a>'
        : '<span class="pending">—</span>';
      var linkCell = link
        ? copyButton(link.url) +
          '<a class="ticket" href="' + link.url + '" target="_blank" rel="noopener">оригинал</a>'
        : '<span class="pending">—</span>';

      parts.push(
        '<tr data-show="' + row.showKey + '">' +
          '<td class="num">' + (row.idx + 1) + '</td>' +
          '<td class="show">' + escapeHtml(meta.short || '') + '</td>' +
          '<td class="date' + (firstOfDate ? ' first' : '') + '">' + formatDate(row.iso) + ', ' +
            row.day.toLowerCase() + '</td>' +
          '<td class="time ' + (TIME_CLASS[row.time] || '') + ' s-' + row.showKey + '">' + row.time + '</td>' +
          '<td class="seats">' + statusCell(res) + '</td>' +
          '<td class="vk">' + vkCell + '</td>' +
          '<td class="link">' + linkCell + '</td>' +
        '</tr>'
      );
    });

    var emptyText = running
      ? 'Подождите, когда пройдёт проверка'
      : 'Под текущим фильтром строк нет';

    els.body.innerHTML = parts.join('') ||
      '<tr><td colspan="7" class="empty">' + emptyText + '</td></tr>';

    renderChips();
  }

  /* ---------------- ссылки для соцсетей ---------------- */

  var SOCIAL_HOST = 'https://uraltuz.ru';
  var NB = '\u00a0';

  function socialDateHeader(row) {
    var month = MONTHS[Number(row.iso.slice(5, 7)) - 1] || '';
    return Number(row.iso.slice(8, 10)) + ' ' + month.toUpperCase() + ' • ' + row.day;
  }

  function socialFullUrl(link) {
    return SOCIAL_HOST + '/sales/showhall.php?showid=' + link.showid +
      '&userid=0&season=tuz26&controlstr=' + link.controlstr;
  }

  function socialVkShort(link) {
    return (link.vk || '').replace(/^https?:\/\//, '');
  }

  /* Тексты подборки. В телеграме неразрывные пробелы, в ВК их быть не должно. */

  var TG_P1 = 'В' + NB + 'ТЮЗе сыграют сотню новогодних спектаклей. Чтобы вы не' + NB +
    'листали длинную афишу, мы' + NB + 'подобрали показы, где ещё можно сесть рядом. ' +
    'Подборка актуальна на' + NB + 'момент публикации' + NB + ':)';

  var TG_P2 = 'Приглашаем на' + NB + 'ёлки и' + NB + 'напоминаем, что для' + NB +
    'входа в' + NB + 'театр билет нужен каждому: и' + NB + 'малышу, и' + NB + 'взрослому' + NB + '☃️';

  var TG_COUPON_TITLE = '🍭 Подарок по' + NB + 'купону';
  var TG_COUPON_TEXT = 'Если заранее купить купон, после' + NB + 'спектакля его можно обменять на' + NB +
    'сладкий подарок в' + NB + 'фойе театра. Купон продаётся отдельно в' + NB + 'кассе ТЮЗа, цена' + NB +
    '— 550' + NB + '₽.';
  var TG_COUPON_TAIL = 'Касса на' + NB + 'К.' + NB + 'Либкнехта,' + NB + '48 работает ежедневно с' + NB +
    '9:00 до' + NB + '19:00. Можно позвонить: +7(343)388-07-32';

  var VK_P1 = 'В ТЮЗе сыграют сотню новогодних спектаклей. Чтобы вы не листали афишу, ' +
    'мы подобрали показы, где ещё можно сесть рядом.';
  var VK_P2 = 'Приглашаем на ёлки и напоминаем, что для входа в театр билет нужен каждому: ' +
    'и малышу, и взрослому ☃️';
  var VK_COUPON_TITLE = '🍭 Подарок по купону';
  var VK_COUPON_TEXT = 'Если заранее купить купон, после спектакля его можно обменять на сладкий ' +
    'подарок в фойе театра. Купон продаётся отдельно в кассе ТЮЗа, цена — 550 ₽.';
  var VK_COUPON_TAIL = 'Касса на К. Либкнехта, 48 работает ежедневно с 9:00 до 19:00. ' +
    'Можно позвонить: +7 (343) 388-07-32';

  /* Форматы строк расписания */
  var SOCIAL_FORMATS = {
    vk: {
      month: function (s) { return s; },
      date: function (s) { return s; },
      show: function (s) { return s; },
      time: function (time, link) { return time + ' ' + socialVkShort(link); }
    },
    tg: {
      month: function (s) { return '**' + s + '**'; },
      date: function (s) { return '**' + s + '**'; },
      show: function (s) { return s; },
      time: function (time, link) { return '[' + time + '](' + socialFullUrl(link) + ')'; }
    },
    html: {
      month: function (s) { return '<b>' + escapeHtml(s) + '</b>'; },
      date: function (s) { return '<b>' + escapeHtml(s) + '</b>'; },
      show: function (s) { return escapeHtml(s); },
      time: function (time, link) {
        return '<a href="' + socialFullUrl(link) + '">' + escapeHtml(time) + '</a>';
      }
    }
  };

  /** Расписание блоками: месяц — отдельный блок, каждый день — блок. */
  function scheduleBlocks(shows, style, format) {
    var days = {};
    var order = [];

    rows.forEach(function (row) {
      if (!shows[row.showKey]) return;
      if (!days[row.iso]) { days[row.iso] = []; order.push(row.iso); }
      days[row.iso].push(row);
    });

    order.sort();
    var blocks = [];
    var lastMonth = null;

    order.forEach(function (iso) {
      var month = Number(iso.slice(5, 7));
      var dayRows = days[iso].slice().sort(function (a, b) { return a.time.localeCompare(b.time); });

      if (style === 'tg' && month !== lastMonth) {
        blocks.push({ lines: [format.month(month === 12 ? 'ДЕКАБРЬ' : 'ЯНВАРЬ')] });
        lastMonth = month;
      }
      if (style === 'vk' && month === 1 && lastMonth !== 1) {
        blocks.push({ lines: ['🎄 ЯНВАРСКИЕ КАНИКУЛЫ 🎄'] });
        lastMonth = 1;
      }
      if (style === 'tg') lastMonth = month;

      var block = [format.date(socialDateHeader(dayRows[0]))];
      var showsInDay = 0;

      // Посох идёт первым: его сеансы обычно раньше
      ['posoh', 'finist'].forEach(function (key) {
        var items = dayRows.filter(function (r) { return r.showKey === key; });
        if (!items.length) return;
        if (showsInDay > 0) block.push('');
        showsInDay += 1;
        block.push(format.show(showsMeta[key] ? (showsMeta[key].title || showsMeta[key].short) : key));
        items.forEach(function (row) {
          var showid = rowLink[row.idx];
          var link = showid ? linkByShowid[String(showid)] : null;
          block.push(link ? format.time(row.time, link) : row.time);
        });
      });

      blocks.push({ lines: block });
    });

    return blocks;
  }

  function blocksToText(blocks) {
    return blocks.map(function (b) { return b.lines.join('\n'); }).join('\n\n');
  }

  function blocksToHtml(blocks) {
    return blocks.map(function (b) { return b.lines.join('<br>'); }).join('<br><br>');
  }

  function socialText(shows, style) {
    var format = style === 'vk' ? SOCIAL_FORMATS.vk : SOCIAL_FORMATS.tg;
    var schedule = blocksToText(scheduleBlocks(shows, style, format));

    if (style === 'tg') {
      return '🎟 **Есть места!**\n\n' + TG_P1 + '\n\n' + TG_P2 + '\n\n' + schedule +
        '\n\n🍭 **Подарок по' + NB + 'купону**\n' + TG_COUPON_TEXT + '\n\n' + TG_COUPON_TAIL;
    }

    return '🎟 Есть места!\n\n' + VK_P1 + '\n\n' + VK_P2 +
      '\n\n' + VK_COUPON_TITLE + '\n' + VK_COUPON_TEXT + '\n\n' + VK_COUPON_TAIL +
      '\n\n👇 Подборка актуальна на момент публикации!\n\n' +
      schedule + '\n\n#тюзекб #культураекб';
  }

  function socialHtml(shows) {
    var schedule = blocksToHtml(scheduleBlocks(shows, 'tg', SOCIAL_FORMATS.html));
    return '🎟 <b>Есть места!</b><br><br>' + TG_P1 + '<br><br>' + TG_P2 + '<br><br>' +
      schedule + '<br><br>🍭 <b>Подарок по' + NB + 'купону</b><br>' +
      TG_COUPON_TEXT + '<br><br>' + TG_COUPON_TAIL;
  }

  var socialPayload = { vk: '', tg: '', tgHtml: '' };

  function renderSocial(shows) {
    if (!els.social) return;

    socialPayload.vk = socialText(shows, 'vk');
    socialPayload.tg = socialText(shows, 'tg');
    socialPayload.tgHtml = socialHtml(shows);

    els.social.innerHTML =
      '<div class="soc-block">' +
        '<div class="soc-head">' +
          '<span class="soc-title">Для ВКонтакте</span>' +
          '<button type="button" class="btn btn-small" data-social-copy="vk">Скопировать</button>' +
        '</div>' +
        '<pre class="soc-text">' + escapeHtml(socialPayload.vk) + '</pre>' +
      '</div>' +
      '<div class="soc-block">' +
        '<div class="soc-head">' +
          '<span class="soc-title">Для Телеграма</span>' +
          '<button type="button" class="btn btn-small" data-social-copy="tg">Скопировать</button>' +
        '</div>' +
        '<pre class="soc-text">' + escapeHtml(socialPayload.tg) + '</pre>' +
      '</div>';
  }

  function onSocialCopy(event) {
    var node = event.target;
    while (node && node !== els.social) {
      if (node.getAttribute && node.getAttribute('data-social-copy')) {
        event.preventDefault();
        if (node.getAttribute('data-social-copy') === 'vk') {
          copyPlan(socialPayload.vk, node, null);
        } else {
          copyPlan(socialPayload.tg, node, socialPayload.tgHtml);
        }
        return;
      }
      node = node.parentNode;
    }
  }

  /* ---------------- календарь ---------------- */

  var WEEK = ['ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ', 'ВС'];
  var MONTH_SHORT = ['ЯНВ', 'ФЕВ', 'МАР', 'АПР', 'МАЙ', 'ИЮН',
    'ИЮЛ', 'АВГ', 'СЕН', 'ОКТ', 'НОЯ', 'ДЕК'];

  function toDate(iso) {
    var p = iso.split('-');
    return new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2])));
  }

  function isoOf(date) {
    var m = date.getUTCMonth() + 1;
    var d = date.getUTCDate();
    return date.getUTCFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
  }

  function mondayOf(iso) {
    var d = toDate(iso);
    var shift = (d.getUTCDay() + 6) % 7;
    return new Date(d.getTime() - shift * 86400000);
  }

  function sundayOf(iso) {
    var d = toDate(iso);
    var shift = (7 - d.getUTCDay()) % 7;
    return new Date(d.getTime() + shift * 86400000);
  }

  function renderCalendar(shows) {
    if (!els.calendar) return;
    var out = [];

    ['finist', 'posoh'].forEach(function (key) {
      if (!shows[key]) return;
      var meta = showsMeta[key] || {};
      var days = {};
      var isos = [];

      rows.forEach(function (row) {
        if (row.showKey !== key) return;
        if (!days[row.iso]) { days[row.iso] = []; isos.push(row.iso); }
        var res = resultOf(row);
        days[row.iso].push({
          time: row.time,
          has: Boolean(res && res.state === 'ok' && res.adjacent)
        });
      });

      if (!isos.length) return;
      isos.sort();

      var start = mondayOf(isos[0]);
      var end = sundayOf(isos[isos.length - 1]);
      var cells = [];
      var prevMonth = null;

      for (var t = start.getTime(); t <= end.getTime(); t += 86400000) {
        var cur = new Date(t);
        var iso = isoOf(cur);
        var month = cur.getUTCMonth();
        var monthLabel = month !== prevMonth ? MONTH_SHORT[month] : '';
        prevMonth = month;

        var times = (days[iso] || []).slice().sort(function (a, b) {
          return a.time.localeCompare(b.time);
        });
        var anyHas = times.some(function (x) { return x.has; });
        var num = cur.getUTCDate();

        var timesHtml = times.map(function (x) {
          return '<span class="cal-time' + (x.has ? ' has' : '') + '">' + x.time + '</span>';
        }).join('');

        cells.push(
          '<div class="cal-day' + (times.length ? '' : ' is-empty') + (anyHas ? ' has' : '') + '">' +
            '<div class="cal-date">' +
              '<span class="cal-num">' + num + '</span>' +
              (monthLabel ? '<span class="cal-month">' + monthLabel + '</span>' : '') +
            '</div>' +
            (timesHtml ? '<div class="cal-times">' + timesHtml + '</div>' : '') +
          '</div>'
        );
      }

      var head = WEEK.map(function (w) { return '<span>' + w + '</span>'; }).join('');

      out.push(
        '<section class="cal-show cal-' + key + '">' +
          '<h2 class="cal-title">' + escapeHtml(meta.title || meta.short || '') + '</h2>' +
          '<div class="cal-weekdays">' + head + '</div>' +
          '<div class="cal-grid">' + cells.join('') + '</div>' +
        '</section>'
      );
    });

    var text = running
      ? 'Подождите, когда пройдёт проверка'
      : (out.length ? '' : 'Под текущим фильтром строк нет');

    els.calendar.innerHTML = out.join('') || '<p class="empty">' + text + '</p>';
  }

  function renderChips() {
    if (!els.lastRun) return;
    var text = running ? '' : lastRunText();
    els.lastRun.textContent = text;
    els.lastRun.hidden = !text;
  }

  /* ---------------- кнопка с прогрессом ---------------- */

  function setButtonIdle() {
    els.btnUpdate.textContent = 'Актуализировать';
    els.btnUpdate.style.background = '';
  }

  function setButtonProgress(done, total) {
    var pct = total ? Math.round((done / total) * 100) : 0;
    els.btnUpdate.style.background =
      'linear-gradient(90deg, #c9dcef ' + pct + '%, #ffffff ' + pct + '%)';

    if (done === 0) {
      els.btnUpdate.textContent = 'Подождите…';
      return;
    }
    if (done < total) {
      var perItem = (Date.now() - startedAt) / done;
      els.btnUpdate.textContent = 'Будет готово к ' + clockTime(Date.now() + (total - done) * perItem);
    } else {
      els.btnUpdate.textContent = 'Готово';
    }
  }

  /** Превращает разобранную страницу в строку результата. */
  function makeResult(payload) {
    var parsed = payload.parsed;
    var dseat = payload.dseat || 0;
    var detailed = parsed.seats.length;

    // Главное правило: если в HTML есть DSeat — места есть.
    if (!parsed.ok && !dseat) throw new Error(parsed.error || 'не разобрал страницу');

    var seats = detailed || dseat;
    var prices = parsed.seats.map(function (s) { return s.price; })
      .filter(function (p) { return p != null; });
    var adjacent = Boolean(parsed.adjacentStruct) || Boolean(parsed.bestRun);

    return {
      state: seats > 0 ? 'ok' : 'none',
      seats: seats,
      adjacent: adjacent,
      detailed: detailed,
      total: parsed.totalPlaces,
      dseat: dseat,
      kb: payload.bytes,
      minPrice: prices.length ? Math.min.apply(null, prices) : null,
      title: parsed.title,
      hall: parsed.hall,
      iso: parsed.when ? parsed.when.iso : null,
      time: parsed.when ? parsed.when.time : null,
      error: null,
      checkedAt: new Date().toISOString()
    };
  }

  /* ---------------- проверка ---------------- */

  function setRunning(value) {
    running = value;
    els.btnUpdate.disabled = value;
    els.btnStop.hidden = !value;
    renderChips();
  }

  function runUpdate() {
    if (running) return;
    stopRequested = false;
    startedAt = Date.now();
    setRunning(true);
    setButtonProgress(0, links.length);

    var done = 0;
    var total = links.length;
    var queue = links.slice();

    function step() {
      if (stopRequested || !queue.length) return finish();
      var link = queue.shift();
      var id = String(link.showid);

      results[id] = { state: 'busy' };
      render();

      return fetchShowHtml(link.url).then(function (payload) {
        results[id] = makeResult(payload);
      }).catch(function (err) {
        results[id] = {
          state: 'error',
          error: (err && err.message) || String(err),
          detail: err && err.detail ? err.detail : '',
          checkedAt: new Date().toISOString()
        };
      }).then(function () {
        done += 1;
        rowLink = buildBinding();
        setButtonProgress(done, total);
        render();
        saveCache();
        return new Promise(function (resolve) { setTimeout(resolve, DELAY_BETWEEN); }).then(step);
      });
    }

    function finish() {
      rowLink = buildBinding();
      lastRunAt = Date.now();
      setRunning(false);
      setButtonIdle();
      saveCache();
      render();
      showProblemIfAllFailed();
    }

    step();
  }

  /* ---------------- сообщение, если не ответил ни один прокси ---------------- */

  function showProblemIfAllFailed() {
    var node = els.problem;
    if (!node) return;
    var total = 0;
    var errors = 0;
    Object.keys(results).forEach(function (id) {
      total += 1;
      if (results[id].state === 'error') errors += 1;
    });

    if (!total || errors < total) {
      node.hidden = true;
      node.innerHTML = '';
      return;
    }

    node.hidden = false;
    node.innerHTML =
      '<b>Ни один прокси не ответил — проверка не смогла прочитать страницы залов.</b><br>' +
      'Публичные CORS-прокси закрылись или требуют ключ. Проверьте адрес своего воркера ' +
      'в блоке «Прокси»: он должен открываться в браузере и отдавать страницу зала.' +
      '<button type="button" id="problemOpen">Открыть настройки</button>';

    var btn = document.getElementById('problemOpen');
    if (btn) {
      btn.addEventListener('click', function () {
        var details = document.querySelector('.proxy-box');
        if (details) {
          details.open = true;
          details.scrollIntoView({ block: 'center' });
        }
      });
    }
  }

  /* ---------------- прокси-настройки ---------------- */

  function initProxyBox() {
    var input = document.getElementById('proxyInput');
    var btnSave = document.getElementById('proxySave');
    var btnClear = document.getElementById('proxyClear');
    if (!input || !btnSave) return;

    function show() {
      input.value = getCustomProxy() || DEFAULT_PROXY;
    }

    btnSave.addEventListener('click', function () {
      var value = input.value.trim();
      try {
        if (value && value !== DEFAULT_PROXY) localStorage.setItem(PROXY_KEY, value);
        else localStorage.removeItem(PROXY_KEY);
      } catch (e) { /* приватный режим */ }
      show();
    });

    btnClear.addEventListener('click', function () {
      try { localStorage.removeItem(PROXY_KEY); } catch (e) { /* ignore */ }
      show();
    });

    show();
  }

  /* ---------------- копирование ссылок ---------------- */

  function markCopied(btn) {
    if (!btn || !btn.classList) return;
    btn.classList.add('copied');
    var old = btn.textContent;
    btn.textContent = 'Скопировано';
    setTimeout(function () {
      btn.classList.remove('copied');
      btn.textContent = old;
    }, 1600);
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '0';
      ta.style.width = '1px';
      ta.style.height = '1px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try { ta.setSelectionRange(0, text.length); } catch (e) { /* старые браузеры */ }
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  /** Если скопировать не вышло — выделяем текст, чтобы можно было нажать Ctrl+C */
  function selectBlockText(btn) {
    try {
      var block = btn.closest ? btn.closest('.soc-block') : null;
      var pre = block ? block.querySelector('.soc-text') : null;
      if (pre && window.getSelection) {
        var range = document.createRange();
        range.selectNodeContents(pre);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch (e) { /* ничего не поделать */ }
    var old = btn.textContent;
    btn.textContent = 'Нажмите Ctrl+C';
    setTimeout(function () { btn.textContent = old; }, 2500);
  }

  /**
   * Копирование с максимальной совместимостью:
   * 1) богатый текст через ClipboardItem (если браузер умеет),
   * 2) старый добрый execCommand — работает и по file://,
   * 3) если совсем никак — выделяем текст и подсказываем Ctrl+C.
   */
  function copyPlan(plain, btn, html) {
    var done = function () { markCopied(btn); };

    if (html && typeof ClipboardItem !== 'undefined' && typeof navigator !== 'undefined' &&
        navigator.clipboard && navigator.clipboard.write) {
      try {
        var item = new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([plain], { type: 'text/plain' })
        });
        navigator.clipboard.write([item]).then(done, function () { copyPlan(plain, btn, null); });
        return;
      } catch (e) { /* переходим к обычному способу */ }
    }

    if (legacyCopy(plain)) { done(); return; }

    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(plain).then(done, function () { selectBlockText(btn); });
      return;
    }

    selectBlockText(btn);
  }

  function copyFromButton(btn) {
    copyPlan(btn.getAttribute('data-copy'), btn, null);
  }

  function onCopyClick(event) {
    var node = event.target;
    while (node && node !== els.body) {
      if (node.classList && node.classList.contains('copy')) {
        event.preventDefault();
        copyFromButton(node);
        return;
      }
      node = node.parentNode;
    }
  }

  /* ---------------- старт ---------------- */

  function init() {
    els = {
      body: document.getElementById('tableBody'),
      grid: document.getElementById('grid'),
      calendar: document.getElementById('calendar'),
      social: document.getElementById('social'),
      btnUpdate: document.getElementById('btnUpdate'),
      btnStop: document.getElementById('btnStop'),
      lastRun: document.getElementById('lastRun'),
      problem: document.getElementById('problem')
    };

    var showsData = window.__SHOWS__ || {};
    var linksData = window.__LINKS__ || {};

    showsMeta = showsData.shows || {};
    rows = (showsData.rows || []).map(function (row, idx) {
      return { showKey: row.showKey, day: row.day, date: row.date, iso: row.iso, time: row.time, idx: idx };
    });
    links = linksData.links || [];

    if (!rows.length || !links.length) {
      els.body.innerHTML = '<tr><td colspan="8" class="empty">Не загрузились данные (data/shows.js и data/links.js)</td></tr>';
      return;
    }

    rebuildRowIndex();
    rebuildLinkIndex();
    loadCache();
    rowLink = buildBinding();
    setButtonIdle();
    render();

    els.btnUpdate.addEventListener('click', runUpdate);
    els.btnStop.addEventListener('click', function () { stopRequested = true; });
    els.body.addEventListener('click', onCopyClick);
    if (els.social) els.social.addEventListener('click', onSocialCopy);
    var inputs = document.querySelectorAll('[data-show], input[name="mode"]');
    for (var i = 0; i < inputs.length; i += 1) inputs[i].addEventListener('change', render);

    initProxyBox();

    if (console && console.info) console.info('ТЮЗ · таблица мест, версия ' + VERSION);

    window.__tyuz = { render: render, getRows: function () { return rows; }, results: results,
      binding: function () { return rowLink; }, buildProxy: buildCustomProxy, version: VERSION,
      parseBest: parseBest, makeResult: makeResult,
      socialText: socialText, copyPlan: copyPlan };

    /* Данных ещё нет — сразу запускаем проверку, чтобы таблица не пустовала */
    var hasResults = Object.keys(results).some(function (id) { return results[id].state !== 'busy'; });
    if (!hasResults && !window.__tyuzNoAutoStart) runUpdate();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
