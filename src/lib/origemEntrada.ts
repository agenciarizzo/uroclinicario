/**
 * Entrada do navegador: vira `assets/origem.js` (IIFE) por `node scripts/gerar-origem.mjs`. NÃO editar o gerado.
 * Carrega em toda página: captura a chegada (toque + página) e REESCREVE o `text` de todo `<a href*="wa.me">` com a marca
 * na última linha. Contrato v2 (rizzo-os `docs/CODIGOS_SEMANA_CLIENTE_MAPA.md` §5.b): o clique do Google adianta o código
 * ao carregar; as outras origens pedem o código no ponto de saída (quando a pessoa chega ao botão: passa o mouse, toca ou
 * clica no link wa.me, ou envia o formulário), e até lá o link leva a marca antiga `(via …)`. Se o clique sai antes do
 * código, o clique é segurado até 1,5 s (a aba abre já, no clique, sem bloqueio de pop-up) e a mensagem sai com o código.
 * O ouvinte do `assets/gtag.js` (que reconhece o botão por `wa.me`) segue recebendo o clique.
 */
import {marcaFinal, comMarca, corpoDoPedido, origemDoToque} from './origemWhatsapp.ts';
import {
  CHAVE_ATRIBUICAO,
  CLIENTE_RIZZOOS,
  type Armazem,
  type Contexto,
  capturar,
  consentimentoNegado,
  lerAtribuicao,
  marca,
  reescreverLink,
} from './origemBrowser.ts';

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
  return {
    armazem: armazemLocal(),
    busca: String(window.location.search || ''),
    agora: Date.now(),
    pagina: String(window.location.pathname || ''),
  };
}

let recusouAgora = false;
/** A marca com a chamada à edge, feita uma vez (a edge não é chamada duas vezes); quem recusou na hora fica `(via site)`. */
let emVoo: Promise<string> | null = null;
let completaPronta = false;
let marcaAtual = '';
let pronta = false;

function marcaCompleta(): Promise<string> {
  if (recusouAgora) return Promise.resolve(marcaFinal('site', null));
  if (!emVoo) {
    emVoo = marca(contexto()).catch(() => '');
    emVoo.then(() => {
      completaPronta = true;
    });
  }
  return emVoo.then((m) => {
    if (recusouAgora) return marcaFinal('site', null);
    marcaAtual = m;
    if (pronta) aplicar();
    return m;
  });
}

/** Falta pedir o código à edge pra esta pessoa? (há o que pedir, ainda não pediu, não recusou e não há código guardado) */
function faltaCodigo(): boolean {
  if (recusouAgora || completaPronta) return false;
  const a = lerAtribuicao(armazemLocal(), Date.now());
  if (!a || a.codigo || consentimentoNegado(armazemLocal())) return false;
  return corpoDoPedido(CLIENTE_RIZZOOS, a) !== null;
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
  marca: (): Promise<string> => marcaCompleta(),
  /** O texto com a marca na última linha, depois de uma linha em branco. */
  comMarca: (texto: string): Promise<string> => marcaCompleta().then((m) => comMarca(texto, m)),
};
window.uroOrigem = uroOrigem;

try {
  capturar(contexto());
} catch {
  /* captura é conveniência: nunca derruba a página */
}

try {
  // Ao carregar: o Google já pede o código (a chamada é a mesma que o ponto de saída reaproveita); as outras origens
  // ficam com a marca antiga, sem chamada.
  const guardada = lerAtribuicao(armazemLocal(), Date.now());
  const inicial =
    !recusouAgora && !consentimentoNegado(armazemLocal()) && guardada && origemDoToque(guardada).origem === 'google_ads'
      ? marcaCompleta()
      : marca(contexto(), {soGoogle: true}).catch(() => '');
  inicial.then((m) => {
    if (!marcaAtual || recusouAgora) marcaAtual = recusouAgora ? marcaFinal('site', null) : m;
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
      marcaAtual = marcaFinal('site', null);
      if (pronta) aplicar();
    },
    true,
  );
} catch {
  /* sem DOM */
}

const LINK_WA = 'a[href*="wa.me"]';
const linkWa = (e: any): any => {
  const a = e && e.target && e.target.closest ? e.target.closest(LINK_WA) : null;
  return a && !a.hasAttribute('data-uro-wa-manual') ? a : null;
};

// Intenção: a pessoa chegou ao botão (mouse em cima, toque, foco). Pede o código já, pra ele estar pronto no clique.
try {
  for (const tipo of ['pointerdown', 'touchstart', 'mouseover', 'focusin']) {
    document.addEventListener(
      tipo,
      (e: any) => {
        try {
          if (linkWa(e) && faltaCodigo()) void marcaCompleta();
        } catch {
          /* intenção é adiantamento: nunca derruba nada */
        }
      },
      {capture: true, passive: true},
    );
  }
} catch {
  /* sem DOM */
}

// O clique que sai antes do código: segura até 1,5 s (o teto da chamada), com a aba aberta no próprio clique (sem bloqueio
// de pop-up), e a mensagem vai com o código. Só o link que abre aba nova; clique com tecla/botão do meio segue como está
// (leva a marca antiga). Ouve em `window`, na subida: o ouvinte do `assets/gtag.js` e a medição automática do GA4 (clique
// de saída) rodam antes, no `document`, e veem o clique intacto; só depois o clique é segurado.
try {
  window.addEventListener(
    'click',
    (e: any) => {
      try {
        const a = linkWa(e);
        if (!a || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        if (a.getAttribute('target') !== '_blank' || !faltaCodigo()) return;
        e.preventDefault();
        const aba = window.open('about:blank', '_blank');
        let original = a.getAttribute(ORIG);
        if (original === null) {
          original = a.getAttribute('href') || '';
          a.setAttribute(ORIG, original);
        }
        const ir = (m: string): void => {
          const url = reescreverLink(original as string, m);
          try {
            if (aba && !aba.closed) {
              aba.opener = null;
              aba.location.href = url;
            } else window.open(url, '_blank');
          } catch {
            /* aba fechada no meio */
          }
        };
        marcaCompleta().then(ir, () => ir(''));
      } catch {
        /* nunca derruba o clique */
      }
    },
    false,
  );
} catch {
  /* sem DOM */
}
