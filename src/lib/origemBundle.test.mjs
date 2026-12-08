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
import {webcrypto} from 'node:crypto';

// 🔒 Nenhum teste chama a edge de produção: o fetch global falha; o bundle roda com o fetch falso do contexto.
globalThis.fetch = async () => {
  throw new Error('teste tentou chamar a rede de verdade');
};

const FONTE = fs.readFileSync(new URL('../../assets/origem.js', import.meta.url), 'utf8');
const CLIQUE = 'TESTEuroprod0000000000001';
const WA = 'https://wa.me/5521976219403';
const PADRAO = 'Olá, gostaria de agendar uma consulta na Uro Clínica Rio.';

function link(href) {
  const at = new Map([['href', href]]);
  return {at, closest: function (sel) { return sel.includes('wa.me') ? this : null; }, getAttribute: (k) => (at.has(k) ? at.get(k) : null), setAttribute: (k, v) => void at.set(k, String(v)), hasAttribute: (k) => at.has(k)};
}

function carregar({busca = '', storage = {}, hrefs = [WA, `${WA}?text=Oi`], fetchImpl} = {}) {
  const m = new Map(Object.entries(storage));
  const chamadas = [];
  const ls = {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k)};
  const ouvintes = [];
  const links = hrefs.map(link);
  const raiz = link('');
  const abertas = [];
  const window = {localStorage: ls, location: {search: busca, pathname: '/andrologia'}, open: (u) => { const aba = {closed: false, opener: 1, location: {href: u}}; abertas.push(aba); return aba; }};
  const document = {
    readyState: 'complete', documentElement: raiz, querySelectorAll: () => links,
    addEventListener: (t, fn, cap) => ouvintes.push([t, fn, cap]),
  };
  window.addEventListener = (t, fn, cap) => ouvintes.push([`window:${t}`, fn, cap]);
  window.addEventListener = (t, fn, cap) => ouvintes.push([`window:${t}`, fn, cap]);
  const ctx = vm.createContext({
    window, document, crypto: webcrypto, Uint8Array, URLSearchParams, JSON, Date, setTimeout, clearTimeout, AbortController, Promise,
    fetch: fetchImpl ?? (async (url, init) => { chamadas.push({url, init}); return {ok: true, json: async () => ({code: 'K7M4'})}; }),
  });
  vm.runInContext(FONTE, ctx);
  return {window, m, chamadas, ouvintes, links, raiz, abertas};
}
// espera a marca da carga (o Google pede o código; as outras não chamam nada): `marca()` não serve, é o ponto de saída
const pronto = (_r) => new Promise((ok) => setTimeout(ok, 15));
const texto = (a) => new URL(a.getAttribute('href')).searchParams.get('text');

const EVENTO = (alvo) => ({target: alvo, button: 0, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }});
const ouvinte = (r, tipo) => r.ouvintes.filter(([t]) => t === tipo).map(([, fn]) => fn);
const clicar = (r, a) => { const e = EVENTO(a); for (const fn of [...ouvinte(r, 'click'), ...ouvinte(r, 'window:click')]) fn(e); return e; };
const espera = (ms = 20) => new Promise((ok) => setTimeout(ok, ms));
const comAlvoBlank = (r) => r.links.forEach((a) => a.setAttribute('target', '_blank'));

