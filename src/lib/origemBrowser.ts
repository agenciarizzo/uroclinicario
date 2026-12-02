/**
 * A borda do navegador da origem do WhatsApp (rizzo-os → `docs/CRM_CODIGO_CURTO_MAPA.md` §5.8.2 e §5.8.4, linha UR).
 * O contrato (a marca, a regra de guarda) mora em `origemWhatsapp.ts`, cópia exata do kit: aqui ficam só o que o
 * navegador faz (ler a URL, guardar 90 dias, chamar a edge). Vira `assets/origem.js` por `scripts/gerar-origem.mjs`.
 *
 * - Captura em TODA página (`origemEntrada.ts` chama `capturar` ao carregar): último toque com sinal; sem sinal não apaga.
 * - Quem clicou em Recusar (`site:consentimento` = `recusado`, o aviso do `assets/gtag.js`) não tem captura, leitura
 *   nem chamada à edge, e o que estava guardado sai: a mensagem vai `(via site)`. Sem escolha = opt-out da casa.
 * - A edge só é chamada no caso 1 (gclid/gbraid/wbraid). Teto de 1,5 s; qualquer falha = sem marca, nunca o clique longo.
 */
import {
  type Atribuicao,
  CODIGO_RE,
  cliqueDoGoogle,
  comMarca,
  estaFresca,
  guardarAtribuicao,
  marcaDeOrigem,
} from './origemWhatsapp.ts';

/** A UroClínica Rio no RizzoOS. Não é segredo: emitir código não revela nada (§2.3). */
export const CLIENTE_RIZZOOS = '43020a1d-614a-4293-ae5a-de9ae06efe55';
export const URL_CODIGO_CURTO = 'https://dpxcrdzgouqusvyqjivl.supabase.co/functions/v1/crm-click-ref';
/** Passou disso, a mensagem sai sem `(ref: …)`: o código não pode atrasar a saída pro WhatsApp. */
export const TEMPO_MAXIMO_CODIGO_MS = 1500;
export const CHAVE_ATRIBUICAO = 'uro:origem:v1';
/** A escolha do aviso de cookies do `assets/gtag.js` (`aceito` | `recusado`). */
export const CHAVE_CONSENTIMENTO = 'site:consentimento';

/** Só estes parâmetros da URL interessam à origem. */
const PARAMETROS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'utm_source', 'utm_medium', 'utm_campaign'];
/** O formato que a edge aceita: clique fora disso nem é pedido (ela devolveria 400). */
const CLIQUE_ACEITO_RE = /^[A-Za-z0-9_-]{20,512}$/;

export interface Armazem {
  getItem(chave: string): string | null;
  setItem(chave: string, valor: string): void;
  removeItem(chave: string): void;
}

export interface Contexto {
  armazem: Armazem | null;
  /** `location.search` da página (com o `?`). */
  busca: string;
  agora: number;
  fetch?: typeof fetch;
  tempoMaximoMs?: number;
}

function ler(armazem: Armazem | null, chave: string): string | null {
  try {
    return armazem ? armazem.getItem(chave) : null;
  } catch {
    return null;
  }
}

function gravar(armazem: Armazem | null, chave: string, valor: string | null): void {
  try {
    if (!armazem) return;
    if (valor === null) armazem.removeItem(chave);
    else armazem.setItem(chave, valor);
  } catch {
    /* sem storage: a origem vale só nesta página */
  }
}

/** Quem clicou em Recusar. Storage bloqueado ou sem escolha = não negado (opt-out da casa). */
export function consentimentoNegado(armazem: Armazem | null): boolean {
  return ler(armazem, CHAVE_CONSENTIMENTO) === 'recusado';
}

/** Os parâmetros de origem da URL desta chegada (só os que interessam, aparados e com teto de tamanho). */
export function chegadaDaBusca(busca: string): Record<string, string> {
  const saida: Record<string, string> = {};
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(busca);
  } catch {
    return saida;
  }
  for (const chave of PARAMETROS) {
    const valor = (params.get(chave) ?? '').trim().slice(0, 512);
    if (valor) saida[chave] = valor;
  }
  return saida;
}

/** O que está guardado e ainda vale (90 dias). Registro estranho ou vencido = nada. */
export function lerAtribuicao(armazem: Armazem | null, agora: number): Atribuicao | null {
  const bruto = ler(armazem, CHAVE_ATRIBUICAO);
  if (!bruto) return null;
  try {
    const a = JSON.parse(bruto) as Atribuicao;
    if (!a || typeof a !== 'object' || typeof a.capturedAt !== 'number' || !a.params || typeof a.params !== 'object') return null;
    if (a.codigo !== undefined && (typeof a.codigo !== 'string' || !CODIGO_RE.test(a.codigo))) delete a.codigo;
    return estaFresca(a, agora) ? a : null;
  } catch {
    return null;
  }
}

/**
 * Captura a chegada: último toque com sinal substitui o registro inteiro; sem sinal não apaga.
 * Recusou o aviso = nada capturado e o que havia sai. Devolve o que ficou guardado.
 */
