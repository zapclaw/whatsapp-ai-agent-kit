# Kit de agente de IA para WhatsApp

[English](README.md) | [Português (Brasil)](README.pt-BR.md) | [Español](README.es.md)

> **Este es un repositorio plantilla (template).** Haz clic en **Use this template** en la parte superior de la página para crear tu propia copia y sigue los pasos de abajo.

Un punto de partida para un agente de IA en WhatsApp que atiende a los clientes de tu negocio a través de [ZapClaw](https://zapclaw.app/?utm_source=github&utm_medium=referral&utm_campaign=ai-agent-kit), un gateway a la API oficial WhatsApp Cloud de Meta con Coexistencia (tu número sigue en la app WhatsApp Business y no necesitas una app de desarrollador de Meta).

Qué incluye:

- **Una skill para tu agente de código** (`skills/zapclaw-whatsapp`, formato Agent Skills). Le enseña a Claude Code, o a cualquier agente que lea Agent Skills, cómo funcionan la API de ZapClaw, la firma del webhook, la ventana de 24 horas y las plantillas. Su **modo entrevista** te pregunta, una pregunta a la vez, sobre tu negocio (qué vendes, horarios, respuestas frecuentes, tono, qué nunca debe prometer el agente, cuándo llamar a una persona) y escribe el archivo de instrucciones del agente, `agent/instructions.md`.
- **Dos starters pequeños**, en Node (`starters/node`) y en Python (`starters/python`), que se comportan igual: reciben los webhooks de ZapClaw, verifican la firma, guardan un historial corto por contacto, piden a un modelo de Anthropic que responda según tu archivo de instrucciones, envían la respuesta por la API de ZapClaw y pasan la conversación a una persona cuando se les pide.

¿Prefieres n8n, un cliente MCP o una bandeja compartida para tu equipo? Consulta los [repositorios relacionados](#repositorios-relacionados).

¿Quieres que el asistente que ya usas (Claude, ChatGPT, Cursor o Codex) lea y responda en el número, sin ejecutar un agente propio? Mira [cómo se conecta cada asistente](https://zapclaw.app/es/whatsapp-for-ai-assistants.html).

Este kit es para **uso empresarial**: responder a personas que escribieron primero a tu número. Nunca inicia una conversación con texto libre. WhatsApp solo permite respuestas libres dentro de la ventana de atención de 24 horas, que se abre cuando el cliente escribe; para escribir primero o después de ese plazo hace falta una plantilla aprobada y el consentimiento (opt in) de la persona. No lo uses para envíos masivos a quien no los pidió.

## Camino de cinco minutos

1. **Usa esta plantilla.** Crea tu repositorio a partir de ella y clónalo.
2. **Obtén una clave de ZapClaw.** [Crea tu cuenta en ZapClaw](https://app.zapclaw.app/register?utm_source=github&utm_medium=referral&utm_campaign=ai-agent-kit), conecta tu número de WhatsApp y crea una clave de API en https://app.zapclaw.app/api-keys. En la página **Webhook** del panel, copia el secreto de firma del webhook. También necesitas una clave de API de Anthropic (https://console.anthropic.com).
3. **Haz la entrevista.** Abre el repositorio con un agente de código (Claude Code lee `CLAUDE.md`; otros agentes leen `AGENTS.md`; en Claude Code también puedes copiar `skills/zapclaw-whatsapp` a `.claude/skills/`), o instala la skill en tu agente con `npx skills add zapclaw/whatsapp-ai-agent-kit@zapclaw-whatsapp` y dile: *"Entrevístame y escribe las instrucciones del agente para mi negocio."* Responde una pregunta a la vez. Escribirá `agent/instructions.md`; léelo, corrígelo y mantenlo veraz. El archivo que viene en el kit es un ejemplo de una cafetería ficticia.
4. **Ejecuta un starter en local.**
   - Node 24 o superior: `cd starters/node && npm ci && cp .env.example .env`, completa las claves y ejecuta `npm test && npm start`.
   - Python 3.12 o superior: `cd starters/python && python -m venv .venv`, activa el entorno, `pip install -r requirements.txt && cp .env.example .env`, completa las claves y ejecuta `python -m unittest discover -s tests -t .` y `python -m app.server`.
5. **Expónlo con cualquier túnel.** ZapClaw solo llama a direcciones https públicas; pon un túnel delante de `localhost:3000`. ¿Ninguna dirección pública, como en un agente alojado por terceros? Los starters reciben por webhook, pero un agente puede leer los mensajes nuevos por consulta periódica: consulta `skills/zapclaw-whatsapp/references/polling.md` (en inglés).
6. **Pega la URL en ZapClaw.** En la página **Webhook** del panel, define la URL como `https://<tu host público>/webhook` y guarda. Envía un mensaje de WhatsApp a tu número desde otro teléfono y mira cómo responde el agente.

La [documentación de ZapClaw](https://zapclaw.app/docs.html?utm_source=github&utm_medium=referral&utm_campaign=ai-agent-kit) describe la API, los payloads del webhook y los errores.

## Cómo funciona

```
cliente ──WhatsApp──> Meta ──> ZapClaw ──webhook firmado──> tu starter ──> modelo
                                  ^                              │
                                  └── POST /api/v1/send/text <───┘
```

Por cada evento `message.received` con un mensaje de texto, el starter: comprueba la firma sobre el cuerpo en bruto; confirma con 200; ignora un mensaje ya procesado, un mensaje demasiado antiguo y todo lo que no sea texto; llama al modelo con los últimos turnos de ese contacto; envía la respuesta; y registra el turno. Los estados, los ecos y los eventos de la cuenta se ignoran.

### Traspaso a una persona

El starter deja de responder a un contacto, envía un único mensaje de traspaso y avisa al negocio (una línea de log, más un POST JSON a `HANDOFF_NOTIFY_URL` si lo defines) cuando el cliente pide una persona, o cuando el modelo llama a la herramienta `hand_off_to_human` o se niega a responder. El bot queda en silencio con ese contacto hasta que lo reactives:

```bash
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -d '{"contact":"15551234567"}' http://127.0.0.1:3000/admin/resume
```

`ADMIN_TOKEN` habilita las rutas de administración (`/admin/handoffs`, `/admin/pause`, `/admin/resume`); consulta el README de cada starter. Pausa un contacto antes de responderle a mano desde el teléfono: los starters no leen las respuestas escritas en el teléfono.

### El modelo

Anthropic mediante el SDK oficial. El valor por defecto es `claude-sonnet-5-5`, definido en `AGENT_MODEL`, con esfuerzo de razonamiento `low` (`AGENT_EFFORT`): las respuestas cortas de chat y seguir las instrucciones importan más que el razonamiento profundo, y cuesta menos por mensaje que el modelo más potente. Usa `AGENT_MODEL=claude-opus-5-5` para el modelo más potente, o uno más pequeño como `claude-haiku-5-5` para el menor costo. Consulta los ids de modelo vigentes en la documentación de Anthropic.

## Configuración

Solo variables de entorno, listadas con sus valores por defecto en `starters/*/.env.example`: `ZAPCLAW_API_KEY`, `ZAPCLAW_WEBHOOK_SECRET`, `ANTHROPIC_API_KEY` y, de forma opcional, `ZAPCLAW_FROM`, `ZAPCLAW_PHONE_NUMBER_ID`, `AGENT_MODEL`, `AGENT_EFFORT`, `AGENT_MAX_TOKENS`, `AGENT_INSTRUCTIONS_FILE`, `HISTORY_TURNS`, `DB_PATH`, `MAX_MESSAGE_AGE_SECONDS`, `HANDOFF_MESSAGE`, `HANDOFF_NOTIFY_URL`, `HANDOFF_KEYWORDS`, `ADMIN_TOKEN`, `PORT`, `HOST`. Nunca subas `.env` al repositorio.

El historial, los ids de mensajes procesados y los traspasos viven en memoria, salvo que definas `DB_PATH` con un archivo SQLite.

## Notas de despliegue

Un VPS pequeño o cualquier servicio de contenedores basta: el starter es un proceso con unos pocos megabytes de estado.

- **Contenedor.** Desde la raíz del repositorio: `docker build -f starters/node/Dockerfile -t whatsapp-ai-agent .` (o `starters/python/Dockerfile`). Ejecútalo con `--env-file .env -p 127.0.0.1:3000:3000`, define `DB_PATH=/data/agent.db` y monta un volumen en `/data` donde el usuario del contenedor pueda escribir. La imagen corre como usuario no root y escucha en `0.0.0.0` dentro del contenedor.
- **https público.** Pon un proxy inverso con certificado TLS (Caddy, nginx o el balanceador de tu proveedor) delante del puerto 3000, reenviando solo `/webhook`. Mantén `/admin/*` fuera de internet, o protégelo con un `ADMIN_TOKEN` largo y las reglas de acceso de tu propio proxy.
- **Reinicios.** Usa `restart: unless-stopped` o una unidad de systemd. Sin `DB_PATH`, un reinicio olvida historiales y traspasos.
- **Un número por starter.** Si la cuenta tiene varios números, define `ZAPCLAW_PHONE_NUMBER_ID` para que el agente responda solo a ese.
- **Costos.** Cada respuesta es una llamada al modelo con tu archivo de instrucciones más los turnos recientes. Mantén el archivo corto y `HISTORY_TURNS` moderado.
- **Rota los secretos** si se filtran: revoca la clave de API en el panel de ZapClaw, genera un nuevo secreto de firma en la página Webhook y rota la clave del modelo en Anthropic.

## Pruebas

Los dos starters incluyen pruebas que simulan el modelo y ZapClaw, así que no necesitan red ni claves: firma válida e inválida, idempotencia ante reenvíos, recorte del historial, traspaso activado y desactivado, eventos ignorados y la solicitud de salida exacta. El CI las ejecuta en cada push.

## Repositorios relacionados

- [zapclaw/whatsapp-mcp](https://github.com/zapclaw/whatsapp-mcp): el servidor MCP de WhatsApp, para que un agente de IA en un cliente MCP (Claude, Cursor, VS Code y otros) lea y envíe los mensajes de WhatsApp de tu negocio, con envíos que puedes limitar o retener hasta que una persona los apruebe.
- [zapclaw/n8n-nodes-zapclaw](https://github.com/zapclaw/n8n-nodes-zapclaw): el nodo de la comunidad para n8n, para enviar mensajes de WhatsApp y recibir webhooks firmados en tus flujos de n8n, si prefieres armar el agente en n8n.
- [zapclaw/whatsapp-official-stack](https://github.com/zapclaw/whatsapp-official-stack): Chatwoot, n8n y Typebot sobre la API oficial de WhatsApp (Cloud API) a través de ZapClaw, como un archivo Docker Compose y una plantilla de Easypanel, para una bandeja compartida donde responde tu equipo.

## Seguridad

Consulta [SECURITY.md](SECURITY.md). Reporta las vulnerabilidades por correo, no en un issue público. Los problemas con tu cuenta de ZapClaw van a [soporte](https://app.zapclaw.app/support/new).

## Licencia

[MIT](LICENSE).
