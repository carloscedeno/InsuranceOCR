# Validación Estratégica v2 — MiroFish v2 + Stress Test Profundo (SegurOCR Venezuela)

> **Fecha:** 2026-12-21  
> **Fuentes:**  
> 1. Simulación MiroFish v2 (`sim_ae6333a5cdb2`, reporte parcial 79% `report_4ad5d6a73d92`, 3 secciones completas en español — `e:\MiroFish\reporte_segurocr_v2_es.md`).  
> 2. Auditoría real de funcionalidades desplegadas en `https://insuranceocr.carlos-cedeno-balbas.workers.dev` (`SPEC-002` y `SPEC-003`).  
> **Modelo v2:** `qwen/qwen3-235b-a22b-2507` (OpenRouter, sin geo-bloqueo) + Zep Cloud.

---

## Parte 1 — Salto de Calidad: MiroFish v1 vs. v2

| Dimensión | Corrida v1 (`sim_9482d0e6b99c`) | Corrida v2 (`sim_ae6333a5cdb2`) |
| :--- | :--- | :--- |
| **Ontología** | Contaminada (`Excel`, `Google Drive`, `WhatsApp Web` como personas) | **Limpia** (8 perfiles humanos/institucionales reales) |
| **Idioma** | Casi todo en inglés | **100% en español** |
| **Acciones simuladas** | 49 (muchos likes/reposts repetitivos) | **55 interacciones con debates sustantivos** |
| **Calidad del reporte** | 6.5 KB (Sección 1 rota con `<tool_call>`) | **11.7 KB limpios** en `section_01`–`section_03` *(detenido al 79% solo por `402 in_flight_budget_exhausted` temporal de OpenRouter)* |
| **Especificidad Venezuela** | Genérica | **Alta:** factura fiscal vs. Zelle/Binance, sellos superpuestos, récipes manuscritos, tasa BCV de emisión, responsabilidad legal, churn en meses bajos |

---

## Parte 2 — Stress Test: Lo que Dijo MiroFish v2 vs. Lo que YA Existe en SegurOCR

Un hallazgo clave de cruzar el debate contra nuestro código real es distinguir **brechas de producto reales** de **brechas de comunicación/demo**:

| Objeción levantada en MiroFish v2 | Estado REAL hoy en `SegurOCR` | Brecha real a atacar |
| :--- | :--- | :--- |
| **"Necesito tasa BCV del día de emisión, no la actual"** | **YA CONSTRUIDO** (`/api/bcv-rate?date=...` + `bcvRateApplied` por factura + botón `BCV del día`) | **Comunicación:** mostrarlo en los primeros 15 segundos de cualquier demo. |
| **"Necesito alertas SENIAT, regla 30 días, excepción preoperatoria y Cartas Avales <= 7 días"** | **YA CONSTRUIDO** (`SPEC-002` + `SPEC-003`) | **Comunicación + alcance:** aclarar que es *validación preventiva*, no asesoría fiscal oficial. |
| **"Necesito privacidad y poder borrar datos de clientes"** | **Parcial:** botón de borrado definitivo en 1 clic (`Supabase + Storage`) ya existe. | **Real (Legal/Confianza):** falta **pantalla/aviso de privacidad**, multi-tenant/autenticación por corredor (RLS real con login) y cláusula de consentimiento/disclaimer. |
| **"Falla en sellos superpuestos, récipes manuscritos y fotos movidas"** | **Parcial:** `Workers AI Vision` (`llama-4-scout`) + alerta `RF-06` de legibilidad + edición inline. | **Real (Técnica):** **el umbral crítico de abandono es aquí.** Medir tasa real de error en 20 documentos sucios de Venezuela (no solo Pedro Rojas). |
| **"Sin factura fiscal venezolana no podemos deducir el gasto ($45/mes)"** | **No existe** (no hay pasarela ni facturación fiscal local). | **Real (Comercial B2B):** para independientes sirve Pago Móvil/Zelle prepago; para sociedades formales se necesita figura/aliado que emita factura fiscal SENIAT. |
| **"Roles/permisos para que una asistente no borre un caso por error"** | **No existe** (aún no hay login multi-usuario ni roles). | **Real (Plan Oficina `$45/mes`):** necesario *solo* después de validar que 3+ oficinas quieran pagar. |
| **"Soporte local rápido + curva de aprendizaje"** | **No definido** (es producto temprano). | **Real (Operativa):** WhatsApp de soporte directo + video de 90 segundos. |
| **"¿Quién asume la responsabilidad si la IA se equivoca?"** | **No explícito en UI.** | **Real (UX/Legal):** agregar banner/checkbox corto: *"Pre-revisión asistida por IA — el corredor valida los datos antes de emitir a la aseguradora"*. |

