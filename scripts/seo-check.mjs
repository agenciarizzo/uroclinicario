// Portão de metadados do site (skill seo-manutencao §M-2, rizzo-os). Roda no `npm run build` da Vercel:
// se reprovar, o deploy não sobe.
//
// Em toda página .html servida (raiz e blog/):
//   1. <title> com no máximo 60 caracteres e <meta name="description"> com no máximo 155;
//   2. zero travessão e meia-risca (— –) no title, na description e no JSON-LD
//      (os <script type="application/ld+json"> da página e o JSON-LD que o assets/chrome.js injeta);
//   3. nenhum title repetido entre páginas;
//   4. exatamente 1 <h1>;
//   5. toda URL do sitemap.xml tem página (rewrite do vercel.json ou arquivo) e nenhuma página de
//      conteúdo fica fora do sitemap.
//
// Uso:
//   node scripts/seo-check.mjs              → confere a pasta do site
//   node scripts/seo-check.mjs --autoteste  → prova o portão por mutação: planta cada violação numa
//                                             cópia, exige reprovação, e exige aprovação da cópia limpa
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const TITULO_MAX = 60;
const DESCRICAO_MAX = 155;
const TRACO = /[—–]/;

function decodificar(s) {
  return s
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').trim();
}

function paginas(dir) {
  const raiz = readdirSync(dir).filter((n) => n.endsWith('.html')).map((n) => n);
  const blog = existsSync(join(dir, 'blog'))
    ? readdirSync(join(dir, 'blog')).filter((n) => n.endsWith('.html')).map((n) => `blog/${n}`)
    : [];
  return [...raiz, ...blog].sort();
}

