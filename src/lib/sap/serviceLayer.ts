import 'server-only'

import { request as httpsRequest, type RequestOptions } from 'node:https'
import type { IncomingHttpHeaders } from 'node:http'
import { dbQuery } from '@/lib/supabase'
import { buildSapItemCodeFilter, splitSapItemCodeBatches } from './itemCodeBatching'
import { sapSalesWithholdingFields } from './withholdings'

export { sapSalesWithholdingFields }

export type SapEntityPayload = Record<string, unknown>

export type SapWithholdingAssignment = {
  Code: string
  Name: string
  U_ItemCode: string
  U_WTCode: string
  U_WTName: string
}

type SapHttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE'

type SapConfig = {
  loginUrl: URL
  baseUrl: string
  companyDb: string
  username: string
  password: string
  rejectUnauthorized: boolean
  timeoutMs: number
}

type SapHttpResponse = {
  statusCode: number
  headers: IncomingHttpHeaders
  bodyText: string
  json: unknown
}

type SapSession = {
  cookieHeader: string
  version: string | null
  sessionTimeoutMinutes: number
  expiresAtMs: number
}

type SapRequestOptions = {
  method?: SapHttpMethod
  body?: SapEntityPayload
  headers?: Record<string, string>
  retryOnUnauthorized?: boolean
  transportRetryCount?: number
  timeoutMs?: number
}

type SapItemDuplicateInput = {
  sourceItemCode: string
  targetItemCode: string
  overrides?: SapEntityPayload
  omitFields?: string[]
}

const DEFAULT_TIMEOUT_MS = 60_000
const DEFAULT_SESSION_TIMEOUT_MINUTES = 30
const DEFAULT_ITEM_CLONE_OMIT_FIELDS = [
  'odata.metadata',
  'odata.etag',
  'ItemPrices',
  'ItemWarehouseInfoCollection',
  'QuantityOnStock',
  'QuantityOrderedFromVendors',
  'QuantityOrderedByCustomers',
  'InStock',
  'Committed',
  'Ordered',
]
const SAP_WRITES_SETTING_KEY = 'sap_writes_enabled'

let cachedSession: SapSession | null = null
let loginPromise: Promise<SapSession> | null = null

export class SapServiceLayerError extends Error {
  statusCode: number
  sapCode: string | number | null

  constructor(message: string, options?: { statusCode?: number; sapCode?: string | number | null }) {
    super(message)
    this.name = 'SapServiceLayerError'
    this.statusCode = options?.statusCode ?? 500
    this.sapCode = options?.sapCode ?? null
  }
}

function readRequiredEnv(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) {
    throw new SapServiceLayerError(`Missing required SAP environment variable: ${name}`, {
      statusCode: 500,
      sapCode: 'SAP_CONFIG_MISSING',
    })
  }
  return value
}

function readBooleanEnv(name: string, fallback: boolean): boolean {
  const value = process.env[name]?.trim().toLowerCase()
  if (!value) return fallback
  return value === 'true' || value === '1' || value === 'yes' || value === 'si'
}

function readBooleanSetting(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') return ['true', '1', 'yes', 'si'].includes(value.trim().toLowerCase())
  return false
}

function readNumberEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? value : fallback
}

function normalizeLoginUrl(rawUrl: string): URL {
  const markdownTarget = rawUrl.match(/\((https?:\/\/[^)]+)\)/)?.[1]
    ?? rawUrl.match(/\[(https?:\/\/[^\]]+)\]/)?.[1]
  const normalized = (markdownTarget ?? rawUrl).trim().replace(/^<|>$/g, '')

  try {
    return new URL(normalized)
  } catch {
    throw new SapServiceLayerError('Invalid SAP_API_URL', {
      statusCode: 500,
      sapCode: 'SAP_CONFIG_INVALID_URL',
    })
  }
}

function getSapConfig(): SapConfig {
  const loginUrl = normalizeLoginUrl(readRequiredEnv('SAP_API_URL'))
  const baseUrl = loginUrl.href.replace(/\/Login\/?$/i, '')

  return {
    loginUrl,
    baseUrl,
    companyDb: readRequiredEnv('SAP_COMPANY_DB'),
    username: readRequiredEnv('SAP_USERNAME'),
    password: readRequiredEnv('SAP_PASSWORD'),
    rejectUnauthorized: readBooleanEnv('SAP_REJECT_UNAUTHORIZED', false),
    timeoutMs: readNumberEnv('SAP_TIMEOUT_MS', DEFAULT_TIMEOUT_MS),
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseJson(text: string): unknown {
  if (!text.trim()) return null

  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

function readStringField(value: unknown, field: string): string | null {
  if (!isRecord(value)) return null
  const candidate = value[field]
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : null
}

function readNumberField(value: unknown, field: string): number | null {
  if (!isRecord(value)) return null
  const candidate = value[field]
  return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : null
}

function getSapErrorMessage(json: unknown, fallback: string): { message: string; code: string | number | null } {
  if (!isRecord(json)) return { message: fallback, code: null }
  const error = json.error
  if (!isRecord(error)) return { message: fallback, code: null }

  const code = typeof error.code === 'string' || typeof error.code === 'number' ? error.code : null
  const messageContainer = error.message
  if (isRecord(messageContainer) && typeof messageContainer.value === 'string') {
    return { message: messageContainer.value, code }
  }

  if (typeof messageContainer === 'string') {
    return { message: messageContainer, code }
  }

  return { message: fallback, code }
}

function getCookieHeader(headers: IncomingHttpHeaders, fallbackSessionId: string | null): string {
  const rawCookies = headers['set-cookie']
  const cookieParts = (Array.isArray(rawCookies) ? rawCookies : rawCookies ? [rawCookies] : [])
    .map(cookie => cookie.split(';')[0]?.trim())
    .filter((cookie): cookie is string => Boolean(cookie))

  if (cookieParts.length > 0) return cookieParts.join('; ')
  if (fallbackSessionId) return `B1SESSION=${fallbackSessionId}`

  throw new SapServiceLayerError('SAP login succeeded but did not return a session cookie', {
    statusCode: 502,
    sapCode: 'SAP_SESSION_COOKIE_MISSING',
  })
}

function buildSapUrl(path: string): URL {
  if (/^https?:\/\//i.test(path)) return new URL(path)

  const config = getSapConfig()
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  return new URL(`${config.baseUrl}${normalizedPath}`)
}

function encodeODataString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

function buildSelectQuery(select?: string[]): string {
  if (!select || select.length === 0) return ''
  const fields = select.map(field => field.trim()).filter(Boolean)
  if (fields.length === 0) return ''
  return `?$select=${encodeURIComponent(fields.join(','))}`
}

function buildCollectionQuery(input: {
  select?: string[]
  expand?: string[]
  filter?: string
  orderby?: string
  top?: number
  skip?: number
}): string {
  const params: string[] = []
  const fields = input.select?.map(field => field.trim()).filter(Boolean) ?? []
  if (fields.length > 0) params.push(`$select=${encodeURIComponent(fields.join(','))}`)
  const expansions = input.expand?.map(field => field.trim()).filter(Boolean) ?? []
  if (expansions.length > 0) params.push(`$expand=${encodeURIComponent(expansions.join(','))}`)
  if (input.filter) params.push(`$filter=${encodeURIComponent(input.filter)}`)
  if (input.orderby) params.push(`$orderby=${encodeURIComponent(input.orderby)}`)
  if (typeof input.top === 'number') params.push(`$top=${input.top}`)
  if (typeof input.skip === 'number') params.push(`$skip=${input.skip}`)

  return params.length > 0 ? `?${params.join('&')}` : ''
}

async function sapHttpRequest(
  url: URL,
  options: {
    method: SapHttpMethod
    body?: SapEntityPayload
    headers?: Record<string, string>
    timeoutMs?: number
  }
): Promise<SapHttpResponse> {
  const config = getSapConfig()
  const bodyText = options.body ? JSON.stringify(options.body) : undefined
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  }

  if (bodyText) {
    headers['Content-Type'] = 'application/json'
    headers['Content-Length'] = String(Buffer.byteLength(bodyText))
  }

  const requestOptions: RequestOptions = {
    method: options.method,
    rejectUnauthorized: config.rejectUnauthorized,
    headers,
  }

  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, requestOptions, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer | string) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      })
      res.on('end', () => {
        const responseBody = Buffer.concat(chunks).toString('utf8')
        resolve({
          statusCode: res.statusCode ?? 0,
          headers: res.headers,
          bodyText: responseBody,
          json: parseJson(responseBody),
        })
      })
    })

    req.setTimeout(options.timeoutMs ?? config.timeoutMs, () => {
      req.destroy(new SapServiceLayerError('SAP Service Layer request timed out', {
        statusCode: 504,
        sapCode: 'SAP_TIMEOUT',
      }))
    })
    req.on('error', reject)
    if (bodyText) req.write(bodyText)
    req.end()
  })
}

function assertSapSuccess(response: SapHttpResponse, fallbackMessage: string): void {
  if (response.statusCode >= 200 && response.statusCode < 300) return

  const { message, code } = getSapErrorMessage(response.json, fallbackMessage)
  throw new SapServiceLayerError(message, {
    statusCode: response.statusCode || 502,
    sapCode: code,
  })
}

async function loginToSapServiceLayer(): Promise<SapSession> {
  const config = getSapConfig()
  const response = await sapHttpRequest(config.loginUrl, {
    method: 'POST',
    body: {
      CompanyDB: config.companyDb,
      UserName: config.username,
      Password: config.password,
    },
  })

  assertSapSuccess(response, 'SAP login failed')

  const sessionTimeoutMinutes =
    readNumberField(response.json, 'SessionTimeout') ?? DEFAULT_SESSION_TIMEOUT_MINUTES
  const sessionId = readStringField(response.json, 'SessionId')
  const version = readStringField(response.json, 'Version')
  const cookieHeader = getCookieHeader(response.headers, sessionId)

  return {
    cookieHeader,
    version,
    sessionTimeoutMinutes,
    expiresAtMs: Date.now() + Math.max(1, sessionTimeoutMinutes - 1) * 60_000,
  }
}

async function getSapSession(forceRefresh = false): Promise<SapSession> {
  if (!forceRefresh && cachedSession && cachedSession.expiresAtMs > Date.now()) {
    return cachedSession
  }

  if (!loginPromise) {
    loginPromise = loginToSapServiceLayer()
      .then(session => {
        cachedSession = session
        return session
      })
      .finally(() => {
        loginPromise = null
      })
  }

  return loginPromise
}

function clearSapSession() {
  cachedSession = null
  loginPromise = null
}

function isTransientSapTransportError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const code = 'code' in error && typeof error.code === 'string' ? error.code : ''
  return ['ECONNRESET', 'ECONNABORTED', 'EPIPE', 'ETIMEDOUT'].includes(code)
    || /socket hang up|connection reset|socket closed/iu.test(error.message)
}

function waitForSapTransportRetry(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 250))
}

async function sapServiceLayerRequest<T = unknown>(
  path: string,
  options: SapRequestOptions = {}
): Promise<T> {
  const retryOnUnauthorized = options.retryOnUnauthorized ?? true
  const method = options.method ?? 'GET'
  const session = await getSapSession()
  let response: SapHttpResponse
  try {
    response = await sapHttpRequest(buildSapUrl(path), {
      method,
      body: options.body,
      timeoutMs: options.timeoutMs,
      headers: {
        Cookie: session.cookieHeader,
        ...options.headers,
      },
    })
  } catch (error) {
    // Retrying a write could duplicate an SAP mutation after an unknown result.
    if (method === 'GET' && options.transportRetryCount !== 1 && isTransientSapTransportError(error)) {
      await waitForSapTransportRetry()
      return sapServiceLayerRequest<T>(path, { ...options, transportRetryCount: 1 })
    }
    if (isTransientSapTransportError(error)) {
      const message = method === 'GET'
        ? 'SAP cerró la conexión durante la lectura. Reintenta el dry-run; si persiste, valida la disponibilidad de Service Layer.'
        : 'SAP cerró la conexión durante una escritura. La operación no se reintentó automáticamente para evitar duplicados; verifica SAP antes de intentarla de nuevo.'
      throw new SapServiceLayerError(message, {
        statusCode: 503,
        sapCode: 'SAP_CONNECTION_RESET',
      })
    }
    throw error
  }

  if (response.statusCode === 401 && retryOnUnauthorized) {
    clearSapSession()
    return sapServiceLayerRequest<T>(path, { ...options, retryOnUnauthorized: false })
  }

  assertSapSuccess(response, 'SAP Service Layer request failed')
  return response.json as T
}

function clonePayload(payload: SapEntityPayload): SapEntityPayload {
  return JSON.parse(JSON.stringify(payload)) as SapEntityPayload
}

