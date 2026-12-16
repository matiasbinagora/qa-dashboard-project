# QA Control Room

Demo de tres agentes que convierten el flujo de un Story de Jira en evidencia de QA automatizada.

## Flujo

`Story creada` -> **Refinement Bot** mejora la descripción -> `In Progress` -> **QA Discovery Bot** detecta cobertura faltante -> `QA AUTOMATION` -> **Test Author Bot** crea y ejecuta Playwright -> `Done` cuando los tests pasan.

## Requisitos

- macOS, Docker Desktop 4.62+ y MCP Toolkit habilitado
- nvm
- Node 22
- Una cuenta Jira con acceso al proyecto `SCRUM`
- ngrok para la demo local
- OpenCode instalado y autenticado con un proveedor de modelos

## Instalación

```bash
nvm use
npm install
npx playwright install chromium
cp .env.example .env
```

Editá `.env` con tus credenciales. Nunca commitees `.env`.

## MCP Jira en Docker Desktop

El MCP de Atlassian ya está agregado al perfil **Default Profile** de Docker Desktop y la captura muestra `AUTHENTICATED`.

1. Abrí Docker Desktop y entrá a **MCP Toolkit**.
2. Seleccioná **Profiles** y abrí **Default Profile**. Su referencia debe ser `default`.
3. En **Servers**, confirmá `Atlassian` bajo `docker-mcp-catalog`.
4. Abrí la configuración de Atlassian y verificá:
   - Jira URL: `https://your-site.atlassian.net`
   - Jira username: tu correo Atlassian principal
   - Jira API token: el token que vas a proporcionar en Docker Desktop
5. En **Tools**, habilitá las herramientas Jira necesarias: `jira_get_issue`, `jira_search`, `jira_get_project_issues`, `jira_get_transitions`, `jira_add_comment`, `jira_update_issue` y `jira_transition_issue`.
6. Dejamos deshabilitada `jira_delete_issue` para esta demo.
7. Desde este repositorio, comprobá el perfil:

```bash
docker mcp profile show default
```

8. OpenCode se conecta con `opencode.json` usando:

```bash
docker mcp gateway run --profile default
```

No ejecutes ese comando en otra terminal para la conexión normal: OpenCode lo inicia por `stdio`. Reiniciá OpenCode después de cambiar `opencode.json` y comprobá:

```bash
opencode mcp list
```

El MCP se usa para contexto interactivo como tu cuenta principal. Las automatizaciones usan tres tokens separados para que Jira muestre autores diferentes.

## Tres identidades de bot

Creá las cuentas Atlassian con aliases que lleguen a tu inbox:

- `matias+refinement@...` -> `Refinement Bot`
- `matias+qa@...` -> `QA Discovery Bot`
- `matias+tests@...` -> `Test Author Bot`

Invitalas al proyecto `SCRUM` y generá un token API por cuenta en `https://id.atlassian.com/manage-profile/security/api-tokens`. Colocá los valores en `.env`.

## Webhook con ngrok

1. Instalá ngrok y autenticá tu cuenta:

```bash
brew install ngrok
ngrok config add-authtoken '<TU_NGROK_TOKEN>'
```

2. Levantá la app:

```bash
nvm use
npm run dev
```

3. En otra terminal, exponé el puerto:

```bash
ngrok http 3000
```

4. Copiá la URL `https://...ngrok-free.app` en `NGROK_PUBLIC_URL`.
5. En Jira: **Settings -> System -> Webhooks -> Create webhook**.
6. Usá como URL `https://<dominio-ngrok>/api/jira/webhook`.
7. Elegí eventos `Issue created` e `Issue updated`, filtrá por `project = SCRUM` y configurá el mismo secreto que `JIRA_WEBHOOK_SECRET`.
8. Guardá el webhook y usá **Test** si Jira lo ofrece.

El endpoint responde `202`, valida la firma HMAC y procesa cada issue en una cola serializada. Los reintentos se descartan por el identificador de webhook.

## Repetir la demo desde cero

