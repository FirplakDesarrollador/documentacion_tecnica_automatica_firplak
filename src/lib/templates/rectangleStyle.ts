import type { CSSProperties } from 'react'

export interface RectangleAppearance {
    backgroundColor?: string
    fillEnabled?: boolean
    outlineEnabled?: boolean
    outlineColor?: string
    borderWidth?: number
    borderStyle?: 'solid' | 'dashed' | 'dotted'
}

export function getRectangleStyle(element: RectangleAppearance): CSSProperties {
    return {
        boxSizing: 'border-box',
        backgroundColor: element.fillEnabled === false ? 'transparent' : (element.backgroundColor || '#000000'),
        border: element.outlineEnabled ? `${element.borderWidth ?? 1}px ${element.borderStyle || 'solid'} ${element.outlineColor || '#000000'}` : 'none',
    }
}
