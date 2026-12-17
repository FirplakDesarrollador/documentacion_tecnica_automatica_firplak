'use server'

import { assertPermission } from '@/utils/auth/access'
import { composeProductsByFilters } from '@/lib/engine/product_composer'
import { dbQuery, supabaseServer } from '@/lib/supabase'
import { isExternalDatasetSchemaCompatible } from '@/lib/templates/externalDatasetCompatibility'
import {
    canSeeDraftPrintTemplates,
    getPrintDocumentTypeLabel,
    normalizePrintDocumentType,
    rankCoreTemplatesForRecord,
    rankDatasetTemplates,
} from '@/lib/templates/printDocumentSelection'
import { loadVisiblePrintTemplates, type PrintTemplateOption } from '@/lib/templates/printTemplatesServer'

type DatasetRow = {
    id: string
    dataset_id: string
    dataset_name: string | null
    data_json: string | Record<string, unknown> | null
}

export type PrintRecord = Record<string, unknown> & {
    id: string
    code: string
    final_name_es: string | null
    print_source: 'core' | 'dataset'
    /** Marca del producto; en bases externas, el proyecto o la base, que no declaran marca. */
    print_brand: string
    print_candidates: string[]
}

export type PrintSearchResult = {
    records: PrintRecord[]
    documentTypeLabel: string
    coreTotal: number
    coreLimit: number
    datasetLimitReached: boolean
}

const CORE_FIRPLAK_SOURCE = 'core_firplak'
const GENERIC_DATASETS_SOURCE = 'custom_datasets'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MIN_PRINT_SEARCH_LENGTH = 2
const CORE_RESULT_LIMIT = 200
const DATASET_RESULT_LIMIT = 200
const MAX_SEARCH_WORDS = 6

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {}
}

function parseDatasetJson(value: DatasetRow['data_json']): Record<string, unknown> {
    if (!value) return {}
    if (typeof value !== 'string') return asRecord(value)

    try {
        return asRecord(JSON.parse(value))
    } catch {
        return {}
    }
}

function stringField(record: Record<string, unknown>, keys: string[]): string | null {
    for (const key of keys) {
        const value = record[key]
        if (value !== null && value !== undefined && String(value).trim()) {
            return String(value).trim()
        }
    }
    return null
}

function normalizeDataSource(value: string | null | undefined): string {
    return String(value || CORE_FIRPLAK_SOURCE).trim()
}

function getSearchWords(search: string): string[] {
    return search.trim().split(/\s+/).filter(Boolean).slice(0, MAX_SEARCH_WORDS)
}

function mapDatasetRow(row: DatasetRow, candidates: string[]): PrintRecord {
    const parsed = parseDatasetJson(row.data_json)
    const code = stringField(parsed, ['code', 'sku', 'codigo', 'id']) || row.id
    const finalNameEs = stringField(parsed, [
        'final_name_es',
        'name',
        'nombre',
        'tienda',
        'store',
        'descripcion',
        'description',
    ]) || 'Registro dataset'
    const datasetName = row.dataset_name?.trim() || 'Base de datos'
    const project = stringField(parsed, ['proyecto', 'PROYECTO', 'project'])

    return {
        ...parsed,
        id: row.id,
        code,
        final_name_es: finalNameEs,
        color_name: stringField(parsed, ['color', 'COLOR']),
        status: 'ACTIVO',
        is_external: true,
        dataset_id: row.dataset_id,
        print_source: 'dataset',
        print_brand: stringField(parsed, ['marca', 'MARCA', 'brand']) ?? project ?? datasetName,
        print_dataset_name: datasetName,
        print_candidates: candidates,
    }
}

