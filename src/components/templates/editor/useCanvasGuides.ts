import { useCallback, useMemo, useSyncExternalStore } from 'react'

export type CustomGuide = { id: string; axis: 'x' | 'y'; positionMm: number }

/** Ayudas visuales del editor. Viven en este navegador y nunca se imprimen. */
export type CanvasGuides = {
    visible: boolean
    marginMm: number
    snap: boolean
    custom: CustomGuide[]
}

const DEFAULT_GUIDES: CanvasGuides = { visible: true, marginMm: 5, snap: true, custom: [] }
const CHANGE_EVENT = 'template-canvas-guides'

function parseGuides(raw: string | null): CanvasGuides {
    if (!raw) return DEFAULT_GUIDES
    try {
        const stored = JSON.parse(raw) as Partial<CanvasGuides>
        return {
            visible: stored.visible !== false,
            snap: stored.snap !== false,
            marginMm: typeof stored.marginMm === 'number' && stored.marginMm >= 0 ? stored.marginMm : DEFAULT_GUIDES.marginMm,
            custom: Array.isArray(stored.custom)
                ? stored.custom.filter(guide => (guide.axis === 'x' || guide.axis === 'y') && Number.isFinite(guide.positionMm))
                : [],
        }
    } catch {
        return DEFAULT_GUIDES
    }
}

function subscribe(onChange: () => void) {
    window.addEventListener(CHANGE_EVENT, onChange)
    window.addEventListener('storage', onChange)
    return () => {
        window.removeEventListener(CHANGE_EVENT, onChange)
        window.removeEventListener('storage', onChange)
    }
}

export function useCanvasGuides(templateId: string) {
    const key = `template-guides:${templateId}`
    const raw = useSyncExternalStore(subscribe, () => window.localStorage.getItem(key), () => null)
    const guides = useMemo(() => parseGuides(raw), [raw])
    const updateGuides = useCallback((changes: Partial<CanvasGuides>) => {
        const current = parseGuides(window.localStorage.getItem(key))
        window.localStorage.setItem(key, JSON.stringify({ ...current, ...changes }))
        window.dispatchEvent(new Event(CHANGE_EVENT))
    }, [key])
    return [guides, updateGuides] as const
}
