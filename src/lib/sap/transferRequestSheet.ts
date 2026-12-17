/**
 * Comprobante de la solicitud de traslado. La impresión del navegador y el PDF
 * del servidor usan esta misma plantilla para que ambos salgan iguales.
 */
export type TransferRequestSheetData = {
  documentNumber: number
  documentDate: string | null
  sourceWarehouse: string | null
  destinationWarehouse: string | null
  requestedBy: string | null
  responsible: string | null
  contactPerson: number | null
  comment: string | null
  lines: Array<{
    itemCode: string
    itemDescription: string | null
    unitOfMeasure: string | null
    quantity: number
    transferType: string | null
  }>
}

export function formatTransferQuantity(value: number): string {
  return new Intl.NumberFormat('es-CO', { maximumFractionDigits: 4 }).format(value)
}

export function formatTransferDate(value: string | null): string {
  if (!value) return 'Sin fecha'
  // SAP entrega fechas sin hora real; se toma solo el día para no correrlo por zona horaria.
  const dateOnly = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.0+)?Z?)?$/)
  if (dateOnly) return `${dateOnly[3]}/${dateOnly[2]}/${dateOnly[1]}`
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return new Intl.DateTimeFormat('es-CO', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/Bogota',
  }).format(parsed)
}

export function transferRequestFileName(documentNumber: number): string {
  const date = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }).replaceAll('-', '')
  return `Solicitud de traslado_${date}_${documentNumber}`
}

function escapeHtml(value: string | number): string {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function renderTransferRequestSheet(data: TransferRequestSheetData): string {
  const e = escapeHtml
  const totalQuantity = data.lines.reduce((total, line) => total + line.quantity, 0)
  const rows = data.lines.map((line, index) => `<tr>
    <td>${index + 1}</td>
    <td><strong>${e(line.itemCode)}</strong>${line.itemDescription ? `<span>${e(line.itemDescription)}</span>` : ''}</td>
    <td>${e(line.unitOfMeasure || '-')}</td>
    <td>${e(formatTransferQuantity(line.quantity))}</td>
    <td>${e(line.transferType || '-')}</td>
  </tr>`).join('')

  return `<div class="transfer-print-sheet">
  <header class="transfer-print-header">
    <div><div class="transfer-print-brand">FIRPLAK</div><div class="transfer-print-company">Firplak S.A.</div></div>
    <div class="transfer-print-destination"><strong>Almacén de entrada:</strong> ${e(data.destinationWarehouse || '-')}</div>
    <div class="transfer-print-title-block">
      <h1>Solicitud de traslado</h1>
      <div class="transfer-print-document-data">
        <div><span>Almacén de salida</span><strong>${e(data.sourceWarehouse || '-')}</strong></div>
        <div><span>Número de documento</span><strong>#${e(data.documentNumber)}</strong></div>
        <div><span>Fecha de entrega</span><strong>${e(formatTransferDate(data.documentDate))}</strong></div>
      </div>
    </div>
  </header>
  <div class="transfer-print-meta">
    <span><strong>Solicitó:</strong> ${e(data.requestedBy || 'No registrado')}</span>
    <span><strong>Responsable:</strong> ${e(data.responsible || 'No registrado')}</span>
    <span><strong>Contacto SAP:</strong> ${e(data.contactPerson ?? '-')}</span>
  </div>
  <table class="transfer-print-table">
    <thead><tr><th>#</th><th>Artículo / descripción</th><th>UND</th><th>Cant.</th><th>Tipo</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <footer class="transfer-print-footer">
    <div class="transfer-print-total"><strong>Total:</strong><span>${e(formatTransferQuantity(totalQuantity))}</span></div>
    <div class="transfer-print-comment"><strong>Comentarios</strong><span>${e(data.comment || 'Sin comentario')}</span></div>
  </footer>
</div>`
}

export const TRANSFER_REQUEST_SHEET_STYLES = `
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
  .transfer-print-comment span { display: block; min-height: 4mm; white-space: pre-wrap; }
`