async function searchCoreRecords(search: string, templates: PrintTemplateOption[]) {
    if (templates.length === 0) return { records: [] as PrintRecord[], total: 0 }

    const result = await composeProductsByFilters({ search }, CORE_RESULT_LIMIT, 0)
    const records = result.products.map((product): PrintRecord => {
        const record = product as unknown as Record<string, unknown>
        const clientName = typeof product.private_label_client_name === 'string'
            ? product.private_label_client_name.trim()
            : ''

        return {
            ...record,
            id: product.id,
            code: product.code,
            final_name_es: product.final_name_es,
            print_source: 'core',
            print_brand: clientName || 'FIRPLAK',
            print_candidates: rankCoreTemplatesForRecord(templates, record),
        }
    })

    return { records, total: result.totalCount }
}

/** Relaciona cada base de datos con las plantillas visibles que la usan. */
async function getDatasetTemplateMap(templates: PrintTemplateOption[]): Promise<Map<string, PrintTemplateOption[]>> {
    const byDataset = new Map<string, PrintTemplateOption[]>()
    const addTemplate = (datasetId: string, template: PrintTemplateOption) => {
        byDataset.set(datasetId, [...(byDataset.get(datasetId) ?? []), template])
    }

    const genericTemplates = templates.filter((template) => normalizeDataSource(template.data_source) === GENERIC_DATASETS_SOURCE)
    for (const template of templates) {
        const dataSource = normalizeDataSource(template.data_source)
        if (dataSource !== GENERIC_DATASETS_SOURCE && UUID_PATTERN.test(dataSource)) {
            addTemplate(dataSource, template)
        }
    }

    if (genericTemplates.length === 0) return byDataset

    const templateIds = genericTemplates.map((template) => template.id).filter((id) => UUID_PATTERN.test(id))
    const links = await dbQuery(
        `SELECT l.template_id, l.dataset_id, d.schema_json
         FROM public.template_dataset_links l
         JOIN public.custom_datasets d ON d.id = l.dataset_id
         WHERE l.template_id IN (${templateIds.map((id) => `'${id}'`).join(',')})`
    ) as { template_id: string; dataset_id: string | null; schema_json: unknown }[]

    for (const link of links || []) {
        const template = genericTemplates.find((item) => item.id === link.template_id)
        if (!template || !link.dataset_id || !UUID_PATTERN.test(link.dataset_id)) continue
        if (!isExternalDatasetSchemaCompatible(template.elements_json, link.schema_json)) continue
        addTemplate(link.dataset_id, template)
    }

    return byDataset
}

async function searchDatasetRecords(search: string, templates: PrintTemplateOption[]) {
    const templatesByDataset = await getDatasetTemplateMap(templates)
    const datasetIds = Array.from(templatesByDataset.keys())
    if (datasetIds.length === 0) return { records: [] as PrintRecord[], limitReached: false }

    const words = getSearchWords(search)
    const wordClauses = words
        .map((_word, index) => `AND EXISTS (
            SELECT 1 FROM jsonb_each_text(r.data_json) field
            WHERE field.value ILIKE $${index + 1}
        )`)
        .join('\n')

    const rows = await dbQuery(
        `SELECT r.id, r.dataset_id, d.name AS dataset_name, r.data_json
         FROM public.custom_dataset_rows r
         JOIN public.custom_datasets d ON d.id = r.dataset_id
         WHERE r.dataset_id IN (${datasetIds.map((id) => `'${id}'`).join(',')})
           AND jsonb_typeof(r.data_json) = 'object'
           ${wordClauses}
         ORDER BY d.name ASC, r.created_at ASC
         LIMIT ${DATASET_RESULT_LIMIT}`,
        words.map((word) => `%${word.replace(/[\\%_]/g, (match) => `\\${match}`)}%`)
    ) as DatasetRow[]

    const records = (rows || []).map((row) =>
        mapDatasetRow(row, rankDatasetTemplates(templatesByDataset.get(row.dataset_id) ?? []))
    )

    return { records, limitReached: records.length >= DATASET_RESULT_LIMIT }
}

/**
 * Buscador universal de /print: el operario escribe código o descripción y recibe
 * productos del catálogo y registros de bases externas con sus plantillas aplicables.
 */
