// Portão de segurança do paciente. Roda no `npm run build`: se reprovar, o deploy não sobe.
// Cada item trava um aviso que já faltou no site (28/12/2026) ou uma frase que não pode voltar.
//
// Uso:
//   node scripts/seguranca-check.mjs              → confere as páginas
//   node scripts/seguranca-check.mjs --autoteste  → tira cada aviso e devolve cada frase, e exige reprovação
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));

// tem: precisa estar no texto da tela · naoTem: não pode estar no arquivo (tela, meta e JSON-LD)
const REGRAS = [
  { arq: 'ultrassom-peniano-doppler.html', tem: ['uma injeção que a provoca', 'passar de 3 a 4 horas', 'pronto-socorro', 'anemia falciforme'], naoTem: ['exame indolor e não invasivo', 'é indolor e não invasivo', 'indolor e não invasiva', 'estímulo específico'] },
  { arq: 'index.html', tem: ['Quando é caso de pronto-socorro?', 'dor forte e súbita no testículo', 'não conseguir urinar', 'cólica de rim com febre', 'não serve para emergência'], naoTem: [] },
  { arq: 'uro-oncologia.html', tem: ['Dor forte e súbita no testículo é diferente:', 'Sangue na urina precisa ser investigado logo'], naoTem: [] },
  { arq: 'holep.html', tem: ['Quais são os riscos da HoLEP?', 'não pare o remédio por conta própria'], naoTem: ['segura inclusive para quem usa anticoagulantes'] },
  { arq: 'videolaparoscopia.html', tem: ['nenhuma cirurgia é livre de risco'], naoTem: ['consolidada e segura'] },
  { arq: 'transplante-renal.html', tem: ['a doação é uma cirurgia, com riscos', 'remédios contra a rejeição são de uso permanente'], naoTem: ['vive normalmente com um único rim'] },
  { arq: 'cirurgia-robotica.html', tem: ['Toda cirurgia tem riscos'], naoTem: ['gera menos dor, menor risco de complicações'] },
];

const tela = (html) => html.replace(/<head[\s\S]*?<\/head>|<(script|style)[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');

function conferir(ler) {
  const erros = [];
  for (const { arq, tem, naoTem } of REGRAS) {
    const html = ler(arq);
    const texto = tela(html);
    for (const t of tem) if (!texto.includes(t)) erros.push(`${arq}: falta na tela "${t}"`);
    for (const t of naoTem) if (html.includes(t)) erros.push(`${arq}: voltou "${t}"`);
    if (tem.length && !/href="https:\/\/[^"]*(nhs\.uk|medlineplus|scielo|gov\.br|cochrane|msdmanuals)/.test(html)) erros.push(`${arq}: aviso sem fonte com link`);
  }
  return erros;
}

const doDisco = (arq) => readFileSync(new URL(arq, `file://${RAIZ}`), 'utf8');

if (process.argv.includes('--autoteste')) {
  let falhas = 0;
  let provas = 0;
  const provar = (nome, arq, mudar) => {
    provas++;
    const antes = doDisco(arq);
    const depois = mudar(antes);
    const pegou = depois !== antes && conferir((a) => (a === arq ? depois : doDisco(a))).length > 0;
    if (!pegou) { falhas++; console.log(`❌ ${nome}: PASSOU, o portão não pega isso`); }
  };
  for (const { arq, tem, naoTem } of REGRAS) {
    for (const t of tem) provar(`tirar "${t}" de ${arq}`, arq, (h) => h.replaceAll(t, ''));
    for (const t of naoTem) provar(`devolver "${t}" a ${arq}`, arq, (h) => h.replace('</body>', `<p>${t}</p></body>`));
    provar(`tirar as fontes de ${arq}`, arq, (h) => h.replace(/href="https:\/\/(?!wa\.me)[^"]*"/g, 'href="#"'));
  }
  if (conferir(doDisco).length) { falhas++; console.log('❌ páginas sem mutação reprovaram'); }
  console.log(falhas ? `[seguranca-check] ❌ ${falhas} de ${provas} provas falharam` : `[seguranca-check] ✅ ${provas} mutações, todas reprovadas; páginas do repo aprovadas`);
  process.exit(falhas ? 1 : 0);
}

const erros = conferir(doDisco);
if (erros.length) {
  console.error(`[seguranca-check] ❌ ${erros.length} problema(s):`);
  erros.forEach((e) => console.error(`  - ${e}`));
  process.exit(1);
}
console.log(`[seguranca-check] ✅ avisos de segurança no lugar em ${REGRAS.length} páginas`);
