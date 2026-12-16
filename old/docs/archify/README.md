# QA Control Room · Galería Archify

Abrir [index.html](index.html) en un navegador. No requiere iniciar Next.js. Cada HTML de diagrama es autónomo; para compartir la galería completa, conservar esta carpeta con sus miniaturas.

## Ejemplos

- [Arquitectura técnica](technical-architecture.html) — mapa de componentes, seguridad, cola por issue, agentes, Playwright y escrituras en Jira. [Fuente JSON](technical-architecture.json), [capturas](technical-architecture.visual-check.html).
- [01-arquitectura](01-arquitectura.html) — `architecture`. [Fuente JSON](01-arquitectura.json), [capturas](01-arquitectura.visual-check.html).
- [02-estados](02-estados.html) — `lifecycle`. [Fuente JSON](02-estados.json), [capturas](02-estados.visual-check.html).
- [03-secuencia](03-secuencia.html) — `sequence`. [Fuente JSON](03-secuencia.json), [capturas](03-secuencia.visual-check.html).
- [04-responsabilidades](04-responsabilidades.html) — `workflow`. [Fuente JSON](04-responsabilidades.json), [capturas](04-responsabilidades.visual-check.html).
- [05-evidencia](05-evidencia.html) — `dataflow`. [Fuente JSON](05-evidencia.json), [capturas](05-evidencia.visual-check.html).
- [06-identidades](06-identidades.html) — `architecture`. [Fuente JSON](06-identidades.json), [capturas](06-identidades.visual-check.html).

## Base del contenido

- `app/api/jira/webhook/route.ts`: HMAC, identificador y respuesta HTTP.
- `lib/jira-orchestrator.ts`: deduplicación en memoria, cola por issue, ejecución de OpenCode y transiciones.
- `lib/jira.ts` y `scripts/jira-bot.mjs`: REST e identidades bot.
- `AGENTS.md`, `README.md`, `opencode.json` y `e2e/`: contratos de agentes, conexión MCP y evidencia.

El diagrama de arquitectura técnica es la vista recomendada para documentación interna: sigue el evento desde Jira hasta el webhook firmado, la cola por issue, OpenCode, los agentes, Playwright y la escritura autenticada de vuelta en Jira. El retorno de Jira REST se dibuja por el perímetro para mantener separado el camino de entrada y el camino de evidencia.

El ciclo muestra estados Jira en el primer carril y consecuencias de un fallo del proceso Test Author en los carriles inferiores; estas consecuencias no son estados adicionales del board. La ruta de error es ilustrativa de esa etapa. El orquestador también registra otros errores. El avance automático exige que el proceso OpenCode termine con código 0; no existe una comprobación directa del reporte de Playwright.

La secuencia representa una ejecución aceptada que espera la tarea anterior de su issue. Un duplicado devuelve `accepted: false` y no inicia otra ejecución; los eventos fuera del alcance tampoco se ejecutan. La respuesta 202 y el inicio del proceso son asíncronos, sin garantía de orden observable en la red.

Los datos del dashboard son de demostración. Estos diagramas describen el código; no certifican una ejecución de Jira ni resultados de tests.

## Verificación

Los seis artefactos pasaron 9/9 comprobaciones showcase, con 0 errores y 0 advertencias. Chrome verificó ausencia de desbordes en 1440×900, 1600×1000, 1920×1080 y 2048×1320. Se capturaron ambos temas en los tamaños extremos. Se inspeccionaron visualmente las capturas dark a 1440×900 y light a 2048×1320.

Los recibos automáticos conservan `visualReview: pending` porque no acreditan revisión humana. La revisión visual separada está registrada en [verification.json](verification.json), junto con los SHA-256 que vinculan cada especificación y HTML. No se probaron manualmente todas las interacciones o formatos de exportación del visor.

Los textos están en español. La interfaz fija y el atributo `lang` del visor generado quedan en inglés por las opciones de idioma de Archify.

## Regeneración de un ejemplo

```sh
nvm use
node ~/.agents/skills/archify/bin/archify.mjs validate architecture docs/archify/01-arquitectura.json --quality showcase --json
node ~/.agents/skills/archify/bin/archify.mjs deliver architecture docs/archify/01-arquitectura.json docs/archify/01-arquitectura.html --quality showcase --json
node ~/.agents/skills/archify/bin/archify.mjs visual-check docs/archify/01-arquitectura.html --json
```

Cualquier modificación requiere regenerar sus recibos y revisar de nuevo las capturas.
