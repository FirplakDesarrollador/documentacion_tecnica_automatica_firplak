# CLAUDE.md

Responde en español.

Las reglas del repo viven en un solo lugar, `AGENTS.md`, compartido con Codex, OpenCode y Gemini. Se importa aquí para que Claude Code las cargue automáticamente; no dupliques reglas en este archivo.

@AGENTS.md

## Solo para Claude Code

- MCP del proyecto en `.mcp.json`: `sap-readonly` (SAP B1 Service Layer, solo lectura) y `supabase` (limitado a I+D con `--project-ref`). Ambos se lanzan con `scripts/mcp-with-env.mjs`, que carga `.env` sin copiar secretos a la configuración.
- `scripts/mcp-sap-readonly-server.mjs` está en `.gitignore` (herramienta local); si falta en esta máquina, el MCP `sap-readonly` no arranca.