function pruneSapItemForCreate(item: SapEntityPayload, omitFields: string[] = []): SapEntityPayload {
  const payload = clonePayload(item)
  for (const field of [...DEFAULT_ITEM_CLONE_OMIT_FIELDS, ...omitFields]) {
    delete payload[field]
  }
  return payload
}

function normalizeRequiredCode(value: string, fieldName: string): string {
  const normalized = value.trim()
  if (!normalized) {
    throw new SapServiceLayerError(`${fieldName} is required`, {
      statusCode: 400,
      sapCode: 'SAP_VALIDATION_ERROR',
    })
  }
  return normalized
}

export async function sapWritesEnabled(): Promise<boolean> {
  const rows = await dbQuery(
    `SELECT value
     FROM public.app_settings
     WHERE key = $1
     LIMIT 1`,
    [SAP_WRITES_SETTING_KEY]
  )
  return readBooleanSetting(rows?.[0]?.value)
}

export async function assertSapWritesEnabled(): Promise<void> {
  if (await sapWritesEnabled()) return

  throw new SapServiceLayerError('SAP write operations are disabled in Configuracion del Sistema.', {
    statusCode: 403,
    sapCode: 'SAP_WRITES_DISABLED_BY_APP_SETTINGS',
  })
}

export async function checkSapServiceLayerHealth(): Promise<{
  connected: boolean
  version: string | null
  sessionTimeoutMinutes: number
  authenticatedReadStatus: number
}> {
  const session = await getSapSession(true)
  const response = await sapHttpRequest(buildSapUrl('/Items?$top=1&$select=ItemCode'), {
    method: 'GET',
    headers: {
      Cookie: session.cookieHeader,
      Accept: 'application/json',
    },
  })

  assertSapSuccess(response, 'SAP authenticated read failed')

  return {
    connected: true,
    version: session.version,
    sessionTimeoutMinutes: session.sessionTimeoutMinutes,
    authenticatedReadStatus: response.statusCode,
  }
}

export async function getSapItem(itemCode: string, select?: string[]): Promise<SapEntityPayload> {
  const normalizedCode = normalizeRequiredCode(itemCode, 'itemCode')
  const query = buildSelectQuery(select)
  const item = await sapServiceLayerRequest<unknown>(`/Items(${encodeODataString(normalizedCode)})${query}`)

  if (!isRecord(item)) {
    throw new SapServiceLayerError('SAP returned an invalid item payload', {
      statusCode: 502,
      sapCode: 'SAP_INVALID_ITEM_PAYLOAD',
    })
  }

  return item
}

export async function getSapWithholdingAssignments(itemCode: string): Promise<SapWithholdingAssignment[]> {
  const normalizedCode = normalizeRequiredCode(itemCode, 'itemCode')
  const query = buildCollectionQuery({
    filter: `U_ItemCode eq ${encodeODataString(normalizedCode)}`,
  })
  const response = await sapServiceLayerRequest<unknown>(`/U_HBT_ARTICULORET${query}`)
  return recordsFromCollectionResponse(response).flatMap((row): SapWithholdingAssignment[] => {
    const code = readStringField(row, 'Code')
    const name = readStringField(row, 'Name')
    const assignedItemCode = readStringField(row, 'U_ItemCode')
    const withholdingCode = readStringField(row, 'U_WTCode')
    const withholdingName = readStringField(row, 'U_WTName')
    if (!code || !name || !assignedItemCode || !withholdingCode || !withholdingName) return []
    return [{
      Code: code,
      Name: name,
      U_ItemCode: assignedItemCode,
      U_WTCode: withholdingCode,
      U_WTName: withholdingName,
    }]
  })
}

export function buildSapWithholdingAssignmentForTarget(
  targetItemCode: string,
  assignment: SapWithholdingAssignment,
): SapWithholdingAssignment {
  const normalizedTarget = normalizeRequiredCode(targetItemCode, 'targetItemCode').toUpperCase()
  const withholdingCode = normalizeRequiredCode(assignment.U_WTCode, 'U_WTCode')
  const code = `${normalizedTarget}${withholdingCode}`
  return {
    Code: code,
    Name: code,
    U_ItemCode: normalizedTarget,
    U_WTCode: withholdingCode,
    U_WTName: assignment.U_WTName,
  }
}

export type SapItemGroup = {
  groupCode: number
  groupName: string
}

/** Reads the SAP article-group master used to name product families. */
export async function getSapItemGroup(groupCode: number): Promise<SapItemGroup> {
  if (!Number.isSafeInteger(groupCode) || groupCode < 0) {
    throw new SapServiceLayerError('groupCode must be a non-negative integer', {
      statusCode: 400,
      sapCode: 'SAP_VALIDATION_ERROR',
    })
  }
  // SAP Business One exposes the OITB key as `Number` in Service Layer,
  // unlike the `ItemsGroupCode` field on an item master record.
  const group = await sapServiceLayerRequest<unknown>(`/ItemGroups(${groupCode})?$select=Number,GroupName`)
  if (!isRecord(group)) {
    throw new SapServiceLayerError('SAP returned an invalid item-group payload', {
      statusCode: 502,
      sapCode: 'SAP_INVALID_ITEM_GROUP_PAYLOAD',
    })
  }
  const resolvedGroupCode = readNumberField(group, 'Number') ?? readNumberField(group, 'GroupCode')
  const groupName = readStringField(group, 'GroupName')
  if (resolvedGroupCode === null || !groupName) {
    throw new SapServiceLayerError('SAP item group is missing GroupCode or GroupName', {
      statusCode: 502,
      sapCode: 'SAP_INVALID_ITEM_GROUP_PAYLOAD',
    })
  }
  return { groupCode: resolvedGroupCode, groupName }
}

export type SapItemGroupsOptions = {
  namePrefix?: string
  top?: number
}

/** Lists the SAP item-group master used as the source of estimation families. */
export async function listSapItemGroups(options: SapItemGroupsOptions = {}): Promise<SapItemGroup[]> {
  const namePrefix = options.namePrefix?.trim().toUpperCase() ?? ''
  const requestedTop = Number.isInteger(options.top) && (options.top ?? 0) > 0
    ? options.top ?? 200
    : 200
  const top = Math.min(requestedTop, 200)
  const query = buildCollectionQuery({
    select: ['Number', 'GroupName'],
    filter: namePrefix ? `startswith(GroupName, ${encodeODataString(namePrefix)})` : undefined,
    orderby: 'GroupName asc',
    top,
  })
  const response = await sapServiceLayerRequest<unknown>(`/ItemGroups${query}`)
  const rows = isRecord(response) && Array.isArray(response.value)
    ? response.value.filter(isRecord)
    : []

  return rows.flatMap(row => {
    const groupCode = readNumberField(row, 'Number') ?? readNumberField(row, 'GroupCode')
    const groupName = readStringField(row, 'GroupName')
    return groupCode === null || !groupName ? [] : [{ groupCode, groupName }]
  })
}

export type SapSupplier = {
  bpCode: string
  cardName: string
  defaultCurrency: string | null
  phone1: string | null
  emailAddress: string | null
  isActive: boolean
  updatedAt: string | null
}

/** Reads supplier business partners only; it never mutates SAP master data. */
export async function listSapSuppliers(): Promise<SapSupplier[]> {
  const query = buildCollectionQuery({
    select: ['CardCode', 'CardName', 'Currency', 'Phone1', 'E_Mail', 'Valid', 'Frozen', 'UpdateDate'],
    filter: `CardType eq 'cSupplier'`,
    orderby: 'CardName asc',
    top: 500,
  })
  const response = await sapServiceLayerRequest<unknown>(`/BusinessPartners${query}`)
  return recordsFromCollectionResponse(response).flatMap(row => {
    const bpCode = readStringField(row, 'CardCode')
    const cardName = readStringField(row, 'CardName')
    if (!bpCode || !cardName) return []
    const valid = row.Valid
    const frozen = row.Frozen
    return [{
      bpCode,
      cardName,
      defaultCurrency: readStringField(row, 'Currency'),
      phone1: readStringField(row, 'Phone1'),
      emailAddress: readStringField(row, 'E_Mail'),
      isActive: valid !== false && valid !== 'tNO' && frozen !== true && frozen !== 'tYES',
      updatedAt: readStringField(row, 'UpdateDate'),
    }]
  })
}

function readSapYesFlag(value: unknown): boolean {
  return value === true || (typeof value === 'string' && ['tyes', 'yes', 'true', '1'].includes(value.trim().toLowerCase()))
}

export type SapInventoryGenEntryCostCandidate = {
  documentEntry: number | null
  documentNumber: number | null
  documentDate: string | null
  itemCode: string
  warehouseCode: string
  quantity: number | null
  lineTotal: number | null
  price: number | null
  unitPrice: number | null
  currency: string | null
  comments: string | null
  journalMemo: string | null
  reference2: string | null
  baseType: number | null
  baseEntry: number | null
  baseLine: number | null
}

export type SapWarehouseAverageCost = {
  itemCode: string
  warehouseCode: string
  inventoryUom: string | null
  standardAveragePrice: number | null
}

export type SapItemWarehouseAverage = {
  itemCode: string
  itemName: string | null
  inventoryUom: string | null
  warehouseCode: string
  standardAveragePrice: number | null
}

export type SapPurchaseReceiptWarehouse = {
  itemCode: string
  warehouseCode: string
  documentEntry: number | null
  documentNumber: number | null
  documentDate: string | null
}

function normalizeWarehouseCode(value: string, fieldName: string): string {
  return normalizeRequiredCode(value, fieldName).toUpperCase()
}

function normalizeSapCostCandidateLimit(value: number | undefined): number {
  const requested = value ?? 10
  if (!Number.isInteger(requested) || requested < 1 || requested > 50) {
    throw new SapServiceLayerError('limit must be an integer between 1 and 50', {
      statusCode: 400,
      sapCode: 'SAP_VALIDATION_ERROR',
    })
  }
  return requested
}

/**
 * Reads a bounded set of InventoryGenEntries for one item and warehouse. SAP
 * exposes this read through QueryService_PostQuery, which is a POST-shaped
 * query endpoint; this helper never creates or changes a SAP document.
 *
 * An InventoryGenEntry is not a purchase receipt. Callers must classify its
 * purpose and preserve it as temporary evidence before using its cost.
 */
export async function getSapInventoryGenEntryCostCandidates(
  itemCode: string,
  options: { warehouseCode?: string; limit?: number; timeoutMs?: number } = {},
): Promise<SapInventoryGenEntryCostCandidate[]> {
  const normalizedItemCode = normalizeRequiredCode(itemCode, 'itemCode').toUpperCase()
  const warehouseCode = normalizeWarehouseCode(options.warehouseCode ?? 'MP-01', 'warehouseCode')
  const limit = normalizeSapCostCandidateLimit(options.limit)
  const lineEntity = 'InventoryGenEntries/DocumentLines'
  const queryOption = [
    '$expand=InventoryGenEntries($select=DocEntry,DocNum,DocDate,Comments,JournalMemo,Reference2),InventoryGenEntries/DocumentLines($select=ItemCode,WarehouseCode,Quantity,LineTotal,Price,UnitPrice,Currency,BaseType,BaseEntry,BaseLine)',
    `$filter=InventoryGenEntries/DocEntry eq ${lineEntity}/DocEntry and ${lineEntity}/ItemCode eq ${encodeODataString(normalizedItemCode)} and ${lineEntity}/WarehouseCode eq ${encodeODataString(warehouseCode)}`,
    '$orderby=InventoryGenEntries/DocDate desc,InventoryGenEntries/DocEntry desc',
    `$top=${limit}`,
  ].join('&')
  const response = await sapServiceLayerRequest<unknown>('/QueryService_PostQuery', {
    method: 'POST',
    body: {
      QueryPath: '$crossjoin(InventoryGenEntries,InventoryGenEntries/DocumentLines)',
      QueryOption: queryOption,
    },
    timeoutMs: options.timeoutMs,
  })

  return recordsFromCollectionResponse(response).flatMap((row): SapInventoryGenEntryCostCandidate[] => {
    const header = isRecord(row.InventoryGenEntries) ? row.InventoryGenEntries : null
    const line = isRecord(row[lineEntity]) ? row[lineEntity] : null
    const candidateItemCode = readStringField(line, 'ItemCode')?.toUpperCase()
    const candidateWarehouseCode = readStringField(line, 'WarehouseCode')?.toUpperCase()
    if (candidateItemCode !== normalizedItemCode || candidateWarehouseCode !== warehouseCode) return []

    return [{
      documentEntry: readNumberField(header, 'DocEntry'),
      documentNumber: readNumberField(header, 'DocNum'),
      documentDate: readStringField(header, 'DocDate'),
      itemCode: candidateItemCode,
      warehouseCode: candidateWarehouseCode,
      quantity: readNumberField(line, 'Quantity'),
      lineTotal: readNumberField(line, 'LineTotal'),
      price: readNumberField(line, 'Price'),
      unitPrice: readNumberField(line, 'UnitPrice'),
      currency: readStringField(line, 'Currency'),
      comments: readStringField(header, 'Comments'),
      journalMemo: readStringField(header, 'JournalMemo'),
      reference2: readStringField(header, 'Reference2'),
      baseType: readNumberField(line, 'BaseType'),
      baseEntry: readNumberField(line, 'BaseEntry'),
      baseLine: readNumberField(line, 'BaseLine'),
    }]
  })
}