export function conferir(dir) {
  const erros = [];
  const titulos = new Map();
  for (const arq of paginas(dir)) {
    const html = readFileSync(join(dir, arq), 'utf8');
    const t = html.match(/<title>([\s\S]*?)<\/title>/);
    const d = html.match(/<meta\s+name="description"\s+content="([^"]*)"/);
    if (!t) erros.push(`${arq}: sem <title>`);
    if (!d) erros.push(`${arq}: sem meta description`);
    const titulo = t ? decodificar(t[1]) : '';
    const descricao = d ? decodificar(d[1]) : '';
    if ([...titulo].length > TITULO_MAX) erros.push(`${arq}: title com ${[...titulo].length} caracteres (máx. ${TITULO_MAX}): "${titulo}"`);
    if ([...descricao].length > DESCRICAO_MAX) erros.push(`${arq}: description com ${[...descricao].length} caracteres (máx. ${DESCRICAO_MAX})`);
    if (TRACO.test(titulo)) erros.push(`${arq}: travessão no title`);
    if (TRACO.test(descricao)) erros.push(`${arq}: travessão na description`);
    for (const [, bloco] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
      const m = bloco.match(/.{0,30}[—–].{0,30}/);
      if (m) erros.push(`${arq}: travessão no JSON-LD: "…${m[0]}…"`);
      try { JSON.parse(bloco); } catch { erros.push(`${arq}: JSON-LD que não parseia`); }
    }
    const h1 = (html.match(/<h1[\s>]/g) || []).length;
    if (h1 !== 1) erros.push(`${arq}: ${h1} <h1> (precisa ser 1)`);
    if (titulo) {
      if (titulos.has(titulo)) erros.push(`${arq}: title repetido com ${titulos.get(titulo)}: "${titulo}"`);
      else titulos.set(titulo, arq);
    }
  }

  // JSON-LD injetado em toda página pelo chrome.js
  const chromeJs = join(dir, 'assets/chrome.js');
  if (existsSync(chromeJs)) {
    const js = readFileSync(chromeJs, 'utf8');
    const ini = js.indexOf('site-wide structured data');
    const fim = js.indexOf("type='application/ld+json'");
    if (ini < 0 || fim < 0) erros.push('assets/chrome.js: bloco de JSON-LD não encontrado (o portão precisa ser atualizado)');
    else {
      const m = js.slice(ini, fim).match(/.{0,30}[—–].{0,30}/);
      if (m) erros.push(`assets/chrome.js: travessão no JSON-LD: "…${m[0]}…"`);
    }
  }

  // sitemap × páginas
  const vercel = JSON.parse(readFileSync(join(dir, 'vercel.json'), 'utf8'));
  const rewrites = new Map((vercel.rewrites || []).map((r) => [r.source, r.destination.replace(/^\//, '')]));
  const sitemap = readFileSync(join(dir, 'sitemap.xml'), 'utf8');
  const noSitemap = new Set();
  for (const [, loc] of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const caminho = new URL(loc.trim()).pathname;
    const arq = caminho === '/' ? 'index.html' : rewrites.get(caminho);
    if (!arq || !existsSync(join(dir, arq))) erros.push(`sitemap: ${caminho} sem página`);
    else noSitemap.add(arq);
  }
  for (const arq of paginas(dir)) {
    const html = readFileSync(join(dir, arq), 'utf8');
    const noindex = /<meta\s+name="robots"\s+content="[^"]*noindex/.test(html);
    if (!noindex && !noSitemap.has(arq)) erros.push(`${arq}: página indexável fora do sitemap.xml`);
    if (noindex && noSitemap.has(arq)) erros.push(`${arq}: noindex dentro do sitemap.xml`);
  }
  return { erros, total: paginas(dir).length };
}

function autoteste() {
  const casos = [
    ['title acima de 60', (d) => trocar(d, 'termos.html', /<title>[^<]*<\/title>/, `<title>${'x'.repeat(61)}</title>`)],
    ['description acima de 155', (d) => trocar(d, 'termos.html', /(<meta\s+name="description"\s+content=")[^"]*/, `$1${'x'.repeat(156)}`)],
    ['travessão no title', (d) => trocar(d, 'termos.html', /<title>/, '<title>— ')],
    ['travessão na description', (d) => trocar(d, 'termos.html', /(<meta\s+name="description"\s+content=")/, '$1– ')],
    ['travessão no JSON-LD da página', (d) => trocar(d, 'index.html', /("@context":"https:\/\/schema.org")/, '"x":"a — b",$1')],
    ['travessão no JSON-LD do chrome.js', (d) => trocar(d, 'assets/chrome.js', /"name":"UroClínica Rio",/, '"name":"UroClínica Rio — x",')],
    ['title repetido', (d) => trocar(d, 'cookies.html', /<title>[^<]*<\/title>/, readFileSync(join(d, 'termos.html'), 'utf8').match(/<title>[^<]*<\/title>/)[0])],
    ['dois h1', (d) => trocar(d, 'termos.html', /<\/h1>/, '</h1><h1>x</h1>')],
    ['página fora do sitemap', (d) => trocar(d, 'sitemap.xml', /<url>\s*<loc>https:\/\/uroclinicario\.com\.br\/termos<\/loc>[\s\S]*?<\/url>/, '')],
  ];
  let falhas = 0;
  for (const [nome, plantar] of casos) {
    const d = copia();
    plantar(d);
    const r = conferir(d);
    rmSync(d, { recursive: true, force: true });
    const ok = r.erros.length > 0;
    if (!ok) falhas++;
    console.log(`${ok ? '✅' : '❌'} mutação "${nome}": ${ok ? `reprovou (${r.erros[0]})` : 'PASSOU, o portão não pega isso'}`);
  }
  const d = copia();
  const limpo = conferir(d);
  rmSync(d, { recursive: true, force: true });
  if (limpo.erros.length) { falhas++; console.log(`❌ cópia limpa reprovou: ${limpo.erros[0]}`); }
  else console.log('✅ cópia limpa: aprovada');
  return falhas;
}

function copia() {
  const d = mkdtempSync(join(tmpdir(), 'seo-check-'));
  for (const n of readdirSync(RAIZ)) {
    if (n.endsWith('.html') || ['blog', 'assets', 'vercel.json', 'sitemap.xml'].includes(n)) {
      if (n === 'assets') cpSync(join(RAIZ, n, 'chrome.js'), join(d, n, 'chrome.js'));
      else cpSync(join(RAIZ, n), join(d, n), { recursive: true });
    }
  }
  return d;
}

function trocar(dir, arq, de, para) {
  const p = join(dir, arq);
  const s = readFileSync(p, 'utf8');
  const n = s.replace(de, para);
  if (n === s) throw new Error(`autoteste: a mutação não casou em ${arq} (${de})`);
  writeFileSync(p, n);
}

if (process.argv.includes('--autoteste')) {
  const falhas = autoteste();
  process.exit(falhas ? 1 : 0);
} else {
  const { erros, total } = conferir(RAIZ);
  if (erros.length) {
    console.error(`[seo-check] ❌ ${erros.length} problema(s) em ${total} páginas:`);
    erros.forEach((e) => console.error(`  - ${e}`));
    process.exit(1);
  }
  console.log(`[seo-check] ✅ ${total} páginas: title ≤ ${TITULO_MAX}, description ≤ ${DESCRICAO_MAX}, zero travessão em title/description/JSON-LD, title único, 1 h1, sitemap = páginas indexáveis.`);
}
