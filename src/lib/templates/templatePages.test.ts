import assert from 'node:assert/strict'
import test from 'node:test'
import { moveLayers } from './elementOperations'
import { getPageElements, getTemplatePageCount, placeOnPage, updatePageElements } from './templatePages'

const box = { type: 'text', x: 0, y: 0, width: 10, height: 10 }
const single = [{ id: 'a', ...box }, { id: 'b', ...box }]
const double: (typeof box & { id: string, pageNumber?: number, groupId?: string })[] = [
    { id: 'a', ...box },
    { id: 'x', ...box, pageNumber: 2 },
    { id: 'b', ...box },
    { id: 'y', ...box, pageNumber: 2 },
]
const ids = (elements: { id: string }[]) => elements.map(element => element.id)

test('una plantilla sin hoja 2 conserva la misma lista y tiene una hoja', () => {
    assert.equal(getPageElements(single, 1), single)
    assert.deepEqual(getPageElements(single, 2), [])
    assert.equal(getTemplatePageCount(single), 1)
    assert.equal(getTemplatePageCount([]), 1)
})

test('separa los elementos de cada hoja', () => {
    assert.deepEqual(ids(getPageElements(double, 1)), ['a', 'b'])
    assert.deepEqual(ids(getPageElements(double, 2)), ['x', 'y'])
    assert.equal(getTemplatePageCount(double), 2)
})

test('un valor de hoja desconocido queda en la hoja 1', () => {
    assert.equal(getTemplatePageCount([{ pageNumber: 3 }, { pageNumber: '2' }, { pageNumber: null }]), 1)
})

test('los iconos siguen la hoja de su fila', () => {
    const row = [{ id: 'fila', ...box, pageNumber: 2 }, { id: 'icono', ...box, groupId: 'fila' }]
    assert.deepEqual(ids(getPageElements(row, 2)), ['fila', 'icono'])
    assert.deepEqual(getPageElements(row, 1), [])
})

test('la hoja 1 se guarda sin el campo', () => {
    assert.deepEqual(placeOnPage({ id: 'a' }, 2), { id: 'a', pageNumber: 2 })
    assert.equal('pageNumber' in placeOnPage({ id: 'a', pageNumber: 2 }, 1), false)
})

test('mover una capa salta los elementos de la otra hoja', () => {
    const moved = updatePageElements(double, 1, page => moveLayers(page, ['a'], 'forward'))
    assert.deepEqual(ids(getPageElements(moved, 1)), ['b', 'a'])
    assert.deepEqual(ids(getPageElements(moved, 2)), ['x', 'y'])
    assert.deepEqual(ids(updatePageElements(single, 1, page => moveLayers(page, ['a'], 'forward'))), ['b', 'a'])
})
