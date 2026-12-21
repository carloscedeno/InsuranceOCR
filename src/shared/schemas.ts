import { z } from 'zod';

export const RamoSchema = z.enum([
  'Salud / HCM',
  'Automóvil',
  'Patrimonial / Pólizas',
]);
export type RamoType = z.infer<typeof RamoSchema>;

export const CaseStatusSchema = z.enum([
  'Faltan Recaudos',
  'En Revisión',
  'Listo para Aseguradora',
  'Enviado',
  'Enviado con Documentos Pendientes',
  'Reconsideración',
  'Rechazado',
  'Cerrado',
]);
export type CaseStatus = z.infer<typeof CaseStatusSchema>;

export const DocumentCategorySchema = z.enum([
  'Cédula de Identidad',
  'Informe Médico',
  'Récipe / Orden Médica',
  'Análisis / Examen',
  'Factura / Recibo',
  'Carnet / Licencia',
  'Presupuesto / Cotización',
  'Soporte General',
]);
export type DocumentCategory = z.infer<typeof DocumentCategorySchema>;

export const OcrEngineModeSchema = z.enum([
  'auto',
  'unlimited-ocr',
  'workers-ai',
  'heuristic',
]);
export type OcrEngineMode = z.infer<typeof OcrEngineModeSchema>;

export const ExpenseItemSchema = z.object({
  id: z.string(),
  concept: z.string().min(1),
  amountBs: z.number().nonnegative(),
  included: z.boolean().default(true),
});
export type ExpenseItem = z.infer<typeof ExpenseItemSchema>;

export const ExtractedDocumentSchema = z.object({
  id: z.string(),
  filename: z.string().min(1),
  mimeType: z.string().default('image/jpeg'),
  previewDataUrl: z.string().optional(),
  storagePath: z.string().optional(),
  category: DocumentCategorySchema,
  personName: z.string().default(''),
  cedulaRif: z.string().default(''),
  birthDate: z.string().optional(),
  date: z.string().default(''),
  providerOrCenter: z.string().default(''),
  diagnosisOrDetail: z.string().default(''),
  rawOcrText: z.string().default(''),
  ocrEngineUsed: z.string().default('heuristic'),
  items: z.array(ExpenseItemSchema).default([]),
  totalBs: z.number().nonnegative().default(0),
  bcvRateApplied: z.number().positive().optional(),
  currency: z.enum(['VES', 'USD']).default('VES').optional(),
  doctorOrSpecialty: z.string().optional(),
  hasWetPaidStamp: z.boolean().optional(),
  hasFiscalMachineNumber: z.boolean().optional(),
  hasPaymentSupport: z.boolean().optional(),
  issuerRif: z.string().optional(),
  invoiceNumber: z.string().optional(),
  controlNumber: z.string().optional(),
  hasFiscalAddress: z.boolean().optional(),
  isDeliveryNoteOrNonFiscal: z.boolean().optional(),
  isLegible: z.boolean().optional(),
  legibilityNote: z.string().optional(),
  addressedToInsurer: z.boolean().optional(),
});
export type ExtractedDocument = z.infer<typeof ExtractedDocumentSchema>;

export const CrossCheckAlertSchema = z.object({
  type: z.enum(['warning', 'success', 'info']),
  title: z.string(),
  detail: z.string(),
});
export type CrossCheckAlert = z.infer<typeof CrossCheckAlertSchema>;

export const ExclusionItemSchema = z.object({
  id: z.string(),
  condition: z.string().min(1),
  type: z.enum(['Permanente', 'Temporal']).default('Temporal'),
  endDate: z.string().optional(),
});
export type ExclusionItem = z.infer<typeof ExclusionItemSchema>;

export const CartaAvalTargetSchema = z.object({
  id: z.string(),
  targetName: z.string().min(1),
  amountBs: z.number().nonnegative().default(0),
  status: z.string().default('Pendiente'),
});
export type CartaAvalTarget = z.infer<typeof CartaAvalTargetSchema>;

