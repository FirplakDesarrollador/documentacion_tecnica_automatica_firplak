'use client'

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, type CSSProperties, type Ref } from 'react'
import { cn } from '@/lib/utils'
import {
    clearSelection,
    contentLength,
    createVariableNode,
    formatSelection,
    loadContent,
    lockVariables,
    offsetsToRange,
    rangeToOffsets,
    readFormat,
    serializeContent,
    simplifyContent,
    type FormatUpdate,
    type TextFormat,
    type TextFormatState,
    type TextOffsets,
    type TextProp,
} from '@/lib/templates/richTextFormatting'

const MAX_TEXT_HISTORY = 100
const TYPING_GROUP_MS = 600
/** Diferencia en píxeles que se considera "se ve igual". */
const SAME_LAYOUT_TOLERANCE = 0.02
const SHRUNK_BASE_RATIO = 0.7

type Snapshot = { html: string; offsets: TextOffsets }

export type RichTextHandle = {
    format: <K extends TextProp>(prop: K, update: FormatUpdate<K>, options?: { focus?: boolean }) => void
    clearFormat: () => void
    insertVariable: (key: string) => void
    contains: (node: Node | null) => boolean
}

function measureText(root: HTMLElement): number[] {
    const origin = root.getBoundingClientRect()
    const range = document.createRange()
    const length = contentLength(root)
    const step = Math.max(1, Math.floor(length / 400))
    const layout = [origin.height, origin.top]
    for (let start = 0; start < length; start += step) {
        const position = offsetsToRange(root, { start, end: Math.min(length, start + 1) })
        range.setStart(position.startContainer, position.startOffset)
        range.setEnd(position.endContainer, position.endOffset)
        const rect = range.getBoundingClientRect()
        layout.push(rect.left, rect.top, rect.width, rect.height)
    }
    return layout
}

/**
 * Posición de cada letra, para comparar antes y después. Se mide también con la letra base
 * reducida, porque al desbordarse un texto la etiqueta la encoge sola.
 */
function getTextLayout(root: HTMLElement, base: TextFormat): number[] {
    const layout = measureText(root)
    const ownSize = root.style.fontSize
    root.style.fontSize = `${base.fontSize * SHRUNK_BASE_RATIO}pt`
    layout.push(...measureText(root))
    root.style.fontSize = ownSize
    return layout
}

/**
 * Quita el formato basura acumulado por el editor anterior, solo si el texto queda
 * en la misma posición. Si algo se movería, deja el contenido como estaba.
 */
function simplifyIfIdentical(root: HTMLElement, base: TextFormat) {
    const original = root.innerHTML
    const before = getTextLayout(root, base)
    for (const sizeOnParagraph of [true, false]) {
        simplifyContent(root, base, sizeOnParagraph)
        const after = getTextLayout(root, base)
        const isIdentical = root.innerHTML.length < original.length
            && before.length === after.length
            && before.every((value, index) => Math.abs(value - after[index]) <= SAME_LAYOUT_TOLERANCE)
        if (isIdentical) return
        root.innerHTML = original
    }
}

type RichTextSurfaceProps = {
    handleRef: Ref<RichTextHandle>
    content: string
    base: TextFormat
    onChange: (content: string) => void
    onFormatChange: (format: TextFormatState) => void
    /** Esc: termina la edición. */
    onFinish?: () => void
    /** Empieza con el cursor puesto y todo el texto seleccionado. */
    autoFocus?: boolean
    ariaLabel: string
    className?: string
    style?: CSSProperties
}

/**
 * Caja de escritura de texto con formato. La usan el lienzo y la leyenda de los iconos.
 * React no controla su contenido: solo lo recarga cuando cambia desde afuera.
 */