/**
 * Reads SAP's current standard/average value for one warehouse. It is a
 * labelled fallback only; it intentionally does not claim to be a purchase
 * receipt or the latest provider price.
 */
export async function getSapWarehouseAverageCost(
  itemCode: string,
  warehouseCode = 'MP-01',
): Promise<SapWarehouseAverageCost> {
  const normalizedItemCode = normalizeRequiredCode(itemCode, 'itemCode').toUpperCase()
  const normalizedWarehouseCode = normalizeWarehouseCode(warehouseCode, 'warehouseCode')
  const item = await getSapItem(normalizedItemCode)
  const warehouseRows = Array.isArray(item.ItemWarehouseInfoCollection)
    ? item.ItemWarehouseInfoCollection.filter(isRecord)
    : []
  const warehouse = warehouseRows.find(row => readStringField(row, 'WarehouseCode')?.toUpperCase() === normalizedWarehouseCode)

  return {
    itemCode: readStringField(item, 'ItemCode')?.toUpperCase() ?? normalizedItemCode,
    warehouseCode: normalizedWarehouseCode,
    inventoryUom: readStringField(item, 'InventoryUOM'),
    standardAveragePrice: readNumberField(warehouse, 'StandardAveragePrice'),
  }
}

/**
 * Finds the warehouse used by the newest non-cancelled goods receipt for each
 * requested item. This is evidence of replenishment only; callers must still
 * read the current warehouse average separately instead of treating a receipt
 * line price as the current negotiated cost.
 */
export async function getSapLatestPurchaseReceiptWarehouses(
  itemCodes: string[],
): Promise<Map<string, SapPurchaseReceiptWarehouse>> {
  const normalizedCodes = [...new Set(itemCodes.map(code => normalizeRequiredCode(code, 'itemCode').toUpperCase()))]
  if (normalizedCodes.length === 0) return new Map()

  const latestByItem = new Map<string, SapPurchaseReceiptWarehouse>()
  const lineEntity = 'PurchaseDeliveryNotes/DocumentLines'
  const chunkSize = 25

  for (let index = 0; index < normalizedCodes.length; index += chunkSize) {
    const chunk = normalizedCodes.slice(index, index + chunkSize)
    const itemFilter = chunk.map(code => `${lineEntity}/ItemCode eq ${encodeODataString(code)}`).join(' or ')
    const queryOption = [
      '$expand=PurchaseDeliveryNotes($select=DocEntry,DocNum,DocDate,Canceled),PurchaseDeliveryNotes/DocumentLines($select=ItemCode,WarehouseCode,Quantity,InvQty)',
      `$filter=PurchaseDeliveryNotes/DocEntry eq ${lineEntity}/DocEntry and (${itemFilter})`,
      '$orderby=PurchaseDeliveryNotes/DocDate desc,PurchaseDeliveryNotes/DocEntry desc',
      '$top=1000',
    ].join('&')
    const response: unknown = await sapServiceLayerRequest<unknown>('/QueryService_PostQuery', {
      method: 'POST',
      body: {
        QueryPath: '$crossjoin(PurchaseDeliveryNotes,PurchaseDeliveryNotes/DocumentLines)',
        QueryOption: queryOption,
      },
    })

    for (const row of recordsFromCollectionResponse(response)) {
      const header = isRecord(row.PurchaseDeliveryNotes) ? row.PurchaseDeliveryNotes : null
      const line = isRecord(row[lineEntity]) ? row[lineEntity] : null
      if (!header || !line || readSapYesFlag(header.Canceled)) continue

      const itemCode = readStringField(line, 'ItemCode')?.toUpperCase()
      const warehouseCode = readStringField(line, 'WarehouseCode')?.toUpperCase()
      const receivedQuantity = readNumberField(line, 'InvQty') ?? readNumberField(line, 'Quantity')
      if (!itemCode || !warehouseCode || receivedQuantity === null || receivedQuantity <= 0) continue

      const candidate: SapPurchaseReceiptWarehouse = {
        itemCode,
        warehouseCode,
        documentEntry: readNumberField(header, 'DocEntry'),
        documentNumber: readNumberField(header, 'DocNum'),
        documentDate: readStringField(header, 'DocDate'),
      }
      const current = latestByItem.get(itemCode)
      const candidateTime = candidate.documentDate ? Date.parse(candidate.documentDate) : Number.NEGATIVE_INFINITY
      const currentTime = current?.documentDate ? Date.parse(current.documentDate) : Number.NEGATIVE_INFINITY
      if (!current || candidateTime > currentTime || (candidateTime === currentTime && (candidate.documentEntry ?? 0) > (current.documentEntry ?? 0))) {
        latestByItem.set(itemCode, candidate)
      }
    }
  }

  return latestByItem
}

function recordsFromSapCollection(value: unknown): SapEntityPayload[] {
  return isRecord(value) && Array.isArray(value.value)
    ? value.value.filter(isRecord)
    : []
}

function isInactiveSapWarehouse(value: unknown): boolean {
  return value === true || (typeof value === 'string' && ['tyes', 'yes', 'true', '1'].includes(value.trim().toLowerCase()))
}

/** Retrieves all warehouse master records without exposing a generic SAP endpoint. */
export async function getSapWarehouses(options?: { timeoutMs?: number }): Promise<SapEntityPayload[]> {
  const warehousesByCode = new Map<string, SapEntityPayload>()

  // Some SAP installations authorize warehouse reads only when their active
  // flag is explicit. Reading both states still presents every warehouse.
  for (const inactiveFilter of ["Inactive eq 'tNO'", "Inactive eq 'tYES'"]) {
    const pageSize = 500
    let skip = 0
    while (true) {
      const query = buildCollectionQuery({
        select: ['WarehouseCode', 'WarehouseName', 'Inactive', 'EnableBinLocations'],
        filter: inactiveFilter,
        orderby: 'WarehouseCode asc',
        top: pageSize,
        skip: skip === 0 ? undefined : skip,
      })
      const response = await sapServiceLayerRequest<unknown>(`/Warehouses${query}`, {
        timeoutMs: options?.timeoutMs,
      })
      const page = recordsFromSapCollection(response)
      const warehouseCountBeforePage = warehousesByCode.size

      for (const warehouse of page) {
        const warehouseCode = typeof warehouse.WarehouseCode === 'string'
          ? warehouse.WarehouseCode.trim()
          : ''
        if (warehouseCode) warehousesByCode.set(warehouseCode, warehouse)
      }

      if (page.length === 0 || warehousesByCode.size === warehouseCountBeforePage) break
      // SAP may enforce a smaller server-side page size than the requested
      // $top. Advance by what it actually returned so warehouses after the
      // first page (such as PT-07) remain reachable.
      skip += page.length
    }
  }

  return [...warehousesByCode.values()]
}

/** Returns only SAP-active warehouses for read-only inventory views. */
export async function getSapActiveWarehouses(options?: { timeoutMs?: number }): Promise<SapEntityPayload[]> {
  const warehouses = await getSapWarehouses(options)
  return warehouses.filter(warehouse => !isInactiveSapWarehouse(warehouse.Inactive))
}

/**
 * Reads batch masters for an item. Warehouse-level allocation is normalized by
 * the transfer-request layer because some SAP versions do not return it here.
 */
export async function getSapBatchNumberDetails(
  itemCode: string,
  options?: { timeoutMs?: number },
): Promise<SapEntityPayload[]> {
  const normalizedCode = normalizeRequiredCode(itemCode, 'itemCode')
  const query = buildCollectionQuery({
    filter: `ItemCode eq ${encodeODataString(normalizedCode)}`,
    orderby: 'DocEntry asc',
    top: 500,
  })
  const response = await sapServiceLayerRequest<unknown>(`/BatchNumberDetails${query}`, {
    timeoutMs: options?.timeoutMs,
  })

  return recordsFromSapCollection(response)
}

/**
 * Reads serial masters for an item. Warehouse-level allocation is normalized by
 * the transfer-request layer because some SAP versions do not return it here.
 */
export async function getSapSerialNumberDetails(
  itemCode: string,
  options?: { timeoutMs?: number },
): Promise<SapEntityPayload[]> {
  const normalizedCode = normalizeRequiredCode(itemCode, 'itemCode')
  const query = buildCollectionQuery({
    filter: `ItemCode eq ${encodeODataString(normalizedCode)}`,
    orderby: 'DocEntry asc',
    top: 500,
  })
  const response = await sapServiceLayerRequest<unknown>(`/SerialNumberDetails${query}`, {
    timeoutMs: options?.timeoutMs,
  })

  return recordsFromSapCollection(response)
}

/**
 * Creates only an Inventory Transfer Request. Effective-transfer endpoints are
 * intentionally absent from this integration until the later module.
 */
export async function createSapInventoryTransferRequest(payload: SapEntityPayload): Promise<SapEntityPayload> {
  await assertSapWritesEnabled()
  const response = await sapServiceLayerRequest<unknown>('/InventoryTransferRequests', {
    method: 'POST',
    body: payload,
  })

  if (!isRecord(response)) {
    throw new SapServiceLayerError('SAP returned an invalid inventory transfer request payload', {
      statusCode: 502,
      sapCode: 'SAP_INVALID_TRANSFER_REQUEST_PAYLOAD',
    })
  }

  return response
}

export async function getSapInventoryTransferRequest(docEntry: number): Promise<SapEntityPayload> {
  if (!Number.isSafeInteger(docEntry) || docEntry <= 0) {
    throw new SapServiceLayerError('docEntry must be a positive integer', {
      statusCode: 400,
      sapCode: 'SAP_VALIDATION_ERROR',
    })
  }
  const response = await sapServiceLayerRequest<unknown>(`/InventoryTransferRequests(${docEntry})`)

  if (!isRecord(response)) {
    throw new SapServiceLayerError('SAP returned an invalid inventory transfer request payload', {
      statusCode: 502,
      sapCode: 'SAP_INVALID_TRANSFER_REQUEST_PAYLOAD',
    })
  }

  return response
}

/**
 * Updates an existing inventory transfer request only. SAP applies the line
 * collection replacement atomically; no StockTransfers endpoint is exposed.
 */
export async function updateSapInventoryTransferRequest(
  docEntry: number,
  payload: SapEntityPayload,
): Promise<void> {
  if (!Number.isSafeInteger(docEntry) || docEntry <= 0) {
    throw new SapServiceLayerError('docEntry must be a positive integer', {
      statusCode: 400,
      sapCode: 'SAP_VALIDATION_ERROR',
    })
  }
  await assertSapWritesEnabled()
  await sapServiceLayerRequest<unknown>(`/InventoryTransferRequests(${docEntry})`, {
    method: 'PATCH',
    body: payload,
    headers: { 'B1S-ReplaceCollectionsOnPatch': 'true' },
  })
}

export type SapStockTransferHistoryLine = {
  docEntry: number | null
  docNum: number | null
  docDate: string | null
  sourceWarehouseCode: string
  destinationWarehouseCode: string | null
  itemCode: string
  quantity: number
}

/**
 * Reads recent recorded transfers from one warehouse. This is deliberately a
 * narrow historical read for package-pattern guidance, not a generic SAP API.
 */
