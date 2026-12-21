# Validación Inicial de Mercado — MiroFish v1 (SegurOCR Venezuela)

> **Fecha:** 2026-12-20  
> **Origen:** Simulación multi-agente en MiroFish (`sim_9482d0e6b99c`, reporte `report_a0c410bd2810`)  
> **Configuración:** `deepseek/deepseek-chat` vía OpenRouter + Zep Cloud  
> **Fuente completa en español:** `e:\MiroFish\reporte_segurocr_es.md`  
> **Volumen simulado:** `72/72` rondas en Twitter (`29` acciones) y `72/72` rondas en Reddit (`20` acciones) = **49 interacciones totales**.

---

## 1. Veredicto Inicial
La simulación predice **reacciones mixtas**: el mercado reconoce el valor de automatizar la lectura documental, ahorrar tiempo y reducir errores ante el **SENIAT**, pero la adopción y el pago dependen de resolver **4 objeciones concretas** desde el primer contacto.

## 2. Las 4 Objeciones Clave Detectadas

| Objeción | Señal detectada en la simulación | Cómo responder en producto / pitch |
| :--- | :--- | :--- |
| **1. Precio y transparencia** | Corredores independientes y firmas pequeñas dudan de pagar mensualidad fija (`$19`–`$45/mes`) sin probar el ahorro real; temen costos ocultos. | Empezar con **10 expedientes gratis**; ofrecer **paquete prepago sin suscripción** (ej. `$12` / 25 expedientes) antes de empujar mensualidad. Mostrar precios claros desde el inicio. |
| **2. Resistencia al cambio (asistentes)** | El perfil *asistente administrativa* expresó fricción para salir de **Excel / Google Drive** y preguntó por la curva de aprendizaje. | No venderlo como "un software nuevo", sino como *"arrastra las fotos y descarga el PDF listo"*. Incluir video de 60–90 seg + onboarding corto. |
| **3. Seguridad y privacidad de datos** | Alta preocupación por subir cédulas, facturas e informes médicos sensibles a la nube (generó el único `DISLIKE_POST` en Reddit). | Dejar explícito en el landing y pitch que los datos están cifrados, aislados por corredor y cuentan con **borrado definitivo en 1 clic** por caso o archivo. |
| **4. Integración con WhatsApp Web** | Los corredores ya reciben los recaudos por WhatsApp; desconectar la app de ese flujo frena la adopción. | Corto plazo: flujo ultra-rápido drag & drop desde WhatsApp Web. Mediano plazo: evaluar bot/webhook de WhatsApp o extensión ligera. |

## 3. Hipótesis de Precios a Validar con Corredores Reales
- **Prueba inicial:** 10 expedientes gratis (cero riesgo).
- **Pago por uso (entrada baja fricción):** Paquete de **25 expedientes por `$12 USD`**.
- **Plan Independiente:** `$19 USD/mes` (hasta 60 expedientes/mes, 1 usuario).
- **Plan Corretaje / Oficina:** `$45 USD/mes` (ilimitado, hasta 4 asistentes, CRM y exclusiones compartidas).

## 4. Limitaciones de Esta Corrida (Leer con Criterio)
- El extractor de ontología de MiroFish clasificó herramientas y conceptos (`Excel`, `Google Drive`, `WhatsApp Web`, `HCM`, `Salud`, `Patrimoniales`) como si fueran personas debatiendo.
- Aunque el documento semilla (`seed_segurocr_venezuela.md`) estaba en español, la mayoría de las respuestas salieron en inglés y repitieron los mismos 5 temas iniciales.
- La Sección 1 del `full_report.md` original imprimió un `<tool_call>` sin procesar (`panorama_search`).
- **Conclusión metodológica:** Este veredicto sirve como **checklist de objeciones y hipótesis de pricing**, NO reemplaza la validación con corredores reales.

## 5. Próximos Pasos Concretos (Para Retomar Luego)
1. **Validación real con 3–5 corredores** (empezando por Yeimy) usando la app en producción: `https://insuranceocr.carlos-cedeno-balbas.workers.dev`.
2. **Preguntas clave tras probar 1 caso real de la semana:**
   - ¿Cuánto tiempo te ahorró frente a hacerlo manual?
   - ¿Qué te dio desconfianza o te faltó antes de subirlo a la aseguradora?
   - ¿Preferirías pagar **`$12` por 25 expedientes** o **`$19/mes`**?
3. **Ajustar landing / pitch / pricing** según las respuestas reales y contrastar contra las 4 objeciones de este documento.
