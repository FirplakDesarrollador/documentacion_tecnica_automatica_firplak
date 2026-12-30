import { hasPermission, type Permission } from '@/types/auth'
import { isCatalogScope, type CatalogScope } from '@/lib/templates/catalogScope'
import type { TemplateOption } from '@/components/generate/TemplatePicker'

/**
 * Selección de plantillas en /print.
 * El operario elige un tipo de documento y busca el registro; la plantilla se deduce
 * del producto (marca + reglas "aplica a") o de la base de datos a la que pertenece.
 */

export const PRINT_DOCUMENT_TYPES = ['label', 'instruction', 'tech_sheet', 'manual'] as const
export type PrintDocumentType = typeof PRINT_DOCUMENT_TYPES[number]

export const PRINT_DOCUMENT_TYPE_OPTIONS: { value: PrintDocumentType; label: string }[] = [
    { value: 'label', label: 'Etiqueta' },
    { value: 'instruction', label: 'Instructivo' },
    { value: 'tech_sheet', label: 'Ficha técnica' },
    { value: 'manual', label: 'Manual' },
]

export function isPrintDocumentType(value: unknown): value is PrintDocumentType {
    return typeof value === 'string' && (PRINT_DOCUMENT_TYPES as readonly string[]).includes(value)
}

/** La ficha técnica se descarga y se comparte; nunca se ofrece ni se acepta como impresión. */
const NON_PRINTABLE_DOCUMENT_TYPES: readonly PrintDocumentType[] = ['tech_sheet']

export function isPrintableDocumentType(type: PrintDocumentType): boolean {
    return !NON_PRINTABLE_DOCUMENT_TYPES.includes(type)
}

export function normalizePrintDocumentType(value: unknown): PrintDocumentType {
    return isPrintDocumentType(value) ? value : 'label'
}

export function getPrintDocumentTypeLabel(value: unknown): string {
    const type = normalizePrintDocumentType(value)
    return PRINT_DOCUMENT_TYPE_OPTIONS.find((option) => option.value === type)?.label ?? 'Etiqueta'
}

export type PrintAccess = {
    isAdmin: boolean
    permissions: Permission[]
}

/** Administradores y diseñadores ven también las plantillas apagadas para producción. */
export function canSeeDraftPrintTemplates(access: PrintAccess | null | undefined): boolean {
    if (!access) return false
    return access.isAdmin || hasPermission(access.permissions, 'module:templates')
}

export type PrintApplicability = {
    family_codes: string[]
    product_types: string[]
    use_destinations: string[]
    manufacturing_processes: string[]
    label_layouts: string[]
    reference_codes: string[]
}

type PrintApplicabilityKey = keyof PrintApplicability

type CatalogRuleKey = Exclude<PrintApplicabilityKey, 'label_layouts'>

const CATALOG_RULE_KEYS: CatalogRuleKey[] = [
    'reference_codes',
    'family_codes',
    'manufacturing_processes',
    'use_destinations',
    'product_types',
]

/** Una regla más específica gana: referencia > distribución de franjas > familia > proceso > destino > tipo. */
const APPLICABILITY_WEIGHTS: Record<PrintApplicabilityKey, number> = {
    reference_codes: 32,
    label_layouts: 16,
    family_codes: 8,
    manufacturing_processes: 4,
    use_destinations: 2,
    product_types: 1,
}

export const EMPTY_PRINT_APPLICABILITY: PrintApplicability = {
    family_codes: [],
    product_types: [],
    use_destinations: [],
    manufacturing_processes: [],
    label_layouts: [],
    reference_codes: [],
}

function normalizeCode(value: unknown): string {
    return value === null || value === undefined ? '' : String(value).trim().toUpperCase()
}

function normalizeCodeList(value: unknown): string[] {
    const rawItems = Array.isArray(value)
        ? value
        : typeof value === 'string'
            ? value.split(/[,;\n]/)
            : []

    return Array.from(new Set(rawItems.map(normalizeCode).filter(Boolean)))
}

/**
 * Distribución de franjas de una etiqueta que se pega a mano doblada sobre la pestaña del producto.
 * Clave canónica: `franjas:superior/central/inferior` en mm, p. ej. `2:35/65` o `3:30/40/30`.
 * La referencia la declara en sus atributos de empaque; la plantilla de etiqueta declara la suya.
 */
export type LabelLayout = {
    panelCount: 1 | 2 | 3
    topMm: number
    centerMm: number | null
    bottomMm: number | null
}

