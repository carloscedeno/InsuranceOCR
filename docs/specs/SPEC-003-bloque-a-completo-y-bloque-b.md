# SPEC-003: Cierre Bloque A + Bloque B (Suscripción, Exclusiones y Cartas Avales)

## 1. Alcance
1. **Cierre Bloque A y fixes QA:**
   - Corregir USD de line items individuales en Visor para usar `selectedDoc.bcvRateApplied || bcvRate`.
   - Ensanchar input `N° Ticket / Incidencia` (`w-44`).
   - Refinar clasificación de estudios (`Análisis / Examen`) para documentos de `Grupo Oseo`, `RMN`, `RX`, `Calcáneo`, `Tobillo`.
   - `RF-06`: Detección de legibilidad (`isLegible`, `legibilityNote`).
   - `RF-11`: Coherencia de fechas entre factura de consulta e informe médico.
   - `RF-13`: Soporte de pago (`hasPaymentSupport`: voucher / foto billetes USD).
   - `RF-19`: Plantillas de **WhatsApp**, **Correo Aseguradora** y **Carta Explicativa de Reconsideración**.
2. **Bloque B (`RF-01`–`RF-04`, `RF-15`–`RF-17`):**
   - `asegurados`: `antiguedad`, `procedencia_otra_cia`, `planilla_emision_ref`, `poliza_emitida_ref`, `exclusiones_json` (`Permanente` | `Temporal` con `endDate`).
   - Cruce automático diagnóstico vs. exclusiones (`RF-04`).
   - `casos`: `tipo_tramite` (`Reembolso` | `Carta Aval`) y `cartas_avales_json` (múltiples cartas avales por procedimiento: clínica + casa comercial de insumos, `RF-17`).
   - Regla de Carta Aval (`RF-15`, `RF-16`): presupuesto en Bs. ≤ 7 días y dirigido a compañía de seguros.
