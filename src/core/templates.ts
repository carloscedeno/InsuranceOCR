import type { DocumentCategory, RamoType } from '../shared/schemas';

export interface RamoTemplate {
  id: string;
  name: string;
  ramo: RamoType;
  requiredDocs: DocumentCategory[];
  description: string;
}

export const DEFAULT_TEMPLATES: RamoTemplate[] = [
  {
    id: 'tpl-salud-hcm',
    name: 'Salud / HCM — Reembolso y Carta Aval',
    ramo: 'Salud / HCM',
    requiredDocs: [
      'Cédula de Identidad',
      'Informe Médico',
      'Récipe / Orden Médica',
      'Análisis / Examen',
      'Factura / Recibo',
    ],
    description:
      'Extrae paciente, fecha de consulta/estudio, diagnóstico, laboratorio y montos Bs./USD.',
  },
  {
    id: 'tpl-automovil',
    name: 'Automóvil — Siniestro o Emisión',
    ramo: 'Automóvil',
    requiredDocs: [
      'Cédula de Identidad',
      'Carnet / Licencia',
      'Presupuesto / Cotización',
      'Soporte General',
    ],
    description:
      'Verifica titular, placa/vehículo, licencias y presupuesto de taller en Bs./USD.',
  },
  {
    id: 'tpl-patrimonial',
    name: 'Patrimonial / Pólizas — Abierto',
    ramo: 'Patrimonial / Pólizas',
    requiredDocs: [
      'Cédula de Identidad',
      'Presupuesto / Cotización',
      'Factura / Recibo',
    ],
    description:
      'Plantilla abierta para cualquier cuadro póliza, cotización, fianza o recibo.',
  },
];

export function getTemplateForRamo(
  ramo: RamoType,
  templates: RamoTemplate[] = DEFAULT_TEMPLATES,
): RamoTemplate {
  return templates.find((t) => t.ramo === ramo) ?? DEFAULT_TEMPLATES[0];
}
