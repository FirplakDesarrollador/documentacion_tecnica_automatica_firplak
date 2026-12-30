import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildSapCodeItemPayload,
  buildSapTargetItemCode,
  createSapCode,
  diffSapCodeItem,
  resolveSapCodeColorBlocker,
  resolveSapCodeEnglishName,
  SapCodeCreationError,
  type SapCodeCreationGateway,
  type SapCodeCreationPlan,
} from './sapCodeCreation'
import type { ColorScope, ColorTargetProduct } from '@/lib/colors/colorApplicability'
import type { SapEntityPayload, SapWithholdingAssignment } from './serviceLayer'
import { diffWithholdingAssignments, withholdingCopyBlocker } from './withholdings'

const SOURCE_CODE = 'VBAN05-0002-000-0437'
const TARGET_CODE = 'VBAN05-0002-000-0100'

const sourceItem: SapEntityPayload = {
  ItemCode: SOURCE_CODE,
  ItemName: 'MUEBLE A PISO BASICO SODER/MALI',
  ForeignName: 'BASIC VANITY MALI',
  ItemsGroupCode: 105,
  SalesItem: 'tYES',
  WTLiable: 'tYES',
  BarCode: '7700000000000',
  U_Color: '0437',
  Valid: 'tYES',
  Frozen: 'tNO',
}

function withholding(itemCode: string, code: string, name: string): SapWithholdingAssignment {
  return { Code: `${itemCode}${code}`, Name: `${itemCode}${code}`, U_ItemCode: itemCode, U_WTCode: code, U_WTName: name }
}

const targetWithholdings = [
  withholding(TARGET_CODE, 'ACRE', 'A.RENTA 0.4%'),
  withholding(TARGET_CODE, 'ARV1', 'A. VENTA 2.5%'),
]

function buildPayload(source: SapEntityPayload = sourceItem): SapEntityPayload {
  return buildSapCodeItemPayload({
    sourceItem: source,
    targetItemCode: TARGET_CODE,
    itemName: 'MUEBLE A PISO BASICO BLANCO',
    foreignName: 'BASIC VANITY WHITE',
    barcode: null,
  })
}

const plan: SapCodeCreationPlan = {
  itemCode: TARGET_CODE,
  sourceItemCode: SOURCE_CODE,
  itemPayload: buildPayload(),
  withholdingAssignments: targetWithholdings,
  treePayload: { treeCode: TARGET_CODE, lines: [{ ItemCode: 'CMPD06-0001-000-0100', Quantity: 1.47 }] },
}

/** In-memory SAP: records every write and lets each test make one operation fail or misbehave. */
function fakeSap(overrides: Partial<SapCodeCreationGateway<SapCodeCreationPlan['treePayload']>> = {}) {
  const writes: string[] = []
  const state = {
    item: null as SapEntityPayload | null,
    tree: null as SapCodeCreationPlan['treePayload'] | null,
    withholdings: [] as SapWithholdingAssignment[],
  }
  const gateway: SapCodeCreationGateway<SapCodeCreationPlan['treePayload']> = {
    createItem: async payload => { writes.push('createItem'); state.item = { ...payload } },
    createWithholding: async assignment => { writes.push(`createWithholding ${assignment.U_WTCode}`); state.withholdings.push(assignment) },
    createTree: async tree => { writes.push('createTree'); state.tree = tree },
    getItem: async () => { if (!state.item) throw new Error('No existe'); return state.item },
    getWithholdings: async () => [...state.withholdings],
    getTree: async () => state.tree,
    updateItem: async (_, fields) => { writes.push('updateItem'); state.item = { ...state.item, ...fields } },
    deleteItem: async () => {
      if (state.tree) throw new Error('El artículo tiene LdM')
      writes.push('deleteItem')
      state.item = null
    },
    deleteWithholding: async code => { writes.push(`deleteWithholding ${code}`); state.withholdings = state.withholdings.filter(row => row.Code !== code) },
    deleteTree: async () => { writes.push('deleteTree'); state.tree = null },
    ...overrides,
  }
  return { gateway, state, writes }
}

