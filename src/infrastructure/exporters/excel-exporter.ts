import type { CaseRecord } from '../../shared/schemas';
import { computeCaseTotals, convertBsToUsd } from '../../core/venezuela-helpers';

function escapeXml(val: string | number): string {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Construye un libro Excel SpreadsheetML (.xls compatible nativo con Excel y LibreOffice)
 * con 3 hojas (Resumen, Desglose_Bs_USD y Documentos_OCR) sin dependencias vulnerables externas.
 */
export function buildExpedienteExcelXml(caseRecord: CaseRecord): string {
  const totals = computeCaseTotals(caseRecord.documents, caseRecord.bcvRate);

  const summaryRows: Array<[string, string | number]> = [
    ['Expediente ID', caseRecord.id],
    ['Paciente / Asegurado', caseRecord.patientName],
    ['Cédula / RIF', caseRecord.cedulaRif],
    ['Ramo', caseRecord.ramo],
    ['Aseguradora', caseRecord.insurer],
    ['Fecha Consulta / Evento', caseRecord.eventDate],
    ['Centro / Médico / Taller', caseRecord.centerOrDoctor],
    ['Diagnóstico / Motivo', caseRecord.diagnosisOrReason],
    ['Estatus', caseRecord.status],
    ['Tasa BCV (Bs/USD)', caseRecord.bcvRate],
    ['Total Reconocido (Bs.)', totals.totalBs],
    ['Total Reconocido (USD)', totals.totalUsd],
  ];

  const expenseRows: Array<[string, string, string, number, number, number, string]> = [];
  for (const doc of caseRecord.documents) {
    const docRate =
      doc.bcvRateApplied && doc.bcvRateApplied > 0 ? doc.bcvRateApplied : caseRecord.bcvRate;
    for (const item of doc.items) {
      expenseRows.push([
        doc.date || caseRecord.eventDate,
        doc.providerOrCenter || doc.filename,
        item.concept,
        item.amountBs,
        docRate,
        convertBsToUsd(item.amountBs, docRate),
        item.included ? 'Incluido' : 'Excluido',
      ]);
    }
  }

  const renderCell = (v: string | number) => {
    const type = typeof v === 'number' ? 'Number' : 'String';
    return `<Cell><Data ss:Type="${type}">${escapeXml(v)}</Data></Cell>`;
  };

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="1_Resumen_Caso">
  <Table>
   <Row><Cell><Data ss:Type="String">Campo</Data></Cell><Cell><Data ss:Type="String">Valor</Data></Cell></Row>
   ${summaryRows.map(([k, v]) => `<Row>${renderCell(k)}${renderCell(v)}</Row>`).join('\n   ')}
  </Table>
 </Worksheet>
 <Worksheet ss:Name="2_Desglose_Bs_USD">
  <Table>
   <Row>
    ${['Fecha', 'Proveedor', 'Concepto', 'Monto Bs.', 'Tasa BCV (Fecha)', 'Equiv. USD', 'Estado'].map(renderCell).join('')}
   </Row>
   ${expenseRows.map((r) => `<Row>${r.map(renderCell).join('')}</Row>`).join('\n   ')}
  </Table>
 </Worksheet>
 <Worksheet ss:Name="3_Soportes_OCR">
  <Table>
   <Row>
    ${['Archivo', 'Clasificación', 'Persona', 'Cédula', 'Fecha', 'Diagnóstico / Detalle'].map(renderCell).join('')}
   </Row>
   ${caseRecord.documents
     .map(
       (d) =>
         `<Row>${[
           d.filename,
           d.category,
           d.personName,
           d.cedulaRif,
           d.date,
           d.diagnosisOrDetail,
         ]
           .map(renderCell)
           .join('')}</Row>`,
     )
     .join('\n   ')}
  </Table>
 </Worksheet>
</Workbook>`;
}
