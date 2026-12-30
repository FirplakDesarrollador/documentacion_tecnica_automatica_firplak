import { checkColorApplicability, type ColorScope, type ColorTargetProduct } from '@/lib/colors/colorApplicability'
import { isSapLifecycleState, readSapItemLifecycleState, sapPayloadForTargetStatus } from './itemLifecycle'
import type { SapEntityPayload, SapProductTreeCreateLine, SapWithholdingAssignment } from './serviceLayer'
import { sapSalesWithholdingFields, withholdingAssignmentsMatch } from './withholdings'

const SAP_NAME_MAX_LENGTH = 100

const FIELDS_NOT_COPIED_FROM_SOURCE = new Set([
  'ItemCode', 'ItemName', 'ForeignName', 'BarCode', 'U_CodBarras', 'U_Color', 'U_PLU', 'U_TypeOC',
  'odata.metadata', 'odata.etag', 'UpdateDate', 'CreateDate', 'User_Text',
])

// Valid/Frozen are left out on purpose: a code is born inactive and activated at the end of the
// process, so an existing active code is not a difference. Creation verifies the state separately.
const COMPARED_ITEM_FIELDS = [
  'ItemCode', 'ItemName', 'ForeignName', 'U_Color', 'U_TypeOC', 'U_CodBarras', 'BarCode', 'U_PLU', 'WTLiable',
]

/** The version already stores its code with the item letter: V for finished product, C for purchased items. */
export function buildSapTargetItemCode(skuBase: string, colorCode: string): string {
  const normalizedBase = skuBase.trim().toUpperCase()
  if (!/^[VC][A-Z]{3}\d{2}-[A-Z0-9]+-\d{3}$/.test(normalizedBase)) {
    throw new Error(`El código base «${skuBase}» no permite armar un código SAP: debe empezar por V (venta) o C (compra).`)
  }
  return `${normalizedBase}-${colorCode}`
}

/** Explains why a color cannot be used on a product, or returns null when the color configuration allows it. */
export function resolveSapCodeColorBlocker(input: {
  colorCode: string
  colorName: string
  productCode: string
  productName: string
  product: ColorTargetProduct
  colorScope: ColorScope
}): string | null {
  const { product, colorScope } = input
  const applicability = checkColorApplicability(colorScope, product)
  if (applicability.isApplicable) return null

  const mismatches = [
    ...(applicability.productTypeAllowed ? [] : [product.productType ? `es de tipo ${product.productType}` : 'no tiene tipo definido en su familia']),
    ...(applicability.manufacturingProcessAllowed ? [] : [product.manufacturingProcess ? `se fabrica en el proceso ${product.manufacturingProcess}` : 'no tiene proceso definido en su familia']),
  ]
  const allowedProducts = [
    ...(colorScope.allowedProductTypes.length > 0 ? [`tipo ${colorScope.allowedProductTypes.join(' o ')}`] : []),
    ...(colorScope.allowedManufacturingProcesses.length > 0 ? [`proceso ${colorScope.allowedManufacturingProcesses.join(' o ')}`] : []),
  ]
  return `El color ${input.colorCode} «${input.colorName}» no se puede usar en ${input.productCode} «${input.productName}»: el producto ${mismatches.join(' y ')}. Este color solo sirve para productos de ${allowedProducts.join(' y ')}.`
}

export type SapCodeEnglishName = { foreignName: string | null; blockers: string[] }

/** Builds the English name only from approved translations; whatever is missing is reported, never guessed. */
export function resolveSapCodeEnglishName(input: {
  baseNameEn: string
  baseNameEs: string
  colorName: string
  colorNameEn: string
}): SapCodeEnglishName {
  const baseNameEn = input.baseNameEn.trim().toUpperCase()
  const colorNameEn = input.colorNameEn.trim().toUpperCase()
  const blockers: string[] = []
  if (!baseNameEn) {
    blockers.push(`La versión no tiene nombre base en inglés para «${input.baseNameEs}». Completa sus traducciones en Configuración > Glosario, recalcula los nombres y vuelve a preparar.`)
  }
  if (!colorNameEn) {
    blockers.push(`Falta la traducción al inglés del color «${input.colorName}». Regístrala en Configuración > Glosario y vuelve a preparar.`)
  }
  return {
    foreignName: blockers.length === 0 ? `${baseNameEn} ${colorNameEn}`.slice(0, SAP_NAME_MAX_LENGTH).trim() : null,
    blockers,
  }
}