async function creationFailure(
  gateway: SapCodeCreationGateway<SapCodeCreationPlan['treePayload']>,
  registerMirror: () => Promise<void> = async () => {},
): Promise<SapCodeCreationError> {
  try {
    await createSapCode(plan, gateway, registerMirror)
  } catch (error) {
    assert.ok(error instanceof SapCodeCreationError)
    return error
  }
  throw new Error('La creación debía fallar.')
}

test('the target code keeps the letter of the version: V for sales, C for purchases', () => {
  assert.equal(buildSapTargetItemCode('VBAN05-0002-000', '0437'), 'VBAN05-0002-000-0437')
  assert.equal(buildSapTargetItemCode('CQUA01-0104-000', '0000'), 'CQUA01-0104-000-0000')
  assert.throws(() => buildSapTargetItemCode('QUA01-0104-000', '0000'), /debe empezar por V/)
})

// 1. El código nace inactivo

test('the new code is born inactive even when its source is active', () => {
  const payload = buildPayload()
  assert.equal(payload.Valid, 'tNO')
  assert.equal(payload.Frozen, 'tYES')
  assert.equal(payload.ItemCode, TARGET_CODE)
  assert.equal(payload.U_Color, '0100')
  assert.equal(payload.BarCode, null)
  assert.equal(payload.ItemsGroupCode, 105)
})

test('creation is undone when SAP leaves the code active', async () => {
  const { gateway, state } = fakeSap({
    getItem: async () => ({ ...plan.itemPayload, Valid: 'tYES', Frozen: 'tNO' }),
  })
  let mirrored = false
  const error = await creationFailure(gateway, async () => { mirrored = true })
  assert.match(error.message, /no dejó VBAN05-0002-000-0100 inactivo/)
  assert.equal(error.compensation.status, 'item_borrado')
  assert.equal(state.item, null)
  assert.equal(mirrored, false)
})

test('comparing an existing code ignores its activation but not its other data', () => {
  const activated = { ...plan.itemPayload, Valid: 'tYES', Frozen: 'tNO' }
  assert.deepEqual(diffSapCodeItem(plan.itemPayload, activated), [])
  assert.deepEqual(
    diffSapCodeItem(plan.itemPayload, { ...activated, ForeignName: 'MUEBLE A PISO BASICO BLANCO', WTLiable: 'tNO' }).map(row => row.field),
    ['ForeignName', 'WTLiable'],
  )
})

// 2. Copia las retenciones del origen

test('item, withholdings and BOM are created and verified before the mirror is registered', async () => {
  const { gateway, state, writes } = fakeSap()
  const created = await createSapCode(plan, gateway, async () => { writes.push('mirror') })
  assert.deepEqual(writes, ['createItem', 'createWithholding ACRE', 'createWithholding ARV1', 'createTree', 'mirror'])
  assert.deepEqual(state.withholdings, targetWithholdings)
  assert.deepEqual(created.itemDifferences, [])
})

test('withholding liability follows the source only for sales items', () => {
  assert.equal(buildPayload().WTLiable, 'tYES')
  assert.equal(buildPayload({ ...sourceItem, SalesItem: 'tNO' }).WTLiable, 'tNO')
})

test('a source that requires withholding without exposing its codes blocks the creation', () => {
  assert.match(withholdingCopyBlocker(sourceItem, SOURCE_CODE, []) ?? '', /exige retención/)
  assert.equal(withholdingCopyBlocker(sourceItem, SOURCE_CODE, targetWithholdings), null)
  assert.equal(withholdingCopyBlocker({ ...sourceItem, WTLiable: 'tNO' }, SOURCE_CODE, []), null)
})

test('withholding differences report what is missing and what is extra', () => {
  const [income, sales] = targetWithholdings
  assert.deepEqual(diffWithholdingAssignments([income!, sales!], [sales!, income!]), { missing: [], extra: [] })
  assert.deepEqual(diffWithholdingAssignments([income!], [sales!]), { missing: ['ACRE|A.RENTA 0.4%'], extra: ['ARV1|A. VENTA 2.5%'] })
})

