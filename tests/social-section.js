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

  /** Расписание блоками: месяц — отдельный блок, каждый день — блок (в ТГ он в цитате). */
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
        blocks.push({ quote: false, lines: [format.month(month === 12 ? 'ДЕКАБРЬ' : 'ЯНВАРЬ')] });
        lastMonth = month;
      }
      if (style === 'vk' && month === 1 && lastMonth !== 1) {
        blocks.push({ quote: false, lines: ['🎄 ЯНВАРСКИЕ КАНИКУЛЫ 🎄'] });
        lastMonth = 1;
      }
      if (style === 'tg') lastMonth = month;

      var block = [format.date(socialDateHeader(dayRows[0]))];

      ['finist', 'posoh'].forEach(function (key) {
        var items = dayRows.filter(function (r) { return r.showKey === key; });
        if (!items.length) return;
        block.push(format.show(showsMeta[key] ? (showsMeta[key].title || showsMeta[key].short) : key));
        items.forEach(function (row) {
          var showid = rowLink[row.idx];
          var link = showid ? linkByShowid[String(showid)] : null;
          block.push(link ? format.time(row.time, link) : row.time);
        });
      });

      blocks.push({ quote: true, lines: block });
    });

    return blocks;
  }

  function blocksToText(blocks) {
    return blocks.map(function (b) {
      return b.lines.map(function (line) {
        return b.quote ? '> ' + line : line;
      }).join('\n');
    }).join('\n\n');
  }

  function blocksToHtml(blocks) {
    return blocks.map(function (b) {
      var inner = b.lines.join('<br>');
      return b.quote ? '<blockquote>' + inner + '</blockquote>' : inner;
    }).join('<br><br>');
  }

  function socialText(shows, style) {
    var format = style === 'vk' ? SOCIAL_FORMATS.vk : SOCIAL_FORMATS.tg;
    var schedule = blocksToText(scheduleBlocks(shows, style, format));

    if (style === 'tg') {
      return '🎟 **Есть места!**\n\n' + TG_P1 + '\n\n' + TG_P2 + '\n\n' + schedule +
        '\n\n' + TG_COUPON_TITLE + '\n' + TG_COUPON_TEXT + '\n\n' + TG_COUPON_TAIL;
    }

    return '🎟 Есть места!\n\n' + VK_P1 + '\n\n' + VK_P2 +
      '\n\n' + VK_COUPON_TITLE + '\n' + VK_COUPON_TEXT + '\n\n' + VK_COUPON_TAIL +
      '\n\n👇 Подборка актуальна на момент публикации! Показы, где есть места рядом:\n\n' +
      schedule + '\n\n#тюзекб #культураекб';
  }

  function socialHtml(shows) {
    var schedule = blocksToHtml(scheduleBlocks(shows, 'tg', SOCIAL_FORMATS.html));
    return '🎟 <b>Есть места!</b><br><br>' + TG_P1 + '<br><br>' + TG_P2 + '<br><br>' +
      schedule + '<br><br>' + TG_COUPON_TITLE.replace('🍭 ', '🍭 <b>') +
      (TG_COUPON_TITLE.indexOf('купону') !== -1 ? '</b>' : '') + '<br>' +
      TG_COUPON_TEXT + '<br><br>' + TG_COUPON_TAIL;
  }

  function renderSocial(shows) {
    if (!els.social) return;

    var vkText = socialText(shows, 'vk');
    var tgMd = socialText(shows, 'tg');
    var tgHtmlBody = socialHtml(shows);

    els.social.innerHTML =
      '<div class="soc-block">' +
        '<div class="soc-head">' +
          '<span class="soc-title">Для ВКонтакте</span>' +
          '<button type="button" class="btn btn-small" id="copyVk">Скопировать</button>' +
        '</div>' +
        '<pre class="soc-text" id="socVk">' + escapeHtml(vkText) + '</pre>' +
      '</div>' +
      '<div class="soc-block">' +
        '<div class="soc-head">' +
          '<span class="soc-title">Для Телеграма</span>' +
          '<button type="button" class="btn btn-small" id="copyTg">Скопировать</button>' +
        '</div>' +
        '<pre class="soc-text" id="socTg">' + escapeHtml(tgMd) + '</pre>' +
      '</div>';

    if (!els.social.querySelector) return;

    var btnVk = els.social.querySelector('#copyVk');
    var btnTg = els.social.querySelector('#copyTg');
    if (btnVk) btnVk.addEventListener('click', function () { copyPlainText(vkText, btnVk); });
    if (btnTg) btnTg.addEventListener('click', function () { copyRich(tgHtmlBody, tgMd, btnTg); });
  }

  /** Копирует с форматированием: жирные даты, ссылки во времени, цитаты */
  function copyRich(html, plain, btn) {
    function fallback() { copyPlainText(plain, btn); }
    if (typeof ClipboardItem === 'undefined' || typeof navigator === 'undefined' ||
        !navigator.clipboard || !navigator.clipboard.write) {
      return fallback();
    }
    try {
      var item = new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' })
      });
      return navigator.clipboard.write([item]).then(function () { markCopied(btn); }, fallback);
    } catch (e) {
      return fallback();
    }
  }

