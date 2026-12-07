# Arquitectura del Sistema — SegurOCR Venezuela

## 1. Stack Tecnológico
| Capa | Tecnología | Notas |
| :--- | :--- | :--- |
| Frontend / UI | TypeScript + React + Vite + Tailwind CSS | SPA servida vía Cloudflare Workers Static Assets |
| Backend / API | Hono sobre Cloudflare Workers | Endpoints `/api/*` en el mismo Worker |
| Motor OCR / IA | Adaptador Híbrido Gratis (`Unlimited-OCR` HF Space + Cloudflare `Workers AI`) | Lee imágenes de WhatsApp y PDFs multipágina a costo $0 |
| Base de Datos y Archivos | Supabase (PostgreSQL + Storage) | Proyecto `hkjzanxngaieozfumpnh` |
| Infra / Deploy | GitHub (`carloscedeno/InsuranceOCR`) -> Cloudflare Workers Builds | Despliegue continuo por `git push` + pruebas locales con Wrangler/Vite |

## 2. Estructura de Capas (`src/`)
- `src/core/`: Entidades (`Insured`, `CaseFile`, `ExtractedDocument`), reglas puras de extracción/normalización de cédulas venezolanas (`V-`, `E-`, `J-`), conversión Bs./USD con tasa BCV, checklist por plantilla abierta y cruce documental. Cero dependencias de HTTP/DB.
- `src/infrastructure/`:
  - `supabase/`: Cliente y repositorios hacia Supabase PostgreSQL y Storage (`documentos`).
  - `ocr/`: Adaptadores hacia `Unlimited-OCR` (API Gradio Hugging Face) y `Cloudflare Workers AI` (`env.AI`), más consulta de tasa BCV.
  - `exporters/`: Generadores de PDF unificado/comprimido y Excel (`.xlsx`).
- `src/presentation/`:
  - `api/`: Rutas HTTP en Hono (`/api/health`, `/api/ocr/extract`, `/api/bcv`).
  - `web/`: Interfaz React estilo WhatsApp Web (barra lateral de asegurados/casos + zona de carga directa + resumen ejecutivo y pestañas de detalle).
- `src/shared/`: Esquemas de validación tipados (Zod), tipos compartidos y utilidades de formato (`Bs.`, `USD`, fechas).

## 3. Flujo Principal de Datos
```text
[Fotos/PDFs del Corredor]
   -> [Presentation Web] Sube archivo a Supabase Storage y envía solicitud a /api/ocr/extract
   -> [Presentation API (Worker)] Valida input (Zod) e invoca caso de uso en [Core]
   -> [Infrastructure OCR] Procesa con Unlimited-OCR / Workers AI -> Texto + JSON estructurado
   -> [Core] Normaliza Cédula/RIF, calcula Bs/USD (BCV) y verifica si existe en Cartera
   -> [Infrastructure Supabase] Guarda Caso/Documentos y (con 1 clic) registra al Asegurado
```
