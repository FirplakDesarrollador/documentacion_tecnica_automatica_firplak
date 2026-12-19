'use server'

import { dbQuery } from '@/lib/supabase'
import {
    listCatalogTargetContexts,
    resolveCatalogTargetContext,
    type CatalogTargetContext,
} from '@/lib/templates/catalogScopeServer'
import {
    isCatalogScope,
    type CatalogScope,
    type CatalogTarget,
    type TemplateBrandScope,
} from '@/lib/templates/catalogScope'
import { buildLongestPreview, type LongestPreview, type PreviewRow } from '@/lib/templates/longestPreview'
import {
    extractPrintCatalogFacts,
    normalizePrintApplicability,
    normalizePrintDocumentType,
    scorePrintApplicability,
} from '@/lib/templates/printDocumentSelection'
import { getVariableValue } from '@/lib/export/exportUtils'
import { enrichProductData } from '@/lib/engine/productUtils'
import { assertPermission } from '@/utils/auth/access'

export type TemplatePreviewTargetOption = {
    scope: CatalogScope
    id: string
    code: string
    name: string
    detail?: string
}

export type TemplatePreviewProductOption = {
    skuComplete: string
    name: string
    colorName: string | null
}

export type TemplatePreviewTargetContext = CatalogTargetContext & {
    name_color_sap: string | null
    color: string
}

/** De dónde salen los datos de la plantilla: el catálogo o una base externa. */
export type TemplatePreviewSource =
    | { scope: CatalogScope; brandScope?: TemplateBrandScope; privateLabelClientName?: string | null }
    | { datasetId: string }

const SEARCH_MINIMUM_LENGTH = 1
const PREVIEW_PAGE_SIZE = 500
const PREVIEW_MAX_ROWS = 10_000
const MAX_VARIABLE_VALUES = 60

function normalizePreviewTarget(target: unknown): CatalogTarget | null {
    if (!target || typeof target !== 'object') return null
    const candidate = target as Partial<CatalogTarget>
    const id = getText(candidate.id)
    return isCatalogScope(candidate.scope) && id ? { scope: candidate.scope, id } : null
}

function getTargetColumn(scope: CatalogScope) {
    switch (scope) {
        case 'family': return 'family_code'
        case 'reference': return 'reference_id'
        case 'version': return 'version_id'
        case 'sku': return 'id'
    }
}

function getText(value: unknown) {
    const text = String(value ?? '').trim()
    return text || null
}

function getPreviewDetail(context: CatalogTargetContext) {
    const familyCode = getText(context.family_code)
    const referenceCode = getText(context.reference_code)

    if (context.catalog_scope === 'family') return getText(context.product_type) || undefined
    if (context.catalog_scope === 'reference') return familyCode || undefined
    if (context.catalog_scope === 'version') {
        return [referenceCode, getText(context.sku_base)].filter(Boolean).join(' · ') || undefined
    }

    return [getText(context.color_name), referenceCode].filter(Boolean).join(' · ') || undefined
}

function toPreviewOption(context: CatalogTargetContext): TemplatePreviewTargetOption {
    return {
        scope: context.catalog_scope,
        id: context.catalog_target_id,
        code: context.code,
        name: getText(context.final_name_es) || context.code,
        detail: getPreviewDetail(context),
    }
}

function withPreviewAliases(context: CatalogTargetContext): TemplatePreviewTargetContext {
    const colorName = getText(context.color_name)
    const colorCode = getText(context.color_code)

    return {
        ...context,
        name_color_sap: colorName,
        color: colorName || colorCode || 'Sin Color',
    }
}

function getTemplateBrandScope(brandScope: TemplateBrandScope | null | undefined): TemplateBrandScope {
    return brandScope === 'private_label' ? 'private_label' : 'firplak'
}

async function assertTemplateAccess() {
    await assertPermission('module:templates')
}