function toPositiveMm(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null
    const parsed = typeof value === 'number' ? value : Number(String(value).trim().replace(',', '.'))
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

export function buildLabelLayout(input: {
    panelCount: unknown
    topMm: unknown
    centerMm?: unknown
    bottomMm?: unknown
}): LabelLayout | null {
    const count = Number(input.panelCount)
    if (count !== 1 && count !== 2 && count !== 3) return null
    const topMm = toPositiveMm(input.topMm)
    const centerMm = count === 3 ? toPositiveMm(input.centerMm) : null
    const bottomMm = count === 1 ? null : toPositiveMm(input.bottomMm)
    if (topMm === null || (count === 3 && centerMm === null) || (count !== 1 && bottomMm === null)) return null
    return { panelCount: count, topMm, centerMm, bottomMm }
}

export function labelLayoutKey(layout: LabelLayout): string {
    const heights = [layout.topMm, layout.centerMm, layout.bottomMm].filter((value): value is number => value !== null)
    return `${layout.panelCount}:${heights.join('/')}`
}

export function parseLabelLayoutKey(key: unknown): LabelLayout | null {
    const match = typeof key === 'string' ? key.trim().match(/^([123]):([\d.,]+(?:\/[\d.,]+){0,2})$/) : null
    if (!match) return null
    const heights = match[2].split('/')
    const count = Number(match[1])
    if (heights.length !== count) return null
    return buildLabelLayout({
        panelCount: count,
        topMm: heights[0],
        centerMm: count === 3 ? heights[1] : null,
        bottomMm: count === 1 ? null : heights[heights.length - 1],
    })
}

export function describeLabelLayout(key: string): string {
    const layout = parseLabelLayoutKey(key)
    if (!layout) return key
    const heights = [layout.topMm, layout.centerMm, layout.bottomMm].filter((value) => value !== null)
    return `${layout.panelCount} franja${layout.panelCount === 1 ? '' : 's'}: ${heights.join(' / ')} mm`
}

export function labelLayoutTotalMm(layout: LabelLayout): number {
    return layout.topMm + (layout.centerMm ?? 0) + (layout.bottomMm ?? 0)
}

function normalizeLabelLayoutList(value: unknown): string[] {
    const rawItems = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,;\n]/) : []
    const keys = rawItems.flatMap((item) => {
        const layout = parseLabelLayoutKey(item)
        return layout ? [labelLayoutKey(layout)] : []
    })
    return Array.from(new Set(keys))
}

function parseJsonObject(value: unknown): Record<string, unknown> {
    if (typeof value === 'string') {
        try {
            return parseJsonObject(JSON.parse(value))
        } catch {
            return {}
        }
    }
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {}
}

export function normalizePrintApplicability(value: unknown): PrintApplicability {
    const raw = parseJsonObject(value)
    return {
        family_codes: normalizeCodeList(raw.family_codes),
        product_types: normalizeCodeList(raw.product_types),
        use_destinations: normalizeCodeList(raw.use_destinations),
        manufacturing_processes: normalizeCodeList(raw.manufacturing_processes),
        label_layouts: normalizeLabelLayoutList(raw.label_layouts),
        reference_codes: normalizeCodeList(raw.reference_codes),
    }
}

/** La distribución de franjas solo tiene sentido en etiquetas; en otros documentos se descarta. */
export function normalizePrintApplicabilityForDocument(value: unknown, documentType: PrintDocumentType): PrintApplicability {
    const applicability = normalizePrintApplicability(value)
    return documentType === 'label' ? applicability : { ...applicability, label_layouts: [] }
}

export type PrintTemplateOption = TemplateOption & {
    document_type: PrintDocumentType
    catalog_scope: CatalogScope | null
    production_enabled: boolean
    is_print_default: boolean
    print_applicability: PrintApplicability
}

export function hasPrintApplicabilityRules(applicability: PrintApplicability): boolean {
    return CATALOG_RULE_KEYS.some((key) => applicability[key].length > 0) || applicability.label_layouts.length > 0
}

export function describePrintApplicability(applicability: PrintApplicability): string {
    const parts: string[] = []
    if (applicability.reference_codes.length) parts.push(`Referencias: ${applicability.reference_codes.join(', ')}`)
    if (applicability.label_layouts.length) parts.push(`Franjas: ${applicability.label_layouts.map(describeLabelLayout).join(' o ')}`)
    if (applicability.family_codes.length) parts.push(`Familias: ${applicability.family_codes.join(', ')}`)
    if (applicability.manufacturing_processes.length) parts.push(`Procesos: ${applicability.manufacturing_processes.join(', ')}`)
    if (applicability.use_destinations.length) parts.push(`Destinos: ${applicability.use_destinations.join(', ')}`)
    if (applicability.product_types.length) parts.push(`Tipos: ${applicability.product_types.join(', ')}`)
    return parts.length > 0 ? parts.join(' · ') : 'Todo el alcance de marca'
}

