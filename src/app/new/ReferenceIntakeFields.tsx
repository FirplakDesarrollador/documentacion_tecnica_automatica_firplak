'use client'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { isPackagingField, LABEL_PANEL_COUNTS, type PackagingScope, type ReferenceIntakeSchema } from '@/lib/engine/referenceIntake'

type Props = {
    schema: ReferenceIntakeSchema
    values: Record<string, string>
    hasSavedPackaging: boolean
    scope: PackagingScope
    effectiveScope: 'reference' | 'version'
    readOnly: boolean
    onValue: (key: string, value: string) => void
    onScope: (scope: PackagingScope) => void
}

export function ReferenceIntakeFields({ schema, values, hasSavedPackaging, scope, effectiveScope, readOnly, onValue, onScope }: Props) {
    const entries = Object.entries(schema)
    const packaging = entries.filter(([key]) => isPackagingField(key))
    const general = entries.filter(([key]) => !isPackagingField(key))
    const selectClassName = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm'

    function renderField([key, field]: typeof entries[number], disabled: boolean) {
        const id = `reference-attribute-${key}`
        const value = values[key] ?? ''
        const label = key === 'label_panel_top_mm' && values.label_panel_count === '1' ? 'Altura de la franja (mm)' : field.label
        return (
            <div key={key} className="grid gap-1.5">
                <Label htmlFor={id}>{label}{field.required ? ' *' : ''}</Label>
                {key === 'label_panel_count' || field.type === 'boolean' ? (
                    <select id={id} value={value} disabled={disabled} className={selectClassName}
                        onChange={event => onValue(key, event.target.value)}>
                        <option value="">Sin definir</option>
                        {key === 'label_panel_count' ? (
                            LABEL_PANEL_COUNTS.map(count => <option key={count} value={count}>{count}</option>)
                        ) : (
                            <><option value="true">Sí</option><option value="false">No</option></>
                        )}
                    </select>
                ) : (
                    <Input id={id} value={value} disabled={disabled}
                        inputMode={field.type === 'number' ? 'decimal' : undefined}
                        onChange={event => onValue(key, event.target.value)} />
                )}
            </div>
        )
    }

    if (!entries.length) return null
    return (
        <div className="space-y-4">
            {general.length > 0 && (
                <fieldset className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 p-4 sm:grid-cols-2 lg:grid-cols-3">
                    <legend className="px-1 text-sm font-semibold">Datos de la referencia</legend>
                    {general.map(entry => renderField(entry, readOnly))}
                </fieldset>
            )}
            {packaging.length > 0 && (
                <fieldset className="space-y-3 rounded-lg border border-slate-200 p-4">
                    <legend className="px-1 text-sm font-semibold">Empaque y franjas de la etiqueta</legend>
                    {hasSavedPackaging && (
                        <div className="grid gap-1.5 sm:max-w-xs">
                            <Label htmlFor="packaging-scope">Aplicar medidas</Label>
                            <select id="packaging-scope" value={scope} disabled={readOnly} className={selectClassName}
                                onChange={event => {
                                    const next = event.target.value
                                    if (next === 'inherit' || next === 'reference' || next === 'version') onScope(next)
                                }}>
                                <option value="inherit">Usar datos guardados de {effectiveScope === 'version' ? 'esta versión' : 'la referencia'}</option>
                                <option value="reference">Actualizar para toda la referencia</option>
                                <option value="version">Guardar solo para esta versión</option>
                            </select>
                        </div>
                    )}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {packaging.filter(([key]) => {
                            if (key === 'label_panel_center_mm') return values.label_panel_count === '3'
                            if (key === 'label_panel_top_mm') return !!values.label_panel_count
                            if (key === 'label_panel_bottom_mm') return values.label_panel_count === '2' || values.label_panel_count === '3'
                            return true
                        }).map(entry => renderField(entry, readOnly || scope === 'inherit'))}
                    </div>
                </fieldset>
            )}
        </div>
    )
}
