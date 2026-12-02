#!/usr/bin/env node
/**
 * Prova A4 do código curto + marca de origem (rizzo-os `docs/CRM_CODIGO_CURTO_MAPA.md` §5.8.5): Chromium de verdade, contexto
 * limpo por caso, a saída pro WhatsApp INTERCEPTADA (o WhatsApp nunca abre) e a edge `crm-click-ref` SIMULADA (a real só
 * aceita cliente com `short_ref`). Serve a pasta com `npx serve` usando as MESMAS regras do vercel.json (rewrites,
 * redirects, trailingSlash). Confere a mensagem que chega ao `wa.me`: o texto que o site já escrevia + a marca.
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
const PORTA = 4173;
const CLIQUE = 'TESTEURprod0000000000001';
const CLIQUE2 = 'TESTEURprod0000000000002';
const PADRAO = 'Olá, gostaria de agendar uma consulta na Uro Clínica Rio.';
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
  return {texto: url ? url.searchParams.get('text') : null, chamadas, saidas, ms: Date.now() - t0, url: saidas[0] || ''};
}

/** Clica no 1º botão de WhatsApp visível da página; devolve quando o popup abriu. */
async function clicarWhats(page, ctx, seletor = 'a[href^="/whatsapp"]:visible') {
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

function conferir(r, {marca, ref, chamadasEsperadas, antes = PADRAO}) {
  const falhas = [];
  const esperado = marca ? `${antes}\n\n${marca}` : antes;
  if (r.texto !== esperado) falhas.push(`mensagem ${JSON.stringify(r.texto)} != ${JSON.stringify(esperado)}`);
  if (r.chamadas.length !== chamadasEsperadas) falhas.push(`${r.chamadas.length} chamada(s) à edge, esperado ${chamadasEsperadas}`);
  if (r.url.includes(CLIQUE) || r.url.includes(CLIQUE2) || /ref(%3A|:)(%20| )?(gclid|TESTE)/i.test(r.url)) falhas.push('clique longo na mensagem');
  if (ref && r.chamadas[0] && (r.chamadas[0].client !== '43020a1d-614a-4293-ae5a-de9ae06efe55' || r.chamadas[0].gclid !== ref)) falhas.push('corpo da edge errado');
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
  await rodar('6. fbclid → (via Instagram/Facebook – anúncio), 0 chamada', {passos: chegar('/?fbclid=IwAR0teste')}, {marca: ANUNCIO, chamadasEsperadas: 0});
  await rodar('7. utm_source=meta → anúncio, 0 chamada', {passos: chegar('/?utm_source=meta&utm_medium=cpc')}, {marca: ANUNCIO, chamadasEsperadas: 0});
  await rodar('8. instagram + bio + fbclid → (via Instagram), 0 chamada', {passos: chegar('/?utm_source=instagram&utm_medium=bio&fbclid=IwAR0teste')}, {marca: '(via Instagram)', chamadasEsperadas: 0});
  await rodar('9. utm_source=gmb → (via Google Maps), 0 chamada', {passos: chegar('/?utm_source=gmb')}, {marca: '(via Google Maps)', chamadasEsperadas: 0});
  await rodar('10. direta → (via site), 0 chamada', {passos: chegar('/')}, {marca: '(via site)', chamadasEsperadas: 0});
  await rodar('11a. Recusar já escolhido + gclid → (via site), 0 chamada', {preConsentimento: 'recusado', passos: chegar(G)}, {marca: '(via site)', chamadasEsperadas: 0}, undefined);
  await rodar('11b. gclid e Recusar no aviso, na mesma visita → (via site), 0 chamada, nada guardado', {
    passos: async ({ctx, page, base: b}) => {
      await page.goto(b + G, {waitUntil: 'domcontentloaded'});
      await page.locator('#uro-cookies .uc-recusar').click({timeout: 8000});
      const guardado = await page.evaluate(() => localStorage.getItem('uro:origem:v1'));
      if (guardado) throw new Error('ficou atribuição guardada depois do Recusar');
      await clicarWhats(page, ctx);
    },
  }, {marca: '(via site)', chamadasEsperadas: 0});
  await rodar('12. gclid depois bio → (via Instagram), 0 chamada', {
    passos: async ({ctx, page, base: b}) => {
      await page.goto(b + G, {waitUntil: 'domcontentloaded'});
      await page.goto(b + '/?utm_source=instagram&utm_medium=bio', {waitUntil: 'domcontentloaded'});
      await clicarWhats(page, ctx);
    },
  }, {marca: '(via Instagram)', chamadasEsperadas: 0});
  await rodar('13. gclid depois direta → segue (ref), 1 chamada', {
    passos: async ({ctx, page, base: b}) => {
      await page.goto(b + G, {waitUntil: 'domcontentloaded'});
      await page.goto(b + '/sobre-nos', {waitUntil: 'domcontentloaded'});
      await clicarWhats(page, ctx);
    },
  }, {marca: '(ref: K7M4)', ref: CLIQUE, chamadasEsperadas: 1});
  await rodar('14. página interna (andrologia): o texto de antes não muda', {passos: chegar('/andrologia?utm_source=gmb', 'a[href*="/whatsapp?m="][href*="de%20andrologia%20na"]:visible')}, {marca: '(via Google Maps)', chamadasEsperadas: 0, antes: 'Olá, gostaria de agendar uma consulta de andrologia na UroClínica Rio.'});
  await rodar('15. página do blog (base href): botão pelo degrau', {passos: chegar('/blog/vasectomia-como-e-o-procedimento')}, {marca: '(via site)', chamadasEsperadas: 0, antes: PADRAO});

  // 16. formulário de contato: o texto do paciente vai inteiro e a marca fecha a mensagem
  await rodar('16. formulário de contato → texto do paciente + marca', {
    edge: EDGE.ok,
    passos: async ({ctx, page, base: b}) => {
      await page.goto(b + `/entre-em-contato?gclid=${CLIQUE2}`, {waitUntil: 'domcontentloaded'});
      await page.fill('form [name=nome]', 'Maria Teste');
      await page.fill('form [name=tel]', '(21) 99999-0000');
      await page.fill('form [name=msg]', 'Quero marcar uma consulta.');
      const aberta = ctx.waitForEvent('page', {timeout: 8000});
      await page.locator('form button[type=submit]').click();
      await aberta;
    },
  }, {marca: '(ref: K7M4)', ref: CLIQUE2, chamadasEsperadas: 1, antes: 'Olá! Meu nome é Maria Teste. Quero marcar uma consulta. (Telefone: (21) 99999-0000)'});

  // 17. o degrau sem mensagem (link colado, recarga) não manda ninguém ao WhatsApp sozinho
  {
    const nome = '17. /whatsapp sem ?m= (link colado, recarga): mostra o botão, não sai sozinho';
    const r = await caso(browser, base, {passos: async ({page, base: b}) => { await page.goto(b + '/whatsapp', {waitUntil: 'domcontentloaded'}); await page.waitForTimeout(1500); }});
    resultados.push({nome, ok: r.saidas.length === 0, falhas: r.saidas.length ? ['saiu sozinho'] : [], texto: null});
  }
  // 18. o degrau não vaza a mensagem na URL depois de abrir (replaceState) nem expõe o número no HTML servido
  {
    const nome = '18. /whatsapp: URL limpa depois de ler ?m=, HTML servido sem o número nem link montado';
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await ctx.route(/^https:\/\/wa\.me\//, (r) => r.fulfill({status: 200, body: 'x'}));
    await page.goto(base + '/whatsapp?m=Ol%C3%A1%20Maria', {waitUntil: 'domcontentloaded'});
    const url = page.url();
    const html = await (await ctx.request.get(base + '/whatsapp')).text();
    const falhas = [];
    if (/[?&]m=/.test(url)) falhas.push(`URL ainda tem m: ${url}`);
    if (/5521976219403|976219403|wa\.me\/\+?\d/.test(html)) falhas.push('número ou link do WhatsApp já montado no HTML do degrau');
    const robots = await (await ctx.request.get(base + '/robots.txt')).text();
    if (!/Disallow: \/whatsapp/.test(robots)) falhas.push('robots.txt sem Disallow: /whatsapp');
    if (!/noindex/.test(html)) falhas.push('degrau sem noindex');
    const sitemap = await (await ctx.request.get(base + '/sitemap.xml')).text();
    if (/whatsapp/.test(sitemap)) falhas.push('degrau no sitemap');
    await ctx.close();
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
