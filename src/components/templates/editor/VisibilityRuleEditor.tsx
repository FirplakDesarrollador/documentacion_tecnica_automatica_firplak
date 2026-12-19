'use client'

import { useId, useState, type ReactNode } from 'react'
import {
    VISIBILITY_OPERATORS,
    visibilityOperatorNeedsValue,
    type VisibilityOperator,
    type VisibilityRule,
} from '@/lib/templates/visibilityRule'

type VisibilityRuleEditorProps = {
    rule?: VisibilityRule
    variableOptions: ReactNode
    /** Valores que existen hoy en el catálogo para una variable. */
    loadValues: (field: string) => Promise<string[]>
    onChange: (rule: VisibilityRule | undefined) => void
}

const controlClass = 'h-7 w-full rounded-md border border-slate-200 bg-white px-1.5 text-xs'

/** Regla "mostrar solo si…" del elemento seleccionado. */
export function VisibilityRuleEditor({ rule, variableOptions, loadValues, onChange }: VisibilityRuleEditorProps) {
    const listId = useId()
    const [suggestions, setSuggestions] = useState<{ field: string; values: string[] }>({ field: '', values: [] })
    const needsValue = rule ? visibilityOperatorNeedsValue(rule.operator) : false
    const isIncomplete = Boolean(rule && needsValue && !rule.value?.trim())

    const loadSuggestions = async (field: string) => {
        if (!field || suggestions.field === field) return
        setSuggestions({ field, values: [] })
        const values = await loadValues(field).catch(() => [])
        setSuggestions(current => current.field === field ? { field, values } : current)
    }

    return (
        <div className="space-y-1.5 border-t border-slate-200 pt-3 text-xs text-slate-700">
            <label className="block space-y-1">
                <span>Mostrar solo si</span>
                <select
                    className={controlClass}
                    value={rule?.field ?? ''}
                    onChange={event => {
                        const field = event.target.value
                        onChange(field ? { field, operator: rule?.operator ?? 'has_value' } : undefined)
                    }}
                >
                    <option value="">Siempre visible</option>
                    {variableOptions}
                    {rule && <option hidden value={rule.field}>{rule.field}</option>}
                </select>
            </label>
            {rule && (
                <select
                    aria-label="Condición"
                    className={controlClass}
                    value={rule.operator}
                    onChange={event => onChange({ ...rule, operator: event.target.value as VisibilityOperator })}
                >
                    {VISIBILITY_OPERATORS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
            )}
            {rule && needsValue && (
                <>
                    <input
                        type="text"
                        aria-label="Valor de la condición"
                        placeholder="Valor"
                        list={listId}
                        className={controlClass}
                        value={rule.value ?? ''}
                        onFocus={() => void loadSuggestions(rule.field)}
                        onChange={event => onChange({ ...rule, value: event.target.value })}
                    />
                    <datalist id={listId}>
                        {suggestions.values.map(value => <option key={value} value={value} />)}
                    </datalist>
                </>
            )}
            {isIncomplete && <p className="text-[11px] text-amber-700">Falta el valor. Mientras tanto, el elemento se muestra siempre.</p>}
        </div>
    )
}
