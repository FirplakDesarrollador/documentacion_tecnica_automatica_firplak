import { NextResponse } from 'next/server'

import { apiGuard } from '@/utils/auth/access'
import { dbQuery } from '@/lib/supabase'
import { supabaseTable } from '@/lib/supabaseDynamic'
import { normalizeBomStructure, resolveBomForSku } from '@/lib/bom/resolve'
import type { BomOverrides, Colorway, ComponentItem } from '@/lib/bom/types'
import { validateBarcodeValue } from '@/lib/export/barcodeUtils'
import {
  syncMissingSapComponentsToCatalog,
  syncPhysicalBoardCandidatesToCatalog,
  type SapComponentCatalogSyncResult,
} from '@/lib/sap/componentCatalogSync'
import {
  assertSapWritesEnabled,
  buildSapWithholdingAssignmentForTarget,
  createSapItem,
  createSapProductTree,
  createSapWithholdingAssignment,
  deleteSapItem,
  deleteSapProductTree,
  deleteSapWithholdingAssignment,
  getSapItem,
  getSapItemBom,
  getSapProductTreeUsages,
  getSapProductionOrderUsages,
  getSapWithholdingAssignments,
  SapServiceLayerError,
  updateSapItem,
  type SapEntityPayload,
  type SapItemBom,
  type SapWithholdingAssignment,
} from '@/lib/sap/serviceLayer'
import {
  buildSapCodeItemPayload,
  buildSapTargetItemCode,
  createSapCode,
  diffSapCodeItem,
  resolveSapCodeColorBlocker,
  resolveSapCodeEnglishName,
  SapCodeCreationError,
  type SapCodeCreationGateway,
} from '@/lib/sap/sapCodeCreation'
import { diffWithholdingAssignments, withholdingCopyBlocker } from '@/lib/sap/withholdings'
import { isPlainObject, sapApiErrorResponse } from '@/app/api/sap/_utils'
import { updateSapItemStatusAction } from '@/app/engineering/sap-operations/sap-code-creation/actions'
import {
  classifySapDeletionBlockReason,
  deletionBlockLabel,
  readSapItemLifecycleState,
  type SapItemTargetStatus,
} from '@/lib/sap/itemLifecycle'
import { SAP_CODE_MANAGEMENT_PERMISSION } from '@/types/auth'

export const runtime = 'nodejs'

type CreationRequest = {
  action: 'prepare' | 'compare' | 'create' | 'inspect' | 'status' | 'delete' | 'sync-components'
  referenceId: string
  versionId: string
  colorCode: string
  barcodeIntent: 'none' | 'provided'
  barcodeValue?: string
  itemCode: string
  targetStatus?: SapItemTargetStatus
  dryRun: boolean
  confirmed: boolean
}

type AssociationReport = {
  parentTrees: Array<{ treeCode: string; treeType: string | null; productDescription: string | null }>
  productionOrders: Array<{ absoluteEntry: number | null; documentNumber: number | null; itemNo: string | null; status: string | null }>
  complete: boolean
  warnings: string[]
}