test('withholdings left by a previously deleted code are reused instead of duplicated', async () => {
  const { gateway, state, writes } = fakeSap()
  state.withholdings = [targetWithholdings[0]!]
  await createSapCode(plan, gateway, async () => {})
  assert.deepEqual(writes, ['createItem', 'createWithholding ARV1', 'createTree'])
  assert.equal(state.withholdings.length, 2)
})

test('creation is undone when the saved withholdings do not match the source', async () => {
  const { gateway, state } = fakeSap({ createWithholding: async () => {} })
  const error = await creationFailure(gateway)
  assert.match(error.message, /no coinciden exactamente con las de VBAN05-0002-000-0437/)
  assert.equal(state.item, null)
  assert.equal(state.tree, null)
})

// 3. Nombre en inglés

test('the foreign name joins the English base name and the English color', () => {
  assert.deepEqual(
    resolveSapCodeEnglishName({ baseNameEn: 'Basic Vanity 19INX15IN', baseNameEs: 'MUEBLE BASICO', colorName: 'BLANCO', colorNameEn: 'White' }),
    { foreignName: 'BASIC VANITY 19INX15IN WHITE', blockers: [] },
  )
  assert.equal(buildPayload().ForeignName, 'BASIC VANITY WHITE')
})

test('a missing translation blocks and never falls back to Spanish', () => {
  const missingColor = resolveSapCodeEnglishName({ baseNameEn: 'BASIC VANITY', baseNameEs: 'MUEBLE BASICO', colorName: 'AMBAR', colorNameEn: '' })
  assert.equal(missingColor.foreignName, null)
  assert.equal(missingColor.blockers.length, 1)
  assert.match(missingColor.blockers[0]!, /color «AMBAR»/)

  const missingBoth = resolveSapCodeEnglishName({ baseNameEn: ' ', baseNameEs: 'LAVAMANOS DOHA', colorName: 'AMBAR', colorNameEn: '' })
  assert.equal(missingBoth.blockers.length, 2)

  const payload = buildSapCodeItemPayload({ sourceItem, targetItemCode: TARGET_CODE, itemName: 'MUEBLE AMBAR', foreignName: null, barcode: null })
  assert.equal('ForeignName' in payload, false)
})

// 4. El color debe corresponder al producto

const furnitureScope: ColorScope = {
  allowedProductTypes: ['MUEBLE', 'TAPA VESSEL'],
  allowedManufacturingProcesses: ['MUEBLES NACIONAL'],
}

function colorBlocker(product: ColorTargetProduct, colorScope: ColorScope = furnitureScope): string | null {
  return resolveSapCodeColorBlocker({
    colorCode: '0437',
    colorName: 'SODER/MALI',
    productCode: 'VBAN28-0007-000-0437',
    productName: 'LAVAMANOS DOHA',
    product,
    colorScope,
  })
}

test('a color configured for the type and process of the product is allowed', () => {
  assert.equal(colorBlocker({ productType: 'MUEBLE', manufacturingProcess: 'MUEBLES NACIONAL' }), null)
  assert.equal(colorBlocker({ productType: 'TAPA VESSEL', manufacturingProcess: 'MUEBLES NACIONAL' }), null)
})

test('a color is blocked by product type and the message names color, product and where it does apply', () => {
  assert.equal(
    colorBlocker({ productType: 'LAVAMANOS', manufacturingProcess: 'MUEBLES NACIONAL' }),
    'El color 0437 «SODER/MALI» no se puede usar en VBAN28-0007-000-0437 «LAVAMANOS DOHA»: el producto es de tipo LAVAMANOS. Este color solo sirve para productos de tipo MUEBLE o TAPA VESSEL y proceso MUEBLES NACIONAL.',
  )
})

