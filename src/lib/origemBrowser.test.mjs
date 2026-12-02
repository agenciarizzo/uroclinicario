/**
 * A borda do navegador da origem (captura, 90 dias, Recusar, edge), critério A1 do rizzo-os
 * `docs/CRM_CODIGO_CURTO_MAPA.md` §5.8.5. Roda com `node --test src/lib/*.test.mjs` (Node 22+, strip-types), sem navegador.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAVE_ATRIBUICAO,
  CHAVE_CONSENTIMENTO,
  CLIENTE_RIZZOOS,
  URL_CODIGO_CURTO,
  capturar,
  lerAtribuicao,
  marca,
  pedirCodigo,
} from './origemBrowser.ts';

const CLIQUE = 'TESTEuroprod0000000000001';
const DIA = 24 * 60 * 60 * 1000;
const T0 = 1_800_000_000_000;

function armazem(inicial = {}) {
  const m = new Map(Object.entries(inicial));
  return {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), m};
}
function edge(corpo, {status = 200, atrasoMs = 0} = {}) {
  const chamadas = [];
  const f = async (url, init) => {
    chamadas.push({url, init});
    if (atrasoMs) await new Promise((r) => setTimeout(r, atrasoMs));
    return {ok: status >= 200 && status < 300, status, json: async () => corpo};
  };
  f.chamadas = chamadas;
  return f;
}
const ctx = (a, busca = '', extra = {}) => ({armazem: a, busca, agora: T0, ...extra});

test('gclid + código da edge → (ref: K7M4); o pedido leva o cliente da UR e o clique, nunca vai na marca', async () => {
  const a = armazem();
  capturar(ctx(a, `?gclid=${CLIQUE}`));
  const f = edge({code: 'K7M4'});
  const m = await marca(ctx(a, '', {fetch: f}));
  assert.equal(m, '(ref: K7M4)');
  assert.ok(!m.includes(CLIQUE));
  assert.equal(f.chamadas.length, 1);
  assert.equal(f.chamadas[0].url, URL_CODIGO_CURTO);
  assert.equal(f.chamadas[0].init.headers['Content-Type'], 'text/plain');
  assert.deepEqual(JSON.parse(f.chamadas[0].init.body), {client: CLIENTE_RIZZOOS, gclid: CLIQUE, clicked_at: T0});
  // o código fica guardado ao lado do clique: a 2ª mensagem não chama de novo
  const f2 = edge({code: 'ZZZZ'});
  assert.equal(await marca(ctx(a, '', {fetch: f2})), '(ref: K7M4)');
  assert.equal(f2.chamadas.length, 0);
});

test('edge fora (503), 429, lenta (> 1,5 s), fora do alfabeto, resposta estranha → SEM marca', async () => {
  const casos = [
    ['503', edge({}, {status: 503})],
    ['429', edge({}, {status: 429})],
    ['lenta 2,5 s', edge({code: 'K7M4'}, {atrasoMs: 2500})],
    ['K0M4 (0 fora do alfabeto)', edge({code: 'K0M4'})],
    ['sem code', edge({})],
    ['rede cai', async () => { throw new Error('offline'); }],
  ];
  for (const [nome, f] of casos) {
    const a = armazem();
    capturar(ctx(a, `?gclid=${CLIQUE}`));
    const t0 = Date.now();
    assert.equal(await marca(ctx(a, '', {fetch: f, tempoMaximoMs: 200})), '', nome);
    assert.ok(Date.now() - t0 < 1200, `${nome}: o teto vale`);
  }
});

test('o teto padrão é 1,5 s: uma edge de 2,5 s é cortada antes de 2 s', async () => {
  const a = armazem();
  capturar(ctx(a, `?gclid=${CLIQUE}`));
  const t0 = Date.now();
  assert.equal(await marca(ctx(a, '', {fetch: edge({code: 'K7M4'}, {atrasoMs: 2500})})), '');
  const gasto = Date.now() - t0;
  assert.ok(gasto >= 1400 && gasto < 2200, `gastou ${gasto} ms`);
});

test('fbclid, utm_source=meta, bio, gmb, direta: a marca certa e ZERO chamada à edge', async () => {
  const casos = [
    ['?fbclid=abc', '(via Instagram/Facebook – anúncio)'],
    ['?utm_source=meta&utm_medium=cpc', '(via Instagram/Facebook – anúncio)'],
    ['?utm_source=instagram&utm_medium=bio&fbclid=abc', '(via Instagram)'],
    ['?utm_source=gmb', '(via Google Maps)'],
    ['', '(via site)'],
    ['?utm_campaign=so-isso', '(via site)'],
  ];
  for (const [busca, esperado] of casos) {
    const a = armazem();
    capturar(ctx(a, busca));
    const f = edge({code: 'K7M4'});
    assert.equal(await marca(ctx(a, '', {fetch: f})), esperado, busca);
    assert.equal(f.chamadas.length, 0, busca);
  }
});

test('Recusar: zero captura, zero chamada, (via site); e o que estava guardado sai', async () => {
  const a = armazem({[CHAVE_CONSENTIMENTO]: 'recusado'});
  assert.equal(capturar(ctx(a, `?gclid=${CLIQUE}`)), null);
  assert.equal(a.m.has(CHAVE_ATRIBUICAO), false);
  const f = edge({code: 'K7M4'});
  assert.equal(await marca(ctx(a, '', {fetch: f})), '(via site)');
  assert.equal(f.chamadas.length, 0);
  // guardado antes de recusar: capturar depois do Recusar apaga; marca nem lê
  const b = armazem();
  capturar(ctx(b, `?gclid=${CLIQUE}`));
  b.setItem(CHAVE_CONSENTIMENTO, 'recusado');
  assert.equal(await marca(ctx(b, '', {fetch: f})), '(via site)');
  assert.equal(f.chamadas.length, 0);
  capturar(ctx(b, ''));
  assert.equal(b.m.has(CHAVE_ATRIBUICAO), false);
});

test('Aceitar (ou sem escolha) captura; storage que lança não derruba nada', async () => {
  const a = armazem({[CHAVE_CONSENTIMENTO]: 'aceito'});
  assert.ok(capturar(ctx(a, `?gclid=${CLIQUE}`)));
  const quebrado = {getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); }};
  assert.doesNotThrow(() => capturar(ctx(quebrado, `?gclid=${CLIQUE}`)));
  assert.equal(await marca(ctx(quebrado, '', {fetch: edge({code: 'K7M4'})})), '(via site)');
  assert.equal(await marca(ctx(null, '', {fetch: edge({code: 'K7M4'})})), '(via site)');
});

test('gclid depois da bio → (via Instagram) (sinal novo substitui tudo)', async () => {
  const a = armazem();
  capturar(ctx(a, `?gclid=${CLIQUE}`));
  capturar(ctx(a, '?utm_source=instagram&utm_medium=bio'));
  const f = edge({code: 'K7M4'});
  assert.equal(await marca(ctx(a, '', {fetch: f})), '(via Instagram)');
  assert.equal(f.chamadas.length, 0);
  assert.equal(lerAtribuicao(a, T0).params.gclid, undefined);
});

test('gclid depois de visita direta → segue (ref); o código antigo vai embora com o clique antigo', async () => {
  const a = armazem();
  capturar(ctx(a, `?gclid=${CLIQUE}`));
  await marca(ctx(a, '', {fetch: edge({code: 'K7M4'})}));
  capturar(ctx(a, ''));
  assert.equal(await marca(ctx(a, '', {fetch: edge({code: 'ZZZZ'})})), '(ref: K7M4)', 'direta não apaga');
  capturar(ctx(a, '?gclid=OUTROclique0000000000002'));
  assert.equal(lerAtribuicao(a, T0).codigo, undefined, 'clique novo, código novo');
  assert.equal(await marca(ctx(a, '', {fetch: edge({code: 'ZZZZ'})})), '(ref: ZZZZ)');
});

test('90 dias: vencido não volta', async () => {
  const a = armazem();
  capturar(ctx(a, `?gclid=${CLIQUE}`));
  assert.ok(lerAtribuicao(a, T0 + 89 * DIA));
  assert.equal(lerAtribuicao(a, T0 + 91 * DIA), null);
  assert.equal(await marca({armazem: a, busca: '', agora: T0 + 91 * DIA}), '(via site)');
});

test('pedirCodigo: clique fora do formato nem é pedido', async () => {
  const f = edge({code: 'K7M4'});
  assert.equal(await pedirCodigo('curto', T0, {fetch: f}), null);
  assert.equal(f.chamadas.length, 0);
});

test('reescreverLink: sem ?text= entra a mensagem padrão + marca; com texto, o texto fica e a marca fecha; marca vazia não mexe', async () => {
  const {reescreverLink, MENSAGEM_PADRAO} = await import('./origemBrowser.ts');
  const wa = 'https://wa.me/5521976219403';
  const dec = (h) => new URL(h).searchParams.get('text');
  assert.equal(dec(reescreverLink(wa, '(ref: K7M4)')), `${MENSAGEM_PADRAO}\n\n(ref: K7M4)`);
  assert.equal(dec(reescreverLink(`${wa}?text=Ol%C3%A1%20andrologia.`, '(via site)')), 'Olá andrologia.\n\n(via site)');
  assert.equal(reescreverLink(wa, ''), wa);
  assert.equal(reescreverLink(`${wa}?text=x`, ''), `${wa}?text=x`);
  // reaplicar parte sempre do original: nunca empilha marcas
  assert.equal(dec(reescreverLink(wa, '(via site)')), `${MENSAGEM_PADRAO}\n\n(via site)`);
  assert.ok(reescreverLink(wa, '(via Instagram/Facebook – anúncio)').startsWith(`${wa}?text=`));
});
