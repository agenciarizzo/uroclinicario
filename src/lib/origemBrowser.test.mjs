/**
 * A borda do navegador da origem (captura, 90 dias, Recusar, edge), contrato v2 do rizzo-os
 * `docs/CODIGOS_SEMANA_CLIENTE_MAPA.md` §5.b (toda origem pede código). Roda com `node --test src/lib/*.test.mjs`
 * (Node 22+, strip-types), sem navegador.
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
  reescreverLink,
  MENSAGEM_PADRAO,
} from './origemBrowser.ts';
import {corpoDoPedido} from './origemWhatsapp.ts';

// 🔒 Nenhum teste chama a edge de produção: o fetch global falha, e cada caso que precisa de edge injeta a sua.
globalThis.fetch = async () => {
  throw new Error('teste tentou chamar a rede de verdade');
};

const CLIQUE = 'TESTEuroprod0000000000001';
const TOQUE = 'TOQUEuroprod00000000001';
const TOQUE2 = 'TOQUEuroprod00000000002';
const DIA = 24 * 60 * 60 * 1000;
const T0 = 1_800_000_000_000;
const ANUNCIO = '(via Instagram/Facebook – anúncio)';

function armazem(inicial = {}) {
  const m = new Map(Object.entries(inicial));
  return {getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), m};
}
function edge(corpo, {status = 200, atrasoMs = 0} = {}) {
  const chamadas = [];
  const f = async (url, init) => {
    chamadas.push({url, init, corpo: JSON.parse(init.body)});
    if (atrasoMs) await new Promise((r) => setTimeout(r, atrasoMs));
    return {ok: status >= 200 && status < 300, status, json: async () => corpo};
  };
  f.chamadas = chamadas;
  return f;
}
const ctx = (a, busca = '', extra = {}) => ({armazem: a, busca, agora: T0, toque: TOQUE, pagina: '/andrologia', ...extra});

test('gclid + código da edge → (ref: K7M4); o corpo v2 leva o cliente, a origem e o clique (nunca o toque); o clique não vai na marca', async () => {
  const a = armazem();
  capturar(ctx(a, `?gclid=${CLIQUE}&utm_campaign=exames`));
  const f = edge({code: 'K7M4'});
  const m = await marca(ctx(a, '', {fetch: f}));
  assert.equal(m, '(ref: K7M4)');
  assert.ok(!m.includes(CLIQUE));
  assert.equal(f.chamadas.length, 1);
  assert.equal(f.chamadas[0].url, URL_CODIGO_CURTO);
  assert.equal(f.chamadas[0].init.headers['Content-Type'], 'text/plain');
  assert.deepEqual(f.chamadas[0].corpo, {
    client: CLIENTE_RIZZOOS, origem: 'google_ads', gclid: CLIQUE, campanha: 'exames', pagina: '/andrologia', clicked_at: T0,
  });
  // o código fica guardado ao lado do toque: a 2ª mensagem não chama de novo
  const f2 = edge({code: 'ZZZZ'});
  assert.equal(await marca(ctx(a, '', {fetch: f2})), '(ref: K7M4)');
  assert.equal(f2.chamadas.length, 0);
});

test('as 5 origens com a edge ok → (ref: K7M4), e a origem certa vai no corpo (o toque, nunca um clique, fora o Google)', async () => {
  const casos = [
    ['?utm_source=instagram&utm_medium=bio&fbclid=abc', 'instagram'],
    ['?fbclid=abc&utm_campaign=ads-andro', 'meta_ads'],
    ['?utm_source=meta&utm_medium=cpc', 'meta_ads'],
    ['?utm_source=gmb', 'google_maps'],
    ['', 'site'],
    ['?utm_campaign=so-isso', 'site'],
  ];
  for (const [busca, origem] of casos) {
    const a = armazem();
    capturar(ctx(a, busca));
    const f = edge({code: 'K7M4'});
    assert.equal(await marca(ctx(a, '', {fetch: f})), '(ref: K7M4)', busca);
    assert.equal(f.chamadas.length, 1, busca);
    assert.equal(f.chamadas[0].corpo.origem, origem, busca);
    assert.equal(f.chamadas[0].corpo.toque, TOQUE, busca);
    assert.equal(f.chamadas[0].corpo.gclid, undefined, busca);
    assert.ok(!JSON.stringify(f.chamadas[0].corpo).includes('abc'), `${busca}: o fbclid não vai`);
  }
});

test('edge fora (503), 429, lenta (> 1,5 s), fora do alfabeto, resposta estranha, rede cai → Google SEM marca; as outras, a marca antiga', async () => {
  const falhas = [
    ['503', () => edge({}, {status: 503})],
    ['429', () => edge({}, {status: 429})],
    ['lenta 2,5 s', () => edge({code: 'K7M4'}, {atrasoMs: 2500})],
    ['K0M4 (0 fora do alfabeto)', () => edge({code: 'K0M4'})],
    ['sem code', () => edge({})],
    ['rede cai', () => async () => { throw new Error('offline'); }],
  ];
  const origens = [
    [`?gclid=${CLIQUE}`, ''],
    ['?utm_source=instagram&utm_medium=bio', '(via Instagram)'],
    ['?fbclid=abc', ANUNCIO],
    ['?utm_source=gmb', '(via Google Maps)'],
    ['', '(via site)'],
  ];
  for (const [nome, nova] of falhas) {
    for (const [busca, esperado] of origens) {
      const a = armazem();
      capturar(ctx(a, busca));
      const t0 = Date.now();
      assert.equal(await marca(ctx(a, '', {fetch: nova(), tempoMaximoMs: 200})), esperado, `${nome} · ${busca}`);
      assert.ok(Date.now() - t0 < 1200, `${nome}: o teto vale`);
      assert.equal(lerAtribuicao(a, T0).codigo, undefined, `${nome}: sem código guardado`);
    }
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

test('soGoogle (a página carregando): só o clique do Google chama a edge; as outras origens saem com a marca antiga e ZERO chamada', async () => {
  const casos = [
    ['?fbclid=abc', ANUNCIO],
    ['?utm_source=instagram&utm_medium=bio', '(via Instagram)'],
    ['?utm_source=gmb', '(via Google Maps)'],
    ['', '(via site)'],
  ];
  for (const [busca, esperado] of casos) {
    const a = armazem();
    capturar(ctx(a, busca));
    const f = edge({code: 'K7M4'});
    assert.equal(await marca(ctx(a, '', {fetch: f}), {soGoogle: true}), esperado, busca);
    assert.equal(f.chamadas.length, 0, busca);
  }
  const a = armazem();
  capturar(ctx(a, `?gclid=${CLIQUE}`));
  const f = edge({code: 'K7M4'});
  assert.equal(await marca(ctx(a, '', {fetch: f}), {soGoogle: true}), '(ref: K7M4)');
  assert.equal(f.chamadas.length, 1);
  // e quando o código da outra origem já nasceu (ponto de saída), a página seguinte já sai com ele, sem chamar
  const b = armazem();
  capturar(ctx(b, '?utm_source=gmb'));
  await marca(ctx(b, '', {fetch: edge({code: 'M2PQ'})}));
  const g = edge({code: 'ZZZZ'});
  assert.equal(await marca(ctx(b, '', {fetch: g}), {soGoogle: true}), '(ref: M2PQ)');
  assert.equal(g.chamadas.length, 0);
});

test('a mesma chegada de novo (recarregar) mantém o toque e o código: a 2ª chamada nem sai', async () => {
  const a = armazem();
  capturar(ctx(a, '?fbclid=abc'));
  await marca(ctx(a, '', {fetch: edge({code: 'K7M4'})}));
  capturar(ctx(a, '?fbclid=abc', {toque: TOQUE2}));
  const g = edge({code: 'ZZZZ'});
  assert.equal(await marca(ctx(a, '', {fetch: g})), '(ref: K7M4)');
  assert.equal(g.chamadas.length, 0);
  assert.equal(lerAtribuicao(a, T0).toque, TOQUE);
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

test('Recusar no meio da chamada: o código que chega depois não é guardado', async () => {
  const a = armazem();
  capturar(ctx(a, '?utm_source=gmb'));
  const f = edge({code: 'K7M4'}, {atrasoMs: 30});
  const p = marca(ctx(a, '', {fetch: f}));
  a.removeItem(CHAVE_ATRIBUICAO);
  a.setItem(CHAVE_CONSENTIMENTO, 'recusado');
  await p;
  assert.equal(a.m.has(CHAVE_ATRIBUICAO), false);
});

test('Aceitar (ou sem escolha) captura; storage que lança ou ausente não derruba nada: sai (via site), sem chamada', async () => {
  const a = armazem({[CHAVE_CONSENTIMENTO]: 'aceito'});
  assert.ok(capturar(ctx(a, `?gclid=${CLIQUE}`)));
  const quebrado = {getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); }};
  assert.doesNotThrow(() => capturar(ctx(quebrado, `?gclid=${CLIQUE}`)));
  const f = edge({code: 'K7M4'});
  assert.equal(await marca(ctx(quebrado, '', {fetch: f})), '(via site)');
  assert.equal(await marca(ctx(null, '', {fetch: f})), '(via site)');
  assert.equal(f.chamadas.length, 0);
});

test('gclid depois da bio → bio (sinal novo substitui tudo): corpo da bio, sem clique; o código do clique antigo não passa pra ela', async () => {
  const a = armazem();
  capturar(ctx(a, `?gclid=${CLIQUE}`));
  await marca(ctx(a, '', {fetch: edge({code: 'K7M4'})}));
  capturar(ctx(a, '?utm_source=instagram&utm_medium=bio', {toque: TOQUE2}));
  const f = edge({code: 'ZZZZ'});
  assert.equal(await marca(ctx(a, '', {fetch: f})), '(ref: ZZZZ)');
  assert.equal(f.chamadas.length, 1);
  assert.equal(f.chamadas[0].corpo.origem, 'instagram');
  assert.equal(f.chamadas[0].corpo.toque, TOQUE2);
  assert.equal(lerAtribuicao(a, T0).params.gclid, undefined);
});

test('gclid depois de visita direta → segue o clique e o código; clique novo, código novo', async () => {
  const a = armazem();
  capturar(ctx(a, `?gclid=${CLIQUE}`));
  await marca(ctx(a, '', {fetch: edge({code: 'K7M4'})}));
  capturar(ctx(a, ''));
  assert.equal(await marca(ctx(a, '', {fetch: edge({code: 'ZZZZ'})})), '(ref: K7M4)', 'direta não apaga');
  capturar(ctx(a, '?gclid=OUTROclique0000000000002'));
  assert.equal(lerAtribuicao(a, T0).codigo, undefined, 'clique novo, código novo');
  assert.equal(await marca(ctx(a, '', {fetch: edge({code: 'ZZZZ'})})), '(ref: ZZZZ)');
});

test('o código de uma origem não passa pra outra (null === null não casa): outra aba trocou o toque no meio da chamada', async () => {
  const a = armazem();
  capturar(ctx(a, '?utm_source=gmb'));
  const f = edge({code: 'K7M4'}, {atrasoMs: 30});
  const p = marca(ctx(a, '', {fetch: f}));
  // outra aba: chegada nova de outra origem (outro toque) enquanto a chamada está no ar
  capturar(ctx(a, '?fbclid=abc', {toque: TOQUE2}));
  assert.equal(await p, '(ref: K7M4)');
  assert.equal(lerAtribuicao(a, T0).codigo, undefined, 'o código do Maps não gruda no toque do anúncio');
  // e a visita direta (sem clique do Google nos dois lados) também não herda: toque diferente, código guardado só no seu
  const b = armazem();
  capturar(ctx(b, ''));
  await marca(ctx(b, '', {fetch: edge({code: 'M2PQ'})}));
  const lida = lerAtribuicao(b, T0);
  assert.equal(lida.codigo, 'M2PQ');
  assert.equal(lida.toque, TOQUE);
});

test('90 dias: vencido não volta (e a chegada seguinte nasce de novo)', async () => {
  const a = armazem();
  capturar(ctx(a, `?gclid=${CLIQUE}`));
  assert.ok(lerAtribuicao(a, T0 + 89 * DIA));
  assert.equal(lerAtribuicao(a, T0 + 91 * DIA), null);
  const f = edge({code: 'K7M4'});
  assert.equal(await marca({armazem: a, busca: '', agora: T0 + 91 * DIA, fetch: f}), '(via site)');
  assert.equal(f.chamadas.length, 0, 'sem registro vivo não há o que pedir');
  capturar(ctx(a, '', {agora: T0 + 91 * DIA}));
  assert.equal(lerAtribuicao(a, T0 + 91 * DIA).params.gclid, undefined);
});

test('captura: o toque é sorteado pelo kit (22 caracteres), a página vai sem query e a campanha é guardada', () => {
  const a = armazem();
  capturar({armazem: a, busca: '?utm_source=meta&utm_campaign=andro&x=1', agora: T0, pagina: '/andrologia?x=1'});
  const g = lerAtribuicao(a, T0);
  assert.match(g.toque, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(g.pagina, '/andrologia');
  assert.deepEqual(g.params, {utm_source: 'meta', utm_campaign: 'andro'});
  assert.equal(corpoDoPedido(CLIENTE_RIZZOOS, g).campanha, 'andro');
});

test('registro estragado no storage (toque ou página fora do formato) é descartado, o resto fica', () => {
  const a = armazem({[CHAVE_ATRIBUICAO]: JSON.stringify({params: {utm_source: 'gmb'}, capturedAt: T0, toque: 'curto', pagina: '/a?b=1', codigo: 'K0M4'})});
  const g = lerAtribuicao(a, T0);
  assert.deepEqual(g, {params: {utm_source: 'gmb'}, capturedAt: T0});
});

test('pedirCodigo: manda o corpo como veio e devolve só código no alfabeto', async () => {
  const corpo = {client: CLIENTE_RIZZOOS, origem: 'site', toque: TOQUE, clicked_at: T0};
  const f = edge({code: 'K7M4'});
  assert.equal(await pedirCodigo(corpo, {fetch: f}), 'K7M4');
  assert.deepEqual(f.chamadas[0].corpo, corpo);
  assert.equal(await pedirCodigo(corpo, {fetch: edge({code: 'k7m4'})}), null);
  assert.equal(await pedirCodigo(corpo), null, 'o fetch global do teste falha: nunca lança');
});

test('reescreverLink: sem ?text= entra a mensagem padrão + marca; com texto, o texto fica e a marca fecha; marca vazia não mexe', () => {
  const wa = 'https://wa.me/5521976219403';
  const dec = (h) => new URL(h).searchParams.get('text');
  assert.equal(dec(reescreverLink(wa, '(ref: K7M4)')), `${MENSAGEM_PADRAO}\n\n(ref: K7M4)`);
  assert.equal(dec(reescreverLink(`${wa}?text=Ol%C3%A1%20andrologia.`, '(via site)')), 'Olá andrologia.\n\n(via site)');
  assert.equal(reescreverLink(wa, ''), wa);
  assert.equal(reescreverLink(`${wa}?text=x`, ''), `${wa}?text=x`);
  // reaplicar parte sempre do original: nunca empilha marcas
  assert.equal(dec(reescreverLink(wa, '(via site)')), `${MENSAGEM_PADRAO}\n\n(via site)`);
  assert.ok(reescreverLink(wa, ANUNCIO).startsWith(`${wa}?text=`));
});
