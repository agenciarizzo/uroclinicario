/**
 * Entrada do navegador: vira `assets/origem.js` (IIFE) por `node scripts/gerar-origem.mjs`. NÃO editar o gerado.
 * Carrega em toda página: captura a chegada e expõe `window.uroOrigem` pro degrau `/whatsapp` (única saída pro WhatsApp).
 */
import {comMarca} from './origemWhatsapp.ts';
import {CHAVE_ATRIBUICAO, type Armazem, type Contexto, capturar, marca} from './origemBrowser.ts';

declare const window: any;
declare const document: any;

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

const uroOrigem = {
  /** A marca da última linha da mensagem (`(ref: K7M4)`, `(via …)` ou `''`). Nunca lança. */
  marca: (): Promise<string> => marca(contexto()).catch(() => ''),
  /** O texto com a marca na última linha, depois de uma linha em branco. */
  comMarca: (texto: string): Promise<string> => uroOrigem.marca().then((m) => comMarca(texto, m)),
};
window.uroOrigem = uroOrigem;

try {
  capturar(contexto());
} catch {
  /* captura é conveniência: nunca derruba a página */
}

// Recusar com a página aberta: o que já estava guardado sai na hora (o gtag.js grava a escolha no mesmo clique).
try {
  document.addEventListener(
    'click',
    (e: any) => {
      const alvo = e && e.target && e.target.closest ? e.target.closest('#uro-cookies .uc-recusar') : null;
      if (!alvo) return;
      try {
        armazemLocal()?.removeItem(CHAVE_ATRIBUICAO);
      } catch {
        /* sem storage */
      }
    },
    true,
  );
} catch {
  /* sem DOM */
}
