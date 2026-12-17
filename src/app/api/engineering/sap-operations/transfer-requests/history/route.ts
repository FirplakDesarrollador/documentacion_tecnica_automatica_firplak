import { NextResponse } from 'next/server'

import { searchSapTransferRequestOperations } from '@/lib/sap/operationAudit'
import { apiGuard } from '@/utils/auth/access'

import { serializeOperation, transferRequestErrorResponse } from '../_utils'

export const runtime = 'nodejs'

export async function GET(request: Request) {
  const guard = await apiGuard('module:engineering:transfer-requests')
  if (guard.response) return guard.response

  try {
    const params = new URL(request.url).searchParams
    const result = await searchSapTransferRequestOperations(Number(params.get('page') || 1), params.get('q') || '', params.get('date') || '')
    return NextResponse.json({ success: true, ...result, operations: result.operations.map(serializeOperation) })
  } catch (error) {
    return transferRequestErrorResponse(error)
  }
}
