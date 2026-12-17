import { NextResponse } from 'next/server'
import { z } from 'zod'

import { launchBrowser } from '@/lib/export/launchBrowser'
import { renderTransferRequestSheet, TRANSFER_REQUEST_SHEET_STYLES } from '@/lib/sap/transferRequestSheet'
import { apiGuard } from '@/utils/auth/access'

export const runtime = 'nodejs'
export const maxDuration = 60

const nullableText = z.string().nullable()
const sheetSchema = z.object({
  documentNumber: z.number(),
  documentDate: nullableText,
  sourceWarehouse: nullableText,
  destinationWarehouse: nullableText,
  requestedBy: nullableText,
  responsible: nullableText,
  contactPerson: z.number().nullable(),
  comment: nullableText,
  lines: z.array(z.object({
    itemCode: z.string(),
    itemDescription: nullableText,
    unitOfMeasure: nullableText,
    quantity: z.number(),
    transferType: nullableText,
  })).max(2000),
})

export async function POST(request: Request) {
  const guard = await apiGuard('module:engineering:transfer-requests')
  if (guard.response) return guard.response

  const parsed = sheetSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400 })

  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>body { margin: 0; }${TRANSFER_REQUEST_SHEET_STYLES}</style></head><body>${renderTransferRequestSheet(parsed.data)}</body></html>`
  let browser: Awaited<ReturnType<typeof launchBrowser>> | null = null
  try {
    browser = await launchBrowser()
    const page = await browser.newPage()
    await page.setContent(html, { waitUntil: 'load' })
    const pdf = await page.pdf({ format: 'letter', printBackground: true, margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' } })
    return new Response(new Uint8Array(pdf), { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('No fue posible generar el PDF de la solicitud de traslado:', error)
    return NextResponse.json({ error: 'No fue posible generar el PDF.' }, { status: 500 })
  } finally {
    await browser?.close()
  }
}
