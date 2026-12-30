---
description: Guarda en la memoria del proyecto (KI y Mapy) lo aprendido en un chat de trabajo, con aprobación del usuario y sin afectar Git.
---

# Archivar aprendizajes de una sesión

Guarda lo que servirá en el futuro. No archiva el chat ni resume la sesión.

## Dónde va cada cosa

Cada dato tiene un solo dueño. En los demás lugares se pone una referencia, no una copia.

| Tipo de aprendizaje | Destino |
|---|---|
| Regla de negocio o paso de un proceso de Firplak | Mapy: la tarjeta del flujo que ya describe ese proceso |
| Qué hace SamiGen, por qué se decidió así, ideas descartadas | Mapy: el flujo propio de SamiGen, si existe |
| Detalle de código: archivos, contratos, trampas técnicas | KI en `.gemini/antigravity/knowledge/` |
| Regla que toda IA debe cumplir siempre | `AGENTS.md` (repo público: sin datos internos) |
| Estado general del proyecto | `AI_README.md`, solo si ese estado cambió |

- **Mapy** es la plataforma de flujos de Firplak (MapyWork). Su conector MCP puede aparecer como `VIBEWORKFLOW`. Usa el entorno `FIRPLAK`.
- Si Mapy no está conectado, propón igual el destino, dilo en el cierre y deja el texto en el chat para guardarlo después. No lo des por guardado.
- El entorno `FIRPLAK` lo ve otra gente de la empresa. No lleves allí detalles de seguridad, permisos internos ni datos personales.

## Pasos

### 1. Reunir
- La conversación: decisiones, correcciones del usuario, errores e ideas descartadas.
- Los commits de esta sesión: `git log --oneline --since="<inicio de la sesión>"` y `git show --stat <commit>`. Descarta los que hizo otro chat.
- Lo que falta por guardar: `git status --short`. Un cambio anterior a esta sesión es de otro chat: no lo toques ni lo atribuyas a este.

`git diff` por sí solo no basta: no muestra lo que ya tiene commit.

### 2. Filtrar
Guarda un aprendizaje solo si ayudará en otra sesión **y** no se deduce leyendo el código o Git:
- decisiones y su motivo;
- reglas de negocio;
- trampas y causas de errores difíciles;
- ideas descartadas y por qué.

No guardes listas de archivos cambiados, resúmenes de sesión, avances temporales ni nada que ya esté escrito. Si nada pasa el filtro, dilo y termina.

### 3. Comprobar y buscar dónde encaja
- Confirma cada dato en el código, la base o la conversación. Si no se pudo probar, escríbelo como "sin comprobar".
- Lee `INDEX.md` y los KI del tema. En Mapy, usa `search_flows`, `search_nodes` y `search_knowledge`, y lee completa la tarjeta candidata.
- Busca contradicciones: ¿lo aprendido vuelve falso algo ya guardado?
- Prefiere completar lo existente. Crea un KI o una tarjeta solo si ninguno cubre el tema.

### 4. Proponer
Muestra una tabla y espera la aprobación del usuario:

| Aprendizaje | Destino (KI o flujo y tarjeta) | Acción | Texto actual → texto nuevo |
|---|---|---|---|

La acción es **agregar**, **corregir** o **eliminar**. En las dos últimas, muestra siempre el texto actual. Pregunta si falta algo importante. Aprobar los KI no aprueba Mapy: el usuario debe ver ambos destinos.

### 5. Escribir
Aplica solo lo aprobado.
- **Corrige en el sitio.** Reemplaza lo que dejó de ser cierto; no agregues debajo una versión que lo contradiga. Conserva el motivo del cambio si evita repetir el error.
- No toques contenido de otros temas.
- **KI:** actualiza `last_modified` en `metadata.json`. Un KI nuevo usa `<slug>/KI.md` y `<slug>/metadata.json`.
- **Índice:** agrega o ajusta la fila en `INDEX.md` y comprueba que cada KI con contenido tenga la suya.
- **Mapy:** consulta `get_ontology` antes de crear tarjetas. Relee la tarjeta justo antes de editarla, porque `rich_text` se reemplaza completo: envía el documento entero y conserva lo ajeno. Una regla o un hallazgo va en el documento de una tarjeta, no en una tarjeta nueva.
- **Nunca** escribas claves, tokens, valores de `.env` ni datos personales.

### 6. Verificar y cerrar
- Relee lo escrito, también en Mapy.
- Informa qué se agregó, corrigió o eliminó, en qué lugar, y qué quedó sin comprobar o pendiente.
- No hagas commit ni push de los KI por tu cuenta: el repositorio es público.
