/**
 * Operaciones puras sobre la lista de elementos de una plantilla.
 * El orden de la lista es el orden de las capas: el último queda al frente.
 *
 * `groupId` es la fila automática de iconos (la exportación la acomoda sola).
 * `layoutGroupId` y `locked` solo existen para el editor: no cambian posiciones
 * y la exportación los ignora.
 */

export type LayoutElement = {
    id: string
    type: string
    x: number
    y: number
    width: number
    height: number
    groupId?: string
    layoutGroupId?: string
    locked?: boolean
}

export type LayerMove = 'front' | 'forward' | 'backward' | 'back'

function includesRowChildren<T extends LayoutElement>(elements: T[], ids: string[]): Set<string> {
    const selected = new Set(ids)
    return new Set(elements.filter(el => selected.has(el.id) || (el.groupId && selected.has(el.groupId))).map(el => el.id))
}

/** Seleccionar un elemento agrupado selecciona a todo su grupo. */
export function expandToLayoutGroups<T extends LayoutElement>(elements: T[], ids: string[]): string[] {
    const selected = new Set(ids)
    const groups = new Set(elements.filter(el => selected.has(el.id) && el.layoutGroupId).map(el => el.layoutGroupId))
    return elements.filter(el => selected.has(el.id) || (el.layoutGroupId && groups.has(el.layoutGroupId))).map(el => el.id)
}

export function removeElements<T extends LayoutElement>(elements: T[], ids: string[]): T[] {
    const unlocked = ids.filter(id => !elements.find(el => el.id === id)?.locked)
    const removed = includesRowChildren(elements, unlocked)
    return elements.filter(el => !removed.has(el.id))
}

/** Elementos a copiar, con los iconos que viven dentro de una fila automática. */
export function collectForCopy<T extends LayoutElement>(elements: T[], ids: string[]): T[] {
    const copied = includesRowChildren(elements, ids)
    return elements.filter(el => copied.has(el.id))
}

/** Copias independientes: ids nuevos y grupos propios. */
export function cloneElements<T extends LayoutElement>(source: T[], offset: number, createId: () => string): T[] {
    const ids = new Map(source.map(el => [el.id, createId()]))
    const groups = new Map(source.flatMap(el => el.layoutGroupId ? [el.layoutGroupId] : []).map(id => [id, createId()]))
    return source.map(el => ({
        ...el,
        id: ids.get(el.id) as string,
        x: el.x + offset,
        y: el.y + offset,
        ...(el.groupId ? { groupId: ids.get(el.groupId) } : {}),
        ...(el.layoutGroupId ? { layoutGroupId: groups.get(el.layoutGroupId) } : {}),
    }))
}

export function setLayoutGroup<T extends LayoutElement>(elements: T[], ids: string[], layoutGroupId: string | undefined): T[] {
    const selected = new Set(ids)
    return elements.map(el => {
        if (!selected.has(el.id) || el.groupId) return el
        const next = { ...el }
        if (layoutGroupId) next.layoutGroupId = layoutGroupId
        else delete next.layoutGroupId
        return next
    })
}

export function moveLayers<T extends LayoutElement>(elements: T[], ids: string[], move: LayerMove): T[] {
    const selected = new Set(ids)
    const moving = elements.filter(el => selected.has(el.id))
    if (moving.length === 0) return elements
    const rest = elements.filter(el => !selected.has(el.id))
    if (move === 'front') return [...rest, ...moving]
    if (move === 'back') return [...moving, ...rest]

    // Los iconos dentro de una fila no son capas visibles: se saltan al contar posiciones.
    const next = [...elements]
    const isRoot = (el: T) => !el.groupId
    const order = move === 'forward' ? [...next.keys()].reverse() : [...next.keys()]
    const direction = move === 'forward' ? 1 : -1
    order.forEach(index => {
        if (!selected.has(next[index].id)) return
        let target = index + direction
        while (next[target] && !isRoot(next[target])) target += direction
        if (!next[target] || selected.has(next[target].id)) return
        const [item] = next.splice(index, 1)
        next.splice(target, 0, item)
    })
    return next
}

export function sameGeometry<T extends LayoutElement>(left: T[], right: T[]): boolean {
    return left.length === right.length && left.every((el, index) => {
        const other = right[index]
        return el.id === other.id && el.x === other.x && el.y === other.y && el.width === other.width && el.height === other.height
    })
}

export type SnapLine = { axis: 'x' | 'y'; position: number }
export type Box = Pick<LayoutElement, 'x' | 'y' | 'width' | 'height'>

export function getBounds(boxes: Box[]): Box {
    const x = Math.min(...boxes.map(box => box.x))
    const y = Math.min(...boxes.map(box => box.y))
    return {
        x,
        y,
        width: Math.max(...boxes.map(box => box.x + box.width)) - x,
        height: Math.max(...boxes.map(box => box.y + box.height)) - y,
    }
}

/** Líneas a las que puede pegarse un elemento: bordes y centros de los demás. */
export function getElementSnapLines(boxes: Box[]): SnapLine[] {
    return boxes.flatMap(box => [
        ...[box.x, box.x + box.width / 2, box.x + box.width].map(position => ({ axis: 'x' as const, position })),
        ...[box.y, box.y + box.height / 2, box.y + box.height].map(position => ({ axis: 'y' as const, position })),
    ])
}