export async function getSapStockTransferHistoryFromWarehouse(
  sourceWarehouseCode: string,
  options: { limit?: number; timeoutMs?: number } = {},
): Promise<SapStockTransferHistoryLine[]> {
  const normalizedSourceWarehouse = normalizeRequiredCode(sourceWarehouseCode, 'sourceWarehouseCode').toUpperCase()
  const requestedLimit = Number.isSafeInteger(options.limit) && (options.limit ?? 0) > 0
    ? options.limit ?? 500
    : 500
  const query = buildCollectionQuery({
    filter: `FromWarehouse eq ${encodeODataString(normalizedSourceWarehouse)}`,
    orderby: 'DocEntry desc',
    top: Math.min(requestedLimit, 200),
  })
  const transfers = recordsFromSapCollection(await sapServiceLayerRequest<unknown>(`/StockTransfers${query}`, {
    timeoutMs: options.timeoutMs,
  }))
  return transfers.flatMap(transfer => {
    if (readStringField(transfer, 'FromWarehouse')?.toUpperCase() !== normalizedSourceWarehouse) return []
    const lines = Array.isArray(transfer.StockTransferLines)
      ? transfer.StockTransferLines.filter(isRecord)
      : []
    return lines.flatMap(line => {
      const itemCode = readStringField(line, 'ItemCode')?.toUpperCase()
      const quantity = readNumberField(line, 'Quantity')
      if (!itemCode || quantity === null || quantity <= 0) return []
      const destinationWarehouseCode = readStringField(line, 'WarehouseCode')?.toUpperCase()
        ?? readStringField(transfer, 'ToWarehouse')?.toUpperCase()
        ?? null
      if (!destinationWarehouseCode || destinationWarehouseCode === normalizedSourceWarehouse) return []
      return [{
        docEntry: readNumberField(transfer, 'DocEntry'),
        docNum: readNumberField(transfer, 'DocNum'),
        docDate: readStringField(transfer, 'DocDate'),
        sourceWarehouseCode: normalizedSourceWarehouse,
        destinationWarehouseCode,
        itemCode,
        quantity,
      }]
    })
  })
}

export async function getSapItemsByCodes(
  itemCodes: string[],
  select?: string[],
  options?: { timeoutMs?: number }
): Promise<Map<string, SapEntityPayload>> {
  const normalizedCodes = [...new Set(itemCodes.map(code => normalizeRequiredCode(code, 'itemCode')))]
  if (normalizedCodes.length === 0) return new Map()
  const normalizedCodeSet = new Set(normalizedCodes.map(code => code.toUpperCase()))

  const chunks = splitSapItemCodeBatches(normalizedCodes)
  const pages = await Promise.all(chunks.map(async chunk => {
    const query = buildCollectionQuery({
      select,
      filter: buildSapItemCodeFilter(chunk),
      top: chunk.length,
    })
    const chunkItems = new Map<string, SapEntityPayload>()
    let requestPath: string | null = `/Items${query}`
    const visitedPaths = new Set<string>()

    while (requestPath && !visitedPaths.has(requestPath)) {
      visitedPaths.add(requestPath)
      const response: unknown = await sapServiceLayerRequest<unknown>(requestPath, {
        timeoutMs: options?.timeoutMs,
      })
      const rows = isRecord(response) && Array.isArray(response.value) ? response.value : []

      for (const row of rows) {
        if (!isRecord(row) || typeof row.ItemCode !== 'string') continue
        chunkItems.set(row.ItemCode.trim().toUpperCase(), row)
      }

      requestPath = isRecord(response)
        ? readStringField(response, 'odata.nextLink') ?? readStringField(response, '@odata.nextLink')
        : null
    }

    return [...chunkItems.values()]
  }))

  const items = new Map<string, SapEntityPayload>()
  for (const item of pages.flat()) {
    const itemCode = readStringField(item, 'ItemCode')?.toUpperCase()
    if (itemCode && normalizedCodeSet.has(itemCode)) {
      items.set(itemCode, item)
    }
  }
  return items
}

/**
 * Reads the minimal item master data required to cost a whole LdM from a
 * warehouse average, avoiding one full item request per component.
 */
export async function getSapItemsWithWarehouseAverages(itemCodes: string[]): Promise<Map<string, SapEntityPayload>> {
  const normalizedCodes = [...new Set(itemCodes.map(code => normalizeRequiredCode(code, 'itemCode').toUpperCase()))]
  if (normalizedCodes.length === 0) return new Map()

  const chunks = splitSapItemCodeBatches(normalizedCodes)
  const pages = await Promise.all(chunks.map(async chunk => {
    const filter = chunk.map(code => `ItemCode eq ${encodeODataString(code)}`).join(' or ')
    const queryOption = [
      '$select=ItemCode,ItemName,InventoryUOM',
      '$expand=ItemWarehouseInfoCollection($select=WarehouseCode,StandardAveragePrice)',
      `$filter=(${filter})`,
      `$top=${chunk.length}`,
    ].join('&')
    const response = await sapServiceLayerRequest<unknown>(`/Items?${queryOption}`)
    return recordsFromSapCollection(response)
  }))

  const items = new Map<string, SapEntityPayload>()
  for (const item of pages.flat()) {
    const itemCode = readStringField(item, 'ItemCode')?.toUpperCase()
    if (itemCode && normalizedCodes.includes(itemCode)) items.set(itemCode, item)
  }
  return items
}

/**
 * Reads MP-01 averages for a bounded set of items through QueryService. Even
 * though Service Layer exposes this query endpoint as POST, it only evaluates
 * the supplied OData query and never creates or changes a SAP document.
 */
export async function getSapItemsWithWarehouseAverage(
  itemCodes: string[],
  warehouseCode = 'MP-01',
): Promise<Map<string, SapItemWarehouseAverage>> {
  const normalizedCodes = [...new Set(itemCodes.map(code => normalizeRequiredCode(code, 'itemCode').toUpperCase()))]
  const normalizedWarehouseCode = normalizeWarehouseCode(warehouseCode, 'warehouseCode')
  if (normalizedCodes.length === 0) return new Map()

  const chunks = splitSapItemCodeBatches(normalizedCodes)
  const pages = await Promise.all(chunks.map(async chunk => {
    const itemFilter = chunk.map(code => `Items/ItemCode eq ${encodeODataString(code)}`).join(' or ')
    const warehouseEntity = 'Items/ItemWarehouseInfoCollection'
    const queryOption = [
      '$expand=Items($select=ItemCode,ItemName,InventoryUOM),Items/ItemWarehouseInfoCollection($select=ItemCode,WarehouseCode,StandardAveragePrice)',
      `$filter=Items/ItemCode eq ${warehouseEntity}/ItemCode and ${warehouseEntity}/WarehouseCode eq ${encodeODataString(normalizedWarehouseCode)} and (${itemFilter})`,
      '$orderby=Items/ItemCode asc',
      `$top=${chunk.length}`,
    ].join('&')
    const response = await sapServiceLayerRequest<unknown>('/QueryService_PostQuery', {
      method: 'POST',
      body: {
        QueryPath: '$crossjoin(Items,Items/ItemWarehouseInfoCollection)',
        QueryOption: queryOption,
      },
    })
    return recordsFromCollectionResponse(response)
  }))

  const averages = new Map<string, SapItemWarehouseAverage>()
  for (const row of pages.flat()) {
    const item = isRecord(row.Items) ? row.Items : null
    const warehouse = isRecord(row['Items/ItemWarehouseInfoCollection']) ? row['Items/ItemWarehouseInfoCollection'] : null
    const itemCode = readStringField(item, 'ItemCode')?.toUpperCase()
    const rowWarehouseCode = readStringField(warehouse, 'WarehouseCode')?.toUpperCase()
    const warehouseItemCode = readStringField(warehouse, 'ItemCode')?.toUpperCase()
    if (!itemCode || itemCode !== warehouseItemCode || !normalizedCodes.includes(itemCode) || rowWarehouseCode !== normalizedWarehouseCode) continue

    averages.set(itemCode, {
      itemCode,
      itemName: readStringField(item, 'ItemName'),
      inventoryUom: readStringField(item, 'InventoryUOM'),
      warehouseCode: rowWarehouseCode,
      standardAveragePrice: readNumberField(warehouse, 'StandardAveragePrice'),
    })
  }

  return averages
}

export async function getSapItemsByPrefix(
  itemCodePrefix: string,
  select?: string[],
  options?: { timeoutMs?: number; top?: number; skip?: number }
): Promise<SapEntityPayload[]> {
  const normalizedPrefix = normalizeRequiredCode(itemCodePrefix, 'itemCodePrefix')
  const query = buildCollectionQuery({
    select,
    filter: `startswith(ItemCode, ${encodeODataString(normalizedPrefix)})`,
    top: options?.top ?? 200,
    skip: options?.skip,
  })
  const response = await sapServiceLayerRequest<unknown>(`/Items${query}`, {
    timeoutMs: options?.timeoutMs,
  })

  return isRecord(response) && Array.isArray(response.value)
    ? response.value.filter(isRecord)
    : []
}

export type SapItemSearchInput = {
  code?: string
  description?: string
  color?: string
}

export type SapItemSearchOptions = {
  skip?: number
  afterItemCode?: string | null
  limit?: number
  timeoutMs?: number
}

export type SapItemSearchResult = {
  items: SapEntityPayload[]
  hasMore: boolean
  nextSkip: number | null
  lastItemCode: string | null
}

const SAP_ITEM_SEARCH_SELECT = ['ItemCode', 'ItemName', 'ItemsGroupCode']
const SAP_ITEM_SEARCH_PAGE_SIZE = 20

function tokenizeItemDescriptionQuery(query: string): string[] {
  return query
    .trim()
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean)
}

export function buildSapItemSearchFilter(input: SapItemSearchInput): string {
  const filters: string[] = []
  const normalizedCode = input.code?.trim().toUpperCase() ?? ''
  const normalizedDescription = input.description?.trim().toUpperCase() ?? ''
  const normalizedColor = input.color?.trim().toUpperCase() ?? ''

  if (normalizedCode) {
    filters.push(`startswith(ItemCode, ${encodeODataString(normalizedCode)})`)
  }

  if (normalizedDescription) {
    const tokens = tokenizeItemDescriptionQuery(normalizedDescription)
    filters.push(...tokens.map(token => `contains(ItemName, ${encodeODataString(token)})`))
  }

  if (normalizedColor) {
    filters.push(`U_Color eq ${encodeODataString(normalizedColor)}`)
  }

  if (filters.length === 0) {
    throw new SapServiceLayerError('search query is required', {
      statusCode: 400,
      sapCode: 'SAP_SEARCH_QUERY_REQUIRED',
    })
  }

  return filters.join(' and ')
}

export async function searchSapItems(
  input: SapItemSearchInput,
  options: SapItemSearchOptions = {}
): Promise<SapItemSearchResult> {
  const skip = Number.isInteger(options.skip) && (options.skip ?? 0) >= 0 ? options.skip ?? 0 : 0
  const afterItemCode = options.afterItemCode?.trim().toUpperCase() || null
  const requestedLimit = Number.isInteger(options.limit) && (options.limit ?? 0) > 0
    ? options.limit ?? SAP_ITEM_SEARCH_PAGE_SIZE
    : SAP_ITEM_SEARCH_PAGE_SIZE
  const limit = Math.min(requestedLimit, SAP_ITEM_SEARCH_PAGE_SIZE)
  const baseFilter = buildSapItemSearchFilter(input)
  const filter = afterItemCode
    ? `${baseFilter} and ItemCode gt ${encodeODataString(afterItemCode)}`
    : baseFilter
  const requestLimit = limit + 1
  const queryString = buildCollectionQuery({
    select: SAP_ITEM_SEARCH_SELECT,
    filter,
    orderby: 'ItemCode asc',
    top: requestLimit,
    skip: afterItemCode ? undefined : skip,
  })
  const response = await sapServiceLayerRequest<unknown>(`/Items${queryString}`, {
    timeoutMs: options.timeoutMs,
  })
  const rows = isRecord(response) && Array.isArray(response.value)
    ? response.value.filter(isRecord)
    : []
  const nextLink = isRecord(response)
    ? readStringField(response, 'odata.nextLink') ?? readStringField(response, '@odata.nextLink')
    : null
  const hasMore = rows.length >= limit || Boolean(nextLink)
  const items = rows.slice(0, limit)
  const lastItemCode = items.length > 0
    ? readStringField(items[items.length - 1], 'ItemCode')?.trim().toUpperCase() ?? null
    : null

  return {
    items,
    hasMore,
    nextSkip: hasMore ? skip + limit : null,
    lastItemCode,
  }
}

/**
 * Finds sales SKU by their exact `-000-COLOR` suffix. The board matrix uses
 * this to let SAP define the comparison population before it is reconciled
 * with the application catalog.
 */
export async function getSapSalesSkuItemsByColors(
  colorCodes: string[],
  select?: string[],
  options?: { timeoutMs?: number; top?: number; skip?: number }
): Promise<SapEntityPayload[]> {
  const normalizedColors = [...new Set(colorCodes.map(colorCode => colorCode.trim().toUpperCase()).filter(colorCode => /^[A-Z0-9]{4}$/.test(colorCode)))]
  if (normalizedColors.length === 0) return []

  const colorFilter = normalizedColors
    .map(colorCode => `endswith(ItemCode, ${encodeODataString(`-000-${colorCode}`)})`)
    .join(' or ')
  const query = buildCollectionQuery({
    select,
    filter: `startswith(ItemCode, ${encodeODataString('V')}) and (${colorFilter})`,
    top: options?.top ?? 200,
    skip: options?.skip,
  })
  const response = await sapServiceLayerRequest<unknown>(`/Items${query}`, {
    timeoutMs: options?.timeoutMs,
  })

  return isRecord(response) && Array.isArray(response.value)
    ? response.value.filter(isRecord)
    : []
}

