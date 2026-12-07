# SPEC-001: Prueba Inicial Funcional (Carga sin Registro + OCR + Supabase + Cloudflare)

## 1. Problema y Resultado Esperado
Permitir realizar las primeras pruebas reales subiendo fotos de WhatsApp o PDFs (cédula, informe médico, examen, factura/presupuesto) sin formularios previos, extrayendo automáticamente los parámetros básicos (*Paciente, Cédula/RIF, Tipo de Documento, Fecha, Centro/Médico, Diagnóstico/Detalle y Costo Bs./USD a tasa BCV*), verificando si la cédula ya existe en Supabase para agregar al asegurado en 1 clic, y dejando el repositorio listo para `localhost` y despliegue automático en Cloudflare.

## 2. Archivos a Crear o Modificar
### Configuración y Base de Datos
- `package.json`, `tsconfig.json`, `vite.config.ts`, `wrangler.jsonc`, `index.html` — Configuración full-stack Vite + React + Hono para Cloudflare Workers (`Workers Static Assets` + binding `AI`).
- `scripts/supabase_init.sql` — Script SQL idempotente para crear tablas `asegurados`, `casos`, `documentos` y bucket `documentos` en Supabase.

### Código por Capas (`src/`)
- `src/shared/schemas.ts` — Esquemas Zod y tipos estrictos para documentos extraídos, asegurados, casos y montos Bs./USD.
- `src/core/venezuela-helpers.ts` — Normalización de cédula/RIF (`V-12345678`), cálculo multimoneda Bs./USD, consolidación de lote documental y detección de recaudos faltantes.
- `src/core/parser-fallback.ts` — Extractor heurístico puro sobre texto crudo de `Unlimited-OCR` (detecta cédulas, fechas `dd/mm/yyyy`, diagnósticos, tipos de documento y montos en Bs./USD).
- `src/infrastructure/ocr/ocr-provider.ts` — Adaptador gratuito que conecta a `Unlimited-OCR` (Hugging Face Space HTTP API) y `Cloudflare Workers AI` (`env.AI`) con fallback resiliente.
- `src/infrastructure/supabase/client.ts` & `src/infrastructure/supabase/repositories.ts` — Operaciones seguras sobre `asegurados`, `casos`, `documentos` y subida a Supabase Storage.
- `src/presentation/api/worker.ts` — Entrypoint del Cloudflare Worker con Hono (`/api/health`, `/api/ocr/extract`, `/api/bcv-rate`).
- `src/presentation/web/App.tsx` & `src/presentation/web/main.tsx` — Interfaz estilo WhatsApp Web (barra lateral de asegurados, carga drag-and-drop múltiple, banner 1-clic de nueva cédula, tarjetas de parámetros básicos editables y visor OCR).

### Pruebas (`tests/`)
- `tests/unit/venezuela-helpers.test.ts` — Tests unitarios con Vitest para normalización de cédulas, cálculo BCV, clasificación de documentos y extracción heurística sobre salidas reales de OCR.
- `tests/integration/worker-api.test.ts` — Tests de integración de los endpoints del Worker (`/api/health`, validación de payload en `/api/ocr/extract`).

## 3. Riesgos y Mitigaciones
1. **Límites de peso/tiempo en Cloudflare Workers:** Imágenes de celular muy pesadas (8–12 MB) pueden tardar al enviarse. *Mitigación:* En el navegador se auto-optimiza/redimensiona la imagen (ej. máx 1800px manteniendo nitidez de texto) antes de subirla y enviarla al OCR.
2. **Disponibilidad de Hugging Face Space gratuito:** El Space público de `Unlimited-OCR` puede tener cola en horas pico. *Mitigación:* Cadena automática `Unlimited-OCR` -> `Cloudflare Workers AI Vision` (`env.AI`) -> parser estructurado, garantizando respuesta en segundos.
3. **Seguridad de credenciales Supabase:** Uso exclusivo de variables de entorno (`.env` / `.dev.vars` excluidos en `.gitignore`) y consultas parametrizadas vía `@supabase/supabase-js`.

## 4. Criterios de Aceptación Verificables
1. `npm run typecheck` (`tsc --noEmit`) pasa con 0 errores.
2. `npm test` (`vitest run`) pasa el 100% de tests unitarios e integración.
3. `npm run build` compila cliente React + bundle de Cloudflare Worker sin errores.
4. En `npm run dev` (y tras `git push` a Cloudflare), subir una imagen/PDF extrae los parámetros básicos, consulta en Supabase si la cédula existe y permite registrar al asegurado y su caso en 1 clic.
