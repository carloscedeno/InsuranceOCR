# Regla de Eficiencia de Contexto y Grafo de Código

1. **Grafo primero (si está disponible):** Antes de usar `grep` o leer archivos completos, consulta el Knowledge Graph del proyecto (`query_graph`, `get_impact_radius`, `semantic_search_nodes` o `graphify query`).
2. **Lectura acotada:** Lee únicamente los rangos de líneas relevantes (funciones/clases específicas), no archivos enteros de cientos de líneas salvo que sea imprescindible.
3. **Mantener el grafo al día:** Tras modificar código, actualiza el grafo si el proyecto usa indexación local (`graphify update .`).
