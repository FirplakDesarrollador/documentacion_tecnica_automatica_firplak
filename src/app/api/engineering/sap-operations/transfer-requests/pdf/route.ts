import { NextResponse } from 'next/server'
import { z } from 'zod'
import { launchBrowser } from '@/lib/export/launchBrowser'
import { apiGuard } from '@/utils/auth/access'

export const runtime = 'nodejs'
const optionalText = z.string().nullable().optional()
const schema = z.object({
  operation: z.object({ actorEmail: optionalText, destinationWarehouse: optionalText, sourceWarehouse: optionalText, businessComment: optionalText, operationContext: z.object({ responsible: z.object({ email: optionalText }).nullable().optional() }).passthrough() }).passthrough(),
  request: z.object({ docEntry: z.number(), docNum: z.number().nullable(), docDate: optionalText, contactPerson: z.number().nullable().optional(), fromWarehouse: optionalText, toWarehouse: optionalText, businessComment: optionalText, lines: z.array(z.object({ itemCode: z.string(), itemDescription: optionalText, unitOfMeasure: optionalText, quantity: z.number(), transferType: optionalText }).passthrough()).max(2000) }).passthrough(),
})
function escapeHtml(value: unknown): string {
  return String(value ?? '-').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}
const styles = `@page { size: letter portrait; margin: 12mm; }
.transfer-print-sheet { box-sizing: border-box; color: #1f3442; font-family: Arial, sans-serif; font-size: 9pt; line-height: 1.22; max-width: 192mm; }
          .transfer-print-header { align-items: end; border-bottom: 1px solid #79b8df; display: grid; gap: 5mm; grid-template-columns: .82fr .62fr 1.65fr; padding-bottom: 3mm; }
          .transfer-print-brand { color: #294a5c; font-size: 24pt; font-weight: 500; letter-spacing: .06em; line-height: 1; }
          .transfer-print-company { font-size: 10pt; font-weight: 700; margin-top: 3mm; }
          .transfer-print-title-block h1 { border-left: 3mm solid #f4b000; color: #12202b; font-size: 16pt; line-height: 1.05; margin: 0 0 3mm; padding-left: 3mm; }
          .transfer-print-document-data { display: grid; gap: 2mm; grid-template-columns: repeat(3, minmax(0, 1fr)); }
          .transfer-print-document-data span { color: #6f8290; display: block; font-size: 7.5pt; }
          .transfer-print-document-data strong { color: #14232e; display: block; font-size: 9pt; margin-top: 1mm; }
          .transfer-print-destination { align-self: end; color: #13222c; font-size: 9pt; line-height: 1.2; padding-bottom: 1mm; }
          .transfer-print-meta { color: #526673; display: flex; flex-wrap: wrap; font-size: 7.5pt; gap: 1mm 5mm; margin: 2mm 0; }
          .transfer-print-meta strong { color: #263b48; }
          .transfer-print-table { border-collapse: collapse; table-layout: fixed; width: 100%; }
          .transfer-print-table th { background: #f4f7f8; border-bottom: 1px solid #3e9dd5; color: #314957; font-size: 7.5pt; font-weight: 700; padding: 1.4mm 1.2mm; text-align: left; }
          .transfer-print-table td { border-bottom: 1px dotted #79b8df; padding: 1.25mm 1.2mm; vertical-align: top; word-break: break-word; }
          .transfer-print-table th:nth-child(1), .transfer-print-table td:nth-child(1) { text-align: center; width: 5%; }
          .transfer-print-table th:nth-child(2), .transfer-print-table td:nth-child(2) { width: 72%; }
          .transfer-print-table th:nth-child(3), .transfer-print-table td:nth-child(3) { width: 5%; }
          .transfer-print-table th:nth-child(4), .transfer-print-table td:nth-child(4) { text-align: right; width: 8%; }
          .transfer-print-table th:nth-child(5), .transfer-print-table td:nth-child(5) { width: 10%; }
          .transfer-print-table td:nth-child(2) strong { display: inline; font-size: 8.5pt; }
          .transfer-print-table td:nth-child(2) span { color: #526673; display: inline; font-size: 7.5pt; margin-left: 2mm; }
          .transfer-print-footer { display: grid; grid-template-columns: 5% 72% 5% 8% 10%; margin-top: 1.5mm; }
          .transfer-print-total { border-bottom: 1px solid #3e9dd5; font-size: 9pt; grid-column: 4; padding: 1.25mm 1.2mm; text-align: right; }
          .transfer-print-total strong { display: block; font-size: 7.5pt; }
          .transfer-print-total span { display: block; font-size: 10pt; font-weight: 700; margin-top: .5mm; }
          .transfer-print-comment { grid-column: 1 / -1; margin-top: 2mm; }
          .transfer-print-comment strong { display: block; font-size: 8pt; margin-bottom: 1mm; }
          .transfer-print-comment span { display: block; min-height: 4mm; white-space: pre-wrap; }`
export async function POST(request: Request) {
  const guard = await apiGuard('module:engineering:transfer-requests')
  if (guard.response) return guard.response
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400 })
  const { operation, request: transfer } = parsed.data
  const e = escapeHtml
  const rows = transfer.lines.map((line, index) => `<tr><td>${index + 1}</td><td><strong>${e(line.itemCode)}</strong><span>${e(line.itemDescription || '')}</span></td><td>${e(line.unitOfMeasure)}</td><td>${e(line.quantity.toLocaleString('es-CO'))}</td><td>${e(line.transferType)}</td></tr>`).join('')
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${styles}</style></head><body><div class="transfer-print-sheet"><header class="transfer-print-header"><div><div class="transfer-print-brand">FIRPLAK</div><div class="transfer-print-company">Firplak S.A.</div></div><div class="transfer-print-destination"><strong>Almacén de entrada:</strong> ${e(transfer.toWarehouse || operation.destinationWarehouse)}</div><div class="transfer-print-title-block"><h1>Solicitud de traslado</h1><div class="transfer-print-document-data"><div><span>Almacén de salida</span><strong>${e(transfer.fromWarehouse || operation.sourceWarehouse)}</strong></div><div><span>Número de documento</span><strong>#${e(transfer.docNum ?? transfer.docEntry)}</strong></div><div><span>Fecha de entrega</span><strong>${e(transfer.docDate)}</strong></div></div></div></header><div class="transfer-print-meta"><span><strong>Solicitó:</strong> ${e(operation.actorEmail)}</span><span><strong>Responsable:</strong> ${e(operation.operationContext.responsible?.email)}</span><span><strong>Contacto SAP:</strong> ${e(transfer.contactPerson)}</span></div><table class="transfer-print-table"><thead><tr><th>#</th><th>Artículo</th><th>Unidad</th><th>Cantidad</th><th>Tipo</th></tr></thead><tbody>${rows}</tbody></table><footer class="transfer-print-footer"><div class="transfer-print-total"><strong>Total:</strong><span>${e(transfer.lines.reduce((sum, line) => sum + line.quantity, 0).toLocaleString('es-CO'))}</span></div><div class="transfer-print-comment"><strong>Comentarios</strong><span>${e(transfer.businessComment || operation.businessComment || 'Sin comentario')}</span></div></footer></div></body></html>`
  let browser
  try {
    browser = await launchBrowser()
    const page = await browser.newPage()
    await page.setContent(html, { waitUntil: 'load' })
    const pdf = await page.pdf({ format: 'letter', printBackground: true, margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' } })
    return new Response(new Uint8Array(pdf), { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'No fue posible generar el PDF.' }, { status: 500 })
  } finally { await browser?.close() }
}