export async function getSapProductTreesByPrefixes(
  prefixes: string[],
  options?: {
    select?: string[]
    expand?: string[]
    top?: number
    skip?: number
    timeoutMs?: number
  }
): Promise<SapEntityPayload[]> {
  const normalizedPrefixes = [...new Set(prefixes.map(prefix => prefix.trim()).filter(Boolean))]
  if (normalizedPrefixes.length === 0) return []

  const filter = normalizedPrefixes
    .map(prefix => `startswith(TreeCode, ${encodeODataString(prefix)})`)
    .join(' or ')
  const query = buildCollectionQuery({
    select: options?.select,
    expand: options?.expand,
    filter,
    top: options?.top,
    skip: options?.skip,
  })
  const response = await sapServiceLayerRequest<unknown>(`/ProductTrees${query}`, {
    timeoutMs: options?.timeoutMs,
  })

  return isRecord(response) && Array.isArray(response.value)
    ? response.value.filter(isRecord)
    : []
}

export type SapProductTreeUsage = {
  treeCode: string
  treeType: string | null
  productDescription: string | null
}

export type SapProductionOrderUsage = {
  absoluteEntry: number | null
  documentNumber: number | null
  itemNo: string | null
  status: string | null
}

function recordsFromCollectionResponse(value: unknown): Record<string, unknown>[] {
  if (!isRecord(value) || !Array.isArray(value.value)) return []
  return value.value.filter(isRecord)
}

export type SapProductTreeHeaderPageRow = {
  treeCode: string
  treeType: string | null
  productDescription: string | null
  headerWarehouse: string | null
}

export type SapProductTreeHeaderPage = {
  sourceRowCount: number
  rows: SapProductTreeHeaderPageRow[]
}

/**
 * Reads ProductTree headers joined to their Items, without retrieving any BOM
 * component lines. It is the lightweight path used by the output-warehouse audit.
 */
export async function getSapProductTreeHeaderPageByPrefix(
  treeCodePrefix: string,
  options?: { timeoutMs?: number; top?: number; skip?: number },
): Promise<SapProductTreeHeaderPage> {
  const normalizedPrefix = normalizeRequiredCode(treeCodePrefix, 'treeCodePrefix').toUpperCase()
  const pageSize = Math.min(Math.max(options?.top ?? 20, 1), 100)
  const skip = options?.skip ?? 0
  if (!Number.isInteger(skip) || skip < 0) {
    throw new SapServiceLayerError('skip must be a non-negative integer', {
      statusCode: 400,
      sapCode: 'SAP_VALIDATION_ERROR',
    })
  }

  const queryOption = [
    '$expand=ProductTrees($select=TreeCode,TreeType,ProductDescription,Warehouse),Items($select=ItemCode)',
    `$filter=ProductTrees/TreeCode eq Items/ItemCode and startswith(ProductTrees/TreeCode, ${encodeODataString(normalizedPrefix)})`,
    '$orderby=ProductTrees/TreeCode asc',
    `$top=${pageSize}`,
    `$skip=${skip}`,
  ].join('&')
  const response: unknown = await sapServiceLayerRequest<unknown>('/QueryService_PostQuery', {
    method: 'POST',
    body: {
      QueryPath: '$crossjoin(ProductTrees,Items)',
      QueryOption: queryOption,
    },
    timeoutMs: options?.timeoutMs,
  })
  const sourceRows = recordsFromCollectionResponse(response)
  const rows = sourceRows.flatMap((row): SapProductTreeHeaderPageRow[] => {
    const tree = isRecord(row.ProductTrees) ? row.ProductTrees : null
    const item = isRecord(row.Items) ? row.Items : null
    const treeCode = readStringField(tree, 'TreeCode')?.toUpperCase() ?? ''
    const itemCode = readStringField(item, 'ItemCode')?.toUpperCase() ?? ''
    if (!treeCode || itemCode !== treeCode) return []
    return [{
      treeCode,
      treeType: readStringField(tree, 'TreeType'),
      productDescription: readStringField(tree, 'ProductDescription'),
      headerWarehouse: readStringField(tree, 'Warehouse'),
    }]
  })

  return { sourceRowCount: sourceRows.length, rows }
}

/**
 * Reconciles a bounded set of SKU whose tree header was not present in a
 * previous page. It uses the same read-only QueryService path as the family
 * scan, but exact codes prevent an incomplete local snapshot from classifying
 * Product or Sales trees as missing.
 */
export async function getSapProductTreeHeadersByCodes(
  treeCodes: string[],
  options?: { timeoutMs?: number },
): Promise<SapProductTreeHeaderPage> {
  const normalizedCodes = [...new Set(treeCodes.map(code => normalizeRequiredCode(code, 'treeCode').toUpperCase()))]
  if (normalizedCodes.length === 0) return { sourceRowCount: 0, rows: [] }
  if (normalizedCodes.length > 20) {
    throw new SapServiceLayerError('A header reconciliation request can contain at most 20 tree codes', {
      statusCode: 400,
      sapCode: 'SAP_VALIDATION_ERROR',
    })
  }

  const exactCodeFilter = normalizedCodes.map(code => `ProductTrees/TreeCode eq ${encodeODataString(code)}`).join(' or ')
  const queryOption = [
    '$expand=ProductTrees($select=TreeCode,TreeType,ProductDescription,Warehouse),Items($select=ItemCode)',
    `$filter=ProductTrees/TreeCode eq Items/ItemCode and (${exactCodeFilter})`,
    '$orderby=ProductTrees/TreeCode asc',
    `$top=${normalizedCodes.length}`,
  ].join('&')
  const response: unknown = await sapServiceLayerRequest<unknown>('/QueryService_PostQuery', {
    method: 'POST',
    body: {
      QueryPath: '$crossjoin(ProductTrees,Items)',
      QueryOption: queryOption,
    },
    timeoutMs: options?.timeoutMs,
  })
  const sourceRows = recordsFromCollectionResponse(response)
  const rows = sourceRows.flatMap((row): SapProductTreeHeaderPageRow[] => {
    const tree = isRecord(row.ProductTrees) ? row.ProductTrees : null
    const item = isRecord(row.Items) ? row.Items : null
    const treeCode = readStringField(tree, 'TreeCode')?.toUpperCase() ?? ''
    const itemCode = readStringField(item, 'ItemCode')?.toUpperCase() ?? ''
    if (!treeCode || itemCode !== treeCode || !normalizedCodes.includes(treeCode)) return []
    return [{
      treeCode,
      treeType: readStringField(tree, 'TreeType'),
      productDescription: readStringField(tree, 'ProductDescription'),
      headerWarehouse: readStringField(tree, 'Warehouse'),
    }]
  })

  return { sourceRowCount: sourceRows.length, rows }
}

export type SapProductTreeLinePageRow = {
  treeCode: string
  treeType: string | null
  productDescription: string | null
  headerWarehouse: string | null
  childNum: number
  itemCode: string
  itemName: string | null
  warehouse: string | null
  issueMethod: string | null
}

export type SapProductTreeLinePage = {
  sourceRowCount: number
  rows: SapProductTreeLinePageRow[]
}

export type SapProductTreeLineCursor = {
  treeCode: string
  childNum: number
}

/**
 * Reads only the immediate ProductTreeLines for one SKU family. QueryService
 * returns one row per direct LdM line, which lets callers persist each page and
 * resume without downloading an entire ProductTree for every SKU individually.
 */
export async function getSapProductTreeLinePageByPrefix(
  treeCodePrefix: string,
  options?: { timeoutMs?: number; top?: number; skip?: number; cursor?: SapProductTreeLineCursor | null },
): Promise<SapProductTreeLinePage> {
  const normalizedPrefix = normalizeRequiredCode(treeCodePrefix, 'treeCodePrefix').toUpperCase()
  const pageSize = Math.min(Math.max(options?.top ?? 20, 1), 100)
  const skip = options?.skip ?? 0
  if (!Number.isInteger(skip) || skip < 0) {
    throw new SapServiceLayerError('skip must be a non-negative integer', {
      statusCode: 400,
      sapCode: 'SAP_VALIDATION_ERROR',
    })
  }

  const cursor = options?.cursor
    ? {
      treeCode: normalizeRequiredCode(options.cursor.treeCode, 'cursor.treeCode').toUpperCase(),
      childNum: options.cursor.childNum,
    }
    : null
  if (cursor && (!Number.isInteger(cursor.childNum) || cursor.childNum < 0)) {
    throw new SapServiceLayerError('cursor.childNum must be a non-negative integer', {
      statusCode: 400,
      sapCode: 'SAP_VALIDATION_ERROR',
    })
  }
  const baseFilter = `ProductTrees/TreeCode eq ProductTrees/ProductTreeLines/ParentItem and startswith(ProductTrees/TreeCode, ${encodeODataString(normalizedPrefix)})`
  const cursorFilter = cursor
    ? ` and (ProductTrees/TreeCode gt ${encodeODataString(cursor.treeCode)} or (ProductTrees/TreeCode eq ${encodeODataString(cursor.treeCode)} and ProductTrees/ProductTreeLines/ChildNum gt ${cursor.childNum}))`
    : ''

  const queryOption = [
    '$expand=ProductTrees($select=TreeCode,TreeType,ProductDescription,Warehouse),ProductTrees/ProductTreeLines($select=ParentItem,ChildNum,ItemCode,ItemName,Warehouse,IssueMethod)',
    `$filter=${baseFilter}${cursorFilter}`,
    '$orderby=ProductTrees/TreeCode asc,ProductTrees/ProductTreeLines/ChildNum asc',
    `$top=${pageSize}`,
    ...(cursor ? [] : [`$skip=${skip}`]),
  ].join('&')
  const response: unknown = await sapServiceLayerRequest<unknown>('/QueryService_PostQuery', {
    method: 'POST',
    body: {
      QueryPath: '$crossjoin(ProductTrees,ProductTrees/ProductTreeLines)',
      QueryOption: queryOption,
    },
    timeoutMs: options?.timeoutMs,
  })
  const sourceRows = recordsFromCollectionResponse(response)
  const rows = sourceRows.flatMap((row): SapProductTreeLinePageRow[] => {
    const tree = isRecord(row.ProductTrees) ? row.ProductTrees : null
    const line = isRecord(row['ProductTrees/ProductTreeLines']) ? row['ProductTrees/ProductTreeLines'] : null
    const treeCode = readStringField(tree, 'TreeCode')?.toUpperCase() ?? ''
    const parentItem = readStringField(line, 'ParentItem')?.toUpperCase() ?? ''
    const childNum = readNumberField(line, 'ChildNum')
    const itemCode = readStringField(line, 'ItemCode')?.toUpperCase() ?? ''
    if (!treeCode || parentItem !== treeCode || !itemCode || childNum === null || !Number.isInteger(childNum) || childNum < 0) {
      return []
    }

    return [{
      treeCode,
      treeType: readStringField(tree, 'TreeType'),
      productDescription: readStringField(tree, 'ProductDescription'),
      headerWarehouse: readStringField(tree, 'Warehouse'),
      childNum,
      itemCode,
      itemName: readStringField(line, 'ItemName'),
      warehouse: readStringField(line, 'Warehouse'),
      issueMethod: readStringField(line, 'IssueMethod'),
    }]
  })

  // QueryService can return a valid page in an order different from the
  // requested $orderby. Normalize locally before deriving the resume cursor.
  const orderedRows = rows.toSorted((left, right) => left.treeCode.localeCompare(right.treeCode) || left.childNum - right.childNum)
  return { sourceRowCount: sourceRows.length, rows: orderedRows }
}