type CreationContext = {
  referenceId: string
  versionId: string
  familyCode: string
  referenceCode: string
  versionCode: string
  colorCode: string
  colorName: string
  targetItemCode: string
  sourceItemCode: string
  sourceItem: SapEntityPayload
  structure: ReturnType<typeof normalizeBomStructure>
  resolvedLines: ReturnType<typeof resolveBomForSku>
  itemPayload: SapEntityPayload
  withholdingAssignments: SapWithholdingAssignment[]
  treePayload: { treeCode: string; lines: Array<{ ItemCode: string; Quantity: number; Warehouse?: string | null; IssueMethod?: string | null }> }
  missing: string[]
  colorBlocker: string | null
  blockers: string[]
  warnings: string[]
  componentSync: SapComponentCatalogSyncResult
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function jsonObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function jsonArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function emptyOverrides(value: unknown): BomOverrides {
  const record = jsonObject(value)
  return {
    schema_version: record.schema_version === 1 ? 1 : 2,
    operations: jsonArray(record.operations) as BomOverrides['operations'],
    color_overrides: jsonArray(record.color_overrides) as BomOverrides['color_overrides'],
  }
}

function componentItemsFromRows(componentRows: Record<string, unknown>[]): Map<string, ComponentItem> {
  return new Map<string, ComponentItem>(componentRows.map(component => {
    const itemCode = text(component.item_code)
    return [itemCode, {
      item_code: itemCode,
      base_item_code: text(component.base_item_code),
      variant_code_4: text(component.variant_code_4),
      item_name: text(component.item_name),
      base_item_name: text(component.base_item_name) || null,
      uom: text(component.uom) || null,
      component_category: (text(component.component_category) || 'unknown') as ComponentItem['component_category'],
      default_issue_method: text(component.default_issue_method) || null,
      sap_valid: typeof component.sap_valid === 'boolean' ? component.sap_valid : null,
      sap_frozen: typeof component.sap_frozen === 'boolean' ? component.sap_frozen : null,
      is_inventory_item: typeof component.is_inventory_item === 'boolean' ? component.is_inventory_item : null,
      item_bom_structure: normalizeBomStructure(component.item_bom_structure),
      technical_metadata: component.technical_metadata && typeof component.technical_metadata === 'object' ? component.technical_metadata as ComponentItem['technical_metadata'] : null,
    }]
  }))
}

function referenceDefaultProfilesForColor(structure: ReturnType<typeof normalizeBomStructure>, colorway: Colorway): Record<string, string> {
  if (colorway.color_mode !== 'full') return {}
  const profilesByScope = new Map<string, string[]>()
  for (const line of structure.lines) {
    if (line.line_kind !== 'material_group' || !line.board_physical_specification) continue
    const scope = line.product_application_scope
    if (colorway.application_material_profiles_json[scope]) continue
    const alternative = line.alternatives.find(candidate => candidate.is_default)
    if (!alternative) continue
    const hasUsableConsumption = line.consumptions.some(consumption =>
      consumption.color_mode === 'full'
      && consumption.product_application_scope === scope
      && consumption.material_profile === alternative.material_profile
      && consumption.qty !== null
      && consumption.status !== 'needs_definition'
    )
    if (hasUsableConsumption) {
      profilesByScope.set(scope, [...(profilesByScope.get(scope) ?? []), alternative.material_profile])
    }
  }
  return Object.fromEntries([...profilesByScope.entries()].flatMap(([scope, profiles]) => {
    const uniqueProfiles = [...new Set(profiles)]
    return uniqueProfiles.length === 1 ? [[scope, uniqueProfiles[0] ?? '']] : []
  }))
}

async function loadComponentItemRows(): Promise<Record<string, unknown>[]> {
  return dbQuery(
    `SELECT item_code, base_item_code, variant_code_4, item_name, base_item_name, uom, component_category,
            default_issue_method, sap_valid, sap_frozen, is_inventory_item, item_bom_structure, technical_metadata
       FROM public.component_items`,
  )
}

function parseRequest(value: unknown): CreationRequest {
  const body = isPlainObject(value) ? value : {}
  const supportedActions = new Set<CreationRequest['action']>(['prepare', 'compare', 'create', 'inspect', 'status', 'delete', 'sync-components'])
  const requestedAction = text(body.action) as CreationRequest['action']
  const action = supportedActions.has(requestedAction) ? requestedAction : 'prepare'
  const barcodeIntent = body.barcodeIntent === 'provided' ? 'provided' : 'none'
  const targetStatus = body.targetStatus === 'INACTIVO' ? 'INACTIVO' : body.targetStatus === 'ACTIVO' ? 'ACTIVO' : undefined
  return {
    action,
    referenceId: text(body.referenceId),
    versionId: text(body.versionId),
    colorCode: text(body.colorCode).toUpperCase().padStart(4, '0'),
    barcodeIntent,
    barcodeValue: text(body.barcodeValue),
    itemCode: text(body.itemCode).toUpperCase(),
    targetStatus,
    dryRun: body.dryRun !== false,
    confirmed: body.confirmed === true,
  }
}

const sapCodeCreationGateway: SapCodeCreationGateway<SapItemBom> = {
  createItem: createSapItem,
  createWithholding: createSapWithholdingAssignment,
  createTree: createSapProductTree,
  getItem: getSapItem,
  getWithholdings: getSapWithholdingAssignments,
  getTree: getSapItemBom,
  updateItem: updateSapItem,
  deleteItem: deleteSapItem,
  deleteWithholding: deleteSapWithholdingAssignment,
  deleteTree: deleteSapProductTree,
}

async function getOptionalSapItem(itemCode: string): Promise<SapEntityPayload | null> {
  try { return await getSapItem(itemCode) }
  catch (error) {
    if (error instanceof SapServiceLayerError && error.statusCode === 404) return null
    throw error
  }
}

async function inspectAssociations(itemCode: string): Promise<AssociationReport> {
  const warnings: string[] = []
  let complete = true
  let parentTrees: AssociationReport['parentTrees'] = []
  let productionOrders: AssociationReport['productionOrders'] = []

  try {
    parentTrees = await getSapProductTreeUsages(itemCode)
  } catch (error) {
    complete = false
    warnings.push(`No se pudieron consultar las LdM superiores: ${error instanceof Error ? error.message : 'error desconocido'}`)
  }

  try {
    productionOrders = await getSapProductionOrderUsages(itemCode)
  } catch (error) {
    complete = false
    warnings.push(`No se pudieron consultar las OF asociadas: ${error instanceof Error ? error.message : 'error desconocido'}`)
  }

  return { parentTrees, productionOrders, complete, warnings }
}

async function inspectSapItem(itemCode: string) {
  const normalizedCode = text(itemCode).toUpperCase()
  if (!normalizedCode) throw new Error('El ItemCode SAP es obligatorio.')
  const item = await getSapItem(normalizedCode)
  const bom = await getSapItemBom(normalizedCode)
  const associations = await inspectAssociations(normalizedCode)
  const mirrorRows = await dbQuery(
    `SELECT sku_complete, status FROM public.product_skus WHERE sku_complete = $1 LIMIT 1`,
    [normalizedCode],
  )

  return {
    itemCode: normalizedCode,
    item,
    lifecycle: readSapItemLifecycleState(item),
    bom: bom
      ? { treeCode: bom.treeCode, treeType: bom.treeType, lineCount: bom.lines.length, lines: bom.lines }
      : null,
    associations,
    supabaseMirror: mirrorRows[0]
      ? { found: true, skuComplete: text(mirrorRows[0].sku_complete), status: text(mirrorRows[0].status) || null }
      : { found: false, skuComplete: null, status: null },
  }
}

async function executeSapItemDeletion(input: CreationRequest) {
  const inspection = await inspectSapItem(input.itemCode)
  const deletionPlan = {
    itemCode: inspection.itemCode,
    itemExists: true,
    treeExists: Boolean(inspection.bom),
    treeCode: inspection.bom?.treeCode ?? null,
    treeLineCount: inspection.bom?.lineCount ?? 0,
    parentTrees: inspection.associations.parentTrees,
    productionOrders: inspection.associations.productionOrders,
    associationCheckComplete: inspection.associations.complete,
    warnings: inspection.associations.warnings,
  }

  if (input.dryRun) {
    await logOperation('sap_code_delete_dry_run', inspection.itemCode, deletionPlan, inspection, true, null, { dryRun: true })
    return {
      success: true,
      mode: 'delete',
      dryRun: true,
      confirmationRequired: true,
      plan: deletionPlan,
      message: 'Dry-run listo. Ningún registro de SAP fue modificado.',
    }
  }

  if (!input.confirmed) {
    throw new Error('Marca la confirmación explícita antes de eliminar el artículo de SAP.')
  }

  if (!inspection.associations.complete) {
    await logOperation('sap_code_delete_blocked', inspection.itemCode, deletionPlan, inspection, false, 'No se pudo completar la consulta de asociaciones.')
    return {
      success: false,
      mode: 'delete',
      blocked: true,
      confirmationRequired: true,
      plan: deletionPlan,
      message: 'Eliminación bloqueada: no se pudieron verificar todas las asociaciones SAP. Puedes inactivar el artículo.',
    }
  }

  if (inspection.associations.parentTrees.length > 0 || inspection.associations.productionOrders.length > 0) {
    const reason = inspection.associations.parentTrees.length > 0 ? 'SUPERIOR_BOM' : 'PRODUCTION_ORDER'
    const message = deletionBlockLabel(reason)
    await logOperation('sap_code_delete_blocked', inspection.itemCode, deletionPlan, inspection, false, message)
    return {
      success: false,
      mode: 'delete',
      blocked: true,
      confirmationRequired: true,
      plan: deletionPlan,
      blockReason: reason,
      message: `${message} Puedes inactivar el artículo sin modificar sus componentes.`,
    }
  }

  await assertSapWritesEnabled()
  let treeDeleted = false
  let itemDeleted = false
  try {
    if (inspection.bom) {
      const treeCode = inspection.bom.treeCode || inspection.itemCode
      await deleteSapProductTree(treeCode)
      const treeAfter = await getSapItemBom(treeCode)
      if (treeAfter) throw new Error('SAP no confirmó la eliminación de la LdM.')
      treeDeleted = true
      await logOperation(
        'sap_code_delete_bom',
        inspection.itemCode,
        { treeCode, previousLineCount: inspection.bom.lineCount },
        { treeDeleted: true },
        true,
      )
    }

    await deleteSapItem(inspection.itemCode)
    const itemAfter = await getOptionalSapItem(inspection.itemCode)
    if (itemAfter) throw new Error('SAP no confirmó la eliminación del artículo.')
    itemDeleted = true
    await logOperation(
      'sap_code_delete_item',
      inspection.itemCode,
      { itemCode: inspection.itemCode },
      { itemDeleted: true },
      true,
    )

    const { error: mirrorError } = await supabaseTable('product_skus')
      .update({ status: 'INACTIVO' })
      .eq('sku_complete', inspection.itemCode)
    if (mirrorError) throw new Error(`SAP eliminó el artículo, pero no se pudo marcar el SKU espejo como inactivo: ${mirrorError.message}`)
    const mirrorRows = await dbQuery(
      `SELECT sku_complete, status FROM public.product_skus WHERE sku_complete = $1 LIMIT 1`,
      [inspection.itemCode],
    )
    const mirror = mirrorRows[0]
      ? { found: true, status: text(mirrorRows[0].status) || null }
      : { found: false, status: null }

    await logOperation('sap_code_delete', inspection.itemCode, deletionPlan, { treeDeleted, itemDeleted, mirror }, true)
    return {
      success: true,
      mode: 'delete',
      dryRun: false,
      itemCode: inspection.itemCode,
      treeDeleted,
      itemDeleted,
      supabaseMirror: mirror,
      message: `Artículo ${inspection.itemCode} eliminado y verificado en SAP${mirror.found ? '; SKU espejo conservado como INACTIVO.' : '.'}`,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'SAP rechazó la eliminación.'
    const blockReason = classifySapDeletionBlockReason(message)
    let afterItem: SapEntityPayload | null = null
    let itemReadbackComplete = true
    try {
      afterItem = await getOptionalSapItem(inspection.itemCode)
    } catch {
      itemReadbackComplete = false
    }
    const itemKnownToExist = Boolean(afterItem) || !itemReadbackComplete
    const partial = { treeDeleted, itemDeleted, itemStillExists: itemReadbackComplete ? Boolean(afterItem) : null, itemReadbackComplete, blockReason }
    await logOperation('sap_code_delete_partial', inspection.itemCode, deletionPlan, partial, false, message)
    return {
      success: false,
      mode: 'delete',
      partial,
      fallback: itemKnownToExist ? 'INACTIVAR' : null,
      message: treeDeleted && itemKnownToExist
        ? `La LdM fue eliminada, pero SAP bloqueó el artículo: ${deletionBlockLabel(blockReason)} Se propone inactivar el artículo.`
        : message,
    }
  }
}

async function buildContext(input: CreationRequest): Promise<CreationContext> {
  if (!input.referenceId || !input.versionId || !/^\d{4}$/.test(input.colorCode)) throw new Error('Referencia, versión y color de cuatro dígitos son obligatorios.')

  const rows: Record<string, unknown>[] = await dbQuery(
    `SELECT r.id AS reference_id, r.family_code, r.reference_code, r.product_bom_structure, r.bom_overrides AS reference_bom_overrides,
            f.product_type, f.manufacturing_process,
            v.id AS version_id, v.version_code, v.sku_base, v.bom_overrides AS version_bom_overrides,
            v.final_base_name_es, v.final_base_name_en,
            (SELECT g.term_en FROM public.glossary g
              WHERE g.active AND upper(btrim(g.term_es)) = upper(btrim(c.name_color_sap))
              ORDER BY g.priority DESC LIMIT 1) AS color_name_en,
            c.code_4dig, c.name_color_sap, c.color_mode, c.application_colors_json,
            c.application_material_profiles_json, c.allowed_product_types, c.allowed_manufacturing_processes, c.is_active
       FROM public.product_references r
       JOIN public.product_versions v ON v.reference_id = r.id
       LEFT JOIN public.families f ON f.family_code = r.family_code
       LEFT JOIN public.colors c ON c.code_4dig = $1
      WHERE r.id = $2 AND v.id = $3 AND v.version_code = '000'
        AND COALESCE(r.status, 'ACTIVO') = 'ACTIVO' AND COALESCE(v.status, 'ACTIVO') = 'ACTIVO'
      LIMIT 1`,
    [input.colorCode, input.referenceId, input.versionId],
  )
  const row = rows[0]
  if (!row) throw new Error('La referencia/version no existe o no está activa.')
  if (text(row.code_4dig) !== input.colorCode || row.is_active === false) throw new Error(`El color ${input.colorCode} no existe o está inactivo en Supabase.`)

  const familyCode = text(row.family_code)
  const referenceCode = text(row.reference_code)
  const versionCode = text(row.version_code)
  const targetItemCode = buildSapTargetItemCode(text(row.sku_base), input.colorCode)
  const skuRows: Record<string, unknown>[] = await dbQuery(
    `SELECT sku_complete FROM public.product_skus WHERE version_id = $1 AND COALESCE(status, 'ACTIVO') = 'ACTIVO' ORDER BY sku_complete LIMIT 1`,
    [input.versionId],
  )
  const sourceItemCode = text(skuRows[0]?.sku_complete)
  if (!sourceItemCode) throw new Error('No hay un SKU activo de la referencia para obtener el perfil técnico SAP.')
  const sourceItem = await getSapItem(sourceItemCode)
  const sourceBom = await getSapItemBom(sourceItemCode)
  if (!sourceBom) throw new Error(`SAP no tiene una LdM legible para el SKU de evidencia ${sourceItemCode}.`)
  const sourceWithholdings = await getSapWithholdingAssignments(sourceItemCode)
  const withholdingBlocker = withholdingCopyBlocker(sourceItem, sourceItemCode, sourceWithholdings)

  const structure = normalizeBomStructure(row.product_bom_structure)
  if (structure.lines.length === 0) throw new Error('La referencia no tiene una BOM V2 publicada con líneas.')
  let componentItems = componentItemsFromRows(await loadComponentItemRows())
  const colorway: Colorway = {
    code_4dig: input.colorCode,
    name_color_sap: text(row.name_color_sap),
    color_mode: (text(row.color_mode) || 'full') as Colorway['color_mode'],
    application_colors_json: jsonObject(row.application_colors_json) as Record<string, string>,
    application_material_profiles_json: jsonObject(row.application_material_profiles_json) as Record<string, string>,
    allowed_product_types: jsonArray(row.allowed_product_types).map(text).filter(Boolean),
    is_active: row.is_active !== false,
  }
  const defaultReferenceProfiles = referenceDefaultProfilesForColor(structure, colorway)
  if (Object.keys(defaultReferenceProfiles).length > 0) {
    colorway.application_material_profiles_json = {
      ...colorway.application_material_profiles_json,
      ...defaultReferenceProfiles,
    }
  }
  const skuOverridesRows: Record<string, unknown>[] = await dbQuery(
    `SELECT bom_overrides FROM public.product_skus WHERE sku_complete = $1 LIMIT 1`,
    [sourceItemCode],
  )
  const skuOverrides = emptyOverrides(skuOverridesRows[0]?.bom_overrides)
  const resolveLines = () => resolveBomForSku({
    skuComplete: targetItemCode,
    skuColorCode: input.colorCode,
    structure,
    referenceOverrides: emptyOverrides(row.reference_bom_overrides),
    globalOverrides: { schema_version: 2, operations: [] },
    versionOverrides: emptyOverrides(row.version_bom_overrides),
    skuOverrides,
    colorway,
    componentItems,
  })
  let resolvedLines = resolveLines()
  let componentSync: SapComponentCatalogSyncResult = { importedItemCodes: [], unavailableItemCodes: [], missingInSapItemCodes: [], errors: [] }
  let physicalBoardSync: SapComponentCatalogSyncResult = { importedItemCodes: [], unavailableItemCodes: [], missingInSapItemCodes: [], errors: [] }

  if (input.action === 'sync-components') {
    componentSync = await syncMissingSapComponentsToCatalog(
      resolvedLines
        .filter(line => line.resolution_status === 'missing_component_item')
        .map(line => ({ itemCode: line.resolved_item_code, defaultIssueMethod: line.issue_method })),
    )
    physicalBoardSync = await syncPhysicalBoardCandidatesToCatalog(
      resolvedLines
        .filter(line => line.resolution_status === 'missing_material_profile' && line.material_profile && line.board_thickness_mm !== null && line.board_thickness_mm !== undefined)
        .map(line => ({
          baseItemCode: line.base_item_code,
          variantCode: line.resolved_item_code.split('-').at(-1) ?? input.colorCode,
          materialProfile: line.material_profile ?? '',
          thicknessMm: line.board_thickness_mm ?? 0,
          defaultIssueMethod: line.issue_method,
        })),
    )
    if (componentSync.importedItemCodes.length > 0 || physicalBoardSync.importedItemCodes.length > 0) {
      componentItems = componentItemsFromRows(await loadComponentItemRows())
      resolvedLines = resolveLines()
    }
    if (componentSync.importedItemCodes.length > 0 || componentSync.errors.length > 0 || physicalBoardSync.importedItemCodes.length > 0 || physicalBoardSync.errors.length > 0) {
      await logOperation(
        'component_catalog_sync',
        targetItemCode,
        { imported_item_codes: [...componentSync.importedItemCodes, ...physicalBoardSync.importedItemCodes], color_code: input.colorCode },
        { direct: componentSync, physical_board: physicalBoardSync },
        componentSync.errors.length === 0 && physicalBoardSync.errors.length === 0,
        componentSync.errors[0] ?? physicalBoardSync.errors[0] ?? null,
      )
    }
  }
  const missing = resolvedLines.filter(line => line.resolution_status !== 'resolved').map(line => `${line.line_id}: ${line.resolution_status}`)
  const colorName = text(row.name_color_sap) || input.colorCode
  const baseName = text(row.final_base_name_es) || text(row.final_base_name_en) || `${familyCode}-${referenceCode}`
  const itemName = `${baseName} ${colorName}`.trim().slice(0, 100)
  const colorBlocker = resolveSapCodeColorBlocker({
    colorCode: input.colorCode,
    colorName,
    productCode: targetItemCode,
    productName: baseName,
    product: {
      productType: text(row.product_type) || null,
      manufacturingProcess: text(row.manufacturing_process) || null,
    },
    colorScope: {
      allowedProductTypes: colorway.allowed_product_types,
      allowedManufacturingProcesses: jsonArray(row.allowed_manufacturing_processes).map(text).filter(Boolean),
    },
  })
  const englishName = resolveSapCodeEnglishName({
    baseNameEn: text(row.final_base_name_en),
    baseNameEs: baseName,
    colorName,
    colorNameEn: text(row.color_name_en),
  })
  const barcode = input.barcodeIntent === 'provided'
    ? validateBarcodeValue(input.barcodeValue, 'ean13')
    : { ok: true, normalizedValue: '', errorMessage: null }
  if (!barcode.ok) throw new Error(barcode.errorMessage ?? 'Código de barras inválido.')
  if (barcode.normalizedValue) {
    const barcodeRows: Record<string, unknown>[] = await dbQuery(`SELECT sku_complete FROM public.product_skus WHERE barcode_text = $1 LIMIT 1`, [barcode.normalizedValue])
    if (barcodeRows.length > 0) throw new Error(`El código de barras ya está usado por ${text(barcodeRows[0].sku_complete)}.`)
  }
  const itemPayload = buildSapCodeItemPayload({
    sourceItem,
    targetItemCode,
    itemName,
    foreignName: englishName.foreignName,
    barcode: barcode.normalizedValue || null,
  })
  const treePayload = {
    treeCode: targetItemCode,
    lines: resolvedLines.filter(line => line.resolution_status === 'resolved').map(line => ({
      ItemCode: line.resolved_item_code,
      Quantity: line.qty,
      Warehouse: line.input_warehouse_code,
      IssueMethod: line.issue_method,
    })),
  }
  return {
    referenceId: input.referenceId, versionId: input.versionId, familyCode, referenceCode, versionCode,
    colorCode: input.colorCode, colorName, targetItemCode, sourceItemCode, sourceItem, structure, resolvedLines,
    itemPayload,
    withholdingAssignments: sourceWithholdings.map(assignment => buildSapWithholdingAssignmentForTarget(targetItemCode, assignment)),
    treePayload, missing, colorBlocker,
    blockers: [...englishName.blockers, ...(withholdingBlocker ? [withholdingBlocker] : [])],
    warnings: [
      'El perfil técnico de SAP se tomó de un SKU existente de la referencia; identidad, color, tipo de orden, estado y barcode se generaron explícitamente.',
      ...(Object.keys(defaultReferenceProfiles).length > 0
        ? ['Se usaron transitoriamente los perfiles predeterminados de tablero que faltaban en el color; no se modificaron sus reglas guardadas.']
        : []),
      ...(componentSync.importedItemCodes.length > 0 ? [`Se importaron desde SAP ${componentSync.importedItemCodes.length} componentes faltantes a Supabase.`] : []),
      ...(componentSync.unavailableItemCodes.length > 0 ? [`SAP reportó componentes inactivos o congelados: ${componentSync.unavailableItemCodes.join(', ')}.`] : []),
      ...(componentSync.missingInSapItemCodes.length > 0 ? [`SAP no encontró componentes: ${componentSync.missingInSapItemCodes.join(', ')}.`] : []),
      ...componentSync.errors.map(error => `No se pudo sincronizar componentes desde SAP: ${error}`),
    ],
    componentSync,
  }
}

type ComparisonSummary = {
  itemCode: string
  item: SapEntityPayload | null
  itemDifferences: ReturnType<typeof diffSapCodeItem>
  withholdingDifferences: ReturnType<typeof diffWithholdingAssignments>
  treeDifferenceCount: number
  blockers: string[]
}

function describeComparison(summary: ComparisonSummary): string {
  if (!summary.item) return `${summary.itemCode} no existe en SAP.`
  const lifecycle = readSapItemLifecycleState(summary.item)
  const { missing, extra } = summary.withholdingDifferences
  const differences = [
    ...summary.itemDifferences.map(difference => `${difference.field}: SAP tiene «${String(difference.actual ?? '')}» y se esperaba «${String(difference.expected ?? '')}»`),
    ...(missing.length > 0 ? [`retenciones que faltan en SAP: ${missing.join(', ')}`] : []),
    ...(extra.length > 0 ? [`retenciones que sobran en SAP: ${extra.join(', ')}`] : []),
    ...(summary.treeDifferenceCount > 0 ? [`${summary.treeDifferenceCount} líneas de LdM distintas`] : []),
  ]
  return [
    `Estado actual de ${summary.itemCode}: Valid=${String(lifecycle.valid)}, Frozen=${String(lifecycle.frozen)}.`,
    differences.length > 0 ? `Diferencias: ${differences.join('; ')}.` : 'Sin diferencias en datos, retenciones ni LdM.',
    ...summary.blockers,
  ].join(' ')
}

async function logOperation(
  operationType: string,
  itemCode: string,
  payload: SapEntityPayload,
  response: unknown,
  success: boolean,
  errorMessage: string | null = null,
  options?: { dryRun?: boolean },
) {
  await supabaseTable('sap_operation_logs').insert({
    operation_type: operationType, item_code: itemCode, dry_run: options?.dryRun ?? false, sap_payload: payload,
    sap_response: response && typeof response === 'object' ? response : {}, success, error_message: errorMessage,
  })
}

/** The mirror follows SAP: activating the code later moves both to ACTIVO. */
async function registerInactiveMirrorSku(context: CreationContext): Promise<void> {
  await dbQuery(
    `INSERT INTO public.product_skus (version_id, sku_complete, color_code, sap_description_original, barcode_text, barcode_path, status, sku_attrs, naming_stale, naming_stale_at, naming_stale_final_complete_name, naming_stale_sap_description_recommended, updated_at)
     VALUES ($1, $2, $3, $4, $5, NULL, 'INACTIVO', '{}'::jsonb, true, now(), true, true, now()) ON CONFLICT (sku_complete) DO NOTHING`,
    [context.versionId, context.targetItemCode, context.colorCode, text(context.itemPayload.ItemName), text(context.itemPayload.BarCode) || null],
  )
}

export async function getSapCodeCreation() {
  const guard = await apiGuard('module:engineering:sap-code-creation')
  if (guard.response) return guard.response
  try {
    const rows = await dbQuery(
      `SELECT r.id AS reference_id, r.family_code, r.reference_code, r.product_name, v.id AS version_id, v.sku_base,
              v.version_code, v.final_base_name_es, v.final_base_name_en,
              jsonb_array_length(COALESCE(r.product_bom_structure->'lines', '[]'::jsonb)) AS line_count
         FROM public.product_references r JOIN public.product_versions v ON v.reference_id = r.id
        WHERE v.version_code = '000' AND COALESCE(r.status, 'ACTIVO') = 'ACTIVO' AND COALESCE(v.status, 'ACTIVO') = 'ACTIVO'
          AND jsonb_typeof(r.product_bom_structure) = 'object'
          AND jsonb_array_length(COALESCE(r.product_bom_structure->'lines', '[]'::jsonb)) > 0
        ORDER BY r.family_code, r.reference_code`)
    return NextResponse.json({ success: true, references: rows })
  } catch (error) { return sapApiErrorResponse(error) }
}

export async function postSapCodeCreation(request: Request) {
  const guard = await apiGuard('module:engineering:sap-code-creation')
  if (guard.response) return guard.response
  try {
    const input = parseRequest(await request.json())
    if (input.action === 'inspect') {
      const inspection = await inspectSapItem(input.itemCode)
      return NextResponse.json({ success: true, mode: 'inspect', ...inspection })
    }

    const isMutation = input.action === 'create' || input.action === 'status' || input.action === 'delete' || input.action === 'sync-components'
    if (isMutation) {
      const mutationGuard = await apiGuard(SAP_CODE_MANAGEMENT_PERMISSION)
      if (mutationGuard.response) return mutationGuard.response
    }

    if (input.action === 'status') {
      if (!input.itemCode || !input.targetStatus) throw new Error('ItemCode y estado objetivo son obligatorios.')
      const result = await updateSapItemStatusAction({
        itemCode: input.itemCode,
        targetStatus: input.targetStatus,
        dryRun: input.dryRun,
        confirmed: input.confirmed,
      })
      return NextResponse.json(result, { status: result.success ? 200 : 409 })
    }

    if (input.action === 'delete') {
      const result = await executeSapItemDeletion(input)
      return NextResponse.json(result, { status: result.success ? 200 : 409 })
    }

    if (input.action === 'sync-components' && !input.confirmed) {
      throw new Error('Marca la confirmación explícita antes de sincronizar componentes en Supabase.')
    }

    const context = await buildContext(input)
    const existing = await getOptionalSapItem(context.targetItemCode)
    const existingBom = await getSapItemBom(context.targetItemCode)
    if (input.action === 'sync-components') {
      return NextResponse.json({
        success: true,
        mode: 'sync-components',
        importedItemCodes: context.componentSync.importedItemCodes,
        unavailableItemCodes: context.componentSync.unavailableItemCodes,
        missingInSapItemCodes: context.componentSync.missingInSapItemCodes,
        errors: context.componentSync.errors,
        message: 'Sincronización explícita finalizada. Vuelve a preparar para validar la LdM actualizada.',
      })
    }
    if (input.action === 'prepare') {
      await logOperation('reference_bom_read', context.targetItemCode, { referenceId: context.referenceId, versionId: context.versionId, sourceItemCode: context.sourceItemCode, lineCount: context.resolvedLines.length }, { sourceItemCode: context.sourceItemCode, sourceBomLineCount: existingBom?.lines.length ?? 0 }, true)
      return NextResponse.json({ success: true, mode: 'prepare', context: { ...context, sourceItem: undefined }, existing: Boolean(existing), existingBom: existingBom ? { lineCount: existingBom.lines.length } : null })
    }
    const expectedTree = context.treePayload.lines
    if (input.action === 'compare') {
      const actualLines = existingBom?.lines ?? []
      const treeDiff = expectedTree.filter(expected => !actualLines.some(actual => actual.ItemCode === expected.ItemCode && actual.Quantity === expected.Quantity))
      const itemDifferences = existing ? diffSapCodeItem(context.itemPayload, existing) : []
      const withholdingDifferences = existing
        ? diffWithholdingAssignments(context.withholdingAssignments, await getSapWithholdingAssignments(context.targetItemCode))
        : { missing: [], extra: [] }
      const message = describeComparison({
        itemCode: context.targetItemCode, item: existing, itemDifferences, withholdingDifferences,
        treeDifferenceCount: treeDiff.length, blockers: [...(context.colorBlocker ? [context.colorBlocker] : []), ...context.blockers],
      })
      return NextResponse.json({ success: true, mode: 'compare', message, targetItemCode: context.targetItemCode, itemExists: Boolean(existing), itemDifferences, withholdingDifferences, treeExists: Boolean(existingBom), treeDifferences: treeDiff, generatedLineCount: expectedTree.length, actualLineCount: actualLines.length, warnings: context.warnings })
    }
    if (existing) throw new Error(`${context.targetItemCode} ya existe en SAP. Usa Comparar para revisar diferencias.`)
    if (context.colorBlocker) throw new Error(context.colorBlocker)
    if (context.missing.length > 0) throw new Error(`La LdM no está completa para ${context.colorCode}: ${context.missing.join(', ')}`)
    if (context.blockers.length > 0) throw new Error(context.blockers.join(' '))
    if (!input.confirmed) {
      throw new Error('Marca la confirmación explícita antes de crear el artículo y la LdM en SAP.')
    }
    await assertSapWritesEnabled()
    const plan = {
      itemCode: context.targetItemCode,
      sourceItemCode: context.sourceItemCode,
      itemPayload: context.itemPayload,
      withholdingAssignments: context.withholdingAssignments,
      treePayload: context.treePayload,
    }
    const plannedWrites = { item: plan.itemPayload, withholdings: plan.withholdingAssignments, tree: plan.treePayload }
    try {
      const created = await createSapCode(plan, sapCodeCreationGateway, () => registerInactiveMirrorSku(context))
      await logOperation('sap_code_creation', plan.itemCode, plannedWrites, created, true)
      const differences = created.itemDifferences.map(difference => difference.field)
      return NextResponse.json({
        success: true,
        mode: 'create',
        itemCode: plan.itemCode,
        lineCount: created.treeReadback?.lines.length ?? plan.treePayload.lines.length,
        barcode: plan.itemPayload.BarCode ?? null,
        itemDifferences: created.itemDifferences,
        message: `${plan.itemCode} quedó creado INACTIVO en SAP con su LdM. Retenciones copiadas de ${plan.sourceItemCode}: ${created.withholdingsReadback.length}. Actívalo solo al final del proceso.${differences.length > 0 ? ` SAP guardó distinto: ${differences.join(', ')}.` : ''}`,
      })
    } catch (error) {
      if (error instanceof SapCodeCreationError) {
        await logOperation(
          'sap_code_creation_rollback',
          plan.itemCode,
          { ...plannedWrites, compensation: error.compensation.status, compensation_leftovers: error.compensation.leftovers },
          {},
          false,
          error.message,
        )
      }
      throw error
    }
  } catch (error) { return sapApiErrorResponse(error) }
}
