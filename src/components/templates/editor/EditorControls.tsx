'use client'

import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const HOLD_DELAY_MS = 350
const HOLD_REPEAT_MS = 90

type IconButtonProps = Omit<ComponentProps<typeof Button>, 'size' | 'variant' | 'title'> & {
    label: string
    active?: boolean
}

/** Botón de solo icono: el nombre aparece al pasar el cursor. */
export function IconButton({ label, active = false, className, ...props }: IconButtonProps) {
    return (
        <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title={label}
            aria-label={label}
            className={cn('[&_svg:not([class*=size-])]:size-4', active && 'bg-indigo-100 text-indigo-700', className)}
            {...props}
        />
    )
}

export function ToolDivider() {
    return <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-slate-200" />
}

type NumberStepperProps = {
    label: string
    icon?: ReactNode
    value: number
    /** Hay varios valores en la selección: la casilla se muestra vacía. */
    mixed?: boolean
    step: number
    min: number
    max: number
    decimals: number
    onStep: (delta: number) => void
    /** `keepFocus` es falso cuando la persona ya hizo clic en otra parte. */
    onCommit: (value: number, keepFocus: boolean) => void
}

/** Casilla numérica compacta con botones. Mantener presionado repite. */
export function NumberStepper({ label, icon, value, mixed = false, step, min, max, decimals, onStep, onCommit }: NumberStepperProps) {
    const [draft, setDraft] = useState<string | null>(null)
    const timerRef = useRef<number | undefined>(undefined)
    const onStepRef = useRef(onStep)

    useEffect(() => {
        onStepRef.current = onStep
    })
    useEffect(() => () => window.clearTimeout(timerRef.current), [])

    const startHold = (delta: number) => {
        const repeat = () => {
            onStepRef.current(delta)
            timerRef.current = window.setTimeout(repeat, HOLD_REPEAT_MS)
        }
        onStepRef.current(delta)
        timerRef.current = window.setTimeout(repeat, HOLD_DELAY_MS)
        window.addEventListener('pointerup', () => window.clearTimeout(timerRef.current), { once: true })
        window.addEventListener('pointercancel', () => window.clearTimeout(timerRef.current), { once: true })
    }

    const commit = (keepFocus: boolean) => {
        if (draft === null) return
        setDraft(null)
        const parsed = Number.parseFloat(draft.replace(',', '.'))
        if (!Number.isFinite(parsed)) return
        const next = Math.min(max, Math.max(min, parsed))
        if (mixed || next !== value) onCommit(next, keepFocus)
    }

    const stepButton = (delta: number, name: string, Icon: typeof Plus) => (
        <button
            type="button"
            title={`${name} ${label.toLowerCase()}`}
            aria-label={`${name} ${label.toLowerCase()}`}
            className="flex h-full w-5 items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            onMouseDown={event => event.preventDefault()}
            onPointerDown={event => { if (event.button === 0) startHold(delta) }}
            onKeyDown={event => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                onStep(delta)
            }}
        >
            <Icon className="size-3" />
        </button>
    )

    return (
        <div className="flex h-7 shrink-0 items-center overflow-hidden rounded-md border border-slate-200 bg-white" title={label}>
            {icon && <span aria-hidden="true" className="flex pl-1.5 text-slate-500 [&_svg]:size-3.5">{icon}</span>}
            {stepButton(-step, 'Reducir', Minus)}
            <input
                type="text"
                inputMode="decimal"
                aria-label={label}
                placeholder="–"
                value={draft ?? (mixed ? '' : String(Number(value.toFixed(decimals))))}
                className="h-full w-9 bg-transparent text-center text-xs outline-none"
                onFocus={event => {
                    setDraft(event.target.value)
                    event.target.select()
                }}
                onChange={event => setDraft(event.target.value)}
                onBlur={() => commit(false)}
                onKeyDown={event => {
                    if (event.key === 'Enter') {
                        event.preventDefault()
                        commit(true)
                    } else if (event.key === 'Escape') {
                        event.stopPropagation()
                        setDraft(null)
                    }
                }}
            />
            {stepButton(step, 'Aumentar', Plus)}
        </div>
    )
}
