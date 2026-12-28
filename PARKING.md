# PARKING · UroClínica Rio (UR)

> Itens que a manutenção de SEO (skill `seo-manutencao`, rizzo-os) não decidiu sozinha. Cada um com a recomendação já escrita.
> Aberto em 08/12/2026 na manutenção geral (§M). Medição em rizzo-os → `docs/UR_LANDING_ANDROLOGIA_MAPA.md` §9.

## [A-01] `www` redireciona com 307 (temporário), não 308
- **Estado:** `https://www.uroclinicario.com.br/` → **307** → apex; `http://www` → 308 → `https://www` → 307 (2 saltos). O Google mantém o `www` como página própria: de 01/11 a 07/12 ele levou 42 cliques e é quem aparece em 1º nas buscas de marca e de bairro ("urologista bonsucesso" posição 1,1), enquanto o apex fica em 7 a 9.
- **Por que não decidi:** é configuração de domínio na Vercel (projeto `ur`), que a skill não muda sem pedir (§G).
- **Minha recomendação:** Vercel › projeto `ur` › Domains › `www.uroclinicario.com.br` › redirect para `uroclinicario.com.br` com **308 Permanent**. Depois, reenviar a home no Search Console.
- **Custo de não decidir:** os sinais de marca seguem divididos entre dois hosts.
- **Prazo sugerido:** agora.

## [D-01] Currículo Lattes dos 4 médicos no `sameAs` ✅ fechado em 08/12
- **Decisão do Raphael (08/12, pela condutora):** Dr. Diego Perdigão, Dr. Pedro Boechat e Dr. João Boechat não têm Lattes; para o Dr. Gabriel Crelier, "não usar Lattes". Nenhum `sameAs` de Lattes nem link de Lattes no site. CRM e RQE seguem na tela e no `identifier` do JSON-LD.

## [H-01] WhatsApp direto em `wa.me`, com o número inteiro, em todo o site
- **Estado:** todo CTA (`index.html`, `chrome.js`, `origem.js`, `gtag.js` e as páginas internas) aponta para `https://wa.me/5521976219403`. Não existe a rota `/whatsapp/` (§H); o lead conta no evento `agendamento_whatsapp`, que é a conversão importada do Ads.
- **Lastro:** o #20 (05/12) manteve o `wa.me` de propósito: o `assets/gtag.js` reconhece o botão pelo `href` com `wa.me`, e a conversão "Whatsapp Botão" do Ads não pode cair.
- **Por que não decidi:** o porte do portão antirrobô muda como a conversão primária do Ads é contada (régua de 07/11, `ADS_CONVERSAO_HONESTA_MAPA.md` §3) e exige prova em produção com o contêiner real. É frente própria, não cabe na manutenção.
- **Minha recomendação:** conversa própria "UR · Site · WhatsApp antirrobô", porte do molde pré-renderizado (`agenciarizzo/VO`), com `leadNoClique` (1 `generate_lead` por sessão) e a troca da conversão primária só depois da prova.
- **Custo de não decidir:** robô que varre o número manda spam ao WhatsApp da clínica; o orgânico tem mais de 2 eventos-chave por sessão (nov: 376 sessões, 872 eventos), o que indica clique contado em dobro.
- **Prazo sugerido:** próxima frente do site.

## [K-01] Travessão no texto visível e nas tags `og:`/`twitter:` (Voz V1, §K-9)
- **Estado (28/12/2026):** a prévia do link (`og:`, `twitter:`), o `alt`, o `title` dos mapas e o sitemap foram zerados e travados pelo `npm run build`. Restam 112 no texto visível das páginas; o teto está congelado em `TRACO_VISIVEL_MAX` e só pode cair.
- **Por que não decidi:** é texto aprovado pelo cliente; a troca por vírgula é a Voz V1, mas pede o antes → depois página a página e a medição de linha órfã a 360, 390, 1024 e 1440 px.
- **Minha recomendação:** uma manutenção só de Voz V1, com o `scripts/seo-check.mjs` estendido ao texto servido no mesmo PR.
- **Custo de não decidir:** baixo para busca; é padrão da casa.
- **Prazo sugerido:** próxima manutenção.

## [M-01] Negativa "assim medical" na campanha da Barra
- **Estado:** a clínica atende convênio, e a régua manda tirar negativa de convênio herdada (§M-3.1). Mas a Assim não está na lista de convênios do site (Caurj, Camarj, FioSaúde, Petrobras, Prevent Sênior, Porto Saúde, Fundação Saúde Itaú, Nuclep, Ambep).
- **Por que não decidi:** negativar operadora que a clínica não atende é escolha razoável; tirar traria busca de quem não vai ser atendido.
- **Minha recomendação:** manter. Tirar só se a clínica disser que atende Assim.
- **Custo de não decidir:** nenhum.
- **Prazo sugerido:** quando a lista de convênios mudar.

## [L-01] `UR - Novo Site.zip`, `.thumbnail`, `img2.jpg`, `img3.jpg` versionados
- **Estado:** já parqueado no doc-mapa (§🅿️). Arquivos fora do site, servidos publicamente.
- **Feito em 28/12/2026:** o `.vercelignore` tirou do site publicado o zip, o `.thumbnail`, o `CLAUDE.md`, este arquivo, o `brand.md`, `provas/` e `screenshots/`. Seguem publicados `uploads/`, `img2.jpg` e `img3.jpg`: nada no repo aponta para eles, mas pode haver link de fora.
- **Minha recomendação:** `git rm` numa limpeza com prova de que nada referencia os arquivos.
- **Prazo sugerido:** próxima manutenção.

- **Códigos da semana v2 (08/12/2026):** o `assets/origem.js` pede código à edge em toda origem (Google ao carregar; as outras no clique, com a aba aberta no próprio clique). Contrato e molde em rizzo-os `docs/CODIGOS_SEMANA_CLIENTE_MAPA.md` §5.b e §7.5. O `scripts/prova-origem.cjs` e o `prova-opt-out.cjs` simulam ou abortam a edge: nenhum teste chama a de produção.

## [E-01] "Histórias reais de recuperação" na home (3 casos) e a avaliação de paciente
- **Estado:** a home conta 3 casos com resultado no título ("alta em 24h", "fim das cólicas") e nos campos ("Alívio imediato", "Rim preservado"), e uma avaliação de paciente do Google. O primeiro caso diz que a prostatectomia foi feita "na unidade da Barra da Tijuca", que é consultório.
- **Por que não decidi:** é bloco aprovado pelo cliente, e reescrever um caso real seria inventar.
- **Minha recomendação:** tirar os 3 casos e a avaliação da home, ou pedir à clínica os fatos certos (hospital, tempo de internação) e contar sem resultado no título.
- **Custo de não decidir:** risco de publicidade médica lida como promessa.
- **Prazo sugerido:** janeiro.

## [C-01] Título da home para "urologista rio de janeiro"
- **Estado:** o título saiu de 100 para 45 caracteres em 08/12/2026 (#21). O 1,17% de CTR do relatório é do título antigo. De 28/11 a 25/12 a busca teve 917 exibições e 8 cliques, com os dois títulos misturados. Em 28/12 só a descrição mudou.
- **Minha recomendação:** reler com os dados de 10/01 a 07/02 antes de mexer no título de novo.
