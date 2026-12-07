# PRD Master — SegurOCR Venezuela

> Fuente de verdad del producto. Mantener actualizado tras cada entrega.

## 1. Visión y Problema
- **Problema:** Los corredores de seguros en Venezuela reciben decenas de fotos desordenadas de WhatsApp y PDFs (cédulas, informes médicos, órdenes, análisis, recibos y presupuestos) y pierden horas registrando clientes a mano, transcribiendo diagnósticos/fechas, convirtiendo montos Bs./USD a tasa BCV y comprimiendo archivos para los portales de las aseguradoras.
- **Usuario objetivo:** Corredores de seguros independientes y sociedades de corretaje en Venezuela (abierto a todos los ramos: Salud/HCM, Automóvil, Patrimoniales y Pólizas).
- **Propuesta de valor:** Interfaz estilo WhatsApp Web con **cero registro manual previo**: el corredor suelta los archivos, el sistema detecta la cédula (preguntando en 1 clic si desea agregar al asegurado), extrae los parámetros clave y arma el expediente auditado listo para enviar.

## 2. Alcance del MVP (v1.0 — Por Etapas)
- [x] **Etapa 1 (Prueba Inicial Funcional):** Carga directa de documentos (imágenes/PDF) sin formulario previo, lectura gratuita con `Unlimited-OCR` / `Workers AI`, auto-detección de cédula con alta de asegurado en 1 clic en Supabase, extracción editable de parámetros básicos (*Paciente, Cédula, Fecha, Diagnóstico/Motivo, Centro/Médico y Costo Bs./USD con tasa BCV*) y persistencia real en Supabase.
- [x] **Etapa 2 (Gestión y Auditoría base incluida):** Cartera lateral estilo WhatsApp Web, estatus CRM del caso, plantillas abiertas multi-ramo, checklist de recaudos faltantes, cruce de coherencia (ej. ítems fuera de récipe) y generador de mensaje para WhatsApp.
- [x] **Etapa 3 (Empaquetado Comercial base incluido):** Exportación en 1 clic de PDF único ordenado y comprimido + archivo Excel de 3 hojas con relación de gastos y datos extraídos.

## 3. Fuera de Alcance (por ahora)
- Validaciones fiscales estrictas del SENIAT (expresamente excluidas para mantener agilidad multi-ramo).
- Contabilidad de comisiones SUDEASEG o facturación administrativa interna de la correduría.
- Bot directo de API oficial de WhatsApp Business (en v1.0 el corredor arrastra archivos y copia el texto listo para WhatsApp).

## 4. Estado Actual
- **En progreso:** Especificación `SPEC-001` para Etapa 1 (Prueba Inicial Funcional en Cloudflare + Supabase).
- **Completado:** Definición de flujo UX unificado, prototipo HTML interactivo y enlace de configuración base.
