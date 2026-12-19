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
  var runSeq = 0;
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

  var activeAbort = null;

  function fetchWithTimeout(url) {
    var ctrl = new AbortController();
    activeAbort = ctrl;
    var timer = setTimeout(function () { ctrl.abort(); }, REQUEST_TIMEOUT);
    return fetch(url, { signal: ctrl.signal, cache: 'no-store', redirect: 'follow' })
      .then(function (res) {
        clearTimeout(timer);
        if (activeAbort === ctrl) activeAbort = null;
        return res;
      }, function (err) {
        clearTimeout(timer);
        if (activeAbort === ctrl) activeAbort = null;
        throw err;
      });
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
    return '<span class="pill pill-err" title="' + tipErr + '">ошибка, актуализируйте</span>';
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
      updateStuckHeader();
      return;
    }

    if (mode === 'social') {
      renderSocial(shows);
      if (els.grid) els.grid.hidden = true;
      if (els.calendar) els.calendar.hidden = true;
      if (els.social) els.social.hidden = false;
      renderChips();
      updateStuckHeader();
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
          '<a class="ticket" href="' + link.url + '" target="_blank" rel="noopener">билеты</a>'
        : '<span class="pending">—</span>';

      parts.push(
        '<tr data-show="' + row.showKey + '"' + (firstOfDate ? ' class="day-start"' : '') + '>' +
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
    updateStuckHeader();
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
    'листали длинную афишу, мы' + NB + 'подобрали показы, где ещё можно взять места рядом. ' +
    'Подборка актуальна на' + NB + 'момент публикации' + NB + ':)';

  var TG_P2 = 'Приглашаем на' + NB + 'ёлки и' + NB + 'напоминаем, что для' + NB +
    'входа в' + NB + 'театр билет нужен каждому: и' + NB + 'малышу, и' + NB + 'взрослому' + NB + '☃️';

  var TG_P3 = '👉 Чтобы открыть ссылку с' + NB + 'билетами, заранее отключите VPN.';

  var TG_COUPON_TITLE = '🍭 Подарок по' + NB + 'купону';
  var TG_COUPON_TEXT = 'Если заранее купить купон, после' + NB + 'спектакля его можно обменять на' + NB +
    'сладкий подарок в' + NB + 'фойе театра. Купон продаётся отдельно в' + NB + 'кассе ТЮЗа, цена' + NB +
    '— 550' + NB + '₽.';
  var TG_COUPON_TAIL = 'Касса на' + NB + 'К.' + NB + 'Либкнехта,' + NB + '48 работает ежедневно с' + NB +
    '9:00 до' + NB + '19:00. Можно позвонить: +7(343)388-07-32';

  var VK_P1 = 'В ТЮЗе сыграют сотню новогодних спектаклей. Чтобы вы не листали длинную афишу, ' +
    'мы подобрали показы, где ещё можно взять места рядом.';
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

  /** Показ попадает в подборку, только если по нему есть ссылка и места рядом. */
  function socialRowHasPairs(row) {
    if (!rowLink[row.idx]) return false;
    var res = resultOf(row);
    return Boolean(res && res.state === 'ok' && res.adjacent);
  }

  /** Что показать вместо расписания, пока подходящих показов нет. */
  function socialEmptyLine() {
    if (running) return 'Проверяю, где есть места рядом…';
    var checked = Object.keys(results).some(function (id) {
      return results[id] && results[id].state !== 'busy';
    });
    return checked
      ? 'Показов с местами рядом сейчас нет.'
      : 'Нажмите «Актуализировать» — здесь появятся показы, где есть места рядом.';
  }

  /**
   * Расписание блоками: каждый день — отдельный блок.
   * В телеграме месяц — первая строка блока первого дня, без пустой строки после него.
   */
  function scheduleBlocks(shows, style, format) {
    var days = {};
    var order = [];

    rows.forEach(function (row) {
      if (!shows[row.showKey] || !socialRowHasPairs(row)) return;
      if (!days[row.iso]) { days[row.iso] = []; order.push(row.iso); }
      days[row.iso].push(row);
    });

    order.sort();
    var blocks = [];
    var lastMonth = null;

    order.forEach(function (iso) {
      var month = Number(iso.slice(5, 7));
      var dayRows = days[iso].slice().sort(function (a, b) { return a.time.localeCompare(b.time); });
      var block = [];

      if (style === 'tg' && month !== lastMonth) {
        block.push(format.month(month === 12 ? 'ДЕКАБРЬ' : 'ЯНВАРЬ'));
        lastMonth = month;
      }
      if (style === 'vk' && month === 1 && lastMonth !== 1) {
        blocks.push({ lines: ['🎄 ЯНВАРСКИЕ КАНИКУЛЫ 🎄'] });
        lastMonth = 1;
      }

      block.push(format.date(socialDateHeader(dayRows[0])));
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
    var blocks = scheduleBlocks(shows, style, format);
    var schedule = blocks.length ? blocksToText(blocks) : socialEmptyLine();

    if (style === 'tg') {
      return '🎟 **Есть места!**\n\n' + TG_P1 + '\n\n' + TG_P2 + '\n\n' + TG_P3 + '\n\n' + schedule +
        '\n\n🍭 **Подарок по' + NB + 'купону**\n' + TG_COUPON_TEXT + '\n\n' + TG_COUPON_TAIL;
    }

    return '🎟 Есть места!\n\n' + VK_P1 + '\n\n' + VK_P2 +
      '\n\n' + VK_COUPON_TITLE + '\n' + VK_COUPON_TEXT + '\n\n' + VK_COUPON_TAIL +
      '\n\n👇 Подборка актуальна на момент публикации!\n\n' +
      schedule + '\n\n#тюзекб #культураекб';
  }

  function socialHtml(shows) {
    var blocks = scheduleBlocks(shows, 'tg', SOCIAL_FORMATS.html);
    var schedule = blocks.length ? blocksToHtml(blocks) : escapeHtml(socialEmptyLine());
    return '🎟 <b>Есть места!</b><br><br>' + TG_P1 + '<br><br>' + TG_P2 + '<br><br>' + TG_P3 + '<br><br>' +
      schedule + '<br><br>🍭 <b>Подарок по' + NB + 'купону</b><br>' +
      TG_COUPON_TEXT + '<br><br>' + TG_COUPON_TAIL;
  }

  var socialPayload = { vk: '', tg: '', tgHtml: '' };

  /** Текст в поле можно править: копируется то, что в нём сейчас. */
  function socialField(value, kind, label) {
    return '<textarea class="soc-text" spellcheck="false" data-soc-kind="' + kind +
      '" aria-label="' + label + '">' + escapeHtml(value) + '</textarea>';
  }

  function renderSocial(shows) {
    if (!els.social) return;

    socialPayload.vk = socialText(shows, 'vk');
    socialPayload.tg = socialText(shows, 'tg');
    socialPayload.tgHtml = socialHtml(shows);

    // Пока идёт проверка, вместо «Скопировать» показываем, когда будет готово.
    var copyLabel = running && progressText ? progressText : 'Скопировать';

    els.social.innerHTML =
      '<div class="soc-block">' +
        '<div class="soc-head" data-social-copy="vk" role="button" tabindex="0" ' +
             'aria-label="Скопировать текст для ВКонтакте">' +
          '<span class="soc-title">Для ВКонтакте</span>' +
          '<span class="soc-copy">' + escapeHtml(copyLabel) + '</span>' +
        '</div>' +
        socialField(socialPayload.vk, 'vk', 'Текст для ВКонтакте') +
      '</div>' +
      '<div class="soc-block">' +
        '<div class="soc-head" data-social-copy="tg" role="button" tabindex="0" ' +
             'aria-label="Скопировать текст для Телеграма">' +
          '<span class="soc-title">Для Телеграма</span>' +
          '<span class="soc-copy">' + escapeHtml(copyLabel) + '</span>' +
        '</div>' +
        socialField(socialPayload.tg, 'tg', 'Текст для Телеграма') +
      '</div>';
  }

  /** Поле с текстом внутри того же блока, что и кнопка. */
  function socialFieldOf(node) {
    var block = node && node.closest ? node.closest('.soc-block') : null;
    return block ? block.querySelector('.soc-text') : null;
  }

  function onSocialCopy(event) {
    var node = event.target;
    while (node && node !== els.social) {
      if (node.getAttribute && node.getAttribute('data-social-copy')) {
        event.preventDefault();
        var kind = node.getAttribute('data-social-copy');
        var block = node.closest ? node.closest('.soc-block') : null;
        var labelNode = block ? block.querySelector('.soc-copy') : null;
        var field = socialFieldOf(node);
        var value = field ? field.value : (kind === 'vk' ? socialPayload.vk : socialPayload.tg);
        // Форматированный вариант годится, только пока текст не правили руками.
        var html = kind === 'tg' && value === socialPayload.tg ? socialPayload.tgHtml : null;
        copyPlan(value, labelNode || node, html, 'Скопировано ✓');
        return;
      }
      node = node.parentNode;
    }
  }

  /** Enter/Space на шапке блока — то же, что клик по ней. */
  function onSocialKey(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    var node = event.target;
    var head = node && node.closest ? node.closest('.soc-head') : null;
    if (!head || !head.getAttribute('data-social-copy')) return;
    event.preventDefault();
    head.click();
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
        // Месяц — только на первом дне сетки и на 1 января.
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

  var progressText = '';
  var progressPct = 0;

  function renderChips() {
    if (!els.lastRun) return;
    var text = running ? progressText : lastRunText();
    els.lastRun.textContent = text;
    els.lastRun.hidden = !text;
  }

  /** Синий бегунок переключателя — под выбранным сегментом. */
  function positionThumb() {
    var seg = els.segmented;
    var thumb = els.segThumb;
    if (!seg || !thumb || typeof seg.querySelector !== 'function') return;
    var checked = seg.querySelector('input:checked');
    if (!checked || !checked.parentNode) return;
    var label = checked.parentNode;
    thumb.style.left = label.offsetLeft + 'px';
    thumb.style.width = label.offsetWidth + 'px';
  }

  /** Шапка таблицы синеет, только пока таблица прокручена под верх окна. */
  function updateStuckHeader() {
    var grid = els.grid;
    if (!grid || typeof grid.getBoundingClientRect !== 'function') return;
    if (grid.hidden) {
      if (grid.classList) grid.classList.remove('stuck');
      return;
    }
    var rect = grid.getBoundingClientRect();
    var stuck = rect.top <= 0 && rect.bottom > 40;
    if (grid.classList) grid.classList.toggle('stuck', stuck);
  }

  /** Заливка прогресса: чистый синий до pct, тёмный фон — после. */
  function paintProgress(pct) {
    progressPct = pct;
    if (!els.runArea) return;
    var fill = Math.max(0, Math.min(100, pct));
    els.runArea.style.backgroundImage =
      'linear-gradient(90deg, #2e86c8 0%, #2e86c8 ' + fill + '%, #094780 ' + fill + '%, #094780 100%)';
  }

  /** При отмене заливка откатывается назад. */
  function rollBackProgress(done) {
    var from = progressPct;
    if (!from) { done(); return; }

    var started = Date.now();

    function frame() {
      var k = Math.min(1, (Date.now() - started) / 420);
      var eased = 1 - Math.pow(1 - k, 3);
      paintProgress(from * (1 - eased));
      if (k < 1) {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(frame);
        else setTimeout(frame, 16);
      } else {
        paintProgress(0);
        done();
      }
    }

    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(frame);
    else setTimeout(frame, 16);
  }

  function setButtonIdle() {
    progressText = '';
    progressPct = 0;
    if (els.runArea) els.runArea.style.backgroundImage = '';
    if (els.btnLabel) {
      els.btnLabel.textContent = 'Актуализировать';
      els.btnLabel.hidden = false;
    }
    renderChips();
  }

  function setButtonProgress(done, total) {
    var pct = total ? Math.round((done / total) * 100) : 0;
    paintProgress(pct);

    if (done === 0) {
      progressText = 'Подождите…';
    } else if (done < total) {
      var perItem = (Date.now() - startedAt) / done;
      // + минута запаса: среднее по первым показам обычно слишком оптимистичное.
      var eta = Date.now() + (total - done) * perItem + 60 * 1000;
      progressText = 'Будет готово к ' + clockTime(eta);
    } else {
      progressText = 'Готово';
    }
    renderChips();
  }

  /** Рябь от точки нажатия на большой кнопке. */
  function addRipple(btn, event) {
    if (!btn || typeof btn.getBoundingClientRect !== 'function' ||
        typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    var rect = btn.getBoundingClientRect();
    var size = Math.max(rect.width, rect.height) * 2;
    var x = event && typeof event.clientX === 'number' && event.clientX ? event.clientX - rect.left : rect.width / 2;
    var y = event && typeof event.clientY === 'number' && event.clientY ? event.clientY - rect.top : rect.height / 2;
    var span = document.createElement('span');
    span.className = 'ripple';
    span.style.width = size + 'px';
    span.style.height = size + 'px';
    span.style.left = (x - size / 2) + 'px';
    span.style.top = (y - size / 2) + 'px';
    btn.appendChild(span);
    setTimeout(function () {
      if (span.parentNode) span.parentNode.removeChild(span);
    }, 620);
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
    if (els.btnUpdate) els.btnUpdate.disabled = value;
    if (els.btnStop) els.btnStop.hidden = !value;
    if (els.btnLabel) els.btnLabel.hidden = value;
    if (els.btnUpdate && els.btnUpdate.setAttribute) {
      els.btnUpdate.setAttribute('aria-label', 'Актуализировать — проверить свободные места');
    }
    if (els.runArea && els.runArea.classList) els.runArea.classList.toggle('running', value);
    renderChips();
  }

  /** Отмена: останавливаем текущий запрос, дальше полоска откатится назад. */
  function stopUpdate() {
    if (!running) return;
    stopRequested = true;
    if (activeAbort) {
      try { activeAbort.abort(); } catch (e) { /* запрос уже завершился */ }
    }
  }

  function runUpdate(only) {
    if (running) return;
    stopRequested = false;
    startedAt = Date.now();
    var myRun = ++runSeq;
    var queue = (only && only.length ? only : links).slice();
    if (!queue.length) return;
    var total = queue.length;
    var done = 0;
    setRunning(true);
    setButtonProgress(0, total);

    function alive() { return myRun === runSeq; }

    function step() {
      if (!alive()) return;
      if (stopRequested || !queue.length) return finish();
      var link = queue.shift();
      var id = String(link.showid);

      results[id] = { state: 'busy' };
      render();

      return fetchShowHtml(link.url).then(function (payload) {
        if (!alive()) return;
        results[id] = makeResult(payload);
      }).catch(function (err) {
        if (!alive()) return;
        if (stopRequested) { delete results[id]; return; }
        results[id] = {
          state: 'error',
          error: (err && err.message) || String(err),
          detail: err && err.detail ? err.detail : '',
          checkedAt: new Date().toISOString()
        };
      }).then(function () {
        if (!alive()) return;
        done += 1;
        rowLink = buildBinding();
        if (!stopRequested) setButtonProgress(done, total);
        render();
        saveCache();
        return new Promise(function (resolve) { setTimeout(resolve, DELAY_BETWEEN); }).then(step);
      });
    }

    function finish() {
      if (!alive()) return;
      var stopped = stopRequested;
      stopRequested = false;
      rowLink = buildBinding();
      lastRunAt = Date.now();

      function settle() {
        setRunning(false);
        setButtonIdle();
        saveCache();
        render();
        showProblemIfAllFailed();
      }

      // При отмене сначала откатываем полоску назад, потом возвращаем кнопку.
      if (stopped) {
        var settled = false;
        var settleOnce = function () {
          if (settled) return;
          settled = true;
          settle();
        };
        // Страховка, если анимация в фоновой вкладке не идёт.
        setTimeout(settleOnce, 900);
        rollBackProgress(settleOnce);
      } else {
        settle();
      }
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

  function isIconButton(btn) {
    return Boolean(btn && btn.classList && typeof btn.classList.contains === 'function' &&
      btn.classList.contains('copy'));
  }

  /** Ссылка, которая стоит рядом с иконкой в той же ячейке. */
  function linkNear(btn) {
    var parent = btn && btn.parentNode;
    if (!parent || typeof parent.querySelector !== 'function') return null;
    return parent.querySelector('a.ticket');
  }

  /**
   * Подсвечиваем кнопку на время копирования.
   * У иконки текст не меняем: она остаётся на месте, зеленеет вместе с ссылкой
   * и у курсора всплывает «Скопировано ✓». У текстовой кнопки на пару секунд
   * появляется подпись вроде «Скопировано ✓».
   */
  function markCopied(btn, label, point) {
    if (!btn || !btn.classList || typeof btn.classList.add !== 'function') return;
    var icon = isIconButton(btn);
    var link = icon ? linkNear(btn) : null;

    btn.classList.add('copied');
    if (link && link.classList) link.classList.add('copied');
    if (label && !icon) {
      if (btn._labelBeforeCopy == null) btn._labelBeforeCopy = btn.textContent;
      btn.textContent = label;
    }
    if (icon && point) showCopyTip(point.x, point.y);

    if (btn._copyTimer) clearTimeout(btn._copyTimer);
    btn._copyTimer = setTimeout(function () {
      btn.classList.remove('copied');
      if (link && link.classList) link.classList.remove('copied');
      if (btn._labelBeforeCopy != null) {
        btn.textContent = btn._labelBeforeCopy;
        btn._labelBeforeCopy = null;
      }
    }, icon ? 800 : 1400);
  }

  var copyTip = null;
  var copyTipTimer = 0;

  /** Всплывающая надпись «Скопировано ✓» над курсором. */
  function showCopyTip(x, y) {
    if (typeof document === 'undefined' || !document.body ||
        typeof document.createElement !== 'function') return;
    if (!copyTip) {
      copyTip = document.createElement('div');
      copyTip.className = 'copy-tip';
      copyTip.textContent = 'Скопировано ✓';
      document.body.appendChild(copyTip);
    }
    copyTip.style.left = Math.round(x + 2) + 'px';
    copyTip.style.top = Math.round(y - 34) + 'px';
    copyTip.classList.add('show');
    if (typeof window !== 'undefined' && window.innerWidth && copyTip.offsetWidth) {
      var maxLeft = window.innerWidth - copyTip.offsetWidth - 8;
      if (x + 2 > maxLeft) copyTip.style.left = Math.round(maxLeft) + 'px';
    }
    clearTimeout(copyTipTimer);
    copyTipTimer = setTimeout(function () { copyTip.classList.remove('show'); }, 900);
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
      var block = btn && btn.closest ? btn.closest('.soc-block') : null;
      var field = block ? block.querySelector('.soc-text') : null;
      if (field && typeof field.select === 'function') {
        field.focus();
        field.select();
      } else if (field && window.getSelection) {
        var range = document.createRange();
        range.selectNodeContents(field);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch (e) { /* ничего не поделать */ }

    // Иконку не превращаем в текст: она должна оставаться на месте.
    if (isIconButton(btn)) {
      var tip = btn.getAttribute ? btn.getAttribute('title') : null;
      if (tip && btn.setAttribute) {
        btn.setAttribute('title', 'Не удалось скопировать');
        setTimeout(function () { btn.setAttribute('title', tip); }, 2500);
      }
      return;
    }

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
  function copyPlan(plain, btn, html, label, point) {
    var done = function () { markCopied(btn, label, point); };

    if (html && typeof ClipboardItem !== 'undefined' && typeof navigator !== 'undefined' &&
        navigator.clipboard && navigator.clipboard.write) {
      try {
        var item = new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([plain], { type: 'text/plain' })
        });
        navigator.clipboard.write([item]).then(done, function () { copyPlan(plain, btn, null, label, point); });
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

  /** Куда поставить всплывающую подсказку: точка клика. */
  function pointOf(event) {
    if (!event || typeof event.clientX !== 'number') return null;
    return { x: event.clientX, y: event.clientY };
  }

  function copyFromButton(btn, event) {
    copyPlan(btn.getAttribute('data-copy'), btn, null, null, pointOf(event));
  }

  function onCopyClick(event) {
    var node = event.target;
    while (node && node !== els.body) {
      if (node.classList && node.classList.contains('copy')) {
        event.preventDefault();
        copyFromButton(node, event);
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
      btnLabel: document.getElementById('btnLabel'),
      btnStop: document.getElementById('btnStop'),
      runArea: document.getElementById('runArea'),
      segmented: document.getElementById('segmented'),
      segThumb: document.getElementById('segThumb'),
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
    positionThumb();
    setTimeout(function () {
      if (els.segmented && els.segmented.classList) els.segmented.classList.add('animate');
    }, 0);

    els.btnUpdate.addEventListener('click', function () {
      if (!running) runUpdate();
    });
    els.btnUpdate.addEventListener('pointerdown', function (event) {
      // Во время проверки клик по полосе не должен давать ни ряби, ни отмены.
      if (running) return;
      addRipple(els.runArea || els.btnUpdate, event);
    });
    els.btnStop.addEventListener('click', stopUpdate);
    els.body.addEventListener('click', onCopyClick);
    if (els.social) {
      els.social.addEventListener('click', onSocialCopy);
      els.social.addEventListener('keydown', onSocialKey);
    }
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('scroll', updateStuckHeader, { passive: true });
      window.addEventListener('resize', function () {
        updateStuckHeader();
        positionThumb();
      });
    }
    var inputs = document.querySelectorAll('[data-show], input[name="mode"]');
    for (var i = 0; i < inputs.length; i += 1) {
      inputs[i].addEventListener('change', function () {
        render();
        positionThumb();
      });
    }

    initProxyBox();

    if (console && console.info) console.info('ТЮЗ · таблица мест, версия ' + VERSION);

    window.__tyuz = { render: render, getRows: function () { return rows; }, results: results,
      binding: function () { return rowLink; }, buildProxy: buildCustomProxy, version: VERSION,
      parseBest: parseBest, makeResult: makeResult,
      socialText: socialText, copyPlan: copyPlan, markCopied: markCopied };

    /* Данных ещё нет — сразу запускаем проверку, чтобы таблица не пустовала */
    var hasResults = Object.keys(results).some(function (id) { return results[id].state !== 'busy'; });
    if (!hasResults && !window.__tyuzNoAutoStart) runUpdate();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
