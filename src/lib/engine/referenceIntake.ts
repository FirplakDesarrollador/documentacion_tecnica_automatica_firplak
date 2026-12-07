export type ReferenceFieldType = 'string' | 'number' | 'boolean'

export type ReferenceField = {
    type: ReferenceFieldType
    label: string
    required: boolean
    capture_on_create: true
    active: true
}

export type ReferenceIntakeSchema = Record<string, ReferenceField>
export type ReferenceFieldDraft = Pick<ReferenceField, 'type' | 'label' | 'required'> & { key: string }
export type ReferenceIntakeValues = Record<string, string | number | boolean | null>
export type PackagingScope = 'inherit' | 'reference' | 'version'
export type IntakeRequirement = 'off' | 'optional' | 'required'
export type FamilyPackagingSettings = { flange: IntakeRequirement; panels: IntakeRequirement }
export const EMPTY_PACKAGING_SETTINGS: FamilyPackagingSettings = { flange: 'off', panels: 'off' }
export const LABEL_PANEL_COUNTS = [1, 2, 3] as const
export type ReferenceIntakeContext = {
    familyExists: boolean
    referenceExists: boolean
    isMarble: boolean
    stackingMax: number | null | undefined
    schema: ReferenceIntakeSchema
    referenceAttrs: Record<string, unknown>
    versionAttrs: Record<string, unknown>
}

const field = (label: string, type: ReferenceFieldType = 'number', required = false): ReferenceField => ({
    label, type, required, capture_on_create: true, active: true,
})

export const PACKAGING_FIELDS = {
    packaging_flange_height_mm: field('Altura de la pestaña (mm)', 'number', true),
    label_panel_count: field('Cantidad de franjas de la etiqueta'),
    label_panel_top_mm: field('Altura de la franja superior (mm)'),
    label_panel_center_mm: field('Altura de la franja central (mm)'),
    label_panel_bottom_mm: field('Altura de la franja inferior (mm)'),
}

const packagingKeys = Object.keys(PACKAGING_FIELDS)
const furnitureKeys = new Set([
    'rh', 'rh_flag', 'carb2', 'bisagras', 'canto_puertas', 'pur',
    'assembled_flag', 'armado_con_lvm', 'accessory_text', 'door_color_text',
])

const reservedKeys = new Set([
    ...packagingKeys, ...furnitureKeys,
    '__proto__', 'constructor', 'prototype', 'q_package',
    'width_cm', 'depth_cm', 'height_cm', 'weight_kg', 'stacking_max', 'label_boxes',
    'color_code', 'color_name', 'private_label_client_name', 'client_name', 'special_label',
    'product_name', 'product_type', 'family_code', 'reference_code', 'version_code', 'version_label',
    'zone_home', 'use_destination', 'line', 'designation', 'commercial_measure', 'sku_complete',
    'final_name_en', 'final_name_es', 'final_base_name_es', 'final_base_name_en',
    'final_complete_name_es', 'final_complete_name_en', 'barcode_text', 'isometric_path', 'isometric_asset_id',
])

export function isPackagingField(key: string) {
    return packagingKeys.includes(key)
}

export function hasPackagingProfile(schema: ReferenceIntakeSchema, attrs: Record<string, unknown> = {}) {
    return packagingKeys.some(key => Object.hasOwn(schema, key) && Object.hasOwn(attrs, key))
}

export function withoutFurnitureFields(product: Record<string, unknown>) {
    return Object.fromEntries(Object.entries(product).filter(([key]) => !furnitureKeys.has(key)))
}

export function intakeRecord(value: unknown): Record<string, unknown> {
    if (typeof value === 'string') {
        try { return intakeRecord(JSON.parse(value) as unknown) } catch { return {} }
    }
    return value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {}
}

function normalizeName(value: unknown) {
    return String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toUpperCase()
}

export function usesMarbleIntake(productType: unknown, process?: unknown) {
    return normalizeName(productType) === 'LAVARROPAS' || normalizeName(process) === 'MARMOL SINTETICO'
}

function isCustomFieldKey(key: string) {
    return /^[a-z][a-z0-9_]{0,63}$/.test(key) && !reservedKeys.has(key)
}

export function defineIntakeFields(drafts: unknown, packaging?: unknown): ReferenceIntakeSchema {
    const { flange, panels } = intakeRecord(packaging)
    const schema: ReferenceIntakeSchema = {}
    if (flange === 'optional' || flange === 'required') {
        schema.packaging_flange_height_mm = { ...PACKAGING_FIELDS.packaging_flange_height_mm, required: flange === 'required' }
    }
    if (panels === 'optional' || panels === 'required') {
        schema.label_panel_count = { ...PACKAGING_FIELDS.label_panel_count, required: panels === 'required' }
        schema.label_panel_top_mm = PACKAGING_FIELDS.label_panel_top_mm
        schema.label_panel_center_mm = PACKAGING_FIELDS.label_panel_center_mm
        schema.label_panel_bottom_mm = PACKAGING_FIELDS.label_panel_bottom_mm
    }
    if (drafts === undefined) return schema
    if (!Array.isArray(drafts) || drafts.length > 30) throw new Error('Ingresa hasta 30 atributos adicionales.')

    for (const draft of drafts) {
        const { key: rawKey, label: rawLabel, type, required } = intakeRecord(draft)
        const key = typeof rawKey === 'string' ? rawKey.trim().toLowerCase() : ''
        const label = typeof rawLabel === 'string' ? rawLabel.trim() : ''
        if (!isCustomFieldKey(key)) throw new Error(`La variable «${key}» no es válida o está reservada.`)
        if (Object.hasOwn(schema, key)) throw new Error(`La variable «${key}» está repetida.`)
        if (!label || label.length > 100) throw new Error(`Ingresa un nombre válido para «${key}».`)
        if (type !== 'string' && type !== 'number' && type !== 'boolean') throw new Error(`Elige el tipo de «${key}».`)
        schema[key] = field(label, type, required === true)
    }
    return schema
}