export async function getSapProductTreeUsages(
  itemCode: string,
  options?: { timeoutMs?: number; top?: number },
): Promise<SapProductTreeUsage[]> {
  const normalizedCode = normalizeRequiredCode(itemCode, 'itemCode')
  const pageSize = Math.min(Math.max(options?.top ?? 50, 1), 100)
  const usages: SapProductTreeUsage[] = []
  let skip = 0
  let hasMore = true

  while (hasMore) {
    const queryOption = [
      '$expand=ProductTrees($select=TreeCode,TreeType,ProductDescription),ProductTrees/ProductTreeLines($select=ItemCode,ParentItem)',
      `$filter=ProductTrees/TreeCode eq ProductTrees/ProductTreeLines/ParentItem and ProductTrees/ProductTreeLines/ItemCode eq ${encodeODataString(normalizedCode)}`,
      '$orderby=ProductTrees/TreeCode asc',
      `$top=${pageSize}`,
      `$skip=${skip}`,
    ].join('&')
    const response: unknown = await sapServiceLayerRequest<unknown>('/QueryService_PostQuery', {
      method: 'POST',
      body: {
        QueryPath: '$crossjoin(ProductTrees,ProductTrees/ProductTreeLines)',
        QueryOption: queryOption,
      },
      timeoutMs: options?.timeoutMs,
    })
    const rows = recordsFromCollectionResponse(response)

    for (const row of rows) {
      const tree = isRecord(row.ProductTrees) ? row.ProductTrees : null
      const line = isRecord(row['ProductTrees/ProductTreeLines']) ? row['ProductTrees/ProductTreeLines'] : null
      const lineItemCode = readStringField(line, 'ItemCode')?.toUpperCase()
      if (!tree || lineItemCode !== normalizedCode) continue
      const treeCode = readStringField(tree, 'TreeCode') ?? ''
      if (treeCode) {
        usages.push({
          treeCode,
          treeType: readStringField(tree, 'TreeType'),
          productDescription: readStringField(tree, 'ProductDescription'),
        })
      }
    }

    if (rows.length > 0) {
      // SAP may enforce a smaller server-side page than the requested $top.
      // Advance by the page actually returned so no parents are skipped.
      skip += rows.length
    } else {
      hasMore = false
    }
  }

  return [...new Map(usages.map(usage => [usage.treeCode, usage])).values()]
}

export async function getSapProductionOrderUsages(
  itemCode: string,
  options?: { timeoutMs?: number; top?: number },
): Promise<SapProductionOrderUsage[]> {
  const normalizedCode = normalizeRequiredCode(itemCode, 'itemCode')
  const query = buildCollectionQuery({
    select: ['AbsoluteEntry', 'DocumentNumber', 'ItemNo', 'ProductionOrderStatus'],
    filter: `ItemNo eq ${encodeODataString(normalizedCode)}`,
    orderby: 'AbsoluteEntry desc',
    top: options?.top ?? 50,
  })
  const response = await sapServiceLayerRequest<unknown>(`/ProductionOrders${query}`, {
    timeoutMs: options?.timeoutMs,
  })

  return recordsFromCollectionResponse(response).map(row => ({
    absoluteEntry: readNumberField(row, 'AbsoluteEntry'),
    documentNumber: readNumberField(row, 'DocumentNumber'),
    itemNo: readStringField(row, 'ItemNo'),
    status: readStringField(row, 'ProductionOrderStatus'),
  }))
}

export async function deleteSapProductTree(treeCode: string): Promise<unknown> {
  await assertSapWritesEnabled()
  const normalizedCode = normalizeRequiredCode(treeCode, 'treeCode')
  return sapServiceLayerRequest(`/ProductTrees(${encodeODataString(normalizedCode)})`, {
    method: 'DELETE',
  })
}

export function buildSapItemDuplicatePayload(input: SapItemDuplicateInput & { sourceItem: SapEntityPayload }): SapEntityPayload {
  const targetItemCode = normalizeRequiredCode(input.targetItemCode, 'targetItemCode')
  const payload = pruneSapItemForCreate(input.sourceItem, input.omitFields)

  if (input.overrides) {
    for (const [field, value] of Object.entries(input.overrides)) {
      if (value === undefined) {
        delete payload[field]
      } else {
        payload[field] = value
      }
    }
  }

  Object.assign(payload, sapSalesWithholdingFields(input.sourceItem))

  payload.ItemCode = targetItemCode
  return payload
}

export async function createSapItem(payload: SapEntityPayload): Promise<unknown> {
  await assertSapWritesEnabled()
  return sapServiceLayerRequest('/Items', {
    method: 'POST',
    body: payload,
  })
}

export type SapProductTreeCreateLine = {
  ItemCode: string
  Quantity: number
  Warehouse?: string | null
  IssueMethod?: string | null
  Comment?: string | null
}

export async function createSapProductTree(input: {
  treeCode: string
  lines: SapProductTreeCreateLine[]
  quantity?: number
  treeType?: string
  warehouse?: string | null
}): Promise<unknown> {
  await assertSapWritesEnabled()
  const treeCode = normalizeRequiredCode(input.treeCode, 'treeCode')
  if (input.lines.length === 0) {
    throw new SapServiceLayerError('ProductTree requires at least one line', {
      statusCode: 400,
      sapCode: 'SAP_VALIDATION_ERROR',
    })
  }
  const childItems = await getSapItemsByCodes(input.lines.map(line => line.ItemCode), ['ItemCode', 'InventoryItem'])
  const nonInventoryItemCodes = new Set(
    [...childItems.values()]
      .filter(item => item.InventoryItem === false || item.InventoryItem === 'tNO')
      .flatMap(item => readStringField(item, 'ItemCode')?.toUpperCase() ?? []),
  )
  return sapServiceLayerRequest('/ProductTrees', {
    method: 'POST',
    body: {
      TreeCode: treeCode,
      Quantity: input.quantity ?? 1,
      TreeType: input.treeType ?? 'iProductionTree',
      Warehouse: input.warehouse ?? null,
      ProductTreeLines: input.lines.map((line, index) => ({
        ItemCode: line.ItemCode,
        Quantity: line.Quantity,
        Warehouse: line.Warehouse ?? null,
        IssueMethod: nonInventoryItemCodes.has(line.ItemCode.trim().toUpperCase())
          ? 'im_Backflush'
          : line.IssueMethod ?? 'im_Manual',
        Comment: line.Comment ?? null,
        ChildNum: index,
      })),
    },
  })
}

export async function deleteSapItem(itemCode: string): Promise<unknown> {
  await assertSapWritesEnabled()
  const normalizedCode = normalizeRequiredCode(itemCode, 'itemCode')
  return sapServiceLayerRequest(`/Items(${encodeODataString(normalizedCode)})`, {
    method: 'DELETE',
  })
}

export async function duplicateSapItem(input: SapItemDuplicateInput): Promise<{
  sourceItem: SapEntityPayload
  createPayload: SapEntityPayload
  withholdingAssignments: SapWithholdingAssignment[]
}> {
  const sourceItemCode = normalizeRequiredCode(input.sourceItemCode, 'sourceItemCode')
  const sourceItem = await getSapItem(sourceItemCode)
  const sourceAssignments = await getSapWithholdingAssignments(sourceItemCode)
  const targetItemCode = normalizeRequiredCode(input.targetItemCode, 'targetItemCode')
  const createPayload = buildSapItemDuplicatePayload({
    ...input,
    sourceItem,
  })

  return {
    sourceItem,
    createPayload,
    withholdingAssignments: sourceAssignments.map(assignment =>
      buildSapWithholdingAssignmentForTarget(targetItemCode, assignment)),
  }
}

export type BomLine = {
  ItemCode: string
  ItemName: string
  Quantity: number
  Price: number
  Currency: string
  IssueMethod: string
  InventoryUOM: string | null
  ChildNum: number
  ParentItem: string
  Warehouse: string | null
  Comment: string | null
}

export type SapProductTreeLineFingerprint = {
  childNum: number
  itemCode: string
  quantity: number
  warehouse: string | null
  issueMethod: string
}

export type BomNode = {
  itemCode: string
  itemName: string
  quantity: number
  inventoryUom: string | null
  level: number
  lines: BomNode[]
  loaded: boolean
}

function isBomLine(value: unknown): value is BomLine {
  if (!isRecord(value)) return false
  return typeof value.ItemCode === 'string'
}

function parseBomLines(lines: unknown): BomLine[] {
  if (!Array.isArray(lines)) return []
  return lines.filter(isBomLine)
}

async function resolveBomLineInventoryUoms(lines: BomLine[]): Promise<Map<string, string>> {
  const itemCodes = lines.map(line => line.ItemCode)
  const items = await getSapItemsByCodes(itemCodes, ['ItemCode', 'InventoryUOM'])
  const uoms = new Map<string, string>()

  for (const [itemCode, item] of items) {
    const uom = item.InventoryUOM
    if (typeof uom === 'string' && uom.trim()) uoms.set(itemCode, uom.trim())
  }

  return uoms
}

export type SapItemBom = {
  treeCode: string
  productDescription: string | null
  treeType: string | null
  warehouse: string | null
  quantity: number
  lines: BomLine[]
}

export async function createSapWithholdingAssignment(
  assignment: Omit<SapWithholdingAssignment, 'Code' | 'Name'> & { Code?: string; Name?: string },
): Promise<unknown> {
  await assertSapWritesEnabled()
  const itemCode = normalizeRequiredCode(assignment.U_ItemCode, 'U_ItemCode')
  const withholdingCode = normalizeRequiredCode(assignment.U_WTCode, 'U_WTCode')
  const withholdingName = normalizeRequiredCode(assignment.U_WTName, 'U_WTName')
  const code = assignment.Code?.trim() || `${itemCode}${withholdingCode}`
  const name = assignment.Name?.trim() || code
  return sapServiceLayerRequest('/U_HBT_ARTICULORET', {
    method: 'POST',
    body: {
      Code: code,
      Name: name,
      U_ItemCode: itemCode,
      U_WTCode: withholdingCode,
      U_WTName: withholdingName,
    },
  })
}

/** Withholding rows live in a user table: SAP does not remove them when their item is deleted. */
export async function deleteSapWithholdingAssignment(assignmentCode: string): Promise<unknown> {
  await assertSapWritesEnabled()
  const normalizedCode = normalizeRequiredCode(assignmentCode, 'Code')
  return sapServiceLayerRequest(`/U_HBT_ARTICULORET(${encodeODataString(normalizedCode)})`, {
    method: 'DELETE',
  })
}

export async function getSapItemBom(itemCode: string): Promise<SapItemBom | null> {
  const normalizedCode = normalizeRequiredCode(itemCode, 'itemCode')
  try {
    const tree = await sapServiceLayerRequest<Record<string, unknown>>(
      `/ProductTrees(${encodeODataString(normalizedCode)})`
    )
    if (!isRecord(tree)) return null
    return {
      treeCode: String(tree.TreeCode ?? ''),
      productDescription: tree.ProductDescription != null ? String(tree.ProductDescription) : null,
      treeType: tree.TreeType != null ? String(tree.TreeType) : null,
      warehouse: tree.Warehouse != null ? String(tree.Warehouse) : null,
      quantity: typeof tree.Quantity === 'number' ? tree.Quantity : 1,
      lines: parseBomLines(tree.ProductTreeLines),
    }
  } catch (error) {
    if (error instanceof SapServiceLayerError && error.statusCode === 404) {
      return null
    }
    throw error
  }
}

/**
 * Reads multiple complete ProductTrees through one QueryService request per
 * small batch. QueryService is POST-shaped but read-only: it only evaluates
 * the OData crossjoin and never changes SAP master data or documents.
 */
export async function getSapItemBomsByCodes(itemCodes: string[]): Promise<Map<string, SapItemBom>> {
  const normalizedCodes = [...new Set(itemCodes.map(code => normalizeRequiredCode(code, 'itemCode').toUpperCase()))]
  if (normalizedCodes.length === 0) return new Map()

  const chunks = splitSapItemCodeBatches(normalizedCodes)
  const pages = await Promise.all(chunks.map(async chunk => {
    const treeFilter = chunk.map(code => `ProductTrees/TreeCode eq ${encodeODataString(code)}`).join(' or ')
    const lineEntity = 'ProductTrees/ProductTreeLines'
    const queryOption = [
      '$expand=ProductTrees($select=TreeCode,ProductDescription,TreeType,Warehouse,Quantity),ProductTrees/ProductTreeLines($select=ParentItem,ChildNum,ItemCode,ItemName,Quantity,Warehouse,IssueMethod,InventoryUOM)',
      `$filter=ProductTrees/TreeCode eq ${lineEntity}/ParentItem and (${treeFilter})`,
      '$orderby=ProductTrees/TreeCode asc,ProductTrees/ProductTreeLines/ChildNum asc',
      '$top=1000',
    ].join('&')
    const response = await sapServiceLayerRequest<unknown>('/QueryService_PostQuery', {
      method: 'POST',
      body: {
        QueryPath: '$crossjoin(ProductTrees,ProductTrees/ProductTreeLines)',
        QueryOption: queryOption,
      },
    })
    const rows = recordsFromCollectionResponse(response)
    let requestPath: string | null = isRecord(response)
      ? readStringField(response, 'odata.nextLink') ?? readStringField(response, '@odata.nextLink')
      : null
    const visitedPaths = new Set<string>()

    while (requestPath && !visitedPaths.has(requestPath)) {
      visitedPaths.add(requestPath)
      const nextResponse = await sapServiceLayerRequest<unknown>(requestPath)
      rows.push(...recordsFromCollectionResponse(nextResponse))
      requestPath = isRecord(nextResponse)
        ? readStringField(nextResponse, 'odata.nextLink') ?? readStringField(nextResponse, '@odata.nextLink')
        : null
    }

    return rows
  }))

  const boms = new Map<string, SapItemBom>()
  for (const row of pages.flat()) {
    const tree = isRecord(row.ProductTrees) ? row.ProductTrees : null
    const line = isRecord(row['ProductTrees/ProductTreeLines']) ? row['ProductTrees/ProductTreeLines'] : null
    const treeCode = readStringField(tree, 'TreeCode')?.toUpperCase()
    const parentItem = readStringField(line, 'ParentItem')?.toUpperCase()
    const itemCode = readStringField(line, 'ItemCode')?.toUpperCase()
    const childNum = readNumberField(line, 'ChildNum')
    if (!treeCode || parentItem !== treeCode || !normalizedCodes.includes(treeCode) || !itemCode || childNum === null || !Number.isInteger(childNum) || childNum < 0) continue

    const bom = boms.get(treeCode) ?? {
      treeCode,
      productDescription: readStringField(tree, 'ProductDescription'),
      treeType: readStringField(tree, 'TreeType'),
      warehouse: readStringField(tree, 'Warehouse'),
      quantity: readNumberField(tree, 'Quantity') ?? 1,
      lines: [],
    }
    bom.lines.push({
      ItemCode: itemCode,
      ItemName: readStringField(line, 'ItemName') ?? '',
      Quantity: readNumberField(line, 'Quantity') ?? 0,
      Price: 0,
      Currency: '',
      IssueMethod: readStringField(line, 'IssueMethod') ?? '',
      InventoryUOM: readStringField(line, 'InventoryUOM'),
      ChildNum: childNum,
      ParentItem: parentItem,
      Warehouse: readStringField(line, 'Warehouse'),
      Comment: null,
    })
    boms.set(treeCode, bom)
  }

  for (const bom of boms.values()) bom.lines.sort((left, right) => left.ChildNum - right.ChildNum)
  return boms
}