export function RichTextSurface({
    handleRef, content, base, onChange, onFormatChange, onFinish, autoFocus = false, ariaLabel, className, style,
}: RichTextSurfaceProps) {
    const rootRef = useRef<HTMLDivElement>(null)
    const emittedRef = useRef<string | null>(null)
    const offsetsRef = useRef<TextOffsets>({ start: 0, end: 0 })
    const historyRef = useRef<{ items: Snapshot[]; index: number; kind: string; time: number }>({ items: [], index: 0, kind: '', time: 0 })
    const latestRef = useRef({ base, onChange, onFormatChange })

    useLayoutEffect(() => {
        latestRef.current = { base, onChange, onFormatChange }
    })

    const reportFormat = useCallback(() => {
        const root = rootRef.current
        if (root) latestRef.current.onFormatChange(readFormat(root, offsetsRef.current, latestRef.current.base))
    }, [])

    const restoreSelection = useCallback(() => {
        const root = rootRef.current
        const selection = window.getSelection()
        if (!root || !selection) return
        selection.removeAllRanges()
        selection.addRange(offsetsToRange(root, offsetsRef.current))
    }, [])

    useLayoutEffect(() => {
        const root = rootRef.current
        if (!root || content === emittedRef.current) return
        loadContent(root, content)
        simplifyIfIdentical(root, latestRef.current.base)
        lockVariables(root)
        emittedRef.current = content
        offsetsRef.current = { start: 0, end: contentLength(root) }
        historyRef.current = { items: [{ html: root.innerHTML, offsets: offsetsRef.current }], index: 0, kind: '', time: 0 }
        reportFormat()
    }, [content, reportFormat])

    useLayoutEffect(() => {
        if (!autoFocus) return
        rootRef.current?.focus({ preventScroll: true })
        restoreSelection()
    }, [autoFocus, restoreSelection])

    useEffect(() => {
        const handleSelectionChange = () => {
            const root = rootRef.current
            const selection = window.getSelection()
            if (!root || document.activeElement !== root || !selection?.rangeCount) return
            const range = selection.getRangeAt(0)
            if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return
            offsetsRef.current = rangeToOffsets(root, range)
            reportFormat()
        }
        document.addEventListener('selectionchange', handleSelectionChange)
        return () => document.removeEventListener('selectionchange', handleSelectionChange)
    }, [reportFormat])

    const emit = useCallback(() => {
        const root = rootRef.current
        if (!root) return
        const next = serializeContent(root)
        if (next === emittedRef.current) return
        emittedRef.current = next
        latestRef.current.onChange(next)
    }, [])

    const record = useCallback((kind: string) => {
        const root = rootRef.current
        if (!root) return
        const history = historyRef.current
        const now = Date.now()
        const snapshot = { html: root.innerHTML, offsets: offsetsRef.current }
        const continues = kind !== '' && kind === history.kind && now - history.time < TYPING_GROUP_MS && history.index > 0
        const kept = history.items.slice(0, continues ? history.index : history.index + 1)
        const items = [...kept, snapshot].slice(-MAX_TEXT_HISTORY)
        historyRef.current = { items, index: items.length - 1, kind, time: now }
    }, [])

    const stepHistory = (direction: -1 | 1) => {
        const root = rootRef.current
        const history = historyRef.current
        const snapshot = history.items[history.index + direction]
        if (!root || !snapshot) return
        historyRef.current = { ...history, index: history.index + direction, kind: '' }
        root.innerHTML = snapshot.html
        offsetsRef.current = snapshot.offsets
        restoreSelection()
        emit()
        reportFormat()
    }

    const applyChange = useCallback((kind: string, change: (root: HTMLElement) => void, focus: boolean) => {
        const root = rootRef.current
        if (!root) return
        change(root)
        record(kind)
        if (focus) root.focus({ preventScroll: true })
        if (document.activeElement === root) restoreSelection()
        emit()
        reportFormat()
    }, [emit, record, reportFormat, restoreSelection])

    const format = useCallback<RichTextHandle['format']>((prop, update, options) => {
        applyChange(`format:${prop}`, root => formatSelection(root, offsetsRef.current, latestRef.current.base, prop, update), options?.focus ?? true)
    }, [applyChange])

    useImperativeHandle(handleRef, () => ({
        format,
        clearFormat: () => applyChange('', root => clearSelection(root, offsetsRef.current, latestRef.current.base), true),
        insertVariable: (key) => applyChange('', root => {
            const range = offsetsToRange(root, offsetsRef.current)
            range.deleteContents()
            const variable = createVariableNode(document, key)
            // Los espacios de ancho cero permiten poner el cursor junto a la variable.
            const after = document.createTextNode('\u200B')
            range.insertNode(after)
            range.insertNode(variable)
            range.insertNode(document.createTextNode('\u200B'))
            range.setStartAfter(after)
            range.collapse(true)
            offsetsRef.current = rangeToOffsets(root, range)
            lockVariables(root)
        }, true),
        contains: (node) => Boolean(rootRef.current?.contains(node)),
    }), [applyChange, format])

    return (
        <div
            ref={rootRef}
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={ariaLabel}
            spellCheck={false}
            className={cn('outline-none', className)}
            // El navegador parte las líneas distinto en modo escritura; así coincide con lo impreso.
            style={{ lineBreak: 'auto', overflowWrap: 'normal', ...style }}
            onInput={() => {
                const root = rootRef.current
                const selection = window.getSelection()
                if (root && selection?.rangeCount) offsetsRef.current = rangeToOffsets(root, selection.getRangeAt(0))
                record('typing')
                emit()
            }}
            onPaste={(event) => {
                event.preventDefault()
                document.execCommand('insertText', false, event.clipboardData.getData('text/plain'))
            }}
            onDrop={(event) => event.preventDefault()}
            onKeyDown={(event) => {
                if (event.key === 'Escape' && onFinish) {
                    event.preventDefault()
                    event.stopPropagation()
                    onFinish()
                    return
                }
                if (!(event.ctrlKey || event.metaKey) || event.altKey) return
                const key = event.key.toLowerCase()
                const toggles: Record<string, () => void> = {
                    z: () => stepHistory(event.shiftKey ? 1 : -1),
                    y: () => stepHistory(1),
                    b: () => format('fontWeight', current => Number(current) >= 600 ? '400' : '700'),
                    i: () => format('fontStyle', current => current === 'italic' ? 'normal' : 'italic'),
                    u: () => format('underline', current => !current),
                }
                if (!toggles[key]) return
                event.preventDefault()
                toggles[key]()
            }}
        />
    )
}