export function readIntakeFields(raw: unknown): ReferenceIntakeSchema {
    const fields: ReferenceIntakeSchema = {}
    for (const [key, value] of Object.entries(intakeRecord(raw))) {
        const { type, label, required, active, capture_on_create } = intakeRecord(value)
        if (active !== false && capture_on_create === true && (isCustomFieldKey(key) || isPackagingField(key)) &&
            (type === 'string' || type === 'number' || type === 'boolean') && typeof label === 'string') {
            fields[key] = field(label, type, required === true)
        }
    }
    return fields
}

function readValue(input: unknown, definition: ReferenceField): string | number | boolean | null {
    const value = typeof input === 'string' ? input.trim() : input
    if (value === '' || value === null || value === undefined) {
        if (definition.required) throw new Error(`Ingresa ${definition.label.toLowerCase()}.`)
        return null
    }
    if (definition.type === 'string' && typeof value === 'string') return value
    if (definition.type === 'boolean') {
        if (value === true || value === 'true') return true
        if (value === false || value === 'false') return false
    }
    if (definition.type === 'number') {
        const normalized = typeof value === 'string' && /^[+-]?\d+(?:[.,]\d+)?$/.test(value) ? Number(value.replace(',', '.')) : value
        if (typeof normalized === 'number' && Number.isFinite(normalized)) return normalized
    }
    throw new Error(`Ingresa un valor válido para ${definition.label.toLowerCase()}.`)
}

export function readFamilyAttributeValues(schema: ReferenceIntakeSchema, input: unknown, current: Record<string, unknown>) {
    const entries = Object.entries(schema).filter(([key]) => !isPackagingField(key))
    const values = intakeRecord(input)
    const patch: ReferenceIntakeValues = {}
    for (const [key, definition] of entries) {
        if (Object.hasOwn(values, key)) {
            const value = readValue(values[key], definition)
            if (value !== (current[key] ?? null)) patch[key] = value
        } else if (definition.required) {
            readValue(current[key], definition)
        }
    }
    return patch
}

export function readPackagingValues(schema: ReferenceIntakeSchema, input: unknown, current: Record<string, unknown>) {
    const values = { ...current, ...intakeRecord(input) }
    const profile: ReferenceIntakeValues = {}
    const hasPanelCount = Object.hasOwn(schema, 'label_panel_count')
    const count = hasPanelCount ? readValue(values.label_panel_count, schema.label_panel_count) : null
    if (count !== null && !LABEL_PANEL_COUNTS.some(allowed => count === allowed)) throw new Error('Selecciona 1, 2 o 3 franjas.')
    if (hasPanelCount) profile.label_panel_count = count
    for (const key of packagingKeys) {
        if (!Object.hasOwn(schema, key) || key === 'label_panel_count') continue
        if ((key === 'label_panel_center_mm' && (count === 1 || count === 2)) ||
            (key === 'label_panel_bottom_mm' && count === 1)) {
            profile[key] = null
            continue
        }
        profile[key] = readValue(values[key], schema[key])
        const value = profile[key]
        if (value !== null && (typeof value !== 'number' || value <= 0)) {
            throw new Error(`${schema[key].label} debe ser mayor que cero.`)
        }
    }
    if (!hasPanelCount) return profile

    if (count === null && (profile.label_panel_top_mm != null || profile.label_panel_center_mm != null || profile.label_panel_bottom_mm != null)) {
        throw new Error('Selecciona la cantidad de franjas antes de ingresar sus alturas.')
    }
    if (count !== null && (profile.label_panel_top_mm == null || (count !== 1 && profile.label_panel_bottom_mm == null) || (count === 3 && profile.label_panel_center_mm == null))) {
        throw new Error('Ingresa las alturas de todas las franjas seleccionadas.')
    }
    return profile
}

export function buildIntakePatches(context: ReferenceIntakeContext, input: unknown, newFamily?: unknown) {
    const newDefinition = !context.familyExists && newFamily != null ? intakeRecord(newFamily) : null
    const isMarble = newDefinition ? usesMarbleIntake(newDefinition.product_type, newDefinition.manufacturing_process) : context.isMarble
    const newSchema = newDefinition && defineIntakeFields(newDefinition.intakeFields, newDefinition.packagingSettings)
    const schema = newSchema ?? context.schema
    const { values, packagingScope } = intakeRecord(input)
    const referencePatch = readFamilyAttributeValues(schema, values, context.referenceAttrs)
    const versionPatch: ReferenceIntakeValues = {}

    if (Object.keys(schema).some(isPackagingField)) {
        if (packagingScope === 'version' && !context.referenceExists) {
            throw new Error('Guarda primero los datos de empaque de la referencia.')
        }
        const effective = { ...context.referenceAttrs, ...context.versionAttrs }
        if (packagingScope === 'inherit') {
            readPackagingValues(schema, {}, effective)
        } else {
            const versionOnly = packagingScope === 'version'
            const target = versionOnly ? versionPatch : referencePatch
            const current = versionOnly ? effective : context.referenceAttrs
            Object.assign(target, readPackagingValues(schema, values, current))
        }
    }
    return { isMarble, newSchema, referencePatch, versionPatch }
}
