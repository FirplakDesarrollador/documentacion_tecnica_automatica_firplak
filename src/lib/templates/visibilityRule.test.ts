import assert from 'node:assert/strict'
import test from 'node:test'
import { filterVisibleElements, isElementVisible, readVisibilityRule, type VisibilityOperator } from './visibilityRule'

const product: Record<string, string> = { rh: 'RH', canto: 'Canto 1.5 mm', width_cm: '60', special_label: '', assembled_flag: 'true', zone_home: 'BAÑO' }
const resolve = (field: string) => product[field] ?? ''
const visible = (field: string, operator: VisibilityOperator, value?: string) => isElementVisible({ visibleWhen: { field, operator, value } }, resolve)

test('sin regla o con regla incompleta, el elemento se muestra', () => {
    assert.equal(isElementVisible({ type: 'text' }, resolve), true)
    assert.equal(isElementVisible({ visibleWhen: { field: '', operator: 'equals', value: 'x' } }, resolve), true)
    assert.equal(isElementVisible({ visibleWhen: { field: 'rh', operator: 'equals', value: ' ' } }, resolve), true)
    assert.equal(isElementVisible({ visibleWhen: { field: 'rh', operator: 'inventado' } }, resolve), true)
    assert.equal(readVisibilityRule(null), null)
})

test('compara sin distinguir mayúsculas ni tildes', () => {
    assert.equal(visible('rh', 'equals', 'rh'), true)
    assert.equal(visible('zone_home', 'equals', 'bano'), true)
    assert.equal(visible('rh', 'not_equals', 'RH'), false)
    assert.equal(visible('canto', 'contains', '1.5'), true)
})

test('reconoce vacíos, números y sí/no', () => {
    assert.equal(visible('special_label', 'has_value'), false)
    assert.equal(visible('no_existe', 'is_empty'), true)
    assert.equal(visible('width_cm', 'equals', '60.0'), true)
    assert.equal(visible('width_cm', 'greater_than', '59,5'), true)
    assert.equal(visible('width_cm', 'less_than', '60'), false)
    assert.equal(visible('rh', 'greater_than', '5'), false)
    assert.equal(visible('assembled_flag', 'equals', 'Sí'), true)
})

test('sin reglas devuelve la misma lista', () => {
    const elements = [{ id: 'a' }, { id: 'b' }]
    assert.equal(filterVisibleElements(elements, resolve), elements)
})

test('ocultar una fila oculta también sus iconos', () => {
    const elements = [
        { id: 'icono', groupId: 'fila' },
        { id: 'fila', visibleWhen: { field: 'special_label', operator: 'has_value' } },
        { id: 'texto' },
    ]
    assert.deepEqual(filterVisibleElements(elements, resolve).map(element => element.id), ['texto'])
})
