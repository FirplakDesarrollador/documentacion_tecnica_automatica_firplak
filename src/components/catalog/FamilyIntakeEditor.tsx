'use client'

import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { FamilyPackagingSettings, ReferenceFieldDraft } from '@/lib/engine/referenceIntake'

interface FamilyIntakeEditorProps {
    fields: ReferenceFieldDraft[]
    onChange: (fields: ReferenceFieldDraft[]) => void
    packaging: FamilyPackagingSettings
    onPackagingChange: (settings: FamilyPackagingSettings) => void
}

export function FamilyIntakeEditor({ fields, onChange, packaging, onPackagingChange }: FamilyIntakeEditorProps) {
    const id = useId()

    function updateField(index: number, changes: Partial<ReferenceFieldDraft>) {
        onChange(fields.map((field, position) => position === index ? { ...field, ...changes } : field))
    }

    return (
        <fieldset className="space-y-3 rounded-lg border border-slate-200 p-4">
            <legend className="px-1 text-sm font-semibold">Atributos de la referencia</legend>
            <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <legend className="mb-2 text-sm font-medium">Empaque y etiqueta</legend>
                {([{ key: 'flange', label: 'Altura de la pestaña' }, { key: 'panels', label: 'Franjas de la etiqueta' }] as const).map(({ key, label }) => (
                    <div key={key} className="grid gap-1">
                        <Label htmlFor={`${id}-${key}`}>{label}</Label>
                        <select id={`${id}-${key}`} value={packaging[key]} className="h-9 rounded-md border px-2 text-sm"
                            onChange={event => {
                                const value = event.target.value
                                if (value === 'off' || value === 'optional' || value === 'required') {
                                    onPackagingChange({ ...packaging, [key]: value })
                                }
                            }}>
                            <option value="off">No aplica</option>
                            <option value="optional">Opcional</option>
                            <option value="required">Obligatorio</option>
                        </select>
                    </div>
                ))}
            </fieldset>
            {fields.map((field, index) => (
                <div key={index} className="grid grid-cols-1 gap-3 border-b border-slate-200 pb-3 sm:grid-cols-3">
                    <div className="grid gap-1">
                        <Label htmlFor={`${id}-key-${index}`}>Variable</Label>
                        <Input id={`${id}-key-${index}`} value={field.key} placeholder="Ej. tipo_perforacion"
                            onChange={event => updateField(index, { key: event.target.value })} />
                    </div>
                    <div className="grid gap-1">
                        <Label htmlFor={`${id}-label-${index}`}>Nombre del campo</Label>
                        <Input id={`${id}-label-${index}`} value={field.label}
                            onChange={event => updateField(index, { label: event.target.value })} />
                    </div>
                    <div className="grid gap-1">
                        <Label htmlFor={`${id}-type-${index}`}>Tipo de dato</Label>
                        <select id={`${id}-type-${index}`} value={field.type} className="h-9 rounded-md border px-2 text-sm"
                            onChange={event => {
                                const type = event.target.value
                                if (type === 'string' || type === 'number' || type === 'boolean') updateField(index, { type })
                            }}>
                            <option value="string">Texto</option>
                            <option value="number">Número</option>
                            <option value="boolean">Sí / No</option>
                        </select>
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={field.required} onChange={event => updateField(index, { required: event.target.checked })} />
                        Obligatorio al dar de alta
                    </label>
                    <Button type="button" variant="ghost" className="sm:col-start-3" onClick={() => onChange(fields.filter((_, position) => position !== index))}>
                        Quitar atributo {index + 1}
                    </Button>
                </div>
            ))}
            {fields.length < 30 && (
                <Button type="button" variant="outline" size="sm"
                    onClick={() => onChange([...fields, { key: '', label: '', type: 'string', required: false }])}>
                    Añadir atributo
                </Button>
            )}
        </fieldset>
    )
}