export function buildSapCodeItemPayload(input: {
  sourceItem: SapEntityPayload
  targetItemCode: string
  itemName: string
  foreignName: string | null
  barcode: string | null
}): SapEntityPayload {
  const { sourceItem, targetItemCode, itemName, foreignName, barcode } = input
  const payload: SapEntityPayload = {}
  for (const [key, value] of Object.entries(sourceItem)) {
    if (!FIELDS_NOT_COPIED_FROM_SOURCE.has(key) && value !== undefined) payload[key] = value
  }
  return {
    ...payload,
    ...sapSalesWithholdingFields(sourceItem),
    ItemCode: targetItemCode,
    ItemName: itemName,
    ...(foreignName ? { ForeignName: foreignName } : {}),
    U_Color: targetItemCode.split('-').at(-1),
    U_TypeOC: 'MTOSTD',
    U_CodBarras: barcode ? 'SI' : 'NO',
    BarCode: barcode,
    U_PLU: targetItemCode,
    ...sapPayloadForTargetStatus('INACTIVO'),
  }
}

export type SapCodeFieldDifference = { field: string; expected: unknown; actual: unknown }

export function diffSapCodeItem(expected: SapEntityPayload, actual: SapEntityPayload): SapCodeFieldDifference[] {
  return COMPARED_ITEM_FIELDS
    .filter(field => expected[field] !== undefined)
    .filter(field => JSON.stringify(expected[field]) !== JSON.stringify(actual[field] ?? null))
    .map(field => ({ field, expected: expected[field], actual: actual[field] ?? null }))
}

export type SapCodeCreationPlan = {
  itemCode: string
  sourceItemCode: string
  itemPayload: SapEntityPayload
  withholdingAssignments: SapWithholdingAssignment[]
  treePayload: { treeCode: string; lines: SapProductTreeCreateLine[] }
}

export type SapCodeCreationGateway<Tree> = {
  createItem: (payload: SapEntityPayload) => Promise<unknown>
  createWithholding: (assignment: SapWithholdingAssignment) => Promise<unknown>
  createTree: (tree: SapCodeCreationPlan['treePayload']) => Promise<unknown>
  getItem: (itemCode: string) => Promise<SapEntityPayload>
  getWithholdings: (itemCode: string) => Promise<SapWithholdingAssignment[]>
  getTree: (itemCode: string) => Promise<Tree | null>
  updateItem: (itemCode: string, fields: SapEntityPayload) => Promise<unknown>
  deleteItem: (itemCode: string) => Promise<unknown>
  deleteWithholding: (assignmentCode: string) => Promise<unknown>
  deleteTree: (itemCode: string) => Promise<unknown>
}

export type SapCodeCompensation = {
  status: 'no_aplicada' | 'item_borrado' | 'item_inactivado' | 'pendiente_revision'
  leftovers: string[]
}

export class SapCodeCreationError extends Error {
  readonly compensation: SapCodeCompensation

  constructor(reason: string, compensation: SapCodeCompensation) {
    const leftovers = compensation.leftovers.length > 0 ? ` Revisa en SAP: ${compensation.leftovers.join(', ')}.` : ''
    super(`${reason} Compensación: ${compensation.status}.${leftovers}`)
    this.name = 'SapCodeCreationError'
    this.compensation = compensation
  }
}