export type PrintCatalogFacts = {
    familyCode: string
    productType: string
    useDestination: string
    manufacturingProcess: string
    /** Clave de distribución de franjas de la referencia; vacía si no la declara. */
    labelLayout: string
    referenceCode: string
    privateLabelClientName: string
}

function firstText(record: Record<string, unknown>, keys: string[]): string {
    for (const key of keys) {
        const value = normalizeCode(record[key])
        if (value) return value
    }
    return ''
}

/**
 * Las franjas viven en los atributos de empaque de la referencia (o de la versión que las sobrescribe).
 * Según la fuente llegan planas o anidadas; se toman todas de la misma fuente para no mezclar niveles.
 */
function readLabelLayout(record: Record<string, unknown>): string {
    const nestedSources = ['effective_attrs', 'dynamic_attrs', 'ref_attrs']
        .map((key) => parseJsonObject(record[key]))
    for (const source of [record, ...nestedSources]) {
        if (!normalizeCode(source.label_panel_count)) continue
        const layout = buildLabelLayout({
            panelCount: source.label_panel_count,
            topMm: source.label_panel_top_mm,
            centerMm: source.label_panel_center_mm,
            bottomMm: source.label_panel_bottom_mm,
        })
        return layout ? labelLayoutKey(layout) : ''
    }
    return ''
}

/** Acepta filas compuestas de catálogo (familia_code/ref_code) y contextos de render (family_code/reference_code). */
export function extractPrintCatalogFacts(record: Record<string, unknown>): PrintCatalogFacts {
    return {
        familyCode: firstText(record, ['familia_code', 'family_code']),
        productType: firstText(record, ['product_type']),
        useDestination: firstText(record, ['use_destination']),
        manufacturingProcess: firstText(record, ['manufacturing_process']),
        labelLayout: readLabelLayout(record),
        referenceCode: firstText(record, ['ref_code', 'reference_code']),
        privateLabelClientName: firstText(record, ['private_label_client_name', 'resolved_private_label_client_name']),
    }
}

const FACT_BY_RULE: Record<CatalogRuleKey, keyof PrintCatalogFacts> = {
    reference_codes: 'referenceCode',
    family_codes: 'familyCode',
    use_destinations: 'useDestination',
    manufacturing_processes: 'manufacturingProcess',
    product_types: 'productType',
}

/**
 * Solo las etiquetas se pegan a mano doblándolas sobre la pestaña, así que solo ellas cruzan franjas,
 * y en ambos sentidos: una etiqueta con distribución exige la misma en la referencia, y una referencia
 * con distribución solo acepta etiquetas que declaren exactamente esa.
 */
function scoreLabelLayout(applicability: PrintApplicability, facts: PrintCatalogFacts, documentType: PrintDocumentType): number | null {
    if (documentType !== 'label') return 0
    const allowed = applicability.label_layouts
    if (allowed.length === 0) return facts.labelLayout ? null : 0
    return allowed.includes(facts.labelLayout) ? APPLICABILITY_WEIGHTS.label_layouts : null
}

/** null = la plantilla no aplica; número = especificidad de las reglas que sí coinciden. */
export function scorePrintApplicability(
    applicability: PrintApplicability,
    facts: PrintCatalogFacts,
    documentType: PrintDocumentType,
): number | null {
    let score = scoreLabelLayout(applicability, facts, documentType)
    if (score === null) return null
    for (const key of CATALOG_RULE_KEYS) {
        const allowed = applicability[key]
        if (allowed.length === 0) continue
        if (!allowed.includes(facts[FACT_BY_RULE[key]])) return null
        score += APPLICABILITY_WEIGHTS[key]
    }
    return score
}

export type PrintTemplateBrand = {
    brand_scope?: string | null
    private_label_client_name?: string | null
}

export function matchesPrintTemplateBrand(template: PrintTemplateBrand, privateLabelClientName: string): boolean {
    if (template.brand_scope === 'private_label') {
        const templateClient = normalizeCode(template.private_label_client_name)
        return Boolean(templateClient) && templateClient === normalizeCode(privateLabelClientName)
    }
    return !normalizeCode(privateLabelClientName)
}

