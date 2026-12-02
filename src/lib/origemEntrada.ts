/**
 * Entrada do navegador: vira `assets/origem.js` (IIFE) por `node scripts/gerar-origem.mjs`. NÃO editar o gerado.
 * Carrega em toda página: captura a chegada, calcula a marca (no caso 1 pede o código à edge, teto 1,5 s) e REESCREVE o
 * `text` de todo `<a href*="wa.me">` com a marca na última linha. Não intercepta clique: o ouvinte do `assets/gtag.js`
 * (que reconhece o botão por `wa.me`) segue recebendo o clique. Antes da marca ficar pronta o link segue como no HTML.
 */
import {comMarca, marcaDeOrigem} from './origemWhatsapp.ts';
import {CHAVE_ATRIBUICAO, type Armazem, type Contexto, capturar, marca, reescreverLink} from './origemBrowser.ts';

declare const window: any;
declare const document: any;

const ORIG = 'data-uro-wa-original';

function armazemLocal(): Armazem | null {
  try {
    return window.localStorage as Armazem;
  } catch {
    return null;
  }
}

function contexto(): Contexto {
  return {armazem: armazemLocal(), busca: String(window.location.search || ''), agora: Date.now()};
}

let recusouAgora = false;
let emVoo: Promise<string> | null = null;
let marcaAtual = '';
let pronta = false;

/** A marca desta página: calculada uma vez (a edge não é chamada duas vezes); quem recusou na hora fica `(via site)`. */
function marcaUnica(): Promise<string> {
  if (recusouAgora) return Promise.resolve(marcaDeOrigem(null, null));
  if (!emVoo) emVoo = marca(contexto()).catch(() => '');
  return emVoo.then((m) => (recusouAgora ? marcaDeOrigem(null, null) : m));
}

function aplicar(): void {
  if (!marcaAtual || !document.querySelectorAll) return;
  const links = document.querySelectorAll('a[href*="wa.me"]');
  for (let i = 0; i < links.length; i++) {
    const a = links[i];
    if (a.hasAttribute('data-uro-wa-manual')) continue; // link que a página já montou com a marca (formulário de contato)
    let original = a.getAttribute(ORIG);
    if (original === null) {
      original = a.getAttribute('href') || '';
      a.setAttribute(ORIG, original);
    }
    const novo = reescreverLink(original, marcaAtual);
    if (a.getAttribute('href') !== novo) a.setAttribute('href', novo);
  }
}

function concluir(): void {
  aplicar();
  if (document.readyState !== 'loading') document.documentElement.setAttribute('data-uro-origem', 'pronto');
}

const uroOrigem = {
  /** A marca da última linha da mensagem (`(ref: K7M4)`, `(via …)` ou `''`). Nunca lança. */
  marca: (): Promise<string> => marcaUnica(),
  /** O texto com a marca na última linha, depois de uma linha em branco. */
  comMarca: (texto: string): Promise<string> => marcaUnica().then((m) => comMarca(texto, m)),
};
window.uroOrigem = uroOrigem;

try {
  capturar(contexto());
} catch {
  /* captura é conveniência: nunca derruba a página */
}

try {
  marcaUnica().then((m) => {
    marcaAtual = m;
    pronta = true;
    concluir();
  });
  // Links que o chrome.js injeta depois (e a página que ainda está sendo lida): reaplica quando o DOM cresce.
  if (typeof MutationObserver === 'function') {
    new MutationObserver(() => {
      if (pronta) aplicar();
    }).observe(document.documentElement, {childList: true, subtree: true});
  }
  document.addEventListener('DOMContentLoaded', () => {
    if (pronta) concluir();
  });
} catch {
  /* sem DOM: nada a reescrever */
}

// Recusar com a página aberta: o que estava guardado sai, e os links passam a `(via site)` (o gtag.js grava a escolha no
// mesmo clique). O ouvinte NÃO cancela nada: o clique segue pro gtag.js e pro aviso.
try {
  document.addEventListener(
    'click',
    (e: any) => {
      const alvo = e && e.target && e.target.closest ? e.target.closest('#uro-cookies .uc-recusar') : null;
      if (!alvo) return;
      recusouAgora = true;
      try {
        armazemLocal()?.removeItem(CHAVE_ATRIBUICAO);
      } catch {
        /* sem storage */
      }
      marcaAtual = marcaDeOrigem(null, null);
      if (pronta) aplicar();
    },
    true,
  );
} catch {
  /* sem DOM */
}