function assertCreatedAsPlanned(
  plan: SapCodeCreationPlan,
  item: SapEntityPayload,
  withholdings: SapWithholdingAssignment[],
): void {
  if (!isSapLifecycleState(readSapItemLifecycleState(item), 'INACTIVO')) {
    throw new Error(`SAP no dejó ${plan.itemCode} inactivo (Valid=${String(item.Valid)}, Frozen=${String(item.Frozen)}).`)
  }
  const expectedLiable = plan.itemPayload.WTLiable
  const liableMatches = expectedLiable === undefined || expectedLiable === item.WTLiable
  if (!liableMatches || !withholdingAssignmentsMatch(plan.withholdingAssignments, withholdings)) {
    throw new Error(`Las retenciones de ${plan.itemCode} no coinciden exactamente con las de ${plan.sourceItemCode}.`)
  }
}

async function compensateSapCodeCreation<Tree>(
  itemCode: string,
  attemptedWithholdingCodes: string[],
  gateway: SapCodeCreationGateway<Tree>,
): Promise<SapCodeCompensation> {
  const leftovers: string[] = []
  try {
    // SAP rejects deleting an item that still owns a ProductTree.
    if (await gateway.getTree(itemCode)) await gateway.deleteTree(itemCode)
  } catch {
    leftovers.push(`LdM ${itemCode}`)
  }

  try {
    await gateway.deleteItem(itemCode)
  } catch {
    // The item survives, so its withholdings stay with it.
    try {
      await gateway.updateItem(itemCode, sapPayloadForTargetStatus('INACTIVO'))
      return { status: 'item_inactivado', leftovers }
    } catch {
      return { status: 'pendiente_revision', leftovers }
    }
  }

  if (attemptedWithholdingCodes.length > 0) {
    let pendingCodes = attemptedWithholdingCodes
    try {
      const remainingCodes = new Set((await gateway.getWithholdings(itemCode)).map(assignment => assignment.Code))
      pendingCodes = attemptedWithholdingCodes.filter(code => remainingCodes.has(code))
    } catch {
      // Without a reading, try to delete every row this creation attempted.
    }
    for (const code of pendingCodes) {
      try { await gateway.deleteWithholding(code) }
      catch { leftovers.push(`retención ${code}`) }
    }
  }
  return { status: 'item_borrado', leftovers }
}

/** Creates item, withholdings and BOM, verifies them in SAP and undoes everything when a step fails. */
export async function createSapCode<Tree>(
  plan: SapCodeCreationPlan,
  gateway: SapCodeCreationGateway<Tree>,
  registerMirror: () => Promise<void>,
) {
  let itemCreated = false
  const attemptedWithholdingCodes: string[] = []
  try {
    const itemResponse = await gateway.createItem(plan.itemPayload)
    itemCreated = true

    // Rows from a previously deleted code can still exist; creating them again would fail.
    const existingWithholdingCodes = new Set(
      (await gateway.getWithholdings(plan.itemCode)).map(assignment => assignment.U_WTCode),
    )
    for (const assignment of plan.withholdingAssignments) {
      if (existingWithholdingCodes.has(assignment.U_WTCode)) continue
      attemptedWithholdingCodes.push(assignment.Code)
      await gateway.createWithholding(assignment)
    }

    const treeResponse = await gateway.createTree(plan.treePayload)
    const readback = await gateway.getItem(plan.itemCode)
    const withholdingsReadback = await gateway.getWithholdings(plan.itemCode)
    const treeReadback = await gateway.getTree(plan.itemCode)
    assertCreatedAsPlanned(plan, readback, withholdingsReadback)
    await registerMirror()

    return {
      itemResponse,
      treeResponse,
      readback,
      withholdingsReadback,
      treeReadback,
      itemDifferences: diffSapCodeItem(plan.itemPayload, readback),
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Error creando el código SAP.'
    const compensation: SapCodeCompensation = itemCreated
      ? await compensateSapCodeCreation(plan.itemCode, attemptedWithholdingCodes, gateway)
      : { status: 'no_aplicada', leftovers: [] }
    throw new SapCodeCreationError(reason, compensation)
  }
}
