import assert from 'node:assert/strict'
import test from 'node:test'
import { getCatalogFamilyCode } from './itemFamilyCode'
import { parseSkuComplete } from '../massImport/sku'

test('quita el prefijo de venta y el de compra', () => {
    assert.equal(getCatalogFamilyCode('VCOC01'), 'COC01')
    assert.equal(getCatalogFamilyCode('VBAN31'), 'BAN31')
    assert.equal(getCatalogFamilyCode('CQUA01'), 'QUA01')
    assert.equal(getCatalogFamilyCode('cqua01'), 'qua01')
})

test('no le quita la C a una familia que empieza por C', () => {
    assert.equal(getCatalogFamilyCode('COC01'), 'COC01')
    assert.equal(getCatalogFamilyCode('CCOC01'), 'COC01')
})

test('la carga masiva conserva el código completo de compra', () => {
    const parsed = parseSkuComplete('CQUA01-0104-000-0000')
    assert.equal(parsed.family_code, 'QUA01')
    assert.equal(parsed.sku_base, 'CQUA01-0104-000')
    assert.equal(parsed.sku_complete, 'CQUA01-0104-000-0000')
})
