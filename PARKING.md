# PARKING · UroClínica Rio (UR)

> Itens que a manutenção de SEO (skill `seo-manutencao`, rizzo-os) não decidiu sozinha. Cada um com a recomendação já escrita.
> Aberto em 08/12/2026 na manutenção geral (§M). Medição em rizzo-os → `docs/UR_LANDING_ANDROLOGIA_MAPA.md` §9.

## [A-01] `www` redireciona com 307 (temporário), não 308
- **Estado:** `https://www.uroclinicario.com.br/` → **307** → apex; `http://www` → 308 → `https://www` → 307 (2 saltos). O Google mantém o `www` como página própria: de 01/11 a 07/12 ele levou 42 cliques e é quem aparece em 1º nas buscas de marca e de bairro ("urologista bonsucesso" posição 1,1), enquanto o apex fica em 7 a 9.
- **Por que não decidi:** é configuração de domínio na Vercel (projeto `ur`), que a skill não muda sem pedir (§G).
- **Minha recomendação:** Vercel › projeto `ur` › Domains › `www.uroclinicario.com.br` › redirect para `uroclinicario.com.br` com **308 Permanent**. Depois, reenviar a home no Search Console.
- **Custo de não decidir:** os sinais de marca seguem divididos entre dois hosts.
- **Prazo sugerido:** agora.

## [D-01] Currículo Lattes dos 4 médicos no `sameAs` ⏳
- **Estado:** nenhum dos 4 tem Lattes no site (Dr. Diego Perdigão, Dr. Pedro Boechat, Dr. João Boechat, Dr. Gabriel Crelier). CRM e RQE já estão na tela e, desde esta manutenção, no `identifier` do JSON-LD.
- **Por que não decidi:** quem busca o Lattes é o Raphael (pedido enviado à condutora em 08/12).
- **Minha recomendação:** com o ID de 16 dígitos, `sameAs: ["http://lattes.cnpq.br/<id>"]` no `phys()` do `assets/chrome.js` + link "Currículo Lattes ↗" no rodapé e no card da `/sobre-nos`. Sem Lattes ou com homônimo: fica fora.
- **Custo de não decidir:** a entidade de cada médico segue sem o sinal acadêmico que desfaz homônimo.
- **Prazo sugerido:** quando o Raphael devolver.

## [H-01] WhatsApp direto em `wa.me`, com o número inteiro, em todo o site
- **Estado:** todo CTA (`index.html`, `chrome.js`, `origem.js`, `gtag.js` e as páginas internas) aponta para `https://wa.me/5521976219403`. Não existe a rota `/whatsapp/` (§H); o lead conta no evento `agendamento_whatsapp`, que é a conversão importada do Ads.
- **Lastro:** o #20 (05/12) manteve o `wa.me` de propósito: o `assets/gtag.js` reconhece o botão pelo `href` com `wa.me`, e a conversão "Whatsapp Botão" do Ads não pode cair.
- **Por que não decidi:** o porte do portão antirrobô muda como a conversão primária do Ads é contada (régua de 07/11, `ADS_CONVERSAO_HONESTA_MAPA.md` §3) e exige prova em produção com o contêiner real. É frente própria, não cabe na manutenção.
- **Minha recomendação:** conversa própria "UR · Site · WhatsApp antirrobô", porte do molde pré-renderizado (`agenciarizzo/VO`), com `leadNoClique` (1 `generate_lead` por sessão) e a troca da conversão primária só depois da prova.
- **Custo de não decidir:** robô que varre o número manda spam ao WhatsApp da clínica; o orgânico tem mais de 2 eventos-chave por sessão (nov: 376 sessões, 872 eventos), o que indica clique contado em dobro.
- **Prazo sugerido:** próxima frente do site.

## [K-01] Travessão no texto visível e nas tags `og:`/`twitter:` (Voz V1, §K-9)
- **Estado:** 170 travessões e meias-riscas fora do JSON-LD (corpo, `og:title`, `twitter:title`, `alt`). O title, a description e o JSON-LD já estão zerados e travados pelo `npm run build`.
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
- **Minha recomendação:** `git rm` numa limpeza com prova de que nada referencia os arquivos.
- **Prazo sugerido:** próxima manutenção.

- **Códigos da semana v2 (08/12/2026):** o `assets/origem.js` pede código à edge em toda origem (Google ao carregar; as outras no clique, com a aba aberta no próprio clique). Contrato e molde em rizzo-os `docs/CODIGOS_SEMANA_CLIENTE_MAPA.md` §5.b e §7.5. O `scripts/prova-origem.cjs` e o `prova-opt-out.cjs` simulam ou abortam a edge: nenhum teste chama a de produção.
