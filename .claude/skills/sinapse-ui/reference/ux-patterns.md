# Padrões de UX da Sinapse

UX aqui é decisão de **fluxo e texto**, não de enfeite. Antes de desenhar uma tela, responda: *qual é a ÚNICA coisa que a pessoa veio fazer aqui?* A tela existe para isso; o resto é apoio e fica menor.

## 1. Anatomia de uma tela
```
barra de título (busca Ctrl+K)
├─ barra lateral (navegação)   └─ .view → .page
                                   ├─ .page-head   (h1 + subtítulo + ações)
                                   ├─ barra de ferramentas / filtros (se for lista)
                                   └─ conteúdo (painéis, cartões, linhas)
```
- **Uma coisa por vez, de cima para baixo.** O Painel é uma coluna estreita (920 px): "continue de onde parou" → números → lista do dia. Quem precisa de mais, abre outra tela.
- **O próximo passo certo está sempre à vista**: o destaque do Painel, o botão "Próximo: <rótulo do passo> →" na aula, "Adicionar o primeiro estudo" no vazio.
- Navegação lateral com **no máximo ~9 destinos**; configurações e utilidades vão no `.side-bottom`. Contadores (`<em>`) só quando ajudam a decidir (itens pendentes), não decorativos.
- Tudo que é "ir a" deve existir também na **paleta (Ctrl+K)**. Quem usa teclado nunca precisa do mouse.

## 2. Listas e bibliotecas
1. **Busca primeiro** (campo largo, `type=search`), depois ordenar, visão (grade/lista), "Filtros".
2. **Filtros visíveis**: cada filtro ativo vira um chip removível; sempre há "Limpar filtros". A pessoa nunca fica sem entender por que a lista está curta.
3. **Contagem honesta** no cabeçalho ("142 estudos · 38 ainda não abertos") e nas pílulas (`<em>`).
4. **Ações no cartão aparecem no hover/foco** (45% → 100%); em toque ficam sempre visíveis. Ação frequente = ícone; rara = menu "⋯".
5. **Seleção em lote** só aparece quando há seleção: `.bulk-bar` acima da lista com a contagem e as ações; "Cancelar" limpa.
6. Listas longas: pagine/renderize por partes (a Sinapse usa páginas de 120) e mostre "Carregar mais"; não faça rolagem infinita sem fim claro.
7. O estado de cada item é legível sem abrir: selo (`○ A estudar / ◐ Estudando / ✓ Estudado`), progresso, importante (★), "revisar hoje".

## 3. Estados — todo componente de dados tem os 4
| Estado | Como mostrar |
|---|---|
| **Carregando** | `.spinner` + "Carregando…" (texto curto). Sem skeleton. Se < 200 ms, não mostre nada. |
| **Vazio** | `.empty`: ícone grande, título afirmativo, **uma** frase de por quê/como, **a ação que resolve**. Ex.: "Nada com “kafka” — Tente outra palavra, ou limpe a busca." |
| **Erro** | O que falhou **em português claro** + o que fazer. Toast de erro (`timeout:0`, com ação "Tentar de novo") ou `.callout-danger` se for da tela toda. Nunca código de erro sozinho. |
| **Sucesso** | Toast `ok` curto, **com Desfazer** quando a ação for reversível ("Marcado como estudado. [Desfazer]"). |

## 4. Feedback e ações destrutivas
- Prefira **desfazer a confirmar**: marcar como estudado, descartar, mover → toast com "Desfazer". Diálogo de confirmação só para o que **não** volta (excluir arquivo, apagar tudo).
- Diálogo destrutivo: título curto ("Excluir aula"), uma frase que diz **o que some e o que continua** ("O estudo de origem continua; dá para criar a aula de novo."), botões **"Cancelar"** (esquerda) e **verbo** em `.btn-danger` ("Excluir", direita). Nunca "OK"/"Sim".
- Ação longa em segundo plano: mostre o estado onde a pessoa está olhando (`.cs-jobs`: spinner + nome + etapa "lendo o material…" + tempo), não bloqueie a tela.
- Mudou algo salvo? Confirme discretamente (toast ou texto "Salvo") — nunca em silêncio, nunca com diálogo.