export type PrintTemplateCandidateSource = PrintTemplateBrand & {
    id: string
    name: string
    data_source?: string | null
    document_type?: string | null
    print_applicability?: unknown
    is_print_default?: boolean | null
    production_enabled?: boolean | null
}

type RankedCandidate = {
    id: string
    name: string
    score: number
    isDefault: boolean
    isProduction: boolean
}

function compareCandidates(a: RankedCandidate, b: RankedCandidate): number {
    if (a.score !== b.score) return b.score - a.score
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1
    if (a.isProduction !== b.isProduction) return a.isProduction ? -1 : 1
    return a.name.localeCompare(b.name, 'es')
}

function toRanked(template: PrintTemplateCandidateSource, score: number): RankedCandidate {
    return {
        id: template.id,
        name: template.name,
        score,
        isDefault: template.is_print_default === true,
        isProduction: template.production_enabled === true,
    }
}

/** Plantillas Core aplicables a un registro, ordenadas: la primera es la predeterminada. */
export function rankCoreTemplatesForRecord(
    templates: PrintTemplateCandidateSource[],
    record: Record<string, unknown>,
): string[] {
    const facts = extractPrintCatalogFacts(record)

    return templates
        .flatMap((template) => {
            if (!matchesPrintTemplateBrand(template, facts.privateLabelClientName)) return []
            const score = scorePrintApplicability(
                normalizePrintApplicability(template.print_applicability),
                facts,
                normalizePrintDocumentType(template.document_type),
            )
            return score === null ? [] : [toRanked(template, score)]
        })
        .sort(compareCandidates)
        .map((candidate) => candidate.id)
}

export type PrintCoverageConflict = {
    templateId: string
    name: string
    count: number
}

export type PrintCoverageSummary = {
    matched: number
    asDefault: number
    conflicts: PrintCoverageConflict[]
}

/**
 * Cuántos registros cubre una plantilla y con qué otras plantillas del mismo tipo los comparte.
 * Un registro compartido obliga al operario a ver más de una opción: es lo que hay que depurar.
 */
export function summarizeCorePrintCoverage(
    templates: PrintTemplateCandidateSource[],
    records: Record<string, unknown>[],
    targetTemplateId: string,
): PrintCoverageSummary {
    const names = new Map(templates.map((template) => [template.id, template.name]))
    const sharedCounts = new Map<string, number>()
    let matched = 0
    let asDefault = 0

    for (const record of records) {
        const ranked = rankCoreTemplatesForRecord(templates, record)
        if (!ranked.includes(targetTemplateId)) continue

        matched += 1
        if (ranked[0] === targetTemplateId) asDefault += 1
        for (const id of ranked) {
            if (id !== targetTemplateId) sharedCounts.set(id, (sharedCounts.get(id) ?? 0) + 1)
        }
    }

    const conflicts = Array.from(sharedCounts.entries())
        .map(([templateId, count]) => ({ templateId, name: names.get(templateId) ?? templateId, count }))
        .sort((a, b) => b.count - a.count)

    return { matched, asDefault, conflicts }
}

/** Plantillas de una base de datos externa: manda la marca de predeterminada. */
export function rankDatasetTemplates(templates: PrintTemplateCandidateSource[]): string[] {
    return templates
        .map((template) => toRanked(template, 0))
        .sort(compareCandidates)
        .map((candidate) => candidate.id)
}

/** Plantillas que sirven para todos los registros seleccionados, en el orden del primero. */
export function intersectPrintCandidates(candidateLists: string[][]): string[] {
    if (candidateLists.length === 0) return []
    const [first, ...rest] = candidateLists
    return first.filter((id) => rest.every((list) => list.includes(id)))
}

export function resolveEffectivePrintTemplateId(compatibleIds: string[], overrideId: string | null): string | null {
    if (overrideId && compatibleIds.includes(overrideId)) return overrideId
    return compatibleIds[0] ?? null
}

/**
 * Un SKU buscado en /print puede imprimirse con una plantilla de alcance superior:
 * se usa la familia, referencia o versión a la que pertenece.
 */
export function getCatalogTargetIdForScope(scope: CatalogScope, record: Record<string, unknown>): string | null {
    const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)

    if (isCatalogScope(record.catalog_scope)) {
        return record.catalog_scope === scope
            ? text(record.catalog_target_id) ?? text(record.id)
            : null
    }

    if (scope === 'sku') return text(record.id)
    if (scope === 'version') return text(record.version_id)
    if (scope === 'reference') return text(record.reference_id)
    return text(record.familia_code) ?? text(record.family_code)
}
