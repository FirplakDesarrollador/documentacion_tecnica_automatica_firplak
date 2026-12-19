'use client'

import type { MouseEvent, ReactNode } from 'react'
import {
    Barcode, Box, ChevronDown, ChevronUp, Filter, Group, Image as ImageIcon, LayoutGrid, Lock, LockOpen, Minus, QrCode, Square, Type,
} from 'lucide-react'
import type { LayerMove, LayoutElement } from '@/lib/templates/elementOperations'
import { readVisibilityRule } from '@/lib/templates/visibilityRule'
import { cn } from '@/lib/utils'
import { IconButton } from './EditorControls'

const LAYER_TYPES: Record<string, { label: string; icon: ReactNode }> = {
    text: { label: 'Texto', icon: <Type /> },
    dynamic_text: { label: 'Variable', icon: <Box /> },
    image: { label: 'Imagen', icon: <ImageIcon /> },
    dynamic_image: { label: 'Icono variable', icon: <ImageIcon /> },
    icon_group: { label: 'Fila de iconos', icon: <LayoutGrid /> },
    barcode: { label: 'Código de barras', icon: <Barcode /> },
    document_qr: { label: 'QR', icon: <QrCode /> },
    dashed_line: { label: 'Línea', icon: <Minus /> },
    rectangle: { label: 'Rectángulo', icon: <Square /> },
    box: { label: 'Caja', icon: <Square /> },
}

type Layer = LayoutElement & { content?: string; dataField?: string }

export function getLayerTypeLabel(type: string): string {
    return LAYER_TYPES[type]?.label ?? type
}

function getLayerName(layer: Layer, imageNames: Map<string, string>): string {
    if (layer.type === 'image') return imageNames.get(layer.content || '') || layer.content || getLayerTypeLabel(layer.type)
    const text = (layer.content || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|\u200B/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
    if (layer.type === 'text') return text || getLayerTypeLabel(layer.type)
    return layer.dataField ? `${getLayerTypeLabel(layer.type)}: ${layer.dataField}` : getLayerTypeLabel(layer.type)
}

type LayersPanelProps = {
    elements: Layer[]
    selectedIds: string[]
    /** Nombre visible de cada recurso, por id. */
    imageNames: Map<string, string>
    onSelect: (id: string, event: MouseEvent) => void
    onMove: (id: string, move: LayerMove) => void
    onToggleLock: (id: string) => void
}

/** Lista de capas: la primera es la que queda al frente. */
export function LayersPanel({ elements, selectedIds, imageNames, onSelect, onMove, onToggleLock }: LayersPanelProps) {
    const layers = elements.filter(el => !el.groupId).reverse()
    if (layers.length === 0) return <p className="py-6 text-center text-xs text-slate-500">La plantilla no tiene elementos.</p>

    return (
        <ul className="-mx-1" aria-label="Capas, de adelante hacia atrás">
            {layers.map((layer, index) => {
                const isSelected = selectedIds.includes(layer.id)
                return (
                    <li key={layer.id} className={cn('group flex items-center gap-1 rounded-md pl-1.5 pr-0.5', isSelected ? 'bg-indigo-100' : 'hover:bg-slate-100')}>
                        <button
                            type="button"
                            className="flex h-8 min-w-0 flex-1 items-center gap-2 text-left text-xs text-slate-700 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-slate-500"
                            title={getLayerName(layer, imageNames)}
                            aria-pressed={isSelected}
                            onClick={event => onSelect(layer.id, event)}
                        >
                            {LAYER_TYPES[layer.type]?.icon ?? <Box />}
                            <span className="truncate">{getLayerName(layer, imageNames)}</span>
                            {layer.layoutGroupId && <Group aria-label="Agrupado" />}
                            {readVisibilityRule(layer) && <Filter aria-label="Con condición de visibilidad" />}
                        </button>
                        <span className={cn('flex', !isSelected && 'opacity-0 focus-within:opacity-100 group-hover:opacity-100')}>
                            <IconButton label="Subir capa" className="w-5" disabled={index === 0} onClick={() => onMove(layer.id, 'forward')}><ChevronUp /></IconButton>
                            <IconButton label="Bajar capa" className="w-5" disabled={index === layers.length - 1} onClick={() => onMove(layer.id, 'backward')}><ChevronDown /></IconButton>
                        </span>
                        <IconButton
                            label={layer.locked ? 'Desbloquear' : 'Bloquear'}
                            className={cn('w-6', !layer.locked && !isSelected && 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100')}
                            onClick={() => onToggleLock(layer.id)}
                        >
                            {layer.locked ? <Lock /> : <LockOpen />}
                        </IconButton>
                    </li>
                )
            })}
        </ul>
    )
}