Esta es la secuencia recomendada para una futura grabación. La demo es local: Next.js corre en tu equipo y ngrok publica temporalmente el endpoint del webhook.

### 1. Preparar el entorno

Abrí Docker Desktop y verificá que el perfil MCP `default` esté disponible. Después iniciá una terminal en la raíz del proyecto:

```bash
cd /Users/matiasbinagora/Projects/qa-dashboard-project
nvm use
npm install
npx playwright install chromium
```

Si es la primera ejecución, creá el archivo de entorno:

```bash
cp .env.example .env
```

Completá `.env` con la URL de Jira, el secreto del webhook y las tres identidades bot. No muestres ni commitees `.env`.

### 2. Configurar el secreto del webhook

Generá un único secreto:

```bash
openssl rand -hex 32
```

Usá exactamente el mismo valor en estos dos lugares:

- `.env`: `JIRA_WEBHOOK_SECRET`
- Jira: campo **Secret** del webhook

Si generás el secreto desde el botón de Jira, copiá ese valor en `.env`. No generes un valor diferente para cada lugar. Reiniciá Next.js después de modificar `.env`.

### 3. Autenticar ngrok

La autenticación se configura una sola vez por equipo:

```bash
brew install ngrok
ngrok config add-authtoken '<TU_NGROK_TOKEN>'
ngrok config check
```

El token se obtiene desde `https://dashboard.ngrok.com/get-started/your-authtoken`. Si aparece `ERR_NGROK_4018`, falta ejecutar `ngrok config add-authtoken`.

### 4. Iniciar la plataforma

En la primera terminal:

```bash
nvm use
npm run dev
```

La plataforma queda disponible en `http://localhost:3000`.

En la segunda terminal:

```bash
ngrok http 3000
```

Conservá abierta esta terminal. Copiá la URL `Forwarding`, por ejemplo `https://abc123.ngrok-free.app`, y actualizá `NGROK_PUBLIC_URL` en `.env` si querés conservarla como referencia.

### 5. Configurar el webhook de Jira

En Jira abrí **Settings -> System -> Webhooks -> Create webhook** y configurá:

- URL: `https://<dominio-ngrok>/api/jira/webhook`
- Eventos: `Issue created` e `Issue updated`
- Filtro: `project = SCRUM`
- Secret: el mismo valor de `JIRA_WEBHOOK_SECRET`

Guardá el webhook. Si Jira ofrece **Test**, usalo y confirmá que Next.js registre una respuesta `202`.

### 6. Ejecutar el flujo de agentes

Creá una Story nueva en el proyecto `SCRUM`, con estado inicial `To Do`. Para una demo fácil de entender:

```text
Summary: Log in to an account
Description: Users should be able to log in to their account securely.
Comment: Users must be able to submit their email and password, receive a clear error for invalid credentials, and access the dashboard after a successful login.
```

Esperá el comentario del `Refinement Bot` antes de cambiar el estado. Luego seguí esta secuencia:

```text
To Do -> In Progress -> QA AUTOMATION -> Done
```

El resultado esperado es:

1. Al crear la Story, `Refinement Bot` mejora la descripción y agrega un comentario.
2. Al moverla a `In Progress`, `QA Discovery Bot` inspecciona `e2e/`, comenta la cobertura y propone tests faltantes.
3. Al llegar a `QA AUTOMATION`, `Test Author Bot` crea los tests, ejecuta Playwright y comenta los resultados.
4. El orquestador intenta mover la Story a `Done` después de Test Author.

Crear la Story y agregar el comentario son acciones separadas en Jira. Agregá el comentario inmediatamente después de crearla y esperá al bot antes de moverla de estado. Los cambios de descripción, comentarios y sprint pueden generar varios webhooks; eso es normal.

No ejecutes manualmente los agentes durante la demo. El webhook los inicia con la identidad bot correspondiente. Los tests generados por ejecuciones anteriores permanecen en `e2e/`; una nueva Story debe generar títulos que incluyan su propio Jira key.

### 7. Validar antes de grabar

En OpenCode verificá el MCP:

```bash
opencode mcp list
opencode agent list
```

