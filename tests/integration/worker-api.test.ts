import { describe, expect, it } from 'vitest';
import { app } from '../../src/presentation/api/worker';
import { buildExpedienteExcelXml } from '../../src/infrastructure/exporters/excel-exporter';
import { generateUnifiedExpedientePdf } from '../../src/infrastructure/exporters/pdf-exporter';

const mockEnv = {
  UNLIMITED_OCR_SPACE_URL: 'https://baidu-unlimited-ocr-2.hf.space',
  VITE_SUPABASE_URL: 'https://example.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
} as unknown as Env;

describe('Integración API Cloudflare Worker y Exportadores', () => {
  it('GET /api/health responde estado ok', async () => {
    const res = await app.request('/api/health', { method: 'GET' }, mockEnv);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { status: string; service: string };
    expect(json.status).toBe('ok');
    expect(json.service).toBe('segurocr-venezuela');
  });

  it('POST /api/ocr/extract rechaza payloads inválidos con código 400 (validación Zod)', async () => {
    const res = await app.request(
      '/api/ocr/extract',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: '' }),
      },
      mockEnv,
    );
    expect(res.status).toBe(400);
  });

  it('POST /api/ocr/extract procesa texto OCR real y devuelve documento clasificado y valorizado', async () => {
    const res = await app.request(
      '/api/ocr/extract',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: 'informe_clinica_avila.txt',
          mimeType: 'text/plain',
          preExtractedText:
            'CLÍNICA EL ÁVILA\nPaciente: María Fernanda Gómez\nC.I.: V-18.452.910\nFecha: 06/12/2026\nDiagnóstico: Bronquitis aguda bacteriana',
          bcvRate: 64.5,
          engineMode: 'heuristic',
        }),
      },
      mockEnv,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      document: {
        category: string;
        cedulaRif: string;
        personName: string;
        diagnosisOrDetail: string;
      };
    };

    expect(body.document.category).toBe('Informe Médico');
    expect(body.document.cedulaRif).toBe('V-18452910');
    expect(body.document.personName).toContain('María Fernanda Gómez');
    expect(body.document.diagnosisOrDetail).toContain('Bronquitis aguda');
  });

  it('genera PDF unificado válido y libro Excel de 3 hojas', async () => {
    const sampleCase = {
      id: 'case-test-1',
      insuredId: null,
      patientName: 'Pedro Salazar',
      cedulaRif: 'V-19882410',
      ramo: 'Salud / HCM' as const,
      insurer: 'Seguros Mercantil',
      eventDate: '05/12/2026',
      centerOrDoctor: 'CMDLT',
      diagnosisOrReason: 'Gastritis aguda',
      bcvRate: 64.5,
      status: 'En Revisión' as const,
      documents: [
        {
          id: 'doc-1',
          filename: 'factura.jpg',
          mimeType: 'image/jpeg',
          category: 'Factura / Recibo' as const,
          personName: 'Pedro Salazar',
          cedulaRif: 'V-19882410',
          date: '05/12/2026',
          providerOrCenter: 'Farmatodo',
          diagnosisOrDetail: 'Medicamentos gástricos',
          rawOcrText: 'Total Pagado: Bs. 3.225,00',
          ocrEngineUsed: 'heuristic',
          items: [{ id: 'i1', concept: 'Esomeprazol', amountBs: 3225, included: true }],
          totalBs: 3225,
        },
      ],
    };

    const pdfBytes = await generateUnifiedExpedientePdf(sampleCase);
    expect(pdfBytes.byteLength).toBeGreaterThan(500);
    const header = new TextDecoder().decode(pdfBytes.subarray(0, 5));
    expect(header).toBe('%PDF-');

    const excelXml = buildExpedienteExcelXml(sampleCase);
    expect(excelXml).toContain('1_Resumen_Caso');
    expect(excelXml).toContain('2_Desglose_Bs_USD');
    expect(excelXml).toContain('3_Soportes_OCR');
    expect(excelXml).toContain('Pedro Salazar');
  });

  it('tolera campos opcionales en null devueltos por modelos de Workers AI sin descartar el documento', async () => {
    const mockAiWithNulls = {
      run: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                category: 'Informe Médico',
                personName: 'Pedro Rojas Rangel',
                cedulaRif: 'V-13833845',
                birthDate: null,
                date: '11/11/2026',
                providerOrCenter: 'Clínica Sanatrix',
                diagnosisOrDetail: 'Tendinitis aguda del Aquiles Derecho',
                rawOcrText: 'Paciente: Pedro Rojas Rangel CI 13833845',
                printedBcvRate: null,
                currency: null,
                hasWetPaidStamp: null,
                hasFiscalMachineNumber: null,
                issuerRif: null,
                invoiceNumber: null,
                controlNumber: null,
                hasFiscalAddress: null,
                isDeliveryNoteOrNonFiscal: null,
                items: [],
              }),
            },
          },
        ],
      }),
    } as unknown as Ai;

    const envWithMockAi = {
      ...mockEnv,
      AI: mockAiWithNulls,
    } as unknown as Env;

    const res = await app.request(
      '/api/ocr/extract',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: 'informe.jpg',
          mimeType: 'image/jpeg',
          base64Data: 'ZmFrZQ==',
          bcvRate: 937.35,
          engineMode: 'workers-ai',
        }),
      },
      envWithMockAi,
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      document: { personName: string; cedulaRif: string; category: string };
    };
    expect(json.document.category).toBe('Informe Médico');
    expect(json.document.personName).toBe('Pedro Rojas Rangel');
    expect(json.document.cedulaRif).toBe('V-13833845');
  });
});
