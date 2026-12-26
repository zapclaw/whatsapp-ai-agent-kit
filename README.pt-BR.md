# Kit de agente de IA para WhatsApp

[English](README.md) | [Português (Brasil)](README.pt-BR.md) | [Español](README.es.md)

> **Este é um repositório modelo (template).** Clique em **Use this template** no topo da página para criar a sua própria cópia e siga os passos abaixo.

Um ponto de partida para um agente de IA no WhatsApp que atende os clientes da sua empresa pelo [ZapClaw](https://zapclaw.app/?utm_source=github&utm_medium=referral&utm_campaign=ai-agent-kit), um gateway para a API oficial WhatsApp Cloud da Meta com Coexistência (o seu número continua no app WhatsApp Business e você não precisa de um app de desenvolvedor da Meta).

O que vem no repositório:

- **Uma skill para o seu agente de código** (`skills/zapclaw-whatsapp`, formato Agent Skills). Ela ensina o Claude Code, ou qualquer agente que leia Agent Skills, como funcionam a API do ZapClaw, a assinatura do webhook, a janela de 24 horas e os templates. O **modo entrevista** pergunta a você, uma pergunta por vez, sobre o seu negócio (o que vende, horários, respostas comuns, tom, o que o agente nunca deve prometer, quando chamar uma pessoa) e escreve o arquivo de instruções do agente, `agent/instructions.md`.
- **Dois starters pequenos**, em Node (`starters/node`) e em Python (`starters/python`), que se comportam do mesmo jeito: recebem os webhooks do ZapClaw, verificam a assinatura, guardam um histórico curto por contato, pedem a um modelo da Anthropic que responda com base no seu arquivo de instruções, enviam a resposta pela API do ZapClaw e passam a conversa para uma pessoa quando pedido.

Prefere o n8n, um cliente MCP ou uma caixa de entrada compartilhada para a sua equipe? Veja os [repositórios relacionados](#repositórios-relacionados).

Quer que o assistente que você já usa (Claude, ChatGPT, Cursor ou Codex) leia e responda no número, sem rodar um agente próprio? Veja [como cada assistente se conecta](https://zapclaw.app/pt/whatsapp-for-ai-assistants.html).

Este kit é para **uso empresarial**: responder a pessoas que escreveram primeiro para o seu número. Ele nunca inicia uma conversa com texto livre. O WhatsApp só permite respostas livres dentro da janela de atendimento de 24 horas, que abre quando o cliente escreve; para escrever primeiro ou depois disso, é preciso um template aprovado e o consentimento (opt in) da pessoa. Não use o kit para envio em massa a quem não pediu.

## Caminho de cinco minutos

1. **Use este template.** Crie o seu repositório a partir dele e clone-o.
2. **Pegue uma chave do ZapClaw.** [Crie a sua conta no ZapClaw](https://app.zapclaw.app/register?utm_source=github&utm_medium=referral&utm_campaign=ai-agent-kit), conecte o seu número de WhatsApp e crie uma chave de API em https://app.zapclaw.app/api-keys. Na página **Webhook** do painel, copie o segredo de assinatura do webhook. Você também precisa de uma chave de API da Anthropic (https://console.anthropic.com).
3. **Faça a entrevista.** Abra o repositório com um agente de código (o Claude Code lê o `CLAUDE.md`; outros agentes leem o `AGENTS.md`; no Claude Code você também pode copiar `skills/zapclaw-whatsapp` para `.claude/skills/`), ou instale a skill no seu agente com `npx skills add zapclaw/whatsapp-ai-agent-kit@zapclaw-whatsapp` e diga: *"Me entreviste e escreva as instruções do agente para o meu negócio."* Responda uma pergunta por vez. Ele escreve o `agent/instructions.md`; leia, corrija e mantenha verdadeiro. O arquivo que acompanha o kit é um exemplo de uma cafeteria fictícia.
4. **Rode um starter localmente.**
   - Node 24 ou superior: `cd starters/node && npm ci && cp .env.example .env`, preencha as chaves e rode `npm test && npm start`.
   - Python 3.12 ou superior: `cd starters/python && python -m venv .venv`, ative o ambiente, `pip install -r requirements.txt && cp .env.example .env`, preencha as chaves e rode `python -m unittest discover -s tests -t .` e `python -m app.server`.
5. **Exponha com qualquer túnel.** O ZapClaw só chama endereços https públicos; coloque um túnel na frente de `localhost:3000`. Nenhum endereço público, como num agente hospedado por terceiros? Os starters recebem por webhook, mas um agente pode ler as mensagens novas por consulta periódica: veja `skills/zapclaw-whatsapp/references/polling.md` (em inglês).
6. **Cole a URL no ZapClaw.** Na página **Webhook** do painel, defina a URL como `https://<seu host público>/webhook` e salve. Envie uma mensagem de WhatsApp para o seu número, de outro celular, e veja o agente responder.

A [documentação do ZapClaw](https://zapclaw.app/docs.html?utm_source=github&utm_medium=referral&utm_campaign=ai-agent-kit) descreve a API, os payloads do webhook e os erros.

## Como funciona

```
cliente ──WhatsApp──> Meta ──> ZapClaw ──webhook assinado──> seu starter ──> modelo
                                  ^                              │
                                  └── POST /api/v1/send/text <───┘
```

Para cada evento `message.received` com mensagem de texto, o starter: confere a assinatura sobre o corpo bruto; confirma com 200; ignora uma mensagem já tratada, uma mensagem antiga demais e tudo que não for texto; chama o modelo com as últimas trocas daquele contato; envia a resposta; e registra a troca. Status, ecos e eventos da conta são ignorados.

### Passagem para uma pessoa

O starter para de responder a um contato, envia uma única mensagem de transição e avisa a empresa (uma linha de log, mais um POST JSON para `HANDOFF_NOTIFY_URL` se você definir) quando o cliente pede uma pessoa, ou quando o modelo chama a ferramenta `hand_off_to_human` ou se recusa a responder. O robô fica em silêncio com esse contato até você religá-lo:

```bash
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -d '{"contact":"5511999999999"}' http://127.0.0.1:3000/admin/resume
```

`ADMIN_TOKEN` habilita as rotas de administração (`/admin/handoffs`, `/admin/pause`, `/admin/resume`); veja o README de cada starter. Pause um contato antes de respondê-lo à mão pelo celular: os starters não leem as respostas digitadas no celular.

### O modelo

Anthropic pelo SDK oficial. O padrão é `claude-sonnet-5-5`, definido em `AGENT_MODEL`, com esforço de raciocínio `low` (`AGENT_EFFORT`): respostas curtas de chat e seguir as instruções importam mais que raciocínio profundo, e custa menos por mensagem que o modelo mais forte. Use `AGENT_MODEL=claude-opus-5-5` para o modelo mais forte, ou um menor como `claude-haiku-5-5` para o menor custo. Confira os ids de modelo atuais na documentação da Anthropic.

## Configuração

Somente variáveis de ambiente, listadas com os valores padrão em `starters/*/.env.example`: `ZAPCLAW_API_KEY`, `ZAPCLAW_WEBHOOK_SECRET`, `ANTHROPIC_API_KEY` e, opcionalmente, `ZAPCLAW_FROM`, `ZAPCLAW_PHONE_NUMBER_ID`, `AGENT_MODEL`, `AGENT_EFFORT`, `AGENT_MAX_TOKENS`, `AGENT_INSTRUCTIONS_FILE`, `HISTORY_TURNS`, `DB_PATH`, `MAX_MESSAGE_AGE_SECONDS`, `HANDOFF_MESSAGE`, `HANDOFF_NOTIFY_URL`, `HANDOFF_KEYWORDS`, `ADMIN_TOKEN`, `PORT`, `HOST`. Nunca faça commit do `.env`.

O histórico, os ids de mensagens tratadas e as passagens ficam em memória, a menos que você defina `DB_PATH` com um arquivo SQLite.

## Notas de implantação

Um VPS pequeno ou qualquer host de contêiner basta: o starter é um processo com poucos megabytes de estado.

- **Contêiner.** Na raiz do repositório: `docker build -f starters/node/Dockerfile -t whatsapp-ai-agent .` (ou `starters/python/Dockerfile`). Rode com `--env-file .env -p 127.0.0.1:3000:3000`, defina `DB_PATH=/data/agent.db` e monte um volume em `/data` que o usuário do contêiner possa gravar. A imagem roda como usuário não root e escuta em `0.0.0.0` dentro do contêiner.
- **https público.** Coloque um proxy reverso com certificado TLS (Caddy, nginx ou o balanceador do seu host) na frente da porta 3000, encaminhando somente `/webhook`. Mantenha `/admin/*` fora da internet pública, ou proteja com um `ADMIN_TOKEN` longo e as regras de acesso do próprio proxy.
- **Reinícios.** Use `restart: unless-stopped` ou uma unit do systemd. Sem `DB_PATH`, um reinício esquece históricos e passagens.
- **Um número por starter.** Se a conta tem vários números, defina `ZAPCLAW_PHONE_NUMBER_ID` para o agente responder só a esse.
- **Custos.** Cada resposta é uma chamada ao modelo com o seu arquivo de instruções mais as trocas recentes. Mantenha o arquivo curto e `HISTORY_TURNS` modesto.
- **Troque os segredos** se vazarem: revogue a chave de API no painel do ZapClaw, gere um novo segredo de assinatura na página Webhook e troque a chave do modelo na Anthropic.

## Testes

Os dois starters trazem testes que simulam o modelo e o ZapClaw, então não precisam de rede nem de chaves: assinatura válida e inválida, idempotência em reenvios, corte do histórico, passagem ligada e desligada, eventos ignorados e a requisição de saída exata. O CI roda os testes a cada push.

## Repositórios relacionados

- [zapclaw/whatsapp-mcp](https://github.com/zapclaw/whatsapp-mcp): o servidor MCP de WhatsApp, para que um agente de IA em um cliente MCP (Claude, Cursor, VS Code e outros) leia e envie as mensagens de WhatsApp da sua empresa, com envios que você pode limitar ou segurar até a aprovação de uma pessoa.
- [zapclaw/n8n-nodes-zapclaw](https://github.com/zapclaw/n8n-nodes-zapclaw): o nó da comunidade para o n8n, para enviar mensagens de WhatsApp e receber webhooks assinados nos seus fluxos do n8n, se você preferir montar o agente no n8n.
- [zapclaw/whatsapp-official-stack](https://github.com/zapclaw/whatsapp-official-stack): Chatwoot, n8n e Typebot na API oficial do WhatsApp (Cloud API) pelo ZapClaw, como um arquivo Docker Compose e um template do Easypanel, para uma caixa de entrada compartilhada onde a sua equipe responde.

## Segurança

Veja o [SECURITY.md](SECURITY.md). Relate vulnerabilidades por e-mail, não em uma issue pública. Problemas com a sua conta ZapClaw vão para o [suporte](https://app.zapclaw.app/support/new).

## Licença

[MIT](LICENSE).
