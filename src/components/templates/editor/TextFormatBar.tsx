'use client'

import type { ReactNode } from 'react'
import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, RemoveFormatting, Underline } from 'lucide-react'
import type { FormatUpdate, TextFormatState, TextProp } from '@/lib/templates/richTextFormatting'
import { cn } from '@/lib/utils'
import { IconButton, NumberStepper, ToolDivider } from './EditorControls'

const LINE_HEIGHT_ICON = (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11 6h10M11 12h10M11 18h10M5 5v14M2.5 7.5 5 5l2.5 2.5M2.5 16.5 5 19l2.5-2.5" />
    </svg>
)
const LETTER_SPACING_ICON = (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m7 13 5-10 5 10M8.8 9.5h6.4M3 19h18M5.5 16.5 3 19l2.5 2.5M18.5 16.5 21 19l-2.5 2.5" />
    </svg>
)

const clamp = (value: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, value)) * 1000) / 1000

export type ApplyFormat = <K extends TextProp>(prop: K, update: FormatUpdate<K>, options?: { focus?: boolean }) => void

type TextFormatBarProps = {
    format: TextFormatState
    weights: { value: string; label: string }[]
    onFormat: ApplyFormat
    onClear: () => void
    /** Opciones del selector de variables; sin ellas no se muestra. */
    variableOptions?: ReactNode
    onInsertVariable?: (key: string) => void
    /** Las variables sueltas no admiten subrayado parcial. */
    showUnderline?: boolean
    minFontSize?: number
    className?: string
}

/** Barra de formato. Sus clics no quitan la selección del texto que se está editando. */
export function TextFormatBar({
    format, weights, onFormat, onClear, variableOptions, onInsertVariable, showUnderline = true, minFontSize = 5, className,
}: TextFormatBarProps) {
    const isBold = Number(format.fontWeight) >= 600
    const keepSelection = (event: React.MouseEvent) => event.preventDefault()
    const weightIsListed = weights.some(weight => weight.value === format.fontWeight)

    return (
        <div data-text-tools className={cn('flex flex-wrap items-center gap-0.5', className)} role="toolbar" aria-label="Formato del texto">
            <NumberStepper
                label="Tamaño de letra (pt)" value={format.fontSize} mixed={format.mixedFontSize}
                step={0.5} min={minFontSize} max={200} decimals={2}
                onStep={delta => onFormat('fontSize', current => clamp(current + delta, minFontSize, 200))}
                onCommit={(value, focus) => onFormat('fontSize', () => value, { focus })}
            />
            <select
                title="Grosor de letra" aria-label="Grosor de letra"
                className="h-7 w-20 rounded-md border border-slate-200 bg-white px-1 text-xs"
                value={format.fontWeight}
                onChange={event => onFormat('fontWeight', () => event.target.value)}
            >
                {!weightIsListed && <option value={format.fontWeight}>{format.fontWeight}</option>}
                {weights.map(weight => <option key={weight.value} value={weight.value}>{weight.label}</option>)}
            </select>
            <IconButton label="Negrita (Ctrl+B)" active={isBold} onMouseDown={keepSelection} onClick={() => onFormat('fontWeight', () => isBold ? '400' : '700')}><Bold /></IconButton>
            <IconButton label="Cursiva (Ctrl+I)" active={format.fontStyle === 'italic'} onMouseDown={keepSelection} onClick={() => onFormat('fontStyle', () => format.fontStyle === 'italic' ? 'normal' : 'italic')}><Italic /></IconButton>
            {showUnderline && (
                <IconButton label="Subrayado (Ctrl+U)" active={format.underline} onMouseDown={keepSelection} onClick={() => onFormat('underline', () => !format.underline)}><Underline /></IconButton>
            )}
            <ToolDivider />
            <IconButton label="Alinear a la izquierda" active={format.textAlign === 'left'} onMouseDown={keepSelection} onClick={() => onFormat('textAlign', () => 'left')}><AlignLeft /></IconButton>
            <IconButton label="Centrar" active={format.textAlign === 'center'} onMouseDown={keepSelection} onClick={() => onFormat('textAlign', () => 'center')}><AlignCenter /></IconButton>
            <IconButton label="Alinear a la derecha" active={format.textAlign === 'right'} onMouseDown={keepSelection} onClick={() => onFormat('textAlign', () => 'right')}><AlignRight /></IconButton>
            <ToolDivider />
            <NumberStepper
                label="Interlineado" icon={LINE_HEIGHT_ICON} value={format.lineHeight}
                step={0.05} min={0.4} max={4} decimals={2}
                onStep={delta => onFormat('lineHeight', current => clamp(current + delta, 0.4, 4))}
                onCommit={(value, focus) => onFormat('lineHeight', () => value, { focus })}
            />
            <NumberStepper
                label="Kerning, espacio entre letras (em)" icon={LETTER_SPACING_ICON} value={format.letterSpacing}
                step={0.01} min={-0.3} max={2} decimals={3}
                onStep={delta => onFormat('letterSpacing', current => clamp(current + delta, -0.3, 2))}
                onCommit={(value, focus) => onFormat('letterSpacing', () => value, { focus })}
            />
            <IconButton label="Quitar formato" onMouseDown={keepSelection} onClick={onClear}><RemoveFormatting /></IconButton>
            {variableOptions && onInsertVariable && (
                <select
                    title="Insertar variable" aria-label="Insertar variable"
                    className="h-7 w-24 rounded-md border border-slate-200 bg-white px-1 text-xs"
                    value=""
                    onChange={event => onInsertVariable(event.target.value)}
                >
                    <option value="" disabled>+ Variable</option>
                    {variableOptions}
                </select>
            )}
        </div>
    )
}
