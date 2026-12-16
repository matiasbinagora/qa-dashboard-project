# Piloto de producto y QA con Jira, OpenAI y AWS

Estado al 16 de diciembre de 2026 — Fase 1 completada. La fase 2 queda pendiente.

El piloto debe demostrar que una Story nueva se puede refinar, desarrollar y verificar con evidencia reproducible, incluso con la Mac apagada. El desarrollo de la funcionalidad queda a cargo de una persona. Los tres agentes intervienen en producto y QA.

## 1. Preservar la versión anterior en `old/`

Se verificaron 591 entradas del índice, 603 del respaldo y 258 del archivo. Se restauraron cinco archivos de muestra. Ver [recuperación local](README.md#recuperación-local).

- [x] Ejecutar `nvm use`, inventariar HEAD, índice, cambios locales, archivos sin seguimiento, ignorados y enlaces. Al planificar había 590 entradas de estado y ningún remoto configurado.
- [x] Guardar una copia local recuperable de los cambios preparados y sin preparar. Archivar en `old/` la aplicación, agentes anteriores, configuración de ejemplo, pruebas, documentación y material de la demo. Documentar los destinos de enlaces absolutos sin copiar directorios globales.
- [x] Mantener activos en la raíz Git, reglas del repositorio, mapas de agentes y skills, versión de Node, exclusiones y este plan. Mantener secretos fuera del archivo y del control de versiones. Excluir dependencias, cachés y salidas regenerables.
- [x] Comparar manifiesto y hashes antes de retirar originales. Excluir `old/` del descubrimiento de pruebas, compilación, lint, contexto de Docker y búsquedas de los agentes.

**Salida** — Restauración de muestra verificada y árbol activo sin componentes heredados accidentales.

## 2. Construir la aplicación y documentar las historias de origen

Propuesta de alcance inicial — Gestor de tareas con Next.js, TypeScript, PostgreSQL, Vitest y Playwright. Definir las historias en archivos locales antes de implementar. Los códigos F son referencias internas temporales.

| Ref. | Historia fundacional | Criterio verificable |
|---|---|---|
| F01 | Como integrante del equipo quiero crear tareas | Un título válido persiste al recargar. Uno vacío muestra un error y no crea registros. |
| F02 | Quiero consultar y editar mis tareas | Al editar una tarea, solo cambia la seleccionada y conserva su identificador. |
| F03 | Quiero completar y reabrir tareas | Ambos cambios persisten y actualizan el recuento de pendientes. |
| F04 | Quiero filtrar por estado | Todas, pendientes y completadas presentan los resultados correctos, incluido el estado vacío. |

- [ ] Preparar datos ficticios y un procedimiento repetible de reinicio. Leer la guía local de Next.js antes de implementar. Agregar pruebas de reglas de negocio, persistencia y recorridos de usuario.
- [ ] Registrar por historia los criterios Given/When/Then, archivos, revisión de código y resultados. Reservar el filtro por prioridad para la demo.

**Salida** — Aplicación ejecutable desde una instalación limpia, con datos reproducibles y matriz de evidencia por historia. Incorporar las claves reales a los títulos de pruebas en la fase 3.

## 3. Configurar el backlog SCRUM

- [ ] Verificar estados, transiciones y permisos para `To Do → In Progress → QA AUTOMATION → Done`. Conservar las historias existentes. Verificar que el receptor anterior esté desconectado del piloto antes de importar.
- [ ] Crear las cuatro Stories con etiqueta `foundation` desde el alta. Buscar la referencia de origen antes de crear para evitar duplicados. Indicar explícitamente que documentan trabajo fundacional sin alterar fechas ni atribuirlo a los agentes.
- [ ] Vincular claves reales, commits y pruebas. Actualizar títulos con `[SCRUM-…]`, ejecutar las suites y registrar evidencia antes de pasar a Done. Usar credenciales de bot para escrituras automatizadas.
- [ ] Limitar el webhook a Stories de SCRUM del piloto con etiqueta `agent-pilot`. Excluir `foundation` también en el receptor. Probar el filtro con eventos simulados.

**Salida** — Cuatro historias trazables. Repetir la importación no crea duplicados ni ejecuta agentes.

## 4. Implementar tres roles con OpenAI Agents SDK

| Rol | Disparador | Acceso y resultado |
|---|---|---|
| Product Analyst | Creación de Story elegible | Lee la Story y comentarios. Mejora la descripción, conserva hechos y comenta preguntas pendientes. |
| QA Analyst | Entrada en QA AUTOMATION con revisión de código identificada | Lee el código y las pruebas de esa revisión. Publica una matriz de criterios, cobertura, faltantes y bloqueos. |
| QA Automation Engineer | Análisis completo con casos automatizables | Escribe solo pruebas faltantes en una rama aislada, ejecuta suites, publica evidencia y abre un PR. |

- [ ] Usar TypeScript y salidas estructuradas. Probar [codexTool experimental](https://openai.github.io/openai-agents-js/guides/tools/) dentro del contenedor del tercer rol. Si no resulta viable, usar herramientas acotadas de lectura, parche y ejecución del SDK. Verificar que el diff solo incluya rutas permitidas.
- [ ] Separar credenciales y herramientas por rol. Ejecutar las pruebas sin secretos de publicación. Validar la clave autorizada en el servidor y tratar texto de Jira y código como datos sin autoridad para cambiar permisos.
- [ ] Mantener In Progress durante el desarrollo. Sin revisión disponible o con criterios ambiguos, informar el bloqueo. Si no faltan casos, validar la suite existente sin generar un PR vacío.
- [ ] Reservar transiciones al orquestador. Propuesta de cierre — evidencia de suites requeridas sobre la revisión final, criterios cubiertos, sin fallos ni resultados faltantes y PR integrado cuando corresponda. Un proceso que termina con éxito no basta.

**Salida** — Pruebas de contrato y permisos por rol, incluyendo un informe fallido con proceso exitoso que deja la Story abierta.

## 5. Validar el flujo local con Docker Compose

- [ ] Levantar aplicación, base de datos, receptor, cola y ejecutores. Usar adaptadores locales para Jira, GitHub y modelo en pruebas repetibles. Usar una copia aislada del código por ejecución.
- [ ] Validar firma, identificador, proyecto, tipo y etiquetas. Deduplicar de forma persistente y serializar por Story. Ignorar actualizaciones propias sin bloquear transiciones legítimas.
- [ ] Simular evento duplicado, reinicio, firma inválida, tarea fallida y reintento. Verificar que no se repitan comentarios ni PR.
- [ ] Conectar un remoto GitHub de prueba y validar una Story real del piloto con bots y modelo real. Para esta prueba local se puede usar ngrok temporalmente. Registrar costos y duración.

**Salida** — Un recorrido exitoso y otro bloqueado, con clave Jira, SHA, identificador de ejecución y reportes. Distinguir evidencia simulada de evidencia real.

## 6A. Preparar infraestructura como código

Propuesta — [AWS CDK con TypeScript](https://docs.aws.amazon.com/cdk/v2/guide/work-with-cdk-typescript.html) en `infra/`, con síntesis a CloudFormation.

    Jira → API Gateway → Lambda de ingreso → DynamoDB → Streams → SQS FIFO
    SQS FIFO → Lambda de despacho → ECS Fargate (una tarea por rol)
    ECS → EventBridge → Lambda de resultados → DynamoDB / Jira
    Tareas → OpenAI, GitHub, Jira y S3 según permisos
    ECR → imágenes    Secrets Manager → secretos    CloudWatch → logs y alarmas

- [ ] Persistir evento y trabajo pendiente de forma atómica antes de responder. Usar clave Jira como grupo de cola. Añadir cola de mensajes fallidos, límites de concurrencia y control de ejecución activa por Story hasta finalizar Fargate.
- [ ] Correlacionar cada trabajo con su tarea ECS. Distinguir lanzamiento de finalización mediante [eventos de ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_task_events.html). Reconciliar trabajos vencidos y verificar reportes privados en S3.
- [ ] Definir red y salida a Internet, roles IAM por tarea, cifrado, retención, límites de gasto y política de eliminación. Incluir hosting de la app de prueba y su base, o levantar una instancia efímera junto a las pruebas y documentar dónde se muestra la app.
- [ ] Probar plantillas y ejecutar `cdk synth`. Estimar costo por ejecución y gasto fijo de red, almacenamiento, base de datos y modelos.

**Salida** — Plantilla revisable, pruebas de infraestructura y estimación de costos sin crear recursos.

## 6B. Desplegar en AWS

- [ ] Definir cuenta, región, presupuesto y dominio del entorno de prueba. Verificar acceso a GitHub, Jira, OpenAI y AWS. Revisar `cdk diff` y preparar reversión.
- [ ] Desplegar, cargar secretos por canales seguros, publicar imágenes y apuntar el webhook del piloto al endpoint HTTPS. Evitar dos receptores activos.
- [ ] Probar con la Mac apagada, incluyendo fallo y reintento. Documentar cómo pausar el webhook, revertir y retirar los recursos sin perder evidencia.

**Salida** — Ciclo remoto verificable sin ngrok, Docker Desktop ni sesiones personales.

## 7. Observabilidad y dashboard

- [ ] Mostrar datos reales por Story, rol, revisión, duración, costo estimado, pruebas, PR y evidencia. Diferenciar trabajo en cola, ejecutándose, bloqueado, fallido y completado.
- [ ] Restringir acceso a reportes. Alertar sobre mensajes fallidos, ejecuciones estancadas y cierres sin evidencia. Validar los datos contra Jira y los reportes.

**Salida** — Se puede explicar un fallo desde el tablero hasta el resultado individual sin exponer secretos.

## 8. Preparar discurso y escenario de grabación

| Tiempo | Pantalla | Guion inicial |
|---|---|---|
| 0:00–0:30 | App y backlog histórico | “Ya podemos organizar tareas. Ahora queremos encontrar las urgentes sin recorrer toda la lista.” |
| 0:30–1:10 | Nueva Story en Jira | “Producto transforma esa necesidad en criterios verificables y pregunta qué significa urgente.” |
| 1:10–1:50 | Cambio de código preparado | “Acordamos que urgente significa prioridad alta. El desarrollo está listo y pasamos la historia a QA.” |
| 1:50–2:40 | Matriz y PR de pruebas | “QA detecta que falta probar la combinación de prioridad y estado. El tercer agente agrega esa prueba.” |
| 2:40–3:30 | Reporte fallido y corrección | “El filtro incluye tareas completadas al pedir solo pendientes. La historia queda abierta hasta corregirlo.” |
| 3:30–4:00 | Dashboard y Jira | “La nueva ejecución confirma la corrección. Podemos seguir cada criterio hasta la prueba y el cambio que lo resolvió.” |

**Salida** — Ensayo con datos ficticios, dos revisiones preparadas, capturas de respaldo y tiempos medidos. Identificar cualquier corte de espera y ocultar secretos. La grabación queda fuera de esta fase.
