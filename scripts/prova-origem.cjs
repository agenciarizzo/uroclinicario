#!/usr/bin/env node
/**
 * Prova A4 do código curto + marca de origem, contrato v2 (rizzo-os `docs/CODIGOS_SEMANA_CLIENTE_MAPA.md` §5.b: toda origem
 * pede código; o Google ao carregar, as outras no clique). Base: `docs/CRM_CODIGO_CURTO_MAPA.md` §5.8.5. Chromium de verdade, contexto
 * limpo por caso, a saída pro WhatsApp INTERCEPTADA (o WhatsApp nunca abre) e a edge `crm-click-ref` SIMULADA (a real só
 * aceita cliente com `short_ref`). Serve a pasta com `npx serve` usando as MESMAS regras do vercel.json (rewrites,
 * redirects, trailingSlash). Confere o href FINAL de todo link `wa.me` da página (o `assets/origem.js` reescreve o `text`) e a
 * mensagem que chega ao `wa.me` no clique: o texto que o site já escrevia + a marca. E que o ouvinte do `assets/gtag.js`
 * (conversão do Ads/GA4, que reconhece o botão por `wa.me`) continua disparando no clique.
 *
 *   NODE_PATH=<pasta com playwright>/node_modules node scripts/prova-origem.cjs [URL-base]
 *
 * Sem URL-base, serve a pasta local. Com URL-base (um preview), prova nele (a edge continua simulada).
 */
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const {chromium} = require('playwright');

const RAIZ = path.resolve(__dirname, '..');
const PORTA = Number(process.env.PORTA) || 4173;
const CLIQUE = 'TESTEURprod0000000000001';
const CLIQUE2 = 'TESTEURprod0000000000002';
const PADRAO = 'Olá, gostaria de agendar uma consulta na Uro Clínica Rio.';
let ultimosLinks = [];
let pedidosDoSite = [];
const ANUNCIO = '(via Instagram/Facebook – anúncio)';

function configServe() {
  const v = JSON.parse(fs.readFileSync(path.join(RAIZ, 'vercel.json'), 'utf8'));
  const cfg = {
    trailingSlash: v.trailingSlash,
    // o serve resolve `/` para `/index.html` antes de redirecionar e cairia no redirect `/index.html` → `/` (a Vercel não)
    redirects: v.redirects.filter((r) => r.source !== '/index.html').map((r) => ({source: r.source, destination: r.destination, type: r.statusCode || (r.permanent ? 308 : 307)})),
    rewrites: v.rewrites,
  };
  const arq = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'serve-ur-')), 'serve.json');
  fs.writeFileSync(arq, JSON.stringify(cfg));
  return arq;
}

function esperarServidor(base, tentativas = 60) {
  return new Promise((resolve, reject) => {
    const tenta = (n) => {
      http.get(base + '/', (r) => { r.resume(); resolve(); }).on('error', () => {
        if (n <= 0) reject(new Error('servidor não subiu'));
        else setTimeout(() => tenta(n - 1), 500);
      });
    };
    tenta(tentativas);
  });
}

const edgeOk = (code) => ({status: 200, corpo: {code}});
const EDGE = {
  ok: edgeOk('K7M4'),
  fora: {status: 503, corpo: {}},
  limite: {status: 429, corpo: {}},
  lenta: {status: 200, corpo: {code: 'K7M4'}, atrasoMs: 2500},
  alfabeto: edgeOk('K0M4'),
};

/** Um caso: contexto limpo, edge simulada, WhatsApp interceptado. `passos(ctx)` navega e clica; devolve a mensagem final. */
async function caso(browser, base, {edge = EDGE.ok, preConsentimento, passos}) {
  const ctx = await browser.newContext({viewport: {width: 1280, height: 900}});
  const chamadas = [];
  const saidas = [];
  if (preConsentimento) await ctx.addInitScript((v) => { try { localStorage.setItem('site:consentimento', v); } catch (e) {} }, preConsentimento);
  await ctx.route(/googletagmanager\.com|google-analytics\.com|doubleclick\.net|fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await ctx.route('**/functions/v1/crm-click-ref', async (r) => {
    chamadas.push(JSON.parse(r.request().postData() || '{}'));
    if (edge.atrasoMs) await new Promise((res) => setTimeout(res, edge.atrasoMs));
    await r.fulfill({status: edge.status, contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: JSON.stringify(edge.corpo)});
  });
  await ctx.route(/^https:\/\/(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)\//, async (r) => {
    saidas.push(r.request().url());
    await r.fulfill({status: 200, contentType: 'text/html', body: '<!doctype html><title>wa</title>'});
  });
  ultimosLinks = [];
  pedidosDoSite = [];
  ctx.on('request', (rq) => { if (rq.url().startsWith(base)) pedidosDoSite.push(rq.url()); });
  const page = await ctx.newPage();
  const t0 = Date.now();
  try {
    await passos({ctx, page, base});
    // espera a saída (ou o fim do prazo): o degrau sai em 0,6 s, até ~2 s com a edge lenta
    const limite = Date.now() + 6000;
    while (!saidas.length && Date.now() < limite) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 300));
  } finally {
    await ctx.close();
  }
  const url = saidas[0] ? new URL(saidas[0]) : null;
  return {texto: url ? url.searchParams.get('text') : null, chamadas, saidas, ms: Date.now() - t0, url: saidas[0] || '', links: ultimosLinks, pedidosDoSite};
}

