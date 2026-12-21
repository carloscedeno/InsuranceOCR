/**
 * Catálogo inicial de aseguradoras en Venezuela y planes internacionales frecuentes.
 * Diseñado para ser extensible/configurable por corredor en fases futuras.
 */
export const VENEZUELA_INSURERS: readonly string[] = [
  'Seguros Mercantil',
  'Seguros Caracas',
  'Mapfre La Seguridad',
  'Seguros Pirámide',
  'Seguros Universitas',
  'Seguros Venezuela',
  'Seguros Constitución',
  'Seguros Qualitas',
  'Seguros La Internacional',
  'Banesco Seguros',
  'Seguros Federal',
  'Seguros Nuevo Mundo',
  'Seguros Los Andes',
  'Seguros Catatumbo',
  'Seguros Guayana',
  'Seguros Altamira',
  'Seguros Ávila',
  'Seguros Caroní',
  'Seguros Corporativos',
  'Seguros La Previsora',
  'Seguros La Vitalicia',
  'Oceánica de Seguros',
  'Real Seguros',
  'Hispana de Seguros',
  'Zuma Seguros',
  'Estar Seguros',
  'Atrio Seguros',
  'Seguros Bolívar',
  'VUMI',
  'Best Doctors',
  'Bupa',
  'Redbridge',
];

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/**
 * Filtra aseguradoras por subcadena insensible a mayúsculas y acentos.
 */
export function filterInsurers(
  query: string,
  customList: readonly string[] = VENEZUELA_INSURERS,
): string[] {
  const q = stripAccents(query.trim());
  if (!q) return [...customList];
  return customList.filter((insurer) => stripAccents(insurer).includes(q));
}
