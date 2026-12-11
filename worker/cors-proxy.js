/*
 * CORS-прокси для проверки залов ТЮЗа.
 *
 * Зачем: сайт театра не отдаёт Access-Control-Allow-Origin, поэтому страница
 * на GitHub Pages (или локальный файл) не может прочитать его напрямую.
 * Этот воркер стоит между вами и театром и добавляет нужный заголовок.
 *
 * Как поставить (бесплатно, ~5 минут):
 *   1. Зарегистрироваться на https://dash.cloudflare.com (карта не нужна).
 *   2. Workers & Pages → Create → Worker → назвать, например, tyuz-proxy.
 *   3. Edit code → стереть всё и вставить этот файл целиком → Deploy.
 *   4. Скопировать адрес вида https://tyuz-proxy.ВАШ-АККАУНТ.workers.dev
 *   5. На сайте открыть «Прокси», вставить адрес и нажать «Сохранить».
 *
 * Запросы: GET https://ваш-воркер.workers.dev/?url=<адрес зала>
 */

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
  'access-control-allow-headers': 'content-type',
};

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }

    const target = new URL(request.url).searchParams.get('url');
    if (!target) {
      return new Response('usage: ?url=<адрес страницы>', { status: 400, headers: CORS });
    }

    let targetUrl;
    try {
      targetUrl = new URL(target);
    } catch {
      return new Response('bad url', { status: 400, headers: CORS });
    }
    if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
      return new Response('only http(s)', { status: 400, headers: CORS });
    }

    try {
      const upstream = await fetch(targetUrl.toString(), {
        headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml' },
        redirect: 'follow',
        cf: { cacheTtl: 0 },
      });

      // отдаём байты как есть: кодировку страницы разбирает сам сайт
      const body = await upstream.arrayBuffer();
      return new Response(body, {
        status: upstream.status,
        headers: {
          ...CORS,
          'content-type': upstream.headers.get('content-type') || 'text/html; charset=windows-1251',
          'cache-control': 'no-store',
        },
      });
    } catch (err) {
      return new Response(`upstream error: ${err.message}`, { status: 502, headers: CORS });
    }
  },
};
