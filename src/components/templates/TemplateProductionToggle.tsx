'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { setTemplateProductionEnabledAction } from '@/app/templates/actions'
import { cn } from '@/lib/utils'

/** Enciende o apaga la plantilla para operarios en /print. */
export function TemplateProductionToggle({ id, enabled }: { id: string; enabled: boolean }) {
    const [pending, setPending] = useState(false)
    const [optimisticEnabled, setOptimisticEnabled] = useState<boolean | null>(null)
    const isEnabled = optimisticEnabled ?? enabled

    async function toggle() {
        const next = !isEnabled
        setPending(true)
        setOptimisticEnabled(next)
        const res = await setTemplateProductionEnabledAction(id, next)
        setPending(false)

        if (res.success) {
            toast.success(next ? 'Plantilla habilitada para producción' : 'Plantilla oculta para producción')
        } else {
            setOptimisticEnabled(null)
            toast.error('No se pudo cambiar el estado: ' + res.error)
        }
    }

    return (
        <button
            type="button"
            role="switch"
            aria-checked={isEnabled}
            onClick={toggle}
            disabled={pending}
            title={isEnabled ? 'Visible para operarios en Impresión' : 'Solo administradores y diseñadores la ven'}
            className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-tight disabled:opacity-60"
        >
            <span
                className={cn(
                    'relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors',
                    isEnabled ? 'bg-emerald-500' : 'bg-slate-300'
                )}
            >
                <span
                    className={cn(
                        'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform',
                        isEnabled ? 'translate-x-4' : 'translate-x-0.5'
                    )}
                />
            </span>
            <span className={isEnabled ? 'text-emerald-700' : 'text-slate-400'}>
                {pending ? <Loader2 className="h-3 w-3 animate-spin" /> : isEnabled ? 'Producción' : 'Borrador'}
            </span>
        </button>
    )
}