## 5. Formulários
- Rótulo **sempre visível** em cima (placeholder é exemplo, não rótulo). Ajuda embaixo em `.small.faint`. Opcional é dito: "(opcional)".
- Validação **ao sair do campo** ou ao enviar, mensagem ao lado do campo no tom de `--danger`, dizendo como corrigir ("Cole um link que comece com https://").
- Enter confirma o primário; Esc cancela; o primeiro campo recebe foco ao abrir o diálogo.
- Configurações: uma pilha de `.panel`, um assunto por painel, **efeito imediato** (sem botão "Aplicar") quando for preferência de aparência; botão "Salvar" só quando a ação é pesada.
- Padrão sensato sempre; "Restaurar o padrão" ao lado de qualquer texto longo editável (prompts, modelos).

## 6. Aprendizado (aulas, revisão)
- **Passos curtos** (1–3 parágrafos de ≤ 80 palavras) e **um diagrama que muda** a cada passo: a pessoa vê *o que mudou* (nós entram/saem, números sobem/descem com seta verde/vermelha).
- Arco da aula: contexto → problema → técnica/solução → trade-off → insight → resumo. Último passo com **teste rápido** (`.cs-check`): resposta certa fica verde, errada vermelha **e** explica o porquê.
- Progresso é salvo por passo; a entrada mostra "Continuar de onde parou" no topo. Teclado: ← → Home End.
- Metas da aula (`goals`) são links para o passo que as explica.

## 7. Texto da interface (pt-BR)
- **Voz**: direta, calma, no imperativo gentil ou na 1ª pessoa do sistema. "Cole um link, solte um PDF ou digite um tópico." / "Não deu para sincronizar: o Git recusou o push."
- Frases curtas; sem jargão de sistema ("Ocorreu um erro inesperado" ❌). Diga **o quê** e **o que fazer**.
- Botões: **verbo + objeto** ("Adicionar estudo", "Marcar como estudado"). Sem ponto final, sem "Clique aqui".
- Capitalização de frase ("Dias cansados", não "Dias Cansados"); sem CAIXA-ALTA.
- Números e datas em pt-BR: `1.204`, `6 h 20 min`, `há 3 dias`, `7 de dezembro`. Unidades com espaço ("8 h", "12 min"), exceto `%` e `/s`.
- Rótulo = substantivo curto; dica (`title`) = frase que explica a **consequência** ("Dias cansados: o que dá para fazer em até 15 minutos").
- Plural correto: "1 estudo" / "2 estudos" (use `Intl.PluralRules('pt-BR')` ou escreva "estudo(s)" só no último caso).
- Emoji: como ícone de tipo/área; no máximo um por rótulo; nunca no meio de frase de erro.

## 8. Atalhos e descoberta
`Ctrl+K` busca/ações · `Ctrl+\` barra lateral · `Alt+←/→` histórico · `← →` passos · `Esc` fecha. Mostre o atalho no `title` e nos menus (`.tb-keys`). A paleta lista telas **e** ações ("Gerar resumo", "Alternar tema").

## 9. Desempenho percebido
- Navegação entre telas é instantânea (render local); o que for lento vira estado de carregamento **no lugar**, não tela cheia.
- Listas com mais de ~100 itens: pagine ou use `content-visibility: auto` + `contain-intrinsic-size` nos cartões; fundo translúcido e desfoque devem poder ser desligados (a Sinapse tem perfis "PC forte / mediano / fraco").
- Evite reflow: reserve altura (`aspect-ratio`) para imagem e diagrama.

## 10. Checklist antes de entregar uma tela
- [ ] Sei dizer em uma frase a coisa que esta tela faz; ela está no topo.
- [ ] Um `<h1>`, um botão primário por área, ações do cabeçalho à direita.
- [ ] Loading, vazio, erro e sucesso existem (e o vazio tem ação).
- [ ] Destrutivo tem desfazer ou diálogo com verbo; nada some sem aviso.
- [ ] Funciona só com teclado; foco visível; `aria-label` nos ícones; `lang="pt-BR"`.
- [ ] Bom nos dois temas e nas duas fontes; sem cor fixa; sem caixa-alta; estados não dependem só de cor.
- [ ] Estreito (≈ 700 px de tela) e largo (≈ 1500 px) sem quebrar; textos longos truncam com `…`.
- [ ] `node scripts/check-ui.mjs` sem erros.