/** Imán al cambiar de tamaño: solo se pegan los bordes que se están arrastrando. */
export function snapResize(box: Box, handle: string, dx: number, dy: number, lines: SnapLine[], threshold: number): { dx: number; dy: number; guides: SnapLine[] } {
    const snapEdge = (axis: 'x' | 'y', edge: number | null) => {
        if (edge === null) return null
        return lines.filter(line => line.axis === axis)
            .map(line => ({ line, delta: line.position - edge }))
            .filter(candidate => Math.abs(candidate.delta) <= threshold)
            .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta))[0] ?? null
    }
    const x = snapEdge('x', handle.includes('e') ? box.x + box.width + dx : handle.includes('w') ? box.x + dx : null)
    const y = snapEdge('y', handle.includes('s') ? box.y + box.height + dy : handle.includes('n') ? box.y + dy : null)
    return {
        dx: dx + (x?.delta ?? 0),
        dy: dy + (y?.delta ?? 0),
        guides: [x?.line, y?.line].filter((line): line is SnapLine => Boolean(line)),
    }
}

export function snapBox(box: Box, lines: SnapLine[], threshold: number): { dx: number; dy: number; guides: SnapLine[] } {
    const snapAxis = (axis: 'x' | 'y', start: number, size: number) => {
        const best = lines.filter(line => line.axis === axis)
            .flatMap(line => [start, start + size / 2, start + size].map(anchor => ({ line, delta: line.position - anchor })))
            .filter(candidate => Math.abs(candidate.delta) <= threshold)
            .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta))[0]
        return best ?? null
    }
    const x = snapAxis('x', box.x, box.width)
    const y = snapAxis('y', box.y, box.height)
    return { dx: x?.delta ?? 0, dy: y?.delta ?? 0, guides: [x?.line, y?.line].filter((line): line is SnapLine => Boolean(line)) }
}

export type Alignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'

/**
 * Bloques que se alinean o distribuyen: un grupo se mueve entero, sin deshacer su acomodo.
 * Si lo seleccionado es un único grupo, se ordenan sus elementos entre sí.
 */
function getLayoutUnits<T extends LayoutElement>(elements: T[], ids: string[]): T[][] {
    const selected = elements.filter(el => ids.includes(el.id))
    const units = new Map<string, T[]>()
    selected.forEach(el => {
        const key = el.layoutGroupId ?? el.id
        units.set(key, [...(units.get(key) ?? []), el])
    })
    return units.size > 1 ? [...units.values()] : selected.map(el => [el])
}

function moveUnits<T extends LayoutElement>(elements: T[], moves: { unit: T[]; dx: number; dy: number }[]): T[] {
    const offsets = new Map(moves.flatMap(({ unit, dx, dy }) => (
        unit.some(el => el.locked) ? [] : unit.map(el => [el.id, { dx, dy }] as const)
    )))
    return elements.map(el => {
        const offset = offsets.get(el.id)
        return offset ? { ...el, x: Math.round(el.x + offset.dx), y: Math.round(el.y + offset.dy) } : el
    })
}

/** Alinea lo seleccionado entre sí o, si se indica, contra un elemento de referencia que no se mueve. */
export function alignElements<T extends LayoutElement>(elements: T[], ids: string[], alignment: Alignment, referenceId?: string | null): T[] {
    const units = getLayoutUnits(elements, ids)
    if (units.length < 2) return elements
    const referenceUnit = units.find(unit => unit.some(el => el.id === referenceId))
    const target = getBounds(referenceUnit ?? units.flat())

    return moveUnits(elements, units.filter(unit => unit !== referenceUnit).map(unit => {
        const box = getBounds(unit)
        const dx = alignment === 'left' ? target.x - box.x
            : alignment === 'center' ? target.x + target.width / 2 - (box.x + box.width / 2)
                : alignment === 'right' ? target.x + target.width - (box.x + box.width) : 0
        const dy = alignment === 'top' ? target.y - box.y
            : alignment === 'middle' ? target.y + target.height / 2 - (box.y + box.height / 2)
                : alignment === 'bottom' ? target.y + target.height - (box.y + box.height) : 0
        return { unit, dx, dy }
    }))
}

/** Reparte el espacio por igual entre tres o más bloques; los de los extremos no se mueven. */
export function distributeElements<T extends LayoutElement>(elements: T[], ids: string[], axis: 'x' | 'y'): T[] {
    const size = axis === 'x' ? 'width' : 'height'
    const units = getLayoutUnits(elements, ids)
        .map(unit => ({ unit, box: getBounds(unit) }))
        .sort((a, b) => a.box[axis] - b.box[axis])
    if (units.length < 3) return elements

    const first = units[0].box
    const last = units[units.length - 1].box
    const occupied = units.reduce((sum, { box }) => sum + box[size], 0)
    const gap = (last[axis] + last[size] - first[axis] - occupied) / (units.length - 1)
    let position = first[axis]
    const moves = units.map(({ unit, box }) => {
        const delta = position - box[axis]
        position += box[size] + gap
        return { unit, dx: axis === 'x' ? delta : 0, dy: axis === 'y' ? delta : 0 }
    })
    return moveUnits(elements, moves.slice(1, -1))
}

/** Elementos que toca un recuadro. Omite bloqueados y fondos que encierran todo el recuadro. */
export function getElementsInArea<T extends LayoutElement>(elements: T[], area: Box): string[] {
    const right = area.x + area.width
    const bottom = area.y + area.height
    const touched = elements.filter(el => (
        !el.groupId && !el.locked
        && el.x < right && el.x + el.width > area.x && el.y < bottom && el.y + el.height > area.y
        && !(el.x <= area.x && el.y <= area.y && el.x + el.width >= right && el.y + el.height >= bottom)
    ))
    return expandToLayoutGroups(elements, touched.map(el => el.id))
}