/**
 * Resolves only the item codes that own a ProductTree. This avoids issuing a
 * slow 404 request to ProductTrees for every leaf of a costed LdM.
 */
export async function getSapItemBomCodes(itemCodes: string[]): Promise<Set<string>> {
  const normalizedCodes = [...new Set(itemCodes.map(code => normalizeRequiredCode(code, 'itemCode').toUpperCase()))]
  if (normalizedCodes.length === 0) return new Set()

  const chunks = splitSapItemCodeBatches(normalizedCodes)
  const pages = await Promise.all(chunks.map(async chunk => {
    const filter = chunk.map(code => `TreeCode eq ${encodeODataString(code)}`).join(' or ')
    const query = buildCollectionQuery({
      select: ['TreeCode'],
      filter: `(${filter})`,
      top: chunk.length,
    })
    const response = await sapServiceLayerRequest<unknown>(`/ProductTrees${query}`)
    return recordsFromSapCollection(response).flatMap(row => {
      const treeCode = readStringField(row, 'TreeCode')?.toUpperCase()
      return treeCode && chunk.includes(treeCode) ? [treeCode] : []
    })
  }))

  return new Set(pages.flat())
}

export function productTreeLineFingerprint(line: BomLine): SapProductTreeLineFingerprint {
  return {
    childNum: line.ChildNum,
    itemCode: line.ItemCode,
    quantity: line.Quantity,
    warehouse: line.Warehouse,
    issueMethod: line.IssueMethod,
  }
}

export function productTreeStructureMatches(
  before: BomLine[],
  after: BomLine[],
  target: { childNum: number; itemCode: string; issueMethod: string }
): boolean {
  if (before.length !== after.length) return false
  const afterByIdentity = new Map(after.map(line => [`${line.ChildNum}:${line.ItemCode}`, line]))
  return before.every((line) => {
    const afterLine = afterByIdentity.get(`${line.ChildNum}:${line.ItemCode}`)
    if (!afterLine) return false
    if (afterLine.Quantity !== line.Quantity || afterLine.Warehouse !== line.Warehouse) return false
    return line.ChildNum === target.childNum && line.ItemCode === target.itemCode
      ? afterLine.IssueMethod === target.issueMethod
      : afterLine.IssueMethod === line.IssueMethod
  })
}

export async function updateSapProductTreeIssueMethod(input: {
  treeCode: string
  childNum: number
  itemCode: string
  issueMethod: string
}): Promise<unknown> {
  await assertSapWritesEnabled()
  const treeCode = normalizeRequiredCode(input.treeCode, 'treeCode')
  const itemCode = normalizeRequiredCode(input.itemCode, 'itemCode')
  if (!Number.isInteger(input.childNum) || input.childNum < 0) {
    throw new SapServiceLayerError('childNum must be a non-negative integer', {
      statusCode: 400,
      sapCode: 'SAP_VALIDATION_ERROR',
    })
  }
  const currentTree = await getSapItemBom(treeCode)
  if (!currentTree) {
    throw new SapServiceLayerError(`ProductTree not found for ${treeCode}`, {
      statusCode: 404,
      sapCode: 'SAP_PRODUCT_TREE_NOT_FOUND',
    })
  }
  const targetMatches = currentTree.lines.filter(line => line.ChildNum === input.childNum && line.ItemCode === itemCode)
  if (targetMatches.length !== 1) {
    throw new SapServiceLayerError(`The requested ProductTree line was not found uniquely for ${treeCode}`, {
      statusCode: 409,
      sapCode: 'SAP_PRODUCT_TREE_LINE_MISMATCH',
    })
  }
  return sapServiceLayerRequest(`/ProductTrees(${encodeODataString(treeCode)})`, {
    method: 'PATCH',
    body: {
      ProductTreeLines: [{
        ChildNum: input.childNum,
        ItemCode: itemCode,
        IssueMethod: input.issueMethod,
      }],
    },
  })
}

export const SAP_ORDER_SEARCH_PAGE_SIZE = 20

export type SapProductionOrderStatus = 'P' | 'R' | 'L' | 'C'

export type SapProductionOrderSearchInput = {
  documentNumber?: number
  itemCode?: string
  itemDescription?: string
  status?: SapProductionOrderStatus
  dateFrom?: string
  dateTo?: string
  overdue?: boolean
}

export type SapProductionOrderSearchRow = {
  absoluteEntry: number | null
  documentNumber: number | null
  itemNo: string | null
  itemName: string | null
  plannedQuantity: number | null
  completedQuantity: number | null
  status: string | null
  postingDate: string | null
  dueDate: string | null
}

export type SapSalesOrderSearchInput = {
  documentNumber?: number
  cardCode?: string
  cardName?: string
  status?: 'O' | 'C'
  dateFrom?: string
  dateTo?: string
}

export type SapSalesOrderSearchRow = {
  documentEntry: number | null
  documentNumber: number | null
  cardCode: string | null
  cardName: string | null
  docDate: string | null
  docDueDate: string | null
  status: string | null
  total: number | null
  currency: string | null
  customerReference: string | null
}

export type SapOrderSearchResult<T> = {
  items: T[]
  hasMore: boolean
  nextSkip: number | null
}

const PRODUCTION_ORDER_STATUS_VALUES: Record<SapProductionOrderStatus, string> = {
  P: 'boposPlanned',
  R: 'boposReleased',
  L: 'boposClosed',
  C: 'boposCancelled',
}

function normalizeOptionalDate(value: string | undefined, field: string): string | null {
  const normalized = value?.trim() ?? ''
  if (!normalized) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    throw new SapServiceLayerError(`Invalid ${field} date`, {
      statusCode: 400,
      sapCode: 'SAP_INVALID_DATE',
    })
  }
  return normalized
}

function normalizeOptionalDocumentNumber(value: number | undefined, field: string): number | null {
  if (value === undefined) return null
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new SapServiceLayerError(`Invalid ${field}`, {
      statusCode: 400,
      sapCode: 'SAP_INVALID_DOCUMENT_NUMBER',
    })
  }
  return value
}

function normalizeOptionalSearchText(value: string | undefined): string | null {
  const normalized = value?.trim() ?? ''
  return normalized || null
}

function odataDateTime(value: string): string {
  return `datetime'${value}T00:00:00'`
}

function currentColombiaDate(): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

function orderSearchPaging(options: { skip?: number; limit?: number }): { skip: number; limit: number; requestLimit: number } {
  const skip = Number.isInteger(options.skip) && (options.skip ?? 0) >= 0 ? options.skip ?? 0 : 0
  const requestedLimit = Number.isInteger(options.limit) && (options.limit ?? 0) > 0
    ? options.limit ?? SAP_ORDER_SEARCH_PAGE_SIZE
    : SAP_ORDER_SEARCH_PAGE_SIZE
  const limit = Math.min(requestedLimit, SAP_ORDER_SEARCH_PAGE_SIZE)
  return { skip, limit, requestLimit: limit + 1 }
}

function collectionSearchResult<T>(rows: T[], skip: number, limit: number): SapOrderSearchResult<T> {
  const hasMore = rows.length > limit
  return {
    items: rows.slice(0, limit),
    hasMore,
    nextSkip: hasMore ? skip + limit : null,
  }
}

