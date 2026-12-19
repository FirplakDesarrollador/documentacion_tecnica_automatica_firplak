/**
 * Visibilidad condicional de los elementos de una plantilla.
 *
 * La regla viaja como dato dentro del elemento y se evalúa contra las variables del
 * catálogo. Editor, vista previa, exportación e impresión usan esta misma función.
 * Un elemento sin regla, o con una regla incompleta, siempre se muestra.
 */

export const VISIBILITY_OPERATORS = [
    { value: 'has_value', label: 'Tiene algún valor', needsValue: false },
    { value: 'is_empty', label: 'Está vacía', needsValue: false },
    { value: 'equals', label: 'Es igual a', needsValue: true },
    { value: 'not_equals', label: 'Es distinta de', needsValue: true },
    { value: 'contains', label: 'Contiene', needsValue: true },
    { value: 'greater_than', label: 'Es mayor que', needsValue: true },
    { value: 'less_than', label: 'Es menor que', needsValue: true },
] as const

export type VisibilityOperator = (typeof VISIBILITY_OPERATORS)[number]['value']

export type VisibilityRule = {
    field: string
    operator: VisibilityOperator
    value?: string
}

type ResolveVariable = (field: string) => string

const BOOLEAN_WORDS: Record<string, string> = { true: 'si', false: 'no' }

function normalize(value: string): string {
    const text = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
    return BOOLEAN_WORDS[text] ?? text
}

function toNumber(value: string): number {
    const text = value.trim().replace(',', '.')
    return text ? Number(text) : Number.NaN
}

export function visibilityOperatorNeedsValue(operator: VisibilityOperator): boolean {
    return VISIBILITY_OPERATORS.find(option => option.value === operator)?.needsValue ?? false
}

/** Lee la regla guardada en un elemento. Devuelve null si no hay o está incompleta. */
export function readVisibilityRule(element: unknown): VisibilityRule | null {
    const raw = (element as { visibleWhen?: unknown } | null)?.visibleWhen
    if (typeof raw !== 'object' || raw === null) return null
    const { field, operator, value } = raw as Record<string, unknown>
    const option = VISIBILITY_OPERATORS.find(candidate => candidate.value === operator)
    const cleanField = typeof field === 'string' ? field.trim() : ''
    const cleanValue = typeof value === 'string' ? value.trim() : ''
    if (!cleanField || !option || (option.needsValue && !cleanValue)) return null
    return { field: cleanField, operator: option.value, ...(option.needsValue ? { value: cleanValue } : {}) }
}

export function matchesVisibilityRule(rule: VisibilityRule, resolveVariable: ResolveVariable): boolean {
    const current = resolveVariable(rule.field)
    const expected = rule.value ?? ''
    const currentNumber = toNumber(current)
    const expectedNumber = toNumber(expected)
    const areNumbers = Number.isFinite(currentNumber) && Number.isFinite(expectedNumber)
    const isEqual = areNumbers ? currentNumber === expectedNumber : normalize(current) === normalize(expected)

    switch (rule.operator) {
        case 'has_value': return normalize(current) !== ''
        case 'is_empty': return normalize(current) === ''
        case 'equals': return isEqual
        case 'not_equals': return !isEqual
        case 'contains': return normalize(current).includes(normalize(expected))
        case 'greater_than': return areNumbers && currentNumber > expectedNumber
        case 'less_than': return areNumbers && currentNumber < expectedNumber
    }
}

export function isElementVisible(element: unknown, resolveVariable: ResolveVariable): boolean {
    const rule = readVisibilityRule(element)
    return !rule || matchesVisibilityRule(rule, resolveVariable)
}

/** Quita los elementos que no aplican y, con una fila oculta, también sus iconos. */
export function filterVisibleElements<T>(elements: T[], resolveVariable: ResolveVariable): T[] {
    if (!elements.some(element => readVisibilityRule(element))) return elements
    const hidden = elements.filter(element => !isElementVisible(element, resolveVariable))
    const hiddenIds = new Set(hidden.map(element => (element as { id?: unknown }).id))
    return elements.filter(element => {
        const groupId = (element as { groupId?: unknown }).groupId
        return !hidden.includes(element) && !(groupId && hiddenIds.has(groupId))
    })
}

export function getVisibilityRuleFields(elements: unknown): string[] {
    if (!Array.isArray(elements)) return []
    return [...new Set(elements.flatMap(element => readVisibilityRule(element)?.field ?? []))]
}