Deberías ver `docker-default connected` y estos agentes:

```text
local-story-refiner (all)
local-qa-test-discovery (all)
local-test-author (all)
```

En la terminal de Next.js, cada webhook aceptado debe mostrar `202`. En Jira, verificá los comentarios de `Refinement Bot`, `QA Discovery Bot` y `Test Author Bot`.

### 8. Hosting permanente

Para una demo local no hace falta un hosting permanente. Si necesitás ejecutar la plataforma en modo producción en una máquina o servidor:

```bash
nvm use
npm ci
npx playwright install chromium
npm run build
npm run start
```

El servidor escucha en el puerto `3000` salvo que se configure otro puerto. En producción, usá una URL HTTPS estable en el webhook de Jira en lugar de una URL temporal de ngrok. Conservá `.env` como secreto del entorno del servidor y reiniciá la aplicación después de cambiarlo.

Este proyecto no es un despliegue serverless autónomo: el webhook inicia procesos `opencode` y necesita Node.js, OpenCode autenticado y acceso al MCP de Docker. Por eso, para hosting permanente usá una máquina o servicio con proceso persistente y Docker Desktop/MCP disponible. Un hosting serverless como Vercel no soporta este flujo tal como está implementado sin separar el worker de agentes en otro servicio persistente.

## Troubleshooting de la demo

- `ERR_NGROK_4018`: autenticá ngrok con `ngrok config add-authtoken '<TU_NGROK_TOKEN>'`.
- `401 Invalid webhook signature`: el Secret de Jira y `JIRA_WEBHOOK_SECRET` no son idénticos.
- `400 Missing webhook identifier`: el webhook no está enviando el header `X-Atlassian-Webhook-Identifier`.
- `202` sin actividad del agente: revisá que `npm run dev` siga ejecutándose y que el webhook apunte al dominio ngrok actual.
- Permiso rechazado para leer `.env`: no ejecutes el agente manualmente; reiniciá la demo mediante el webhook. Los agentes están instruidos para no leer `.env` directamente.
- `cloud id ... isn't explicitly granted`: los agentes deben usar el cloud ID `55630bf8-9fbf-4bab-bf46-7df60196d267`, no `site.atlassian.net`.
- El agente se detiene después de leer Jira: verificá que el webhook esté iniciado con Node 22 y que las variables de `.env` estén disponibles para `npm run dev`.

## Validación local

```bash
nvm use
npm run typecheck
npm run lint
npm run build
npm run test:e2e
```

## Guion de demo

1. Crear una issue de tipo `Story` en `To Do` con una descripción breve y un comentario de negocio.
2. Mostrar cómo Refinement Bot completa contexto, historia y criterios de aceptación.
3. Mover la Story a `In Progress`.
4. Mostrar el comentario de QA Discovery Bot con cobertura y casos faltantes.
5. Moverla a `QA AUTOMATION`.
6. Mostrar el spec generado por Test Author Bot, el resultado de Playwright y el autor del comentario.

## Estructura

- `app/page.tsx`: control room visual de la demo.
- `app/api/jira/webhook/route.ts`: receptor seguro del webhook.
- `lib/jira.ts`: cliente Jira REST con identidad por bot.
- `lib/jira-orchestrator.ts`: deduplicación, cola y disparadores.
- `.opencode/agents/`: prompts de los tres agentes.
- `e2e/`: evidencia Playwright.
- `docs/jira-mcp.md`: guía completa de Docker MCP y troubleshooting.

## Skills instaladas

Las skills se instalaron localmente en `/Users/matiasbinagora/.agents/skills/` y quedaron registradas en `skills-lock.json`:

- `tdd`: diseño de tests orientados a comportamiento.
- `to-tickets`: refinamiento y división de historias.
- `triage`: análisis y priorización de problemas QA.
- `playwright-dev`: autoría Playwright.
- `playwright-test-results`: lectura de resultados y diagnósticos Playwright.

La búsqueda de `qa` en skills.sh resultó obsoleta: el repositorio actual de Matt Pocock ya no publica una skill con ese nombre; `triage` es la alternativa instalada.
