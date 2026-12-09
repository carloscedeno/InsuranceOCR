# SPEC-002: Auditoría Pro de Reembolsos (Feedback Yeimy — Bloque A) + Tasa BCV Histórica por Fecha de Factura

## 1. Problema y Resultado Esperado
Incorporar las reglas operativas reales de correduría venezolana levantadas por Yeimy (`RF-06` a `RF-14`, `RF-18` a `RF-20`) y el cálculo exacto en USD usando la **tasa BCV del día de emisión de cada factura**, evitando rechazos en aseguradoras (*Mercantil, Caracas, La Internacional, etc.*).

## 2. Alcance y Archivos a Modificar
1. **Esquemas y Base de Datos (`src/shared/schemas.ts`, `scripts/supabase_init.sql`, `src/infrastructure/supabase/repositories.ts`):**
   - `ExtractedDocument`: agregar `bcvRateApplied?: number`, `bcvRateDate?: string`, `currency?: 'VES' | 'USD'`, `doctorOrSpecialty?: string`, `hasWetPaidStamp?: boolean`, `hasFiscalMachineNumber?: boolean`, `hasPaymentSupport?: boolean`, `isPreoperative?: boolean`.
   - `CaseRecord`: agregar `ticketNumber?: string`, `preoperativeException?: boolean`, y ampliar `CaseStatusSchema` con `'Enviado con Documentos Pendientes'`, `'Reconsideración'` y `'Rechazado'`.
2. **Tasa BCV Histórica por Fecha (`src/infrastructure/ocr/bcv-service.ts`, `src/presentation/api/worker.ts`):**
   - `GET /api/bcv-rate?date=DD/MM/YYYY`: consulta el histórico oficial BCV (`ve.dolarapi.com/v1/historicos/dolares/oficial`) con caché en memoria del Worker y selecciona la tasa vigente para la fecha de emisión de la factura (o el último día hábil BCV anterior si cayó fin de semana/feriado).
   - Al extraer cada factura (`POST /api/ocr/extract`), si tiene fecha `doc.date`, resuelve automáticamente su tasa BCV del día correspondiente (o respeta la tasa BCV impresa en la factura si el OCR la leyó).
3. **Reglas de Negocio Puras (`src/core/venezuela-helpers.ts`):**
   - `computeCaseTotals`: calcula el equivalente USD de **cada factura según su propia `bcvRateApplied`** (con fallback a la tasa global) y suma los totales exactos en Bs. y USD.
   - `evaluateCrossChecks`:
     - **Regla de 30 días continuos (`RF-12`):** marca facturas > 30 días desde su emisión como **extemporáneas** (salvo si el caso tiene activa la **Excepción preoperatoria**).
     - **Diagnóstico definitivo (`RF-09`):** alerta si el informe médico solo indica control normal / impresión diagnóstica sin patología confirmada.
     - **Requisitos fiscales y soportes (`RF-10`, `RF-13`):** alertas preventivas no bloqueantes por ausencia de sello húmedo de pagado (clínicas), máquina fiscal (farmacias) o voucher/foto de billetes USD.
     - **Coherencia por médico/especialidad (`RF-07`):** agrupa y muestra los documentos/gastos por médico o especialidad cuando hay múltiples consultas en un envío.
4. **UI y Exportadores (`src/presentation/web/App.tsx`, `src/infrastructure/exporters/pdf-exporter.ts`, `src/infrastructure/exporters/excel-exporter.ts`):**
   - **Visor con Zoom (`RF-08`):** botones `+`, `-` y `100%` + clic para ampliar imagen en el Visor Documento vs. OCR.
   - **Desglose Bs./USD por tasa del día de factura:** columna editable `Tasa BCV (Fecha)` en cada fila de factura.
   - **Ticket / Incidencia y nuevos estatus (`RF-18`):** campo `N° Ticket / Incidencia` en cabecera del caso + selector de estatus ampliado.
   - **Empaquetado PDF (`RF-20`):** selector **"Todo unido (ej. Mercantil)"** vs **"Solo médicos/estudios (sin facturas)"**.

## 3. Criterios de Aceptación
- `npm run typecheck`, `npm run lint`, `npm test` (incluyendo pruebas unitarias de tasa BCV histórica por fecha, regla de 30 días + excepción preoperatoria y agrupación por médico) y `npm run build` pasan con 0 errores.
- Despliegue verificado en `https://insuranceocr.carlos-cedeno-balbas.workers.dev`.
