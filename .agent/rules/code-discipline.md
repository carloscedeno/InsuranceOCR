# Disciplina de Código (Simplicidad y Calidad)

1. **Cambios quirúrgicos:** Toca únicamente los archivos y líneas requeridos por la tarea.
2. **DRY pragmático:** Si dos bloques repiten lógica, extrae un helper parametrizado. No crees abstracciones complejas para un solo uso.
3. **Funciones pequeñas y planas:** Prefiere *early returns* y evita anidamientos profundos (`if/else` múltiples).
4. **Separación de capas:**
   - `src/core/`: Lógica de negocio pura (sin llamadas directas a HTTP, DB ni sistema de archivos).
   - `src/infrastructure/`: Adaptadores externos (DB, APIs, Auth, Storage).
   - `src/presentation/`: UI, controladores HTTP o CLI.
5. **Manejo explícito de errores:** Prohibido silenciar errores (`catch {}` vacío). Falla rápido con contexto claro.
6. **Validación en fronteras:** Valida todo input externo (formularios, requests, archivos, env vars) con esquemas tipados.
