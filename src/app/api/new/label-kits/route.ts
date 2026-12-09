import { NextResponse } from 'next/server'
import { lookupProductLabelKitsAction } from '@/app/new/actions'
import { apiGuard } from '@/utils/auth/access'

export const runtime = 'nodejs'

export async function GET(request: Request) {
    const guard = await apiGuard('module:dashboard')
    if (guard.response) return guard.response

    const sku = new URL(request.url).searchParams.get('sku') ?? ''
    try {
        const result = await lookupProductLabelKitsAction(sku)
        return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
    } catch {
        return NextResponse.json({ status: 'pending' }, { status: 503 })
    }
}