test('o bundle expõe window.uroOrigem e captura a chegada (toque e página inclusos)', () => {
  const {window, m} = carregar({busca: `?gclid=${CLIQUE}&utm_source=google`});
  assert.equal(typeof window.uroOrigem.marca, 'function');
  const g = JSON.parse(m.get('uro:origem:v1'));
  assert.ok(g.params.gclid === CLIQUE);
  assert.match(g.toque, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(g.pagina, '/andrologia');
});

test('gclid → TODO link wa.me ganha (ref: K7M4) ao carregar; corpo v2 do Google; clique longo ausente; 1 chamada só', async () => {
  const r = carregar({busca: `?gclid=${CLIQUE}`});
  await pronto(r);
  assert.equal(texto(r.links[0]), `${PADRAO}\n\n(ref: K7M4)`);
  assert.equal(texto(r.links[1]), 'Oi\n\n(ref: K7M4)');
  assert.ok(!r.links.some((a) => a.getAttribute('href').includes(CLIQUE)));
  assert.equal(r.raiz.getAttribute('data-uro-origem'), 'pronto');
  assert.equal(r.chamadas.length, 1);
  const corpo = JSON.parse(r.chamadas[0].init.body);
  assert.equal(corpo.origem, 'google_ads');
  assert.equal(corpo.gclid, CLIQUE);
  assert.equal(corpo.toque, undefined);
  assert.equal(await r.window.uroOrigem.comMarca('Olá'), 'Olá\n\n(ref: K7M4)');
  assert.equal(r.chamadas.length, 1, 'o formulário reaproveita a marca: nada de 2ª chamada');
});

test('outras origens: ao carregar saem com a marca antiga e ZERO chamada (nem a visita direta conta toque)', async () => {
  for (const [busca, marca] of [['', '(via site)'], ['?fbclid=abc', '(via Instagram/Facebook – anúncio)'], ['?utm_source=gmb', '(via Google Maps)'], ['?utm_source=instagram&utm_medium=bio', '(via Instagram)']]) {
    const r = carregar({busca});
    await pronto(r);
    assert.equal(texto(r.links[0]), `${PADRAO}\n\n${marca}`, busca);
    assert.equal(r.chamadas.length, 0, busca);
  }
});

test('o formulário (comMarca) é ponto de saída: a origem não-Google pede o código com o corpo v2 (toque, sem clique) e sai (ref)', async () => {
  const r = carregar({busca: '?fbclid=abc&utm_campaign=andro'});
  await pronto(r);
  assert.equal(await r.window.uroOrigem.comMarca('Olá'), 'Olá\n\n(ref: K7M4)');
  assert.equal(r.chamadas.length, 1);
  const corpo = JSON.parse(r.chamadas[0].init.body);
  assert.equal(corpo.origem, 'meta_ads');
  assert.equal(corpo.campanha, 'andro');
  assert.equal(corpo.pagina, '/andrologia');
  assert.match(corpo.toque, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(corpo.gclid, undefined);
  assert.equal(texto(r.links[0]), `${PADRAO}\n\n(ref: K7M4)`, 'os links passam a levar o código');
  await r.window.uroOrigem.comMarca('de novo');
  assert.equal(r.chamadas.length, 1);
});

test('clique no link antes do código: segura o clique, abre a aba no próprio clique e manda a mensagem com (ref); o evento segue (gtag.js)', async () => {
  const r = carregar({busca: '?utm_source=gmb', hrefs: [WA]});
  comAlvoBlank(r);
  await pronto(r);
  assert.equal(r.chamadas.length, 0);
  const e = clicar(r, r.links[0]);
  assert.equal(e.defaultPrevented, true);
  assert.equal(r.abertas.length, 1, 'a aba abre no clique');
  await espera();
  assert.equal(r.chamadas.length, 1);
  assert.equal(new URL(r.abertas[0].location.href).searchParams.get('text'), `${PADRAO}\n\n(ref: K7M4)`);
  assert.equal(r.abertas[0].opener, null);
  // 2º clique: código pronto, o navegador segue sozinho
  const e2 = clicar(r, r.links[0]);
  assert.equal(e2.defaultPrevented, false);
  assert.equal(r.chamadas.length, 1);
});

// ⚖️ Era "intenção (mouse/toque/foco) adianta o código": código sem clique vira linha fantasma na lista da semana
// (CODIGOS_SEMANA_CLIENTE_MAPA §7.7). Agora só o clique pede.
test('passar o mouse, focar ou tocar no link NÃO pede código: só o clique pede', async () => {
  const r = carregar({busca: '?fbclid=abc', hrefs: [WA]});
  comAlvoBlank(r);
  await pronto(r);
  for (const tipo of ['touchstart', 'pointerdown', 'mouseover', 'focusin'])
    for (const fn of ouvinte(r, tipo)) fn(EVENTO(r.links[0]));
  await espera();
  assert.equal(r.chamadas.length, 0);
  assert.equal(clicar(r, r.links[0]).defaultPrevented, true);
  await espera();
  assert.equal(r.chamadas.length, 1);
});

test('edge fora no clique: a aba abre com a marca antiga (nunca sem origem); o Google sem código sai sem marca', async () => {
  const fora = async () => ({ok: false, json: async () => ({})});
  const r = carregar({busca: '?utm_source=gmb', hrefs: [WA], fetchImpl: fora});
  comAlvoBlank(r);
  await pronto(r);
  clicar(r, r.links[0]);
  await espera();
  assert.equal(new URL(r.abertas[0].location.href).searchParams.get('text'), `${PADRAO}\n\n(via Google Maps)`);
  const g = carregar({busca: `?gclid=${CLIQUE}`, fetchImpl: fora});
  await pronto(g);
  assert.equal(g.links[0].getAttribute('href'), WA);
  assert.equal(g.links[1].getAttribute('href'), `${WA}?text=Oi`);
  assert.equal(await g.window.uroOrigem.comMarca('Olá'), 'Olá');
});

test('Recusar já escolhido: zero captura, zero chamada (nem no clique), links (via site)', async () => {
  const r = carregar({busca: `?gclid=${CLIQUE}`, storage: {'site:consentimento': 'recusado'}, hrefs: [WA]});
  comAlvoBlank(r);
  await pronto(r);
  assert.equal(r.m.has('uro:origem:v1'), false);
  assert.equal(texto(r.links[0]), `${PADRAO}\n\n(via site)`);
  assert.equal(clicar(r, r.links[0]).defaultPrevented, false);
  assert.equal(await r.window.uroOrigem.comMarca('Olá'), 'Olá\n\n(via site)');
  assert.equal(r.chamadas.length, 0);
});

test('clicar em Recusar com a página aberta: apaga o guardado, links viram (via site), e o ouvinte NÃO cancela o clique', async () => {
  const r = carregar({busca: `?gclid=${CLIQUE}`});
  await pronto(r);
  assert.equal(texto(r.links[0]), `${PADRAO}\n\n(ref: K7M4)`);
  let cancelado = false;
  const e = {target: {closest: (s) => (s === '#uro-cookies .uc-recusar' ? {} : null)}, preventDefault: () => { cancelado = true; }, stopPropagation: () => { cancelado = true; }, stopImmediatePropagation: () => { cancelado = true; }};
  for (const fn of ouvinte(r, 'click')) fn(e);
  assert.equal(r.m.has('uro:origem:v1'), false);
  assert.equal(texto(r.links[0]), `${PADRAO}\n\n(via site)`);
  assert.equal(cancelado, false);
  assert.equal(await r.window.uroOrigem.comMarca('Olá'), 'Olá\n\n(via site)');
  assert.equal(r.chamadas.length, 1, 'nenhuma chamada nova depois do Recusar');
});

test('link marcado como manual (formulário de contato) não é reescrito nem segurado', async () => {
  const r = carregar({busca: '?utm_source=gmb', hrefs: [WA]});
  r.links[0].setAttribute('data-uro-wa-manual', '1');
  comAlvoBlank(r);
  await pronto(r);
  assert.equal(r.links[0].getAttribute('href'), WA);
  assert.equal(clicar(r, r.links[0]).defaultPrevented, false);
});