export const DependentItemSchema = z.object({
  id: z.string(),
  fullName: z.string().min(2),
  cedulaRif: z.string().optional(),
  relationship: z.enum(['Cónyuge', 'Hijo/a', 'Padre/Madre', 'Empleado', 'Otro']).default('Hijo/a'),
  birthDate: z.string().optional(),
});
export type DependentItem = z.infer<typeof DependentItemSchema>;

export const PolicyStatusSchema = z.enum([
  'Vigente',
  'Por Renovar',
  'Vencida',
  'Suspendida',
]);
export type PolicyStatus = z.infer<typeof PolicyStatusSchema>;

export const PolicyRecordSchema = z.object({
  id: z.string(),
  insuredId: z.string(),
  insurer: z.string().min(1),
  ramo: RamoSchema.default('Salud / HCM'),
  policyNumber: z.string().optional(),
  insuredSumUsd: z.number().nonnegative().optional(),
  deductibleUsd: z.number().nonnegative().optional(),
  paymentFrequency: z.enum(['Anual', 'Semestral', 'Trimestral', 'Mensual']).default('Anual').optional(),
  startDate: z.string().optional(),
  renewalDate: z.string().optional(),
  status: PolicyStatusSchema.default('Vigente'),
  seniority: z.string().optional(),
  previousInsurer: z.string().optional(),
  policySchedulePath: z.string().optional(),
  exclusions: z.array(ExclusionItemSchema).default([]).optional(),
  notes: z.string().optional(),
  createdAt: z.string().optional(),
});
export type PolicyRecord = z.infer<typeof PolicyRecordSchema>;

export const InsuredRecordSchema = z.object({
  id: z.string(),
  cedulaRif: z.string().min(3),
  fullName: z.string().min(2),
  birthDate: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  defaultInsurer: z.string().default('Por asignar'),
  primaryRamo: RamoSchema.default('Salud / HCM'),
  seniority: z.string().optional(),
  previousInsurer: z.string().optional(),
  emissionFormRef: z.string().optional(),
  issuedPolicyRef: z.string().optional(),
  exclusions: z.array(ExclusionItemSchema).default([]).optional(),
  dependents: z.array(DependentItemSchema).default([]).optional(),
  notes: z.string().optional(),
  createdAt: z.string().optional(),
});
export type InsuredRecord = z.infer<typeof InsuredRecordSchema>;

export const CaseRecordSchema = z.object({
  id: z.string(),
  insuredId: z.string().nullable().optional(),
  policyId: z.string().nullable().optional(),
  patientName: z.string(),
  cedulaRif: z.string(),
  titularName: z.string().optional(),
  titularCedula: z.string().optional(),
  ramo: RamoSchema,
  insurer: z.string().default('Por asignar'),
  eventDate: z.string(),
  centerOrDoctor: z.string(),
  diagnosisOrReason: z.string(),
  bcvRate: z.number().positive(),
  approvedUsd: z.number().nonnegative().optional(),
  status: CaseStatusSchema,
  ticketNumber: z.string().optional(),
  preoperativeException: z.boolean().default(false).optional(),
  caseType: z.enum(['Reembolso', 'Carta Aval']).default('Reembolso').optional(),
  cartaAvalTargets: z.array(CartaAvalTargetSchema).default([]).optional(),
  documents: z.array(ExtractedDocumentSchema),
  createdAt: z.string().optional(),
});
export type CaseRecord = z.infer<typeof CaseRecordSchema>;

export const OcrExtractRequestSchema = z.object({
  filename: z.string().min(1).max(260),
  mimeType: z.string().min(3).max(120),
  base64Data: z.string().max(10_500_000).optional(),
  preExtractedText: z.string().max(250_000).optional(),
  bcvRate: z.number().positive().default(64.5),
  engineMode: OcrEngineModeSchema.default('auto'),
});
export type OcrExtractRequest = z.infer<typeof OcrExtractRequestSchema>;
