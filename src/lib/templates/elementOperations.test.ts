import assert from 'node:assert/strict'
import test from 'node:test'
import {
    alignElements, distributeElements, getElementsInArea,
    cloneElements, collectForCopy, expandToLayoutGroups, moveLayers, removeElements, setLayoutGroup, getElementSnapLines, snapBox, snapResize, type LayoutElement,
} from './elementOperations'

const box = (id: string, extra: Partial<LayoutElement> = {}): LayoutElement => ({ id, type: 'text', x: 10, y: 20, width: 30, height: 40, ...extra })
const ids = (elements: LayoutElement[]) => elements.map(el => el.id).join('')
const counter = () => {
    let next = 0
    return () => `n${next++}`
}

test('eliminar una fila elimina también sus iconos', () => {
    assert.equal(ids(removeElements([box('a'), box('b', { groupId: 'f' }), box('f', { type: 'icon_group' })], ['f'])), 'a')
})

test('un elemento bloqueado no se elimina', () => {
    assert.equal(ids(removeElements([box('a', { locked: true }), box('b')], ['a', 'b'])), 'a')
})

test('duplicar una fila copia sus iconos dentro de la copia', () => {
    const source = [box('b', { groupId: 'f' }), box('f', { type: 'icon_group' })]
    const copies = cloneElements(collectForCopy(source, ['f']), 10, counter())
    assert.equal(copies.length, 2)
    assert.equal(copies[0].groupId, copies[1].id)
})

test('agrupar no mueve ni cambia el tamaño de nada', () => {
    const source = [box('a'), box('b', { x: 77, y: 5 })]
    const grouped = setLayoutGroup(source, ['a', 'b'], 'g')
    assert.deepEqual(grouped.map(({ x, y, width, height }) => [x, y, width, height]), source.map(({ x, y, width, height }) => [x, y, width, height]))
    assert.deepEqual(expandToLayoutGroups(grouped, ['a']), ['a', 'b'])
    assert.deepEqual(setLayoutGroup(grouped, ['a', 'b'], undefined), source)
})

test('las copias de un grupo no quedan unidas al original', () => {
    const copies = cloneElements([box('a', { layoutGroupId: 'g' }), box('b', { layoutGroupId: 'g' })], 0, counter())
    assert.notEqual(copies[0].layoutGroupId, 'g')
    assert.equal(copies[0].layoutGroupId, copies[1].layoutGroupId)
})

test('mover capas', () => {
    const source = [box('a'), box('b'), box('c'), box('d')]
    assert.equal(ids(moveLayers(source, ['b'], 'front')), 'acdb')
    assert.equal(ids(moveLayers(source, ['c'], 'back')), 'cabd')
    assert.equal(ids(moveLayers(source, ['b'], 'forward')), 'acbd')
    assert.equal(ids(moveLayers(source, ['b', 'c'], 'forward')), 'adbc')
    assert.equal(ids(moveLayers(source, ['b', 'c'], 'backward')), 'bcad')
    assert.equal(ids(moveLayers(source, ['d'], 'forward')), 'abcd')
})

test('el imán acerca al borde más próximo y respeta la distancia máxima', () => {
    const lines = [{ axis: 'x' as const, position: 12 }, { axis: 'y' as const, position: 200 }]
    const result = snapBox(box('a'), lines, 4)
    assert.equal(result.dx, 2)
    assert.equal(result.dy, 0)
    assert.equal(result.guides.length, 1)
})

test('al cambiar de tamaño solo se pega el borde arrastrado', () => {
    const box = { x: 60, y: 10, width: 120, height: 40 }
    const lines = getElementSnapLines([{ x: 40, y: 100, width: 200, height: 20 }])
    const snapped = snapResize(box, 'e', 57, 48, lines, 6)
    assert.equal(box.x + box.width + snapped.dx, 240)
    assert.equal(snapped.dy, 48)
    assert.deepEqual(snapResize(box, 'e', 30, 0, lines, 6), { dx: 30, dy: 0, guides: [] })
})

test('alinear con referencia: la referencia no se mueve y los grupos conservan su acomodo', () => {
    const elements = [
        box('a', { x: 100 }),
        box('b', { x: 10, layoutGroupId: 'g' }), box('c', { x: 50, layoutGroupId: 'g' }),
        box('d', { x: 5, locked: true }),
    ]
    assert.deepEqual(alignElements(elements, ['a', 'b', 'c', 'd'], 'left', 'a').map(el => el.x), [100, 100, 140, 5])
    assert.deepEqual(alignElements(elements, ['a', 'b', 'c'], 'left').map(el => el.x), [10, 10, 50, 5])
    assert.deepEqual(alignElements(elements, ['b', 'c'], 'left').map(el => el.x), [100, 10, 10, 5])
    assert.equal(alignElements(elements, ['a'], 'left'), elements)
})

test('distribuir deja espacios iguales', () => {
    const elements = [box('a', { x: 0 }), box('b', { x: 35 }), box('c', { x: 120 })]
    assert.deepEqual(distributeElements(elements, ['a', 'b', 'c'], 'x').map(el => el.x), [0, 60, 120])
})

test('el recuadro elige lo que toca, sin fondos ni bloqueados', () => {
    const elements = [
        box('f', { x: 0, y: 0, width: 400, height: 400 }), box('a', { x: 50, y: 50 }), box('b', { x: 200, y: 200 }),
        box('c', { x: 60, y: 60, locked: true }), box('i', { x: 60, y: 60, groupId: 'x' }),
        box('g', { x: 70, y: 70, layoutGroupId: 'g' }), box('h', { x: 300, y: 300, layoutGroupId: 'g' }),
    ]
    assert.deepEqual(getElementsInArea(elements, { x: 40, y: 40, width: 35, height: 35 }), ['a', 'g', 'h'])
})