async function isPreviewTargetAvailable(
    target: CatalogTarget,
    brandScope: TemplateBrandScope,
    privateLabelClientName?: string | null,
) {
    const targetColumn = getTargetColumn(target.scope)
    const clientName = getText(privateLabelClientName)
    const params: string[] = [target.id]
    let brandClause = "NULLIF(BTRIM(COALESCE(available_sku.resolved_private_label_client_name, '')), '') IS NULL"

    if (brandScope === 'private_label') {
        if (!clientName) return false
        params.push(clientName)
        brandClause = "UPPER(BTRIM(COALESCE(available_sku.resolved_private_label_client_name, ''))) = UPPER($2)"
    }

    const rows = await dbQuery(`
        SELECT 1
        FROM public.v_ui_generate_list available_sku
        WHERE available_sku.${targetColumn} = $1
          AND COALESCE(available_sku.is_exportable, true) = true
          AND ${brandClause}
        LIMIT 1
    `, params)

    return rows.length > 0
}

export async function searchTemplatePreviewTargets(
    scope: CatalogScope,
    search: string,
    brandScope: TemplateBrandScope = 'firplak',
    privateLabelClientName?: string | null,
): Promise<TemplatePreviewTargetOption[]> {
    await assertTemplateAccess()

    if (!isCatalogScope(scope)) return []
    const query = search.trim()
    if (query.length < SEARCH_MINIMUM_LENGTH) return []

    const result = await listCatalogTargetContexts({
        scope,
        search: query,
        brandScope: getTemplateBrandScope(brandScope),
        privateLabelClientName,
    })

    return result.targets.map(toPreviewOption)
}

export async function getTemplatePreviewTarget(
    target: CatalogTarget,
    brandScope: TemplateBrandScope = 'firplak',
    privateLabelClientName?: string | null,
): Promise<TemplatePreviewTargetContext | null> {
    await assertTemplateAccess()

    const normalizedTarget = normalizePreviewTarget(target)
    if (!normalizedTarget) return null

    const context = await resolveCatalogTargetContext(normalizedTarget)
    if (!context || !context.is_exportable) return null

    const normalizedBrandScope = getTemplateBrandScope(brandScope)
    const isAvailable = await isPreviewTargetAvailable(normalizedTarget, normalizedBrandScope, privateLabelClientName)
    return isAvailable ? withPreviewAliases(context) : null
}

async function loadPreviewRows(source: TemplatePreviewSource): Promise<PreviewRow[]> {
    if ('datasetId' in source) {
        const rows = await dbQuery(
            'SELECT data_json FROM public.custom_dataset_rows WHERE dataset_id = $1 LIMIT $2',
            [source.datasetId, PREVIEW_MAX_ROWS],
        ) as { data_json: unknown }[]
        return rows
            .map(row => typeof row.data_json === 'string' ? JSON.parse(row.data_json) as unknown : row.data_json)
            .filter((row): row is PreviewRow => typeof row === 'object' && row !== null && !Array.isArray(row))
    }

    if (!isCatalogScope(source.scope)) return []
    const query = {
        scope: source.scope,
        brandScope: getTemplateBrandScope(source.brandScope),
        privateLabelClientName: source.privateLabelClientName,
        sort: 'name_length' as const,
        limit: PREVIEW_PAGE_SIZE,
    }
    const first = await listCatalogTargetContexts(query)
    const total = Math.min(first.totalCount, PREVIEW_MAX_ROWS)
    const offsets = Array.from({ length: Math.max(0, Math.ceil(total / PREVIEW_PAGE_SIZE) - 1) }, (_, index) => (index + 1) * PREVIEW_PAGE_SIZE)
    const rest = await Promise.all(offsets.map(offset => listCatalogTargetContexts({ ...query, offset })))
    return [first, ...rest].flatMap(page => page.targets).map(withPreviewAliases)
}