function tokenizeOrderDescription(value: string): string[] {
  return value.trim().toUpperCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

export async function searchSapProductionOrders(
  input: SapProductionOrderSearchInput,
  options: { skip?: number; limit?: number; timeoutMs?: number } = {},
): Promise<SapOrderSearchResult<SapProductionOrderSearchRow>> {
  const documentNumber = normalizeOptionalDocumentNumber(input.documentNumber, 'production order number')
  const itemCode = normalizeOptionalSearchText(input.itemCode)?.toUpperCase() ?? null
  const description = normalizeOptionalSearchText(input.itemDescription)
  const dateFrom = normalizeOptionalDate(input.dateFrom, 'dateFrom')
  const dateTo = normalizeOptionalDate(input.dateTo, 'dateTo')
  const { skip, limit, requestLimit } = orderSearchPaging(options)
  const filters = ['ProductionOrders/ItemNo eq Items/ItemCode']

  if (documentNumber !== null) filters.push(`ProductionOrders/DocumentNumber eq ${documentNumber}`)
  if (itemCode) filters.push(`startswith(ProductionOrders/ItemNo, ${encodeODataString(itemCode)})`)
  if (description) filters.push(...tokenizeOrderDescription(description).map(token => `contains(Items/ItemName, ${encodeODataString(token)})`))
  if (input.status) filters.push(`ProductionOrders/ProductionOrderStatus eq ${encodeODataString(PRODUCTION_ORDER_STATUS_VALUES[input.status])}`)
  if (dateFrom) filters.push(`ProductionOrders/PostingDate ge ${odataDateTime(dateFrom)}`)
  if (dateTo) filters.push(`ProductionOrders/PostingDate le ${odataDateTime(dateTo)}`)
  if (input.overdue) {
    const today = currentColombiaDate()
    filters.push(`ProductionOrders/DueDate lt ${odataDateTime(today)}`)
    filters.push(`ProductionOrders/ProductionOrderStatus ne ${encodeODataString(PRODUCTION_ORDER_STATUS_VALUES.L)}`)
    filters.push(`ProductionOrders/ProductionOrderStatus ne ${encodeODataString(PRODUCTION_ORDER_STATUS_VALUES.C)}`)
  }

  if (filters.length === 1) {
    throw new SapServiceLayerError('production order search query is required', {
      statusCode: 400,
      sapCode: 'SAP_SEARCH_QUERY_REQUIRED',
    })
  }

  const response = await sapServiceLayerRequest<unknown>('/QueryService_PostQuery', {
    method: 'POST',
    body: {
      QueryPath: '$crossjoin(ProductionOrders,Items)',
      QueryOption: [
        '$expand=ProductionOrders($select=AbsoluteEntry,DocumentNumber,ItemNo,PlannedQuantity,CompletedQuantity,ProductionOrderStatus,PostingDate,DueDate),Items($select=ItemCode,ItemName)',
        `$filter=${filters.join(' and ')}`,
        '$orderby=ProductionOrders/AbsoluteEntry desc',
        `$top=${requestLimit}`,
        `$skip=${skip}`,
      ].join('&'),
    },
    timeoutMs: options.timeoutMs,
  })

  const rows = recordsFromCollectionResponse(response).map(row => {
    const order = isRecord(row.ProductionOrders) ? row.ProductionOrders : null
    const item = isRecord(row.Items) ? row.Items : null
    return {
      absoluteEntry: readNumberField(order, 'AbsoluteEntry'),
      documentNumber: readNumberField(order, 'DocumentNumber'),
      itemNo: readStringField(order, 'ItemNo'),
      itemName: readStringField(item, 'ItemName'),
      plannedQuantity: readNumberField(order, 'PlannedQuantity'),
      completedQuantity: readNumberField(order, 'CompletedQuantity'),
      status: readStringField(order, 'ProductionOrderStatus'),
      postingDate: readStringField(order, 'PostingDate'),
      dueDate: readStringField(order, 'DueDate'),
    }
  })

  return collectionSearchResult(rows, skip, limit)
}

export async function getSapProductionOrder(absoluteEntry: number): Promise<SapEntityPayload> {
  const normalizedEntry = normalizeOptionalDocumentNumber(absoluteEntry, 'production order entry')
  if (normalizedEntry === null) throw new SapServiceLayerError('production order entry is required', { statusCode: 400 })
  return sapServiceLayerRequest<SapEntityPayload>(`/ProductionOrders(${normalizedEntry})`)
}

export async function searchSapSalesOrders(
  input: SapSalesOrderSearchInput,
  options: { skip?: number; limit?: number; timeoutMs?: number } = {},
): Promise<SapOrderSearchResult<SapSalesOrderSearchRow>> {
  const documentNumber = normalizeOptionalDocumentNumber(input.documentNumber, 'sales order number')
  const cardCode = normalizeOptionalSearchText(input.cardCode)?.toUpperCase() ?? null
  const cardName = normalizeOptionalSearchText(input.cardName)
  const dateFrom = normalizeOptionalDate(input.dateFrom, 'dateFrom')
  const dateTo = normalizeOptionalDate(input.dateTo, 'dateTo')
  const { skip, limit, requestLimit } = orderSearchPaging(options)
  const filters: string[] = []

  if (documentNumber !== null) filters.push(`DocNum eq ${documentNumber}`)
  if (cardCode) filters.push(`startswith(CardCode, ${encodeODataString(cardCode)})`)
  if (cardName) filters.push(...tokenizeOrderDescription(cardName).map(token => `contains(CardName, ${encodeODataString(token)})`))
  if (input.status) filters.push(`DocumentStatus eq ${encodeODataString(input.status === 'O' ? 'bost_Open' : 'bost_Close')}`)
  if (dateFrom) filters.push(`DocDate ge ${odataDateTime(dateFrom)}`)
  if (dateTo) filters.push(`DocDate le ${odataDateTime(dateTo)}`)

  if (filters.length === 0) {
    throw new SapServiceLayerError('sales order search query is required', {
      statusCode: 400,
      sapCode: 'SAP_SEARCH_QUERY_REQUIRED',
    })
  }

  const query = buildCollectionQuery({
    select: ['DocEntry', 'DocNum', 'CardCode', 'CardName', 'DocDate', 'DocDueDate', 'DocumentStatus', 'DocTotal', 'DocCurrency', 'NumAtCard'],
    filter: filters.join(' and '),
    orderby: 'DocEntry desc',
    top: requestLimit,
    skip,
  })
  const response = await sapServiceLayerRequest<unknown>(`/Orders${query}`, { timeoutMs: options.timeoutMs })
  const rows = recordsFromCollectionResponse(response).map(row => ({
    documentEntry: readNumberField(row, 'DocEntry'),
    documentNumber: readNumberField(row, 'DocNum'),
    cardCode: readStringField(row, 'CardCode'),
    cardName: readStringField(row, 'CardName'),
    docDate: readStringField(row, 'DocDate'),
    docDueDate: readStringField(row, 'DocDueDate'),
    status: readStringField(row, 'DocumentStatus'),
    total: readNumberField(row, 'DocTotal'),
    currency: readStringField(row, 'DocCurrency'),
    customerReference: readStringField(row, 'NumAtCard'),
  }))

  return collectionSearchResult(rows, skip, limit)
}

export async function getSapSalesOrder(documentEntry: number): Promise<SapEntityPayload> {
  const normalizedEntry = normalizeOptionalDocumentNumber(documentEntry, 'sales order entry')
  if (normalizedEntry === null) throw new SapServiceLayerError('sales order entry is required', { statusCode: 400 })
  return sapServiceLayerRequest<SapEntityPayload>(`/Orders(${normalizedEntry})`)
}

export function productTreeQuantityMatches(
  before: BomLine[],
  after: BomLine[],
  target: { childNum: number; itemCode: string; quantity: number }
): boolean {
  if (before.length !== after.length) return false
  const afterByIdentity = new Map(after.map(line => [`${line.ChildNum}:${line.ItemCode}`, line]))
  return before.every((line) => {
    const afterLine = afterByIdentity.get(`${line.ChildNum}:${line.ItemCode}`)
    if (!afterLine || afterLine.Warehouse !== line.Warehouse || afterLine.IssueMethod !== line.IssueMethod) return false
    return line.ChildNum === target.childNum && line.ItemCode === target.itemCode
      ? afterLine.Quantity === target.quantity
      : afterLine.Quantity === line.Quantity
  })
}

export async function updateSapProductTreeHeaderWarehouse(treeCode: string, warehouse: string): Promise<unknown> {
  const normalizedTreeCode = normalizeRequiredCode(treeCode, 'treeCode')
  const normalizedWarehouse = normalizeRequiredCode(warehouse, 'warehouse')
  return sapServiceLayerRequest(`/ProductTrees(${encodeODataString(normalizedTreeCode)})`, {
    method: 'PATCH',
    body: { Warehouse: normalizedWarehouse },
  })
}

export function productTreeLineItemCodeMatches(
  before: BomLine[],
  after: BomLine[],
  target: { childNum: number; itemCode: string; replacementItemCode: string }
): boolean {
  if (before.length !== after.length) return false
  const afterByChildNum = new Map(after.map(line => [line.ChildNum, line]))
  return before.every((line) => {
    const afterLine = afterByChildNum.get(line.ChildNum)
    if (!afterLine || afterLine.Quantity !== line.Quantity || afterLine.Warehouse !== line.Warehouse || afterLine.IssueMethod !== line.IssueMethod) {
      return false
    }
    return line.ChildNum === target.childNum && line.ItemCode === target.itemCode
      ? afterLine.ItemCode === target.replacementItemCode
      : afterLine.ItemCode === line.ItemCode
  })
}

export async function updateSapProductTreeLineItemCode(input: {
  treeCode: string
  childNum: number
  itemCode: string
  replacementItemCode: string
}): Promise<unknown> {
  await assertSapWritesEnabled()
  const treeCode = normalizeRequiredCode(input.treeCode, 'treeCode')
  const itemCode = normalizeRequiredCode(input.itemCode, 'itemCode')
  const replacementItemCode = normalizeRequiredCode(input.replacementItemCode, 'replacementItemCode')
  if (!Number.isInteger(input.childNum) || input.childNum < 0) {
    throw new SapServiceLayerError('childNum must be a non-negative integer', {
      statusCode: 400,
      sapCode: 'SAP_VALIDATION_ERROR',
    })
  }
  if (itemCode === replacementItemCode) {
    throw new SapServiceLayerError('The replacement item must differ from the current item', {
      statusCode: 400,
      sapCode: 'SAP_VALIDATION_ERROR',
    })
  }
  const currentTree = await getSapItemBom(treeCode)
  if (!currentTree) {
    throw new SapServiceLayerError(`ProductTree not found for ${treeCode}`, {
      statusCode: 404,
      sapCode: 'SAP_PRODUCT_TREE_NOT_FOUND',
    })
  }
  const targetMatches = currentTree.lines.filter(line => line.ChildNum === input.childNum && line.ItemCode === itemCode)
  if (targetMatches.length !== 1) {
    throw new SapServiceLayerError(`The requested ProductTree line was not found uniquely for ${treeCode}`, {
      statusCode: 409,
      sapCode: 'SAP_PRODUCT_TREE_LINE_MISMATCH',
    })
  }
  return sapServiceLayerRequest(`/ProductTrees(${encodeODataString(treeCode)})`, {
    method: 'PATCH',
    body: {
      ProductTreeLines: [{
        ChildNum: input.childNum,
        ItemCode: replacementItemCode,
      }],
    },
  })
}

export async function updateSapProductTreeLineQuantity(input: {
  treeCode: string
  childNum: number
  itemCode: string
  quantity: number
}): Promise<unknown> {
  await assertSapWritesEnabled()
  const treeCode = normalizeRequiredCode(input.treeCode, 'treeCode')
  const itemCode = normalizeRequiredCode(input.itemCode, 'itemCode')
  if (!Number.isInteger(input.childNum) || input.childNum < 0 || !Number.isFinite(input.quantity) || input.quantity <= 0) {
    throw new SapServiceLayerError('Invalid ProductTree quantity update', {
      statusCode: 400,
      sapCode: 'SAP_VALIDATION_ERROR',
    })
  }
  const currentTree = await getSapItemBom(treeCode)
  if (!currentTree) {
    throw new SapServiceLayerError(`ProductTree not found for ${treeCode}`, {
      statusCode: 404,
      sapCode: 'SAP_PRODUCT_TREE_NOT_FOUND',
    })
  }
  const targetMatches = currentTree.lines.filter(line => line.ChildNum === input.childNum && line.ItemCode === itemCode)
  if (targetMatches.length !== 1) {
    throw new SapServiceLayerError(`The requested ProductTree line was not found uniquely for ${treeCode}`, {
      statusCode: 409,
      sapCode: 'SAP_PRODUCT_TREE_LINE_MISMATCH',
    })
  }
  return sapServiceLayerRequest(`/ProductTrees(${encodeODataString(treeCode)})`, {
    method: 'PATCH',
    body: {
      ProductTreeLines: [{
        ChildNum: input.childNum,
        ItemCode: itemCode,
        Quantity: input.quantity,
      }],
    },
  })
}

export type SapProductTreeLineInput = {
  ChildNum: number
  ItemCode: string
  Quantity?: number
  Warehouse?: string | null
  IssueMethod?: string | null
  Comment?: string | null
}

export async function updateSapProductTreeLines(
  treeCode: string,
  lines: SapProductTreeLineInput[]
): Promise<unknown> {
  const normalizedCode = normalizeRequiredCode(treeCode, 'treeCode')
  for (const line of lines) {
    const normalizedItem = normalizeRequiredCode(line.ItemCode, 'ItemCode')
    if (line.ItemCode !== normalizedItem) line.ItemCode = normalizedItem
  }
  return sapServiceLayerRequest(`/ProductTrees(${encodeODataString(normalizedCode)})`, {
    method: 'PATCH',
    body: { ProductTreeLines: lines },
  })
}

export async function getSapItemBomTree(
  itemCode: string
): Promise<{ tree: BomNode | null; error: string | null }> {
  try {
    const top = await getSapItemBom(itemCode)
    if (!top) return { tree: null, error: null }
    const inventoryUoms = await resolveBomLineInventoryUoms(top.lines)
    const rootItems = await getSapItemsByCodes([top.treeCode], ['ItemCode', 'InventoryUOM'])
    const rootInventoryUom = rootItems.get(top.treeCode)?.InventoryUOM

    const root: BomNode = {
      itemCode: top.treeCode,
      itemName: top.productDescription ?? '',
      quantity: top.quantity,
      inventoryUom: typeof rootInventoryUom === 'string' && rootInventoryUom.trim()
        ? rootInventoryUom.trim()
        : null,
      level: 0,
      lines: top.lines.map(l => ({
        itemCode: l.ItemCode,
        itemName: l.ItemName || '',
        quantity: l.Quantity,
        inventoryUom: inventoryUoms.get(l.ItemCode) ?? l.InventoryUOM,
        level: 1,
        lines: [],
        loaded: false,
      })),
      loaded: true,
    }

    return { tree: root, error: null }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'BOM query failed'
    return { tree: null, error: message }
  }
}

export async function getSapItemBomChildren(
  itemCode: string
): Promise<{ lines: BomNode[]; error: string | null }> {
  try {
    const bom = await getSapItemBom(itemCode)
    if (!bom) return { lines: [], error: null }
    const inventoryUoms = await resolveBomLineInventoryUoms(bom.lines)

    const lines = bom.lines.map(l => ({
      itemCode: l.ItemCode,
      itemName: l.ItemName || '',
      quantity: l.Quantity,
      inventoryUom: inventoryUoms.get(l.ItemCode) ?? l.InventoryUOM,
      level: 0,
      lines: [],
      loaded: false,
    }))

    return { lines, error: null }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'BOM children query failed'
    return { lines: [], error: message }
  }
}

export async function updateSapItem(itemCode: string, fields: SapEntityPayload): Promise<unknown> {
  await assertSapWritesEnabled()
  const normalizedCode = normalizeRequiredCode(itemCode, 'itemCode')
  return sapServiceLayerRequest(`/Items(${encodeODataString(normalizedCode)})`, {
    method: 'PATCH',
    body: fields,
  })
}

export async function updateSapItemName(itemCode: string, itemName: string): Promise<unknown> {
  const normalizedName = itemName.trim()
  if (!normalizedName) throw new SapServiceLayerError('ItemName is required', { statusCode: 400, sapCode: 'SAP_ITEM_NAME_REQUIRED' })
  return updateSapItem(itemCode, { ItemName: normalizedName })
}
