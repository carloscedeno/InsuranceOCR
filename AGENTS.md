# AGENTS.md — Constitución del Proyecto

> Este archivo es leído automáticamente por asistentes y agentes de IA al iniciar una sesión.
> Mantenlo conciso, actualizado y como fuente de verdad de las reglas del proyecto.

## 1. Propósito y Stack
- **Proyecto:** SegurOCR Venezuela
- **Descripción:** Plataforma web ultra-sencilla para corredores de seguros en Venezuela que lee recaudos (cédulas, informes médicos, órdenes, análisis, facturas y presupuestos) mediante OCR + IA gratuita, auto-registra asegurados por cédula, cruza coherencia documental, calcula Bs./USD a tasa BCV y exporta expedientes listos (PDF comprimido + Excel).
- **Stack:** TypeScript + React (Vite + Tailwind CSS) + Hono sobre Cloudflare Workers (`Workers Static Assets` + `Workers AI` + adaptador `Unlimited-OCR`) + Supabase (PostgreSQL + Storage).

## 2. Reglas de Oro para la IA
1. **Contexto dirigido primero:** Si existe un grafo de código (`graphify-out/` o MCP de grafo), consúltalo antes de usar `grep` o leer archivos completos.
2. **Spec antes de código:** Para cambios que afecten más de 2 archivos o agreguen lógica nueva, presenta un plan breve (archivos a tocar, riesgos, criterios de aceptación) antes de editar.
3. **Cambios quirúrgicos:** Modifica solo lo necesario para la tarea actual. No refactorices código ajeno sin aprobación explícita.
4. **Cero suposiciones:** Nunca inventes nombres de tablas, columnas, endpoints, variables de entorno o APIs. Verifica siempre en el código o esquema real.
5. **Evidencia obligatoria:** Nunca declares una tarea como "lista" sin ejecutar type-check, linter, tests relevantes y build tras tu última edición.
6. **Memoria persistente:** Si descubres un bug sutil, restricción o patrón importante, documéntalo en `.agent/lessons_learned.md`. Lo que solo queda en el chat se pierde.

## 3. Ciclo de Trabajo (Compounding Engineer)
1. **Context (`/prehook`):** Ubicar alcance, leer `docs/PRD_MASTER.md` y `.agent/lessons_learned.md`.
2. **Plan (`/plan`):** Definir especificación o `implementation_plan.md`.
3. **Work:** Implementar en pasos pequeños, tipado estricto y pruebas.
4. **Audit (`/audit`):** Correr linter, type-check, tests y revisar `git diff`.
5. **Compound (`/compound`):** Guardar aprendizajes en `.agent/lessons_learned.md`, `.agent/COMPOUND.md` y actualizar `docs/`.

## 4. Referencias Clave
- Producto y Roadmap: `docs/PRD_MASTER.md`
- Arquitectura: `docs/ARCHITECTURE.md`
- Reglas Modulares: `.agent/rules/`
- Workflows: `.agent/workflows/`
- Lecciones Aprendidas: `.agent/lessons_learned.md`
