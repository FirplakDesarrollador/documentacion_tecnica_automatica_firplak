'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'

export type ContextAction = {
    label: string
    icon: ReactNode
    shortcut?: string
    onSelect: () => void
    danger?: boolean
    startsGroup?: boolean
}

type CanvasContextMenuProps = {
    position: { x: number; y: number }
    actions: ContextAction[]
    onClose: () => void
}

export function CanvasContextMenu({ position, actions, onClose }: CanvasContextMenuProps) {
    const menuRef = useRef<HTMLDivElement>(null)
    const [placement, setPlacement] = useState(position)

    useLayoutEffect(() => {
        const menu = menuRef.current
        if (!menu) return
        const rect = menu.getBoundingClientRect()
        setPlacement({
            x: Math.max(8, Math.min(position.x, window.innerWidth - rect.width - 8)),
            y: Math.max(8, Math.min(position.y, window.innerHeight - rect.height - 8)),
        })
        menu.querySelector('button')?.focus({ preventScroll: true })
    }, [position])

    useEffect(() => {
        const handlePointerDown = (event: PointerEvent) => {
            if (!menuRef.current?.contains(event.target as Node)) onClose()
        }
        document.addEventListener('pointerdown', handlePointerDown, true)
        window.addEventListener('blur', onClose)
        window.addEventListener('resize', onClose)
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown, true)
            window.removeEventListener('blur', onClose)
            window.removeEventListener('resize', onClose)
        }
    }, [onClose])

    return createPortal(
        <div
            ref={menuRef}
            role="menu"
            className="fixed z-50 min-w-52 rounded-lg border border-slate-200 bg-white p-1 shadow-premium"
            style={{ left: placement.x, top: placement.y }}
            onContextMenu={event => event.preventDefault()}
            onKeyDown={event => {
                event.stopPropagation()
                if (event.key === 'Escape') onClose()
                if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
                event.preventDefault()
                const items = Array.from(event.currentTarget.querySelectorAll('button'))
                const index = items.indexOf(document.activeElement as HTMLButtonElement)
                items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
            }}
        >
            {actions.map(action => (
                <button
                    key={action.label}
                    type="button"
                    role="menuitem"
                    className={cn(
                        'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-indigo-50 focus:bg-indigo-50 [&_svg]:size-3.5',
                        action.danger ? 'text-red-600' : 'text-slate-700',
                        action.startsGroup && 'mt-1 border-t border-slate-100',
                    )}
                    onClick={() => {
                        onClose()
                        action.onSelect()
                    }}
                >
                    {action.icon}
                    <span className="flex-1">{action.label}</span>
                    {action.shortcut && <span className="text-[10px] text-slate-400">{action.shortcut}</span>}
                </button>
            ))}
        </div>,
        document.body,
    )
}