---

## Parte 3 — Unit Economics y Estrategia de Precios Realista (Venezuela)

### Costos variables estimados hoy (arquitectura ultra-ligera)
- **Cloudflare Workers + Static Assets:** `$0` (tier gratuito hasta 100k req/día; luego `$5/mes`).
- **Cloudflare Workers AI (`llama-4-scout`):** tier gratuito diario generoso (10k neuronas/día); costo marginal muy bajo por lote de imágenes.
- **Supabase (PostgreSQL + Storage):** `$0` en fase piloto (500 MB DB + 1 GB Storage; luego `$25/mes` Pro cuando supere límites o requiera backups automáticos).
- **Punto de equilibrio de infraestructura:** Con **2 clientes del Plan Independiente (`$19`)** o **4 paquetes prepago (`$12`)**, cubres costos de nube; el costo real es **tu tiempo de soporte y ventas**.

### Estructura de precios recomendada (revisada con v2)
1. **Entrada cero fricción:** **10 expedientes gratis** (sin tarjeta).
2. **Producto Gancho (Target #1 — Independientes):** **Paquete Prepago `$12 USD` por 25 expedientes — SIN fecha de vencimiento** (`$0.48` por expediente).
   - *Por qué gana en v2:* elimina el miedo a los "meses flojos" y se paga fácil por **Pago Móvil (BCV)**, transferencia o Zelle.
3. **Plan Independiente (`$19 USD/mes`):** Solo ofrecerlo como **upgrade** cuando un corredor ya compró 2 paquetes prepago y procesa >35 expedientes/mes.
4. **Plan Oficina / Corretaje (`$45–$65 USD/mes`):** Venderlo **solo con piloto asistido** e incluyendo **multi-usuario + permisos** (sin botón de borrado para asistentes) + **factura fiscal venezolana** (cuando constituyas / alíes facturación local).
5. **Plan B — Marca Blanca / Alianza:** Explorar venta B2B2C a una sociedad de corretaje mediana (500+ pólizas) o asociación de productores de seguros antes de gastar en publicidad masiva.

---

## Parte 4 — Los 5 Riesgos Fatales (Primeros 6 Meses) y Cómo Evitarlos

| # | Riesgo Fatal | Probabilidad | Señal de alarma | Mitigación inmediata |
| :--- | :--- | :---: | :--- | :--- |
| **1** | **Abandono por OCR imperfecto ("trabajo doble")** | **Alta** | El corredor tiene que re-tipear más de 3 campos por factura. | Medir precisión real en 10 lotes de casos feos (farmacia, récipes, sellos). Priorizar **edición ultra-rápida lado a lado** y mostrar solo confianza baja en amarillo. |
| **2** | **Choque contable en firmas formales (sin factura fiscal)** | **Alta** | Corredor dice *"me encantó, pero administración no aprueba Zelle sin factura"*. | Arrancar con independientes (prepago `$12` Pago Móvil/Zelle) mientras defines cómo facturar fiscalmente para el tier `$45+/mes`. |
| **3** | **Desconfianza de privacidad y falta de login** | **Media-Alta** | Corredor se niega a subir la primera cédula real a una URL pública sin usuario/clave. | **Siguiente mejora técnica prioritaria antes de vender en serio:** agregar **Auth real de Supabase + RLS por corredor** y pantalla simple de privacidad + disclaimer de responsabilidad. |
| **4** | **Competir contra el hábito gratuito (Excel + asistente)** | **Alta** | El usuario prueba 1 caso y no vuelve a entrar la semana siguiente. | No vender "IA", vender **resultado medible**: *"de 45 minutos armando PDF + Excel + BCV a 5 minutos sin devoluciones"*. Medir minutos ahorrados reales. |
| **5** | **Parálisis de desarrollo (seguir agregando features sin cobrar)** | **Muy Alta** | Sumar 10 funciones nuevas con 0 pagos reales. | **Congelar features grandes** hasta que 5 corredores prueben casos reales y al menos **2 paguen un paquete de `$12`**. |

---

## Parte 5 — A Quién Venderle Primero (y a Quién NO)

- **Atacar PRIMERO (Early Adopters):**
  - Corredores pragmáticos con **70–150 pólizas HCM** (perfil *Yeimy*), saturados de devoluciones por BCV / 30 días / Cartas Avales.
  - Corredores jóvenes digitales (perfil *Luis*), activos en WhatsApp/redes que valoran proyectar imagen profesional.
- **Atacar SEGUNDO (cuando haya Auth + Factura Fiscal):**
  - Pequeñas sociedades de corretaje de 2–6 personas (perfil *Andrea Villalobos*) a `$45–$65/mes`.
- **NO gastar energía todavía en:**
  - Corredores veteranos ultra-escépticos (perfil *Carlos Mendoza*) sin urgencia digital. Se convencen solos más adelante con testimonios de colegas.

---

## Parte 6 — Plan de Acción Concreto (Próximos 7 Días)

1. **No construir más features de negocio** hasta completar 5 pruebas reales.
2. **Únicas 2 mejoras técnicas de confianza recomendadas antes de abrir a terceros:**
   - **Disclaimer visible de 1 línea** en el expediente: *"Herramienta de pre-revisión asistida por IA. Verifica los montos y recaudos antes de consignar ante la aseguradora."*
   - **Auth/Login privado por corredor (Supabase Auth + RLS)** para que ningún corredor vea casos de otro.
3. **Enviar este mensaje de WhatsApp a Yeimy + 3–4 corredores/asistentes reales:**
   > *"Hola [Nombre], monté una versión de prueba de **SegurOCR Venezuela** (la herramienta que lee cédulas, informes y facturas, calcula Bs./USD a la **tasa BCV del día exacto de emisión**, alerta vencimientos de 30 días / Cartas Avales de 7 días / requisitos SENIAT y te arma el PDF único + Excel + mensaje de WhatsApp). No quiero venderte nada hoy: solo quiero regalarte **10 expedientes gratis** para que pruebes 1 caso real de esta semana en `https://insuranceocr.carlos-cedeno-balbas.workers.dev` y me digas con total sinceridad: 1) ¿Te ahorró tiempo o te tocó trabajar doble? 2) ¿Qué te dio desconfianza? 3) Si te resuelve eso todos los meses, ¿pagarías **$12 por 25 expedientes sin vencimiento** o **$19/mes**?"*
4. **Criterio de decisión (Go / Ajustar / Pivotar):**
   - **GO:** >= 2 de 5 dicen *"lo pagaría hoy"* y procesan >= 2 casos reales cada uno.
   - **AJUSTAR:** Valoran el flujo pero fallan en lectura de fotos -> invertir 1 semana solo en mejorar precisión OCR y UX de corrección rápida.
   - **PIVOTAR:** No perciben suficiente ahorro de tiempo frente a su asistente -> explorar venta como herramienta interna para **clínicas / casas comerciales / departamentos de siniestros de aseguradoras** (B2B).