/** Productos a los que aplica la plantilla según su configuración de impresión. */
async function filterApplicableRows(rows: PreviewRow[], templateId: string): Promise<PreviewRow[]> {
    const [template] = await dbQuery(
        'SELECT document_type, print_applicability FROM public.plantillas_doc_tec WHERE id = $1',
        [templateId],
    ) as { document_type: string | null; print_applicability: unknown }[]
    if (!template) return rows
    const applicability = normalizePrintApplicability(template.print_applicability)
    const documentType = normalizePrintDocumentType(template.document_type)
    const applicable = rows.filter(row => scorePrintApplicability(applicability, extractPrintCatalogFacts(row), documentType) !== null)
    return applicable.length > 0 ? applicable : rows
}

/** El valor más largo de cada variable, tomado de todos los productos que aplican a la plantilla. */
export async function getTemplateLongestPreview(
    templateId: string,
    source: TemplatePreviewSource,
    fields: string[],
    iconFields: string[],
): Promise<LongestPreview | null> {
    await assertTemplateAccess()
    const rows = await loadPreviewRows(source)
    const applicableRows = 'datasetId' in source ? rows : await filterApplicableRows(rows, templateId)
    return buildLongestPreview(applicableRows, fields, iconFields)
}

/** Valores existentes de una variable, para sugerirlos al escribir una condición. */
export async function getTemplateVariableValues(source: TemplatePreviewSource, field: string): Promise<string[]> {
    await assertTemplateAccess()
    const values = new Set<string>()
    for (const row of await loadPreviewRows(source)) {
        const value = getVariableValue(enrichProductData(row), field).trim()
        if (value) values.add(value)
    }
    return [...values].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })).slice(0, MAX_VARIABLE_VALUES)
}

export async function getRandomTemplatePreviewTarget(
    scope: CatalogScope,
    excludeId?: string | null,
    brandScope: TemplateBrandScope = 'firplak',
    privateLabelClientName?: string | null,
): Promise<TemplatePreviewTargetContext | null> {
    await assertTemplateAccess()

    if (!isCatalogScope(scope)) return null
    const filters = {
        scope,
        brandScope: getTemplateBrandScope(brandScope),
        privateLabelClientName,
    }
    const firstPage = await listCatalogTargetContexts({ ...filters, limit: 1 })
    if (firstPage.totalCount === 0) return null

    const attempts = Math.min(4, firstPage.totalCount)
    let fallback: CatalogTargetContext | null = null

    for (let attempt = 0; attempt < attempts; attempt += 1) {
        const offset = Math.floor(Math.random() * firstPage.totalCount)
        const page = await listCatalogTargetContexts({ ...filters, limit: 1, offset })
        const candidate = page.targets[0]
        if (!candidate) continue
        fallback = candidate
        if (candidate.catalog_target_id !== excludeId) return withPreviewAliases(candidate)
    }

    return fallback ? withPreviewAliases(fallback) : null
}

/**
 * Transitional SKU-only adapter kept while the builder moves to the typed
 * catalog-target selector.
 */
export async function searchTemplatePreviewProducts(
    search: string,
    brandScope: TemplateBrandScope = 'firplak',
    privateLabelClientName?: string | null,
): Promise<TemplatePreviewProductOption[]> {
    const targets = await searchTemplatePreviewTargets('sku', search, brandScope, privateLabelClientName)
    return targets.map((target) => ({
        skuComplete: target.code,
        name: target.name,
        colorName: target.detail?.split(' · ')[0] || null,
    }))
}

/**
 * Transitional SKU-only adapter kept while the builder moves to the typed
 * catalog-target selector.
 */
export async function getPreviewProductBySku(
    skuComplete: string,
    brandScope: TemplateBrandScope = 'firplak',
    privateLabelClientName?: string | null,
) {
    const code = skuComplete.trim()
    if (!code) return null

    const targets = await searchTemplatePreviewTargets('sku', code, brandScope, privateLabelClientName)
    const exact = targets.find((target) => target.code.localeCompare(code, undefined, { sensitivity: 'accent' }) === 0)
    return exact
        ? getTemplatePreviewTarget({ scope: 'sku', id: exact.id }, brandScope, privateLabelClientName)
        : null
}
