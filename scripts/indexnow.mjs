// IndexNow: avisa ao Bing (que alimenta Copilot, DuckDuckGo, Yahoo e o ChatGPT Search), Yandex, Seznam e Naver
// que estas URLs mudaram (skill seo-manutencao §I e §M-2.7, rizzo-os; porte do scaffold/site-cliente/kit).
// O Google não usa IndexNow: lá vale o sitemap no Search Console.
//
// A chave NÃO é credencial: o protocolo exige que ela fique pública na raiz do site (`<32 hex>.txt`).
//
// Uso, DEPOIS do deploy de produção (o squash na `main` publica sozinho na Vercel), só com as URLs alteradas:
//   npm run indexnow -- https://uroclinicario.com.br/ https://uroclinicario.com.br/holep
//   npm run indexnow -- --seco <urls…>     → só mostra o que mandaria
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const SITE = 'https://uroclinicario.com.br';
const SECO = process.argv.includes('--seco');
const urlList = process.argv.slice(2).filter((a) => !a.startsWith('--'));

const chaves = readdirSync(RAIZ).filter((n) => /^[a-f0-9]{32}\.txt$/.test(n));
if (chaves.length !== 1) {
  console.error(`[indexnow] esperava 1 chave em <32 hex>.txt na raiz, achei ${chaves.length}.`);
  process.exit(1);
}
const chave = chaves[0].replace(/\.txt$/, '');
if (readFileSync(join(RAIZ, chaves[0]), 'utf8').trim() !== chave) {
  console.error('[indexnow] o conteúdo do .txt tem que ser a própria chave.');
  process.exit(1);
}
const host = new URL(SITE).host;
if (!urlList.length) {
  console.error('[indexnow] passe as URLs alteradas (só elas), ex.: npm run indexnow -- https://uroclinicario.com.br/holep');
  process.exit(1);
}
const fora = urlList.filter((u) => new URL(u).host !== host);
if (fora.length) {
  console.error(`[indexnow] URL fora de ${host}: ${fora.join(', ')}`);
  process.exit(1);
}

// As URLs têm de estar no sitemap de produção (nunca avisar URL que não é final).
const sm = await (await fetch(`${SITE}/sitemap.xml`)).text();
const doSitemap = new Set([...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim()));
const naoFinais = urlList.filter((u) => !doSitemap.has(u));
if (naoFinais.length) {
  console.error(`[indexnow] fora do sitemap de produção: ${naoFinais.join(', ')}`);
  process.exit(1);
}

const keyLocation = `${SITE}/${chave}.txt`;
const k = await fetch(keyLocation, { redirect: 'manual' });
const kTexto = k.status === 200 ? (await k.text()).trim() : '';
if (kTexto !== chave) {
  console.error(`[indexnow] ${keyLocation} respondeu ${k.status}. O deploy com a chave já subiu?`);
  process.exit(1);
}

console.log(`[indexnow] ${urlList.length} URL(s) de ${host}, chave em ${keyLocation}`);
urlList.forEach((u) => console.log(`  ${u}`));
if (SECO) {
  console.log('[indexnow] --seco: nada foi enviado.');
  process.exit(0);
}
const r = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host, key: chave, keyLocation, urlList }),
});
const corpo = (await r.text()).trim();
console.log(`[indexnow] api.indexnow.org respondeu ${r.status}${corpo ? `: ${corpo.slice(0, 200)}` : ''}`);
process.exit(r.status === 200 || r.status === 202 ? 0 : 1);