export async function searchPrintRecordsAction(search: string, documentType: string): Promise<PrintSearchResult> {
    const access = await assertPermission('action:print')
    const docType = normalizePrintDocumentType(documentType)
    const query = String(search || '').trim()
    const emptyResult: PrintSearchResult = {
        records: [],
        documentTypeLabel: getPrintDocumentTypeLabel(docType),
        coreTotal: 0,
        coreLimit: CORE_RESULT_LIMIT,
        datasetLimitReached: false,
    }

    if (query.length < MIN_PRINT_SEARCH_LENGTH) return emptyResult

    const templates = (await loadVisiblePrintTemplates(canSeeDraftPrintTemplates(access)))
        .filter((template) => template.document_type === docType)
    const coreTemplates = templates.filter((template) => normalizeDataSource(template.data_source) === CORE_FIRPLAK_SOURCE)
    const externalTemplates = templates.filter((template) => normalizeDataSource(template.data_source) !== CORE_FIRPLAK_SOURCE)

    const [core, datasets] = await Promise.all([
        searchCoreRecords(query, coreTemplates),
        searchDatasetRecords(query, externalTemplates),
    ])

    return {
        ...emptyResult,
        records: [...core.records, ...datasets.records],
        coreTotal: core.total,
        datasetLimitReached: datasets.limitReached,
    }
}

export async function resolvePrintAssetsAction(assetIds: string[]) {
    await assertPermission('action:print')

    const map: Record<string, string> = {}
    const systemNames = [
        'Logo Firplak general',
        'Icono RH Fijo',
        'Icono Canto',
        'Icono Canto 1.5mm',
        'Icono CARB2',
        'Icono Cierre Lento',
        'Icono Extensión Total',
    ]

    const { data: sysAssets, error: sysError } = await supabaseServer
        .from('assets')
        .select('name, file_path')
        .in('name', systemNames)

    if (sysError) {
        console.error('Error fetching system assets for print:', sysError)
    }

    if (sysAssets) {
        (sysAssets as { name: string | null; file_path: string | null }[]).forEach((asset) => {
            if (!asset.name) return

            map[asset.name] = asset.file_path || ''
            if (asset.name === 'Logo Firplak general') map.logo_empresa = asset.file_path || ''
            if (asset.name === 'Icono RH Fijo') map.sys_icon_rh = asset.file_path || ''
            if (asset.name === 'Icono Canto') map.sys_icon_canto = asset.file_path || ''
            if (asset.name === 'Icono Canto 1.5mm') map.sys_icon_edge_1_5mm = asset.file_path || ''
            if (asset.name === 'Icono CARB2') map.sys_icon_carb2 = asset.file_path || ''
            if (asset.name === 'Icono Cierre Lento') map.sys_icon_soft_close = asset.file_path || ''
            if (asset.name === 'Icono Extensión Total') map.sys_icon_full_extension = asset.file_path || ''
        })
    }

    if (!assetIds || assetIds.length === 0) return map

    const uniqueIds = Array.from(new Set(assetIds)).filter((id) => id && id.length > 30)
    if (uniqueIds.length === 0) return map

    const { data: customAssets, error: customError } = await supabaseServer
        .from('assets')
        .select('id, file_path')
        .in('id', uniqueIds)

    if (customError) {
        console.error('Error fetching custom assets for print:', customError)
    }

    if (customAssets) {
        (customAssets as { id: string; file_path: string | null }[]).forEach((asset) => {
            map[asset.id] = asset.file_path || ''
        })
    }

    return map
}

export async function resolveZoneHomeEnForPrintAction(zoneEs: string | null | undefined): Promise<string | null> {
    await assertPermission('action:print')

    if (!zoneEs) return null

    const key = zoneEs.trim().toUpperCase()
    try {
        const rows = await dbQuery(
            `SELECT term_en FROM public.glossary 
             WHERE term_es = '${key.replace(/'/g, "''")}' 
               AND active = true 
             LIMIT 1`
        )
        return rows && rows.length > 0 ? (rows[0].term_en as string) : null
    } catch {
        return null
    }
}
