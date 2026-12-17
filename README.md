# Chamadas

Mod do Claude Code que mostra, na sessão aberta, os MCPs e as Skills que foram chamados e o que foi enviado a cada um, além dos agentes invocados. MCPs, Skills e Agentes ficam em abas separadas.

- Acima da caixa de mensagem aparece uma barra como `3|20 MCPs · 4|10 Skills · 2|3 Agentes` (grupos|chamadas) e um ícone que abre e fecha o painel. `/chamadas` também abre o painel.
- Cada chamada aberta tem dois blocos: **Requisição** (tipo, pedido, quando usar, mensagem do Claude e o que foi enviado) e **Resposta**.
- Na aba **Agentes**, as chamadas ficam agrupadas por tipo de agente, com o prompt enviado, a resposta e o que o agente usou.
- **Tokens:** nos agentes o valor é medido (entrada, saída e cache). Em MCPs e Skills é uma estimativa (`≈`), de cerca de 4 caracteres por token, sobre o que foi enviado e o que voltou. Não bate com o consumo total da sessão.
- Senhas, tokens e chaves reconhecidos aparecem como `••••••`.
- Tudo fica na máquina: o mod não envia nada para fora e não chama nenhuma IA.

Funciona nas sessões locais do Claude Code (aba Code do app desktop, terminal e VS Code). Não funciona no Claude Chat nem em sessões na nuvem, WSL ou SSH.

## Instalação

O repositório é privado: a máquina precisa ter acesso a ele no GitHub e o login do GitHub guardado no Git (por exemplo, `gh auth login` e depois `gh auth setup-git`).

No app desktop: clique em **+** ao lado da caixa de mensagem, depois em **Plugins** › **Add marketplace**, informe `joaovvasco/claude-mod-chamadas` e clique em **Add plugin**.

No prompt de uma sessão no terminal:

```
/plugin install chamadas --marketplace joaovvasco/claude-mod-chamadas
```

Ou num terminal comum:

```
claude plugin install chamadas --marketplace joaovvasco/claude-mod-chamadas
```

Responda `y` para adicionar o marketplace e escolha o escopo do usuário. Sessões que já estavam abertas precisam ser reabertas.

## Testes

```
claude plugin test .
```
