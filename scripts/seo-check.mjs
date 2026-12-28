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
//      conteúdo fica fora do sitemap;
//   6. nenhum bloco sazonal com data vencida (a faixa do Novembro Azul saiu em 28/12/2026);
//   7. zero travessão em og:, twitter:, alt, title e no sitemap.xml, e o texto visível não passa do teto
//      congelado em TRACO_VISIVEL_MAX (dívida K-01 do PARKING.md: só pode cair);
//   8. a prévia do link (og:image) existe no repo, tem 1200x630 e declara largura e altura;
//   9. a pergunta e a resposta do FAQPage são as mesmas da tela (só a pontuação pode mudar);
//  10. nenhum link interno para .html que o vercel.json não redirecione (a página abriria em 2 endereços);
//  11. nenhuma promessa ou superlativo já retirado volta (PROMESSA);
//  12. o material interno (CLAUDE.md, PARKING.md, brand.md) segue no .vercelignore.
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
const TRACO_VISIVEL_MAX = 112;
const SAZONAL = /Novembro Azul|novembro-azul|Outubro Rosa|Date\.UTC\(\s*20\d\d/i;
const PROMESSA = /resultados superiores|tratamento definitivo|forma definitiva pela|máxima (segurança|precisão)|mais avançado na medicina|especialistas? em próstata|garantir o melhor resultado/i;
const INTERNOS = ['CLAUDE.md', 'PARKING.md', 'brand.md'];

const semMarca = (s) => decodificar(s.replace(/<[^>]+>/g, ''));
const soLetras = (s) => semMarca(s).toLowerCase().replace(/(\d)\s*–\s*(\d)/g, '$1 a $2').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Largura e altura de um JPEG, lidas do cabeçalho do arquivo. */
function medidaJpeg(arq) {
  const b = readFileSync(arq);
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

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
  const vercel = JSON.parse(readFileSync(join(dir, 'vercel.json'), 'utf8'));
  const redirecionados = new Set((vercel.redirects || []).map((r) => r.source));
  let tracosVisiveis = 0;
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
    if (SAZONAL.test(html)) erros.push(`${arq}: bloco sazonal com data (faixa vencida sai do código)`);
    for (const [tag] of html.matchAll(/<meta[^>]*(?:og:|twitter:)[^>]*>/g)) if (TRACO.test(tag)) erros.push(`${arq}: travessão na prévia do link: ${tag}`);
    for (const [attr] of html.matchAll(/\s(?:alt|title|aria-label)="[^"]*"/g)) if (TRACO.test(attr)) erros.push(`${arq}: travessão em${attr}`);
    const corpo = html.slice(html.indexOf('<body')).replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, '');
    const visivel = semMarca(corpo);
    tracosVisiveis += (visivel.match(/[—–]/g) || []).length;
    const semKeywords = html.replace(/<meta name="keywords"[^>]*>/g, '');
    const promessa = semKeywords.match(PROMESSA);
    if (promessa) erros.push(`${arq}: promessa ou superlativo: "${promessa[0]}"`);

    const og = html.match(/<meta property="og:image" content="https:\/\/uroclinicario\.com\.br\/([^"]+)"/);
    const ogArq = og && join(dir, og[1]);
    if (!og || !existsSync(ogArq)) erros.push(`${arq}: og:image sem arquivo no repo`);
    else {
      const m = medidaJpeg(ogArq);
      if (!m || m[0] !== 1200 || m[1] !== 630) erros.push(`${arq}: og:image ${og[1]} com ${m ? m.join('x') : 'medida desconhecida'} (precisa ser 1200x630)`);
      if (!/og:image:width" content="1200"/.test(html) || !/og:image:height" content="630"/.test(html)) erros.push(`${arq}: og:image sem largura e altura declaradas`);
    }

    const tela = [...html.matchAll(/<button class="faq-q"[^>]*>([\s\S]*?)<span class="fi">[\s\S]*?<\/button><div class="faq-a">([\s\S]*?)<\/div>/g)].map((m) => [m[1], m[2]]);
    const dados = [];
    for (const [, bloco] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
      let j = null;
      try { j = JSON.parse(bloco); } catch { continue; }
      for (const n of j['@graph'] || [j]) if (n['@type'] === 'FAQPage') dados.push(...n.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]));
    }
    if (dados.length && dados.length !== tela.length) erros.push(`${arq}: FAQPage com ${dados.length} perguntas e a tela com ${tela.length}`);
    else dados.forEach((d, i) => { if (soLetras(d[0]) !== soLetras(tela[i][0]) || soLetras(d[1]) !== soLetras(tela[i][1])) erros.push(`${arq}: FAQPage diferente da tela em "${d[0]}"`); });

    for (const [, h] of html.matchAll(/href="\/?([a-z0-9/-]+\.html)(?:#[^"]*)?"/g)) if (!redirecionados.has(`/${h}`)) erros.push(`${arq}: link para /${h}, que o vercel.json não redireciona`);
    if (titulo) {
      if (titulos.has(titulo)) erros.push(`${arq}: title repetido com ${titulos.get(titulo)}: "${titulo}"`);
      else titulos.set(titulo, arq);
    }
  }

  if (tracosVisiveis > TRACO_VISIVEL_MAX) erros.push(`${tracosVisiveis} travessões no texto visível (teto ${TRACO_VISIVEL_MAX}, dívida K-01: só pode cair)`);
  const ignorados = existsSync(join(dir, '.vercelignore')) ? readFileSync(join(dir, '.vercelignore'), 'utf8').split('\n').map((l) => l.trim()) : [];
  for (const n of INTERNOS) if (!ignorados.includes(n)) erros.push(`.vercelignore: ${n} iria para o site publicado`);

  // JSON-LD injetado em toda página pelo chrome.js
  const chromeJs = join(dir, 'assets/chrome.js');
  if (existsSync(chromeJs)) {
    const js = readFileSync(chromeJs, 'utf8');
    const ini = js.indexOf('site-wide structured data');
    const fim = js.indexOf("type='application/ld+json'");
    if (ini < 0 || fim < 0) erros.push('assets/chrome.js: bloco de JSON-LD não encontrado (o portão precisa ser atualizado)');
    else {
      for (const [, h] of js.matchAll(/'\/?([a-z0-9-]+\.html)(?:#[^']*)?'/g)) if (!redirecionados.has(`/${h}`)) erros.push(`assets/chrome.js: link para /${h}, que o vercel.json não redireciona`);
      const m = js.slice(ini, fim).match(/.{0,30}[—–].{0,30}/);
      if (m) erros.push(`assets/chrome.js: travessão no JSON-LD: "…${m[0]}…"`);
    }
  }

  // sitemap × páginas
  const rewrites = new Map((vercel.rewrites || []).map((r) => [r.source, r.destination.replace(/^\//, '')]));
  const sitemap = readFileSync(join(dir, 'sitemap.xml'), 'utf8');
  if (TRACO.test(sitemap)) erros.push('sitemap.xml: travessão no texto');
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
    ['faixa sazonal vencida', (d) => trocar(d, 'termos.html', /<body[^>]*>/, '$&<!-- Novembro Azul 2026: faixa -->')],
    ['travessão no og:title', (d) => trocar(d, 'termos.html', /(property="og:title" content=")/, '$1a — b ')],
    ['travessão no alt', (d) => trocar(d, 'index.html', /alt="Consulta/, 'alt="a — b Consulta')],
    ['travessões acima do teto no texto visível', (d) => trocar(d, 'termos.html', /<\/h1>/, `${' —'.repeat(TRACO_VISIVEL_MAX + 1)}</h1>`)],
    ['travessão no sitemap', (d) => trocar(d, 'sitemap.xml', /<image:title>/, '<image:title>a — ')],
    ['og:image fora de 1200x630', (d) => trocar(d, 'holep.html', /assets\/og\/holep\.jpg/, 'assets/dr-diego-perdigao.jpg')],
    ['og:image sem arquivo', (d) => trocar(d, 'holep.html', /assets\/og\/holep\.jpg/, 'assets/og/nao-existe.jpg')],
    ['og:image sem medida', (d) => trocar(d, 'holep.html', /<meta property="og:image:width"[^>]*>/, '')],
    ['resposta da tela diferente do FAQPage', (d) => trocar(d, 'holep.html', /(<div class="faq-a"><p>)/, '$1Outra resposta. ')],
    ['pergunta só na tela', (d) => trocar(d, 'holep.html', /(<div class="faq-item">[\s\S]*?<\/div><\/div>)/, '$1$1')],
    ['link .html sem redirect na página', (d) => trocar(d, 'andrologia.html', /href="\/estetica-peniana"/, 'href="estetica-peniana.html"')],
    ['link .html sem redirect no menu', (d) => trocar(d, 'assets/chrome.js', /'\/estetica-peniana'/, "'estetica-peniana.html'")],
    ['promessa de volta', (d) => trocar(d, 'holep.html', /um tratamento minimamente invasivo/, 'o tratamento definitivo')],
    ['material interno publicado', (d) => trocar(d, '.vercelignore', /^PARKING\.md$/m, '')],
    ['página fora do sitemap', (d) => trocar(d, 'sitemap.xml', /<url>\s*<loc>https:\/\/uroclinicario\.com\.br\/termos<\/loc>[\s\S]*?<\/url>/, '')],
  ];
  let falhas = 0;
  const base = conferir(RAIZ).erros.length;
  for (const [nome, plantar] of casos) {
    const d = copia();
    plantar(d);
    const r = conferir(d);
    rmSync(d, { recursive: true, force: true });
    const ok = r.erros.length > base; // conta só o erro plantado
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
    if (n.endsWith('.html') || ['blog', 'assets', 'vercel.json', 'sitemap.xml', '.vercelignore'].includes(n)) {
      if (n === 'assets') for (const a of ['chrome.js', 'og', 'og-uroclinica.jpg', 'dr-diego-perdigao.jpg', 'aquarela']) cpSync(join(RAIZ, n, a), join(d, n, a), { recursive: true });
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
  console.log(`[seo-check] ✅ ${total} páginas: title ≤ ${TITULO_MAX}, description ≤ ${DESCRICAO_MAX}, zero travessão em title/description/prévia/alt/JSON-LD, title único, 1 h1, prévia 1200x630, FAQ igual à tela, sem faixa vencida, sitemap = páginas indexáveis.`);
}