test('a color is blocked by manufacturing process even when the product type is allowed', () => {
  assert.equal(
    colorBlocker({ productType: 'MUEBLE', manufacturingProcess: 'MUEBLES EXTERIOR' }),
    'El color 0437 «SODER/MALI» no se puede usar en VBAN28-0007-000-0437 «LAVAMANOS DOHA»: el producto se fabrica en el proceso MUEBLES EXTERIOR. Este color solo sirve para productos de tipo MUEBLE o TAPA VESSEL y proceso MUEBLES NACIONAL.',
  )
})

test('a color with empty lists is not restricted, and each list restricts on its own', () => {
  const marbleSink = { productType: 'LAVAMANOS', manufacturingProcess: 'MÁRMOL SINTÉTICO' }
  assert.equal(colorBlocker(marbleSink, { allowedProductTypes: [], allowedManufacturingProcesses: [] }), null)
  assert.equal(colorBlocker(marbleSink, { allowedProductTypes: [], allowedManufacturingProcesses: ['MÁRMOL SINTÉTICO'] }), null)
  assert.match(
    colorBlocker(marbleSink, { allowedProductTypes: ['MUEBLE'], allowedManufacturingProcesses: [] }) ?? '',
    /solo sirve para productos de tipo MUEBLE\.$/,
  )
})

test('a restricted color is blocked when the family has no type or process', () => {
  assert.match(colorBlocker({ productType: null, manufacturingProcess: null }) ?? '', /no tiene tipo definido en su familia y no tiene proceso definido en su familia/)
  assert.equal(colorBlocker({ productType: null, manufacturingProcess: null }, { allowedProductTypes: [], allowedManufacturingProcesses: [] }), null)
})

// Compensación

test('a failed BOM removes the item first and then its orphan withholdings', async () => {
  const { gateway, state, writes } = fakeSap({ createTree: async () => { throw new Error('SAP rechazó la LdM.') } })
  const error = await creationFailure(gateway)
  assert.equal(error.message, 'SAP rechazó la LdM. Compensación: item_borrado.')
  assert.deepEqual(writes.slice(-3), ['deleteItem', `deleteWithholding ${TARGET_CODE}ACRE`, `deleteWithholding ${TARGET_CODE}ARV1`])
  assert.deepEqual(state.withholdings, [])
})

test('a failure after the BOM removes the BOM before the item', async () => {
  const { gateway, state, writes } = fakeSap()
  const error = await creationFailure(gateway, async () => { throw new Error('Supabase no respondió.') })
  assert.equal(error.compensation.status, 'item_borrado')
  assert.ok(writes.indexOf('deleteTree') < writes.indexOf('deleteItem'))
  assert.deepEqual(state, { item: null, tree: null, withholdings: [] })
})

test('an item SAP refuses to delete stays inactive and keeps its withholdings', async () => {
  const { gateway, state, writes } = fakeSap({
    createTree: async () => { throw new Error('SAP rechazó la LdM.') },
    deleteItem: async () => { throw new Error('Bloqueado') },
  })
  const error = await creationFailure(gateway)
  assert.equal(error.compensation.status, 'item_inactivado')
  assert.equal(state.item?.Valid, 'tNO')
  assert.equal(state.item?.Frozen, 'tYES')
  assert.equal(state.withholdings.length, 2)
  assert.equal(writes.some(write => write.startsWith('deleteWithholding')), false)
})

test('whatever could not be undone is named in the error', async () => {
  const { gateway } = fakeSap({
    createTree: async () => { throw new Error('SAP rechazó la LdM.') },
    deleteWithholding: async () => { throw new Error('Sin permiso') },
  })
  const error = await creationFailure(gateway)
  assert.deepEqual(error.compensation.leftovers, [`retención ${TARGET_CODE}ACRE`, `retención ${TARGET_CODE}ARV1`])
  assert.match(error.message, /Revisa en SAP: retención/)
})

test('nothing is undone when SAP never created the item', async () => {
  const { gateway, writes } = fakeSap({ createItem: async () => { throw new Error('SAP rechazó el artículo.') } })
  const error = await creationFailure(gateway)
  assert.equal(error.compensation.status, 'no_aplicada')
  assert.deepEqual(writes, [])
})
