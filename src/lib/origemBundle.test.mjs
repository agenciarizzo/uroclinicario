/**
 * O `assets/origem.js` SERVIDO (o bundle gerado do kit) roda no mesmo contrato: carrega num contexto isolado com
 * `window`/`localStorage`/`fetch` falsos e confere captura, Recusar e marca. Prova que o que o navegador roda é o
 * código testado em `origemWhatsapp.test.mjs` e `origemBrowser.test.mjs`. `node scripts/gerar-origem.mjs --conferir`
 * prova que o commitado é o que o código-fonte gera.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const FONTE = fs.readFileSync(new URL('../../assets/origem.js', import.meta.url), 'utf8');
const CLIQUE = 'TESTEuroprod0000000000001';

function carregar({busca = '', storage = {}, fetchImpl} = {}) {
  const m = new Map(Object.entries(storage));
  const chamadas = [];
  const ls = {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k)};
  const cliques = [];
  const window = {localStorage: ls, location: {search: busca}};
  const document = {addEventListener: (t, fn) => cliques.push([t, fn])};
  const ctx = vm.createContext({
    window, document, URLSearchParams, JSON, Date, setTimeout, clearTimeout, AbortController, Promise,
    fetch: fetchImpl ?? (async (url, init) => { chamadas.push({url, init}); return {ok: true, json: async () => ({code: 'K7M4'})}; }),
  });
  vm.runInContext(FONTE, ctx);
  return {window, m, chamadas, cliques};
}

test('o bundle expõe window.uroOrigem e captura a chegada', () => {
  const {window, m} = carregar({busca: `?gclid=${CLIQUE}&utm_source=google`});
  assert.equal(typeof window.uroOrigem.marca, 'function');
  assert.equal(typeof window.uroOrigem.comMarca, 'function');
  assert.ok(m.get('uro:origem:v1').includes(CLIQUE));
});

test('gclid → mensagem termina em (ref: K7M4), depois de uma linha em branco, sem o clique longo', async () => {
  const {window, chamadas} = carregar({busca: `?gclid=${CLIQUE}`});
  const texto = await window.uroOrigem.comMarca('Olá, gostaria de agendar uma consulta.');
  assert.equal(texto, 'Olá, gostaria de agendar uma consulta.\n\n(ref: K7M4)');
  assert.ok(!texto.includes(CLIQUE));
  assert.equal(chamadas.length, 1);
});

test('direta → (via site), zero chamada; fbclid → anúncio, zero chamada', async () => {
  const a = carregar();
  assert.equal(await a.window.uroOrigem.marca(), '(via site)');
  const b = carregar({busca: '?fbclid=abc'});
  assert.equal(await b.window.uroOrigem.marca(), '(via Instagram/Facebook – anúncio)');
  assert.equal(a.chamadas.length + b.chamadas.length, 0);
});

test('Recusar: zero captura, zero chamada, (via site)', async () => {
  const {window, m, chamadas} = carregar({busca: `?gclid=${CLIQUE}`, storage: {'site:consentimento': 'recusado'}});
  assert.equal(m.has('uro:origem:v1'), false);
  assert.equal(await window.uroOrigem.marca(), '(via site)');
  assert.equal(chamadas.length, 0);
});

test('clicar em Recusar com a página aberta apaga o que estava guardado', () => {
  const {m, cliques} = carregar({busca: `?gclid=${CLIQUE}`});
  assert.ok(m.has('uro:origem:v1'));
  const [, ouvinte] = cliques.find(([t]) => t === 'click');
  ouvinte({target: {closest: (sel) => (sel === '#uro-cookies .uc-recusar' ? {} : null)}});
  assert.equal(m.has('uro:origem:v1'), false);
});

test('edge fora → sem marca (nunca (via site), nunca o clique longo)', async () => {
  const {window} = carregar({busca: `?gclid=${CLIQUE}`, fetchImpl: async () => ({ok: false, json: async () => ({})})});
  assert.equal(await window.uroOrigem.comMarca('Olá'), 'Olá');
});
