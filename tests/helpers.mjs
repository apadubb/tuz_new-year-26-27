/* Загрузка обычных (не модульных) скриптов сайта в песочницу Node. */

import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function makeSandbox(extra = {}) {
  const sandbox = { console, setTimeout, clearTimeout, TextDecoder, TextEncoder, AbortController, ...extra };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  return sandbox;
}

function run(sandbox, path) {
  const code = readFileSync(new URL(path, import.meta.url), 'utf8');
  vm.runInContext(code, sandbox, { filename: path });
}

export function loadParser() {
  const sandbox = makeSandbox();
  run(sandbox, '../parser.js');
  return sandbox.TyuzParser;
}

export function loadSite() {
  const elements = new Map();
  const makeEl = (id) => ({
    id, innerHTML: '', textContent: '', hidden: false, checked: false, disabled: false,
    style: {}, addEventListener() {},
  });

  const showInputs = [
    { checked: true, dataset: { show: 'posoh' }, getAttribute: (n) => (n === 'data-show' ? 'posoh' : null), addEventListener() {} },
    { checked: true, dataset: { show: 'finist' }, getAttribute: (n) => (n === 'data-show' ? 'finist' : null), addEventListener() {} },
  ];
  const modeInput = { value: 'all', checked: true, addEventListener() {} };

  const document = {
    readyState: 'complete',
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeEl(id));
      return elements.get(id);
    },
    querySelector(sel) {
      if (sel === 'input[name="mode"]:checked') return modeInput;
      if (!elements.has(sel)) elements.set(sel, makeEl(sel));
      return elements.get(sel);
    },
    querySelectorAll(sel) {
      if (sel === '[data-show]') return showInputs;
      if (sel === '[data-show], input[name="mode"]') return [...showInputs, modeInput];
      return [];
    },
    addEventListener() {},
  };

  const store = new Map();
  const sandbox = makeSandbox({
    document,
    __tyuzNoAutoStart: true,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
    location: { search: '', protocol: 'http:' },
    fetch: () => Promise.reject(new Error('сеть в тестах отключена')),
  });

  run(sandbox, '../data/shows.js');
  run(sandbox, '../data/links.js');
  run(sandbox, '../parser.js');
  run(sandbox, '../app.js');

  return {
    sandbox,
    doc: document,
    body: () => document.getElementById('tableBody').innerHTML,
    calendar: () => document.getElementById('calendar').innerHTML,
    social: () => document.getElementById('social').innerHTML,
    chips: () => document.getElementById('chips').innerHTML,
    status: () => document.getElementById('statusLine').textContent,
    showInputs,
    modeInput,
    api: () => sandbox.__tyuz,
  };
}

export function fixtureBytes(name) {
  const buf = readFileSync(new URL(name, import.meta.url));
  return Array.from(buf);
}

export function fixtureText(name) {
  return readFileSync(new URL(name, import.meta.url), 'utf8');
}