/** Clica no 1º botão de WhatsApp visível da página; devolve quando o popup abriu. */
async function aguardarMarca(page) {
  await page.waitForSelector('html[data-uro-origem="pronto"]', {state: 'attached', timeout: 8000});
  ultimosLinks = await page.$$eval('a[href*="wa.me"]', (as) => as.map((a) => a.getAttribute('href')));
}
async function clicarWhats(page, ctx, seletor = 'a[href*="wa.me"]:visible') {
  await aguardarMarca(page);
  const alvo = page.locator(seletor).first();
  await alvo.waitFor({state: 'visible', timeout: 8000});
  const aberta = ctx.waitForEvent('page', {timeout: 8000});
  await alvo.click();
  return aberta;
}
const chegar = (caminho, seletor) => async ({ctx, page, base}) => {
  await page.goto(base + caminho, {waitUntil: 'domcontentloaded'});
  await clicarWhats(page, ctx, seletor);
};

function conferir(r, {marca, marcaCarga = marca, ref, origem, chamadasEsperadas, antes = PADRAO}) {
  const falhas = [];
  if (marca) {
    const esperado = `${antes}\n\n${marca}`;
    if (r.texto !== esperado) falhas.push(`mensagem ${JSON.stringify(r.texto)} != ${JSON.stringify(esperado)}`);
  } else if (r.texto !== null && r.texto !== antes) {
    falhas.push(`sem marca, mas a mensagem é ${JSON.stringify(r.texto)}`);
  }
  if (r.chamadas.length !== chamadasEsperadas) falhas.push(`${r.chamadas.length} chamada(s) à edge, esperado ${chamadasEsperadas}`);
  if (r.url.includes(CLIQUE) || r.url.includes(CLIQUE2) || /ref(%3A|:)(%20| )?(gclid|TESTE)/i.test(r.url)) falhas.push('clique longo na mensagem');
  if (ref && r.chamadas[0] && (r.chamadas[0].client !== '43020a1d-614a-4293-ae5a-de9ae06efe55' || r.chamadas[0].gclid !== ref)) falhas.push('corpo da edge errado');
  if (origem && r.chamadas.length) {
    const c = r.chamadas[r.chamadas.length - 1];
    if (c.origem !== origem) falhas.push(`origem do corpo ${c.origem} != ${origem}`);
    if (origem === 'google_ads' ? c.toque : (c.gclid || !/^[A-Za-z0-9_-]{22}$/.test(c.toque || ''))) falhas.push('corpo v2 fora do contrato (Google manda clique, as outras o toque)');
  }
  // o href FINAL de TODO link wa.me da página
  if (r.links && r.links.length) {
    for (const h of r.links) {
      const t = new URL(h).searchParams.get('text') || '';
      if (marcaCarga && !t.endsWith(`\n\n${marcaCarga}`)) falhas.push(`link sem a marca: ${h.slice(0, 90)}`);
      if (!marcaCarga && /\((ref:|via )/.test(t)) falhas.push(`link com marca indevida: ${h.slice(0, 90)}`);
      if (h.includes(CLIQUE) || h.includes(CLIQUE2)) falhas.push('clique longo em link');
    }
  } else if (!r.links || !r.links.length) falhas.push('nenhum link wa.me lido na página');
  return falhas;
}

async function main() {
  let base = process.argv[2];
  let servidor = null;
  if (!base) {
    base = `http://127.0.0.1:${PORTA}`;
    servidor = spawn('npx', ['--yes', 'serve@14.2.4', '-l', String(PORTA), '--no-clipboard', '--no-port-switching', '-c', configServe(), RAIZ], {stdio: 'ignore', detached: true});
    await esperarServidor(base);
  }
  const browser = await chromium.launch();
  const resultados = [];
  const rodar = async (nome, opcoes, esperado, extra) => {
    let falhas;
    try {
      const r = await caso(browser, base, opcoes);
      falhas = conferir(r, esperado);
      if (extra) falhas.push(...extra(r));
      resultados.push({nome, ok: !falhas.length, falhas, texto: r.texto});
    } catch (e) {
      resultados.push({nome, ok: false, falhas: [`exceção: ${e.message.split('\n')[0]}`], texto: null});
    }
  };

  const G = `/?gclid=${CLIQUE}`;
  await rodar('1. gclid + código K7M4 → (ref: K7M4)', {edge: EDGE.ok, passos: chegar(G)}, {marca: '(ref: K7M4)', ref: CLIQUE, chamadasEsperadas: 1});
  await rodar('2. gclid, edge 503 → sem marca', {edge: EDGE.fora, passos: chegar(G)}, {marca: '', chamadasEsperadas: 1});
  await rodar('3. gclid, edge 429 → sem marca', {edge: EDGE.limite, passos: chegar(G)}, {marca: '', chamadasEsperadas: 1});
  await rodar('4. gclid, edge lenta (2,5 s) → sem marca, sem esperar a edge', {edge: EDGE.lenta, passos: chegar(G)}, {marca: '', chamadasEsperadas: 1}, (r) => (r.ms < 6500 ? [] : [`demorou ${r.ms} ms`]));
  await rodar('5. gclid, código fora do alfabeto (K0M4) → sem marca', {edge: EDGE.alfabeto, passos: chegar(G)}, {marca: '', chamadasEsperadas: 1});
  await rodar('6. fbclid → no clique pede código (meta_ads, com toque); mensagem (ref); o link da carga ainda levava o anúncio', {passos: chegar('/?fbclid=IwAR0teste')}, {marca: '(ref: K7M4)', marcaCarga: ANUNCIO, origem: 'meta_ads', chamadasEsperadas: 1});
  await rodar('7. utm_source=meta → (ref) no clique, 1 chamada meta_ads', {passos: chegar('/?utm_source=meta&utm_medium=cpc&utm_campaign=andro')}, {marca: '(ref: K7M4)', marcaCarga: ANUNCIO, origem: 'meta_ads', chamadasEsperadas: 1}, (r) => (r.chamadas[0] && r.chamadas[0].campanha === 'andro' ? [] : ['utm_campaign não foi no corpo']));
  await rodar('8. instagram + bio + fbclid → (ref), origem instagram', {passos: chegar('/?utm_source=instagram&utm_medium=bio&fbclid=IwAR0teste')}, {marca: '(ref: K7M4)', marcaCarga: '(via Instagram)', origem: 'instagram', chamadasEsperadas: 1});
  await rodar('9. utm_source=gmb → (ref), origem google_maps', {passos: chegar('/?utm_source=gmb')}, {marca: '(ref: K7M4)', marcaCarga: '(via Google Maps)', origem: 'google_maps', chamadasEsperadas: 1});
  await rodar('10. direta → (ref), origem site (a chamada só nasce no clique)', {passos: chegar('/')}, {marca: '(ref: K7M4)', marcaCarga: '(via site)', origem: 'site', chamadasEsperadas: 1});
  await rodar('10b. direta, edge 503 → (via site)', {edge: EDGE.fora, passos: chegar('/')}, {marca: '(via site)', chamadasEsperadas: 1});
  await rodar('10c. fbclid, edge 503 → (via anúncio)', {edge: EDGE.fora, passos: chegar('/?fbclid=IwAR0teste')}, {marca: ANUNCIO, chamadasEsperadas: 1});
  await rodar('10d. gmb, edge lenta (2,5 s) → (via Google Maps), sem esperar a edge toda', {edge: EDGE.lenta, passos: chegar('/?utm_source=gmb')}, {marca: '(via Google Maps)', chamadasEsperadas: 1}, (r) => (r.ms < 6500 ? [] : [`demorou ${r.ms} ms`]));
  await rodar('11a. Recusar já escolhido + gclid → (via site), 0 chamada', {preConsentimento: 'recusado', passos: chegar(G)}, {marca: '(via site)', chamadasEsperadas: 0}, undefined);
  await rodar('11a2. Recusar já escolhido, direta → (via site), 0 chamada (nem no clique)', {preConsentimento: 'recusado', passos: chegar('/')}, {marca: '(via site)', chamadasEsperadas: 0});
  await rodar('11b. gclid e Recusar no aviso, na mesma visita → links viram (via site), nada guardado (a chamada da chegada já tinha saído)', {
    passos: async ({ctx, page, base: b}) => {
      await page.goto(b + G, {waitUntil: 'domcontentloaded'});
      await aguardarMarca(page);
      await page.locator('#uro-cookies .uc-recusar').click({timeout: 8000});
      const guardado = await page.evaluate(() => localStorage.getItem('uro:origem:v1'));
      if (guardado) throw new Error('ficou atribuição guardada depois do Recusar');
      await page.waitForTimeout(150);
      await clicarWhats(page, ctx);
    },
  }, {marca: '(via site)', chamadasEsperadas: 1});
  await rodar('12. gclid depois bio → a bio pede o código dela no clique (2 chamadas: Google na 1ª chegada, instagram no clique)', {
    passos: async ({ctx, page, base: b}) => {
      await page.goto(b + G, {waitUntil: 'domcontentloaded'});
      await page.goto(b + '/?utm_source=instagram&utm_medium=bio', {waitUntil: 'domcontentloaded'});
      await clicarWhats(page, ctx);
    },
  }, {marca: '(ref: K7M4)', marcaCarga: '(via Instagram)', origem: 'instagram', chamadasEsperadas: 2});
  await rodar('13. gclid depois direta → segue o clique e o código, 1 chamada', {
    passos: async ({ctx, page, base: b}) => {
      await page.goto(b + G, {waitUntil: 'domcontentloaded'});
      await page.goto(b + '/sobre-nos', {waitUntil: 'domcontentloaded'});
      await clicarWhats(page, ctx);
    },
  }, {marca: '(ref: K7M4)', ref: CLIQUE, chamadasEsperadas: 1});
  // ⚖️ Era "o código pedido no mouse em cima vale na 2ª página": passar o mouse não pede mais código (código sem clique
  // vira linha fantasma na lista da semana, CODIGOS_SEMANA_CLIENTE_MAPA §7.7). Agora: o mouse em cima não chama a edge,
  // a 2ª página carrega com a marca do anúncio e o código nasce no clique, 1 chamada só no total.
  await rodar('13b. fbclid, mouse em cima na 1ª página e clique na 2ª → o código nasce no clique: 1 chamada só no total', {
    passos: async ({ctx, page, base: b}) => {
      await page.goto(b + '/?fbclid=IwAR0teste', {waitUntil: 'domcontentloaded'});
      await page.locator('a[href*="wa.me"]:visible').first().hover();
      await page.waitForTimeout(600);
      await page.goto(b + '/sobre-nos', {waitUntil: 'domcontentloaded'});
      await clicarWhats(page, ctx);
    },
  }, {marca: '(ref: K7M4)', marcaCarga: ANUNCIO, origem: 'meta_ads', chamadasEsperadas: 1});
  await rodar('14. página interna (andrologia): o texto de antes não muda', {passos: chegar('/andrologia?utm_source=gmb', 'a[href*="wa.me"][href*="de%20andrologia%20na"]:visible')}, {marca: '(ref: K7M4)', marcaCarga: '(via Google Maps)', origem: 'google_maps', chamadasEsperadas: 1, antes: 'Olá, gostaria de agendar uma consulta de andrologia na UroClínica Rio.'});
  await rodar('15. página do blog (base href): links reescritos', {passos: chegar('/blog/vasectomia-como-e-o-procedimento')}, {marca: '(ref: K7M4)', marcaCarga: '(via site)', origem: 'site', chamadasEsperadas: 1, antes: PADRAO});

  // 16. formulário de contato: o texto do paciente vai inteiro e a marca fecha a mensagem
  await rodar('16. formulário de contato → direto ao wa.me, texto do paciente + marca, nada pessoal em URL do site', {
    edge: EDGE.ok,
    passos: async ({ctx, page, base: b}) => {
      await page.goto(b + `/entre-em-contato?gclid=${CLIQUE2}`, {waitUntil: 'domcontentloaded'});
      await aguardarMarca(page);
      await page.fill('form [name=nome]', 'Maria Teste');
      await page.fill('form [name=tel]', '(21) 99999-0000');
      await page.fill('form [name=msg]', 'Quero marcar uma consulta.');
      const aberta = ctx.waitForEvent('page', {timeout: 8000});
      await page.locator('form button[type=submit]').click();
      await aberta;
    },
  }, {marca: '(ref: K7M4)', ref: CLIQUE2, origem: 'google_ads', chamadasEsperadas: 1, antes: 'Olá! Meu nome é Maria Teste. Quero marcar uma consulta. (Telefone: (21) 99999-0000)'},
  (r) => (r.pedidosDoSite.some((u) => /Maria|99999/.test(decodeURIComponent(u))) ? ['dado pessoal em URL do site'] : []));

  // 17. o ouvinte do gtag.js (conversão do Ads/GA4) continua recebendo o clique no link wa.me: o origem.js não o impede
  {
    const nome = '17. clique no link wa.me ainda dispara o gtag.js (agendamento_whatsapp + conversão do Ads)';
    const ctx = await browser.newContext({viewport: {width: 1280, height: 900}});
    await ctx.route(/googletagmanager\.com|google-analytics\.com|doubleclick\.net|fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    await ctx.route(/^https:\/\/wa\.me\//, (r) => r.fulfill({status: 200, contentType: 'text/html', body: 'x'}));
    await ctx.route('**/functions/v1/crm-click-ref', (r) => r.fulfill({status: 200, contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: JSON.stringify({code: 'K7M4'})}));
    const page = await ctx.newPage();
    const falhas = [];
    await page.goto(base + '/?utm_source=gmb', {waitUntil: 'domcontentloaded'});
    await aguardarMarca(page);
    await page.evaluate(() => { window.__antes = (window.dataLayer || []).length; window.__defaultPrevented = null; document.addEventListener('click', (e) => { setTimeout(() => { window.__defaultPrevented = e.defaultPrevented; }, 0); }); });
    const aberta = ctx.waitForEvent('page', {timeout: 8000});
    await page.locator('a[href*="wa.me"]:visible').first().click();
    await aberta;
    await page.waitForTimeout(500);
    const dl = await page.evaluate(() => Array.from(window.dataLayer || []).slice(window.__antes).map((a) => Array.from(a)));
    const eventos = dl.filter((a) => a[0] === 'event');
    if (!eventos.some((a) => a[1] === 'agendamento_whatsapp')) falhas.push('GA4: sem agendamento_whatsapp no dataLayer');
    if (!eventos.some((a) => a[1] === 'conversion' && /^AW-620455971\//.test((a[2] || {}).send_to || ''))) falhas.push('Ads: sem a conversão AW-620455971/...');
    await ctx.close();
    resultados.push({nome, ok: !falhas.length, falhas, texto: null});
  }
  // 18. todas as páginas carregam o origem.js; o degrau sumiu (rota, rewrite, Disallow)
  {
    const nome = '18. as 22 páginas carregam assets/origem.js depois do gtag.js; sem degrau /whatsapp (arquivo, rewrite, Disallow)';
    const falhas = [];
    const paginas = [...fs.readdirSync(RAIZ).filter((f) => f.endsWith('.html')), ...fs.readdirSync(path.join(RAIZ, 'blog')).map((f) => 'blog/' + f)];
    for (const f of paginas) {
      const h = fs.readFileSync(path.join(RAIZ, f), 'utf8');
      const a = h.indexOf('assets/gtag.js');
      const b = h.indexOf('assets/origem.js');
      if (b < 0 || a < 0 || b < a) falhas.push(`${f}: origem.js ausente ou antes do gtag.js`);
    }
    if (paginas.length !== 22) falhas.push(`${paginas.length} páginas, esperado 22`);
    if (fs.existsSync(path.join(RAIZ, 'whatsapp.html'))) falhas.push('whatsapp.html existe');
    if (/whatsapp/.test(fs.readFileSync(path.join(RAIZ, 'vercel.json'), 'utf8'))) falhas.push('vercel.json cita whatsapp');
    if (/whatsapp/i.test(fs.readFileSync(path.join(RAIZ, 'robots.txt'), 'utf8'))) falhas.push('robots.txt cita whatsapp');
    resultados.push({nome, ok: !falhas.length, falhas, texto: null});
  }

  await browser.close();
  if (servidor) { try { process.kill(-servidor.pid); } catch (e) { servidor.kill(); } }
  let ok = 0;
  for (const r of resultados) {
    if (r.ok) ok += 1;
    console.log(`${r.ok ? 'OK  ' : 'FALHA'} ${r.nome}${r.texto ? `\n       mensagem: ${JSON.stringify(r.texto)}` : ''}`);
    for (const f of r.falhas) console.log(`       ✗ ${f}`);
  }
  console.log(`\nA4: ${ok}/${resultados.length} casos`);
  process.exit(ok === resultados.length ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
