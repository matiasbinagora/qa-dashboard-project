# Jira MCP con Docker Desktop

## Estado esperado

El servidor `Atlassian` debe aparecer en **MCP Toolkit -> Profiles -> Default Profile** con referencia `default` y estado **Authenticated**.

## Configuración rápida por CLI

```bash
docker mcp profile list
docker mcp profile show default
docker mcp gateway run --profile default
```

Si el servidor no está agregado:

1. MCP Toolkit -> **Catalog**.
2. Buscar `jira` o `Atlassian`.
3. Agregar el resultado `Atlassian` publicado por Docker al perfil `default`.
4. Volver a **Profiles -> Default Profile** y abrir la configuración.
5. Completar `atlassian.jira.url`, `atlassian.jira.username` y el secreto `atlassian.jira.api_token`.

## OpenCode

El repositorio configura el gateway local en `opencode.json`. El comando de gateway usa transporte `stdio`; no requiere puerto, ngrok ni un servidor HTTP separado. Reiniciá OpenCode después de modificarlo.

## Verificación

```bash
opencode mcp list
```

Probá una consulta de solo lectura sobre `SCRUM-1`. Si no aparece el servidor, confirmá Docker Desktop 4.62+, que el perfil se llama `default` en minúsculas y reiniciá OpenCode.

## Seguridad

- El token principal se guarda en Docker Desktop, no en el repositorio.
- Los tokens de bots se guardan en `.env`.
- El MCP no reemplaza las identidades de los bots automáticos.
- Revocá el token desde Atlassian si se comparte accidentalmente.
