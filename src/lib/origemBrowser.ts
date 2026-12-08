/**
 * A borda do navegador da origem do WhatsApp (rizzo-os → `docs/CRM_CODIGO_CURTO_MAPA.md` §5.8.2 e §5.8.4, linha UR).
 * O contrato (a marca, a regra de guarda) mora em `origemWhatsapp.ts`, cópia exata do kit: aqui ficam só o que o
 * navegador faz (ler a URL, guardar 90 dias, chamar a edge). Vira `assets/origem.js` por `scripts/gerar-origem.mjs`.
 *
 * v2 (rizzo-os → `docs/CODIGOS_SEMANA_CLIENTE_MAPA.md` §5.b): TODA origem pede código à edge, não só o Google.
 * - Captura em TODA página (`origemEntrada.ts` chama `capturar` ao carregar): último toque com sinal; sem sinal não apaga;
 *   a chegada guarda o `toque` (id aleatório) e a `pagina`, e a visita direta nasce como registro `site`.
 * - Quem clicou em Recusar (`site:consentimento` = `recusado`, o aviso do `assets/gtag.js`) não tem captura, leitura
 *   nem chamada à edge, e o que estava guardado sai: a mensagem vai `(via site)`. Sem escolha = opt-out da casa.
 * - A edge é chamada no contrato v2 (`corpoDoPedido`/`resolverMarca` do kit): o Google adianta o código ao carregar; as
 *   outras origens só no ponto de saída (clique no link wa.me ou envio do formulário), que é quando a pessoa chega ao botão
 *   (I-I do mapa). Teto de 1,5 s; falha = o Google sem marca e as outras com a marca antiga `(via …)`, nunca o clique longo.
 */
import {
  type Atribuicao,
  type CorpoPedido,
  CODIGO_RE,
  PAGINA_RE,
  TOQUE_RE,
  comMarca,
  estaFresca,
  guardarAtribuicao,
  marcaFinal,
  mesmoToque,
  novoToque,
  origemDoToque,
  resolverMarca,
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
  /** v2: o toque novo desta chegada (só o teste passa; o site sorteia com `novoToque()`). */
  toque?: string | null;
  /** v2: o caminho desta página (`location.pathname`), pro registro da chegada. */
  pagina?: string;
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
    if (a.toque !== undefined && (typeof a.toque !== 'string' || !TOQUE_RE.test(a.toque))) delete a.toque;
    if (a.pagina !== undefined && (typeof a.pagina !== 'string' || !PAGINA_RE.test(a.pagina))) delete a.pagina;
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
  const toque = ctx.toque !== undefined ? ctx.toque : novoToque();
  const atual = guardarAtribuicao(anterior, chegadaDaBusca(ctx.busca), ctx.agora, {toque, pagina: ctx.pagina});
  if (!atual) {
    gravar(ctx.armazem, CHAVE_ATRIBUICAO, null);
    return null;
  }
  if (atual !== anterior) gravar(ctx.armazem, CHAVE_ATRIBUICAO, JSON.stringify(atual));
  return atual;
}

/**
 * Pede o código à edge com o corpo v2 (`corpoDoPedido`). Devolve o código, ou `null` em qualquer falha
 * (fora do ar, 4xx/5xx, resposta estranha, mais de 1,5 s): nunca lança.
 * `text/plain` de propósito: pedido "simples" pro navegador, sem preflight de CORS.
 */
export async function pedirCodigo(
  corpo: CorpoPedido,
  opcoes: {fetch?: typeof fetch; tempoMaximoMs?: number} = {},
): Promise<string | null> {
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
        body: JSON.stringify(corpo),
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
 * A marca da última linha da mensagem (`(ref: K7M4)` ou, com a edge fora, a antiga `(via …)`; o Google sem código
 * sai `''`), pelo contrato v2. Recusou o aviso: `(via site)` e zero leitura, zero chamada. Código já guardado: zero
 * chamada. Senão pede à edge e guarda o código ao lado do toque (mesma entrada, mesma validade).
 * `soGoogle`: só o Google chama a edge (o código adiantado ao carregar a página); as outras origens devolvem a marca
 * antiga sem chamada, e o código delas nasce no ponto de saída.
 */
export async function marca(ctx: Contexto, opcoes: {soGoogle?: boolean} = {}): Promise<string> {
  if (consentimentoNegado(ctx.armazem)) return marcaFinal('site', null);
  const guardada = lerAtribuicao(ctx.armazem, ctx.agora);
  const {origem} = origemDoToque(guardada);
  if (opcoes.soGoogle && origem !== 'google_ads') return marcaFinal(origem, guardada?.codigo);
  const {marca: m, codigo} = await resolverMarca(CLIENTE_RIZZOOS, guardada, (corpo) =>
    pedirCodigo(corpo, {fetch: ctx.fetch, tempoMaximoMs: ctx.tempoMaximoMs}),
  );
  if (codigo && guardada && !guardada.codigo) {
    // Só grava se o guardado ainda é o MESMO toque (outra aba pode ter trocado) e a pessoa não recusou nesse meio-tempo.
    const agora = lerAtribuicao(ctx.armazem, ctx.agora);
    if (agora && mesmoToque(agora, guardada) && !consentimentoNegado(ctx.armazem)) {
      gravar(ctx.armazem, CHAVE_ATRIBUICAO, JSON.stringify({...agora, codigo}));
    }
  }
  return m;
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