export function capturar(ctx: Contexto): Atribuicao | null {
  if (consentimentoNegado(ctx.armazem)) {
    gravar(ctx.armazem, CHAVE_ATRIBUICAO, null);
    return null;
  }
  const anterior = lerAtribuicao(ctx.armazem, ctx.agora);
  const atual = guardarAtribuicao(anterior, chegadaDaBusca(ctx.busca), ctx.agora);
  if (!atual) {
    gravar(ctx.armazem, CHAVE_ATRIBUICAO, null);
    return null;
  }
  if (atual !== anterior) gravar(ctx.armazem, CHAVE_ATRIBUICAO, JSON.stringify(atual));
  return atual;
}

/**
 * Pede o código do clique à edge. Devolve o código, ou `null` em qualquer falha
 * (fora do ar, 4xx/5xx, resposta estranha, mais de 1,5 s): nunca lança.
 * `text/plain` de propósito: pedido "simples" pro navegador, sem preflight de CORS.
 */
export async function pedirCodigo(
  clique: string,
  clickedAt: number,
  opcoes: {fetch?: typeof fetch; tempoMaximoMs?: number} = {},
): Promise<string | null> {
  if (!CLIQUE_ACEITO_RE.test(clique)) return null;
  const buscar = opcoes.fetch ?? (typeof fetch === 'function' ? fetch : null);
  if (!buscar) return null;
  const controle = typeof AbortController === 'function' ? new AbortController() : null;
  const limite = opcoes.tempoMaximoMs ?? TEMPO_MAXIMO_CODIGO_MS;
  let prazo: ReturnType<typeof setTimeout> | undefined;
  try {
    // O prazo vale mesmo se o fetch ignorar o abort: a corrida garante o teto.
    const expirou = new Promise<null>((resolve) => {
      prazo = setTimeout(() => {
        if (controle) controle.abort();
        resolve(null);
      }, limite);
    });
    const pedido = (async () => {
      const resposta = await buscar(URL_CODIGO_CURTO, {
        method: 'POST',
        headers: {'Content-Type': 'text/plain'},
        body: JSON.stringify({client: CLIENTE_RIZZOOS, gclid: clique, clicked_at: clickedAt}),
        signal: controle ? controle.signal : undefined,
      });
      if (!resposta.ok) return null;
      const {code} = await resposta.json();
      return typeof code === 'string' && CODIGO_RE.test(code) ? code : null;
    })().catch(() => null);
    return await Promise.race([pedido, expirou]);
  } catch {
    return null;
  } finally {
    clearTimeout(prazo);
  }
}

/**
 * A marca da última linha da mensagem (`(ref: K7M4)`, `(via …)` ou `''`), pelo contrato do §5.8.2.
 * Recusou o aviso: `(via site)` e zero leitura, zero chamada. Clique do Google: reaproveita o código já guardado
 * ou pede à edge e guarda ao lado do clique (mesma entrada, mesma validade). Os outros casos: zero chamada.
 */
export async function marca(ctx: Contexto): Promise<string> {
  if (consentimentoNegado(ctx.armazem)) return marcaDeOrigem(null, null);
  const guardada = lerAtribuicao(ctx.armazem, ctx.agora);
  const clique = cliqueDoGoogle(guardada?.params);
  if (!guardada || !clique) return marcaDeOrigem(guardada, null);
  if (guardada.codigo) return marcaDeOrigem(guardada, guardada.codigo);
  const codigo = await pedirCodigo(clique, guardada.capturedAt, {fetch: ctx.fetch, tempoMaximoMs: ctx.tempoMaximoMs});
  if (!codigo) return marcaDeOrigem(guardada, null);
  // Só grava se o guardado ainda é o MESMO clique (outra aba pode ter trocado) e a pessoa não recusou nesse meio-tempo.
  const agora = lerAtribuicao(ctx.armazem, ctx.agora);
  if (agora && cliqueDoGoogle(agora.params) === clique && !consentimentoNegado(ctx.armazem)) {
    gravar(ctx.armazem, CHAVE_ATRIBUICAO, JSON.stringify({...agora, codigo}));
  }
  return marcaDeOrigem(guardada, codigo);
}

/** A mensagem padrão do site (a do `assets/chrome.js`): é o texto dos links de WhatsApp que não trazem `?text=`. */
export const MENSAGEM_PADRAO = 'Olá, gostaria de agendar uma consulta na Uro Clínica Rio.';

/**
 * O href de um link `wa.me` com a marca na última linha do `text` (depois de uma linha em branco). `href` é o ORIGINAL do
 * HTML (quem chama guarda e passa sempre ele, então reaplicar com outra marca nunca empilha marcas). Sem `?text=`, entra a
 * mensagem padrão do site. Marca vazia (clique do Google sem código) → o href como está. Os outros parâmetros ficam.
 */
export function reescreverLink(href: string, marca: string): string {
  if (!marca) return href;
  const corte = href.indexOf('#');
  const resto = corte < 0 ? href : href.slice(0, corte);
  const ancora = corte < 0 ? '' : href.slice(corte);
  const i = resto.indexOf('?');
  const base = i < 0 ? resto : resto.slice(0, i);
  const params = new URLSearchParams(i < 0 ? '' : resto.slice(i + 1));
  const original = params.get('text') || MENSAGEM_PADRAO;
  const outros: string[] = [];
  params.forEach((valor, chave) => {
    if (chave !== 'text') outros.push(`${encodeURIComponent(chave)}=${encodeURIComponent(valor)}`);
  });
  outros.push(`text=${encodeURIComponent(comMarca(original, marca))}`);
  return `${base}?${outros.join('&')}${ancora}`;
}
