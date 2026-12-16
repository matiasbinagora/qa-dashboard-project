# QA Dashboard · Piloto de producto y QA

El objetivo es seguir una historia de Jira desde el refinamiento hasta las pruebas que demuestran que cumple sus criterios de aceptación. El piloto tendrá tres roles independientes para producto, análisis de cobertura y automatización.

**Estado** — Fase 1 completada. La [demo histórica](old/README.md) está archivada. En la fase 2 construiremos un gestor de tareas y documentaremos sus historias fundacionales. Todavía no hay una aplicación activa ni un paquete para instalar en la raíz.

Consultá el [plan de ejecución](PLAN.md) para ver las fases de Jira, OpenAI Agents SDK, Docker y AWS.

## Preparar el entorno local

Instalá Git, [nvm](https://github.com/nvm-sh/nvm) y [direnv](https://direnv.net/). Activá el [hook de direnv para tu shell](https://direnv.net/docs/hook.html). En zsh se configura una sola vez con `eval "$(direnv hook zsh)"` en `~/.zshrc`.

```bash
git clone https://github.com/matiasbinagora/qa-dashboard-project.git
cd qa-dashboard-project
nvm install
nvm use
cat .envrc
direnv allow .
direnv exec . node --version
git remote -v
```

Al entrar al directorio, direnv selecciona Node 22 según `.nvmrc` y carga `.env` si existe. Al salir restaura el entorno anterior. La fase 1 no requiere credenciales. Mantené los secretos en `.env` local y revisá cualquier cambio en `.envrc` antes de volver a autorizarlo.

Para colaborar, verificá tu identidad con `gh api user --jq .login` y el destino con `gh repo view --json nameWithOwner`. El repositorio canónico es [matiasbinagora/qa-dashboard-project](https://github.com/matiasbinagora/qa-dashboard-project).

## Archivo histórico

El archivo reúne código, configuración de ejemplo, pruebas, agentes, presentaciones, videos y documentación. Las reglas, los mapas de agentes y skills, y la versión de Node permanecen en la raíz. Las instrucciones del README anterior se refieren a la demo histórica.

Los enlaces originales apuntaban a rutas absolutas de la máquina de desarrollo. En el archivo se resuelven dentro de `old/`.

| Enlace original | Destino original desde la raíz | Destino relativo archivado |
|---|---|---|
| `.codex/agents` | `.agents/adapters/codex` | `../.agents/adapters/codex` |
| `.opencode/agents` | `.agents/agents` | `../.agents/agents` |

## Recuperación local

El respaldo privado `.phase1-local/` está excluido de Git y Docker. Existe solo en la máquina original. No lo publiques. El archivo `.env` quedó fuera del respaldo y de `old/`.

- `HEAD`, `status`, `index-list` y `untracked` identifican el estado inicial.
- `index` y `staged/` conservan el índice original y sus contenidos. `staged.patch` y `unstaged.patch` permiten reproducir las dos capas respecto de la revisión guardada.
- `working/` conserva los archivos de trabajo, incluidos los que aún no tenían seguimiento. `manifest.json` registra SHA-256 y permisos, o el destino en el caso de enlaces.
- `originals/` conserva los originales retirados, incluidas dependencias y salidas regenerables.

Para recuperar un archivo sin sobrescribir el árbol actual, copiá su ruta desde `working/` a un destino vacío. Para recuperar la versión preparada usá `staged/`. Por ejemplo, desde la raíz podés comparar ambas versiones con `diff .phase1-local/staged/opencode.json .phase1-local/working/opencode.json`. Los enlaces del respaldo conservan los destinos absolutos originales.
