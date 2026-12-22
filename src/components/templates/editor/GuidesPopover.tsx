'use client'

import { Magnet, Ruler, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { IconButton } from './EditorControls'
import type { CanvasGuides, CustomGuide } from './useCanvasGuides'

type GuidesPopoverProps = {
    guides: CanvasGuides
    widthMm: number
    heightMm: number
    onChange: (changes: Partial<CanvasGuides>) => void
}

const inputClass = 'h-7 w-16 rounded-md border border-slate-200 bg-white px-1.5 text-right text-xs'

export function GuidesPopover({ guides, widthMm, heightMm, onChange }: GuidesPopoverProps) {
    const addGuide = (axis: CustomGuide['axis']) => onChange({
        visible: true,
        custom: [...guides.custom, { id: crypto.randomUUID(), axis, positionMm: Math.round((axis === 'x' ? widthMm : heightMm) / 2) }],
    })
    const moveGuide = (id: string, positionMm: number) => onChange({
        custom: guides.custom.map(guide => guide.id === id ? { ...guide, positionMm } : guide),
    })

    return (
        <Popover>
            <PopoverTrigger
                title="Guías e imán" aria-label="Guías e imán"
                className={cn('inline-flex size-7 items-center justify-center rounded-md text-slate-600 hover:bg-indigo-50 hover:text-primary', guides.visible && 'bg-indigo-100 text-indigo-700')}
            >
                <Ruler className="size-4" />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-60 gap-3 text-xs">
                <label className="flex items-center justify-between gap-2">
                    Mostrar guías
                    <input type="checkbox" className="size-4" checked={guides.visible} onChange={event => onChange({ visible: event.target.checked })} />
                </label>
                <label className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5"><Magnet className="size-3.5" /> Imán al mover</span>
                    <input type="checkbox" className="size-4" checked={guides.snap} onChange={event => onChange({ snap: event.target.checked })} />
                </label>
                <label className="flex items-center justify-between gap-2">
                    Margen (mm)
                    <input
                        type="number" min={0} step={0.5} className={inputClass} value={guides.marginMm}
                        onChange={event => onChange({ marginMm: Math.max(0, Number(event.target.value) || 0) })}
                    />
                </label>
                {guides.custom.map(guide => (
                    <div key={guide.id} className="flex items-center justify-between gap-1">
                        <label className="flex flex-1 items-center justify-between gap-2">
                            {guide.axis === 'x' ? 'Vertical (mm)' : 'Horizontal (mm)'}
                            <input
                                type="number" min={0} step={0.5} className={inputClass} value={guide.positionMm}
                                onChange={event => moveGuide(guide.id, Math.max(0, Number(event.target.value) || 0))}
                            />
                        </label>
                        <IconButton label="Quitar guía" className="w-6" onClick={() => onChange({ custom: guides.custom.filter(item => item.id !== guide.id) })}><X /></IconButton>
                    </div>
                ))}
                <div className="grid grid-cols-2 gap-2">
                    <Button type="button" variant="outline" size="xs" onClick={() => addGuide('x')}>+ Vertical</Button>
                    <Button type="button" variant="outline" size="xs" onClick={() => addGuide('y')}>+ Horizontal</Button>
                </div>
                <p className="text-[11px] text-slate-500">Las guías no se imprimen. Alt al mover desactiva el imán.</p>
            </PopoverContent>
        </Popover>
    )
}
