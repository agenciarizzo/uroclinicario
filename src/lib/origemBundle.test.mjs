/**
 * O `assets/origem.js` SERVIDO (o bundle gerado do kit) roda no mesmo contrato: carrega num contexto isolado com
 * `window`/`document`/`localStorage`/`fetch` falsos e confere captura, Recusar, a marca e a REESCRITA dos links `wa.me`.
 * Prova que o que o navegador roda é o código testado em `origemWhatsapp.test.mjs` e `origemBrowser.test.mjs`.
 * `node scripts/gerar-origem.mjs --conferir` prova que o commitado é o que o código-fonte gera.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const FONTE = fs.readFileSync(new URL('../../assets/origem.js', import.meta.url), 'utf8');
const CLIQUE = 'TESTEuroprod0000000000001';
const WA = 'https://wa.me/5521976219403';
const PADRAO = 'Olá, gostaria de agendar uma consulta na Uro Clínica Rio.';

function link(href) {
  const at = new Map([['href', href]]);
  return {at, getAttribute: (k) => (at.has(k) ? at.get(k) : null), setAttribute: (k, v) => void at.set(k, String(v)), hasAttribute: (k) => at.has(k)};
}

function carregar({busca = '', storage = {}, hrefs = [WA, `${WA}?text=Oi`], fetchImpl} = {}) {
  const m = new Map(Object.entries(storage));
  const chamadas = [];
  const ls = {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k)};
  const ouvintes = [];
  const links = hrefs.map(link);
  const raiz = link('');
  const window = {localStorage: ls, location: {search: busca}};
  const document = {
    readyState: 'complete', documentElement: raiz, querySelectorAll: () => links,
    addEventListener: (t, fn, cap) => ouvintes.push([t, fn, cap]),
  };
  const ctx = vm.createContext({
    window, document, URLSearchParams, JSON, Date, setTimeout, clearTimeout, AbortController, Promise,
    fetch: fetchImpl ?? (async (url, init) => { chamadas.push({url, init}); return {ok: true, json: async () => ({code: 'K7M4'})}; }),
  });
  vm.runInContext(FONTE, ctx);
  return {window, m, chamadas, ouvintes, links, raiz};
}
const pronto = (r) => r.window.uroOrigem.marca().then(() => new Promise((ok) => setTimeout(ok, 5)));
const texto = (a) => new URL(a.getAttribute('href')).searchParams.get('text');

test('o bundle expõe window.uroOrigem e captura a chegada', () => {
  const {window, m} = carregar({busca: `?gclid=${CLIQUE}&utm_source=google`});
  assert.equal(typeof window.uroOrigem.marca, 'function');
  assert.ok(m.get('uro:origem:v1').includes(CLIQUE));
});

test('gclid → TODO link wa.me ganha (ref: K7M4) na última linha; sem texto entra a mensagem padrão; clique longo ausente; 1 chamada só', async () => {
  const r = carregar({busca: `?gclid=${CLIQUE}`});
  await pronto(r);
  assert.equal(texto(r.links[0]), `${PADRAO}\n\n(ref: K7M4)`);
  assert.equal(texto(r.links[1]), 'Oi\n\n(ref: K7M4)');
  assert.ok(!r.links.some((a) => a.getAttribute('href').includes(CLIQUE)));
  assert.equal(r.raiz.getAttribute('data-uro-origem'), 'pronto');
  assert.equal(r.chamadas.length, 1);
  assert.equal(await r.window.uroOrigem.comMarca('Olá'), 'Olá\n\n(ref: K7M4)');
  assert.equal(r.chamadas.length, 1, 'o formulário reaproveita a marca: nada de 2ª chamada');
});

test('direta → (via site); fbclid → anúncio; zero chamada', async () => {
  const a = carregar();
  await pronto(a);
  assert.equal(texto(a.links[0]), `${PADRAO}\n\n(via site)`);
  const b = carregar({busca: '?fbclid=abc'});
  await pronto(b);
  assert.equal(texto(b.links[1]), 'Oi\n\n(via Instagram/Facebook – anúncio)');
  assert.equal(a.chamadas.length + b.chamadas.length, 0);
});

test('Recusar já escolhido: zero captura, zero chamada, links (via site)', async () => {
  const r = carregar({busca: `?gclid=${CLIQUE}`, storage: {'site:consentimento': 'recusado'}});
  await pronto(r);
  assert.equal(r.m.has('uro:origem:v1'), false);
  assert.equal(texto(r.links[0]), `${PADRAO}\n\n(via site)`);
  assert.equal(r.chamadas.length, 0);
});

test('clicar em Recusar com a página aberta: apaga o guardado, links viram (via site), e o ouvinte NÃO cancela o clique', async () => {
  const r = carregar({busca: `?gclid=${CLIQUE}`});
  await pronto(r);
  assert.equal(texto(r.links[0]), `${PADRAO}\n\n(ref: K7M4)`);
  const [, ouvinte] = r.ouvintes.find(([t]) => t === 'click');
  let cancelado = false;
  const e = {target: {closest: (s) => (s === '#uro-cookies .uc-recusar' ? {} : null)}, preventDefault: () => { cancelado = true; }, stopPropagation: () => { cancelado = true; }, stopImmediatePropagation: () => { cancelado = true; }};
  ouvinte(e);
  assert.equal(r.m.has('uro:origem:v1'), false);
  assert.equal(texto(r.links[0]), `${PADRAO}\n\n(via site)`);
  assert.equal(cancelado, false);
  // clique em qualquer outro lugar (o link wa.me, p.ex.): o ouvinte não faz nada
  ouvinte({target: {closest: () => null}, preventDefault: () => { cancelado = true; }});
  assert.equal(cancelado, false);
});

test('edge fora → links ficam como no HTML (sem marca; nunca (via site), nunca o clique longo)', async () => {
  const r = carregar({busca: `?gclid=${CLIQUE}`, fetchImpl: async () => ({ok: false, json: async () => ({})})});
  await pronto(r);
  assert.equal(r.links[0].getAttribute('href'), WA);
  assert.equal(r.links[1].getAttribute('href'), `${WA}?text=Oi`);
  assert.equal(await r.window.uroOrigem.comMarca('Olá'), 'Olá');
});

test('link marcado como manual (formulário de contato) não é reescrito', async () => {
  const r = carregar({busca: '?utm_source=gmb', hrefs: [WA]});
  r.links[0].setAttribute('data-uro-wa-manual', '1');
  await pronto(r);
  assert.equal(r.links[0].getAttribute('href'), WA);
});
