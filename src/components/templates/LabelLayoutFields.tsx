'use client'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LABEL_PANEL_COUNTS } from '@/lib/engine/referenceIntake'
import { labelLayoutTotalMm, type LabelLayout } from '@/lib/templates/printDocumentSelection'

export type LabelLayoutDraft = {
    panelCount: string
    topMm: string
    centerMm: string
    bottomMm: string
}

export const EMPTY_LABEL_LAYOUT_DRAFT: LabelLayoutDraft = { panelCount: '', topMm: '', centerMm: '', bottomMm: '' }

export function labelLayoutToDraft(layout: LabelLayout | null): LabelLayoutDraft {
    if (!layout) return EMPTY_LABEL_LAYOUT_DRAFT
    return {
        panelCount: String(layout.panelCount),
        topMm: String(layout.topMm),
        centerMm: layout.centerMm === null ? '' : String(layout.centerMm),
        bottomMm: layout.bottomMm === null ? '' : String(layout.bottomMm),
    }
}

interface LabelLayoutFieldsProps {
    id: string
    draft: LabelLayoutDraft
    layout: LabelLayout | null
    templateWidthMm: number | null
    templateHeightMm: number | null
    onChange: (draft: LabelLayoutDraft) => void
}

function describeSizeCheck(layout: LabelLayout, widthMm: number | null, heightMm: number | null) {
    const total = labelLayoutTotalMm(layout)
    if (widthMm === null || heightMm === null) return { ok: true, text: `Suma de franjas: ${total} mm.` }
    const fits = Math.abs(total - widthMm) < 0.5 || Math.abs(total - heightMm) < 0.5
    return fits
        ? { ok: true, text: `Suma de franjas: ${total} mm, coincide con la plantilla de ${widthMm}×${heightMm} mm.` }
        : { ok: false, text: `Suma de franjas: ${total} mm, no coincide con ningún lado de la plantilla (${widthMm}×${heightMm} mm). Revisa las medidas.` }
}

/**
 * Distribución de franjas que tiene impresa la etiqueta (las líneas de doblez sobre la pestaña).
 * Solo se cruza con referencias que declaren exactamente la misma distribución.
 */
export function LabelLayoutFields({ id, draft, layout, templateWidthMm, templateHeightMm, onChange }: LabelLayoutFieldsProps) {
    const count = Number(draft.panelCount)
    const update = (patch: Partial<LabelLayoutDraft>) => onChange({ ...draft, ...patch })
    const isIncomplete = Boolean(draft.panelCount) && layout === null
    const sizeCheck = layout ? describeSizeCheck(layout, templateWidthMm, templateHeightMm) : null

    const heightFields: { key: keyof LabelLayoutDraft; label: string; visible: boolean }[] = [
        { key: 'topMm', label: count === 1 ? 'Franja (mm)' : 'Superior (mm)', visible: count >= 1 },
        { key: 'centerMm', label: 'Central (mm)', visible: count === 3 },
        { key: 'bottomMm', label: 'Inferior (mm)', visible: count >= 2 },
    ]

    return (
        <div className="flex flex-col gap-2">
            <Label htmlFor={`label-layout-${id}`}>Distribución de franjas de la etiqueta</Label>
            <p className="text-xs text-slate-500">
                Para etiquetas que se pegan dobladas sobre la pestaña. Si la declaras, solo aparece en referencias con exactamente
                estas franjas; si no, solo en referencias que no tengan franjas registradas.
            </p>
            <div className="flex flex-wrap items-end gap-3">
                <div className="flex flex-col gap-1">
                    <span className="text-xs text-slate-500">Franjas</span>
                    <select
                        id={`label-layout-${id}`}
                        value={draft.panelCount}
                        onChange={(e) => update({ panelCount: e.target.value })}
                        className="flex h-9 rounded-md border border-slate-200 bg-white px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                        <option value="">Sin distribución</option>
                        {LABEL_PANEL_COUNTS.map((value) => (
                            <option key={value} value={String(value)}>
                                {value} franja{value === 1 ? '' : 's'}
                            </option>
                        ))}
                    </select>
                </div>
                {heightFields.filter((field) => field.visible).map((field) => (
                    <div key={field.key} className="flex w-28 flex-col gap-1">
                        <span className="text-xs text-slate-500">{field.label}</span>
                        <Input
                            inputMode="decimal"
                            value={draft[field.key]}
                            onChange={(e) => update({ [field.key]: e.target.value })}
                            className="h-9"
                        />
                    </div>
                ))}
            </div>
            {isIncomplete && <p className="text-xs text-amber-700">Ingresa la altura de todas las franjas para poder guardar.</p>}
            {sizeCheck && <p className={sizeCheck.ok ? 'text-xs text-slate-500' : 'text-xs text-amber-700'}>{sizeCheck.text}</p>}
        </div>
    )
}
