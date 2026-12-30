import assert from 'node:assert/strict'
import test from 'node:test'
import {
    canSeeDraftPrintTemplates,
    describeLabelLayout,
    getCatalogTargetIdForScope,
    intersectPrintCandidates,
    isPrintableDocumentType,
    normalizePrintApplicability,
    normalizePrintDocumentType,
    PRINT_DOCUMENT_TYPES,
    rankCoreTemplatesForRecord,
    rankDatasetTemplates,
    resolveEffectivePrintTemplateId,
    scorePrintApplicability,
    type PrintTemplateCandidateSource,
} from './printDocumentSelection'

const firplakMueble = {
    id: 'sku-1',
    familia_code: 'BAN05',
    product_type: 'MUEBLE',
    use_destination: 'LAVAMANOS',
    manufacturing_process: 'MUEBLES NACIONAL',
    ref_code: 'BAN05-0001',
    reference_id: 'ref-1',
    version_id: 'ver-1',
    private_label_client_name: null,
}

const firplakTapa = { ...firplakMueble, id: 'sku-2', familia_code: 'BAN31', product_type: 'TAPA VESSEL', ref_code: 'BAN31-0001' }
const dacquaMueble = { ...firplakMueble, id: 'sku-3', private_label_client_name: 'D-ACQUA' }

const template = (id: string, overrides: Partial<PrintTemplateCandidateSource> = {}): PrintTemplateCandidateSource => ({
    id,
    name: id,
    brand_scope: 'firplak',
    private_label_client_name: null,
    print_applicability: {},
    is_print_default: false,
    production_enabled: true,
    ...overrides,
})

test('tech sheets are valid documents but never printable', () => {
    assert.equal(normalizePrintDocumentType('tech_sheet'), 'tech_sheet')
    assert.deepEqual(PRINT_DOCUMENT_TYPES.filter(isPrintableDocumentType), ['label', 'instruction', 'manual'])
    assert.equal(isPrintableDocumentType(normalizePrintDocumentType(null)), true)
})

test('normalizes applicability from JSON strings, comma lists and casing', () => {
    assert.deepEqual(normalizePrintApplicability('{"family_codes":["ban05"," BAN12 ","ban05"]}'), {
        family_codes: ['BAN05', 'BAN12'],
        product_types: [],
        use_destinations: [],
        manufacturing_processes: [],
        label_layouts: [],
        reference_codes: [],
    })
    assert.deepEqual(normalizePrintApplicability({ product_types: 'mueble, tapa vessel' }).product_types, ['MUEBLE', 'TAPA VESSEL'])
    assert.deepEqual(normalizePrintApplicability(null).family_codes, [])
})

test('every non-empty rule must match and specificity adds up', () => {
    const rules = normalizePrintApplicability({ family_codes: ['BAN05'], product_types: ['MUEBLE'] })
    const facts = {
        familyCode: 'BAN05',
        productType: 'MUEBLE',
        useDestination: 'LAVAMANOS',
        manufacturingProcess: 'MUEBLES NACIONAL',
        labelLayout: '',
        referenceCode: 'X',
        privateLabelClientName: '',
    }
    assert.equal(scorePrintApplicability(rules, facts, 'label'), 9)
    assert.equal(scorePrintApplicability(rules, { ...facts, productType: 'TAPA VESSEL' }, 'label'), null)
    assert.equal(scorePrintApplicability(normalizePrintApplicability({}), facts, 'label'), 0)
})

test('brand scope separates Firplak and private label templates', () => {
    const templates = [
        template('firplak-label'),
        template('dacqua-label', { brand_scope: 'private_label', private_label_client_name: 'D-ACQUA' }),
    ]
    assert.deepEqual(rankCoreTemplatesForRecord(templates, firplakMueble), ['firplak-label'])
    assert.deepEqual(rankCoreTemplatesForRecord(templates, dacquaMueble), ['dacqua-label'])
})

test('the most specific rule wins and non matching templates disappear', () => {
    const templates = [
        template('generic'),
        template('muebles', { print_applicability: { product_types: ['MUEBLE'] } }),
        template('tapas', { print_applicability: { product_types: ['TAPA VESSEL'] } }),
    ]
    assert.deepEqual(rankCoreTemplatesForRecord(templates, firplakMueble), ['muebles', 'generic'])
    assert.deepEqual(rankCoreTemplatesForRecord(templates, firplakTapa), ['tapas', 'generic'])
})

test('default flag breaks ties before production state and name', () => {
    const templates = [
        template('a-draft', { production_enabled: false }),
        template('b-prod'),
        template('c-default', { is_print_default: true }),
    ]
    assert.deepEqual(rankCoreTemplatesForRecord(templates, firplakMueble), ['c-default', 'b-prod', 'a-draft'])
    assert.deepEqual(rankDatasetTemplates(templates), ['c-default', 'b-prod', 'a-draft'])
})

test('selection keeps only templates shared by every selected record', () => {
    const compatible = intersectPrintCandidates([['a', 'b', 'c'], ['c', 'b'], ['b', 'c', 'd']])
    assert.deepEqual(compatible, ['b', 'c'])
    assert.equal(resolveEffectivePrintTemplateId(compatible, null), 'b')
    assert.equal(resolveEffectivePrintTemplateId(compatible, 'c'), 'c')
    assert.equal(resolveEffectivePrintTemplateId(compatible, 'a'), 'b')
    assert.equal(resolveEffectivePrintTemplateId([], 'a'), null)
})

test('a SKU row resolves the catalog target for higher scope templates', () => {
    assert.equal(getCatalogTargetIdForScope('sku', firplakMueble), 'sku-1')
    assert.equal(getCatalogTargetIdForScope('version', firplakMueble), 'ver-1')
    assert.equal(getCatalogTargetIdForScope('reference', firplakMueble), 'ref-1')
    assert.equal(getCatalogTargetIdForScope('family', firplakMueble), 'BAN05')
    assert.equal(getCatalogTargetIdForScope('sku', { id: 'r', catalog_scope: 'reference', catalog_target_id: 'r' }), null)
})

test('only admins and template designers see draft templates', () => {
    assert.equal(canSeeDraftPrintTemplates({ isAdmin: true, permissions: [] }), true)
    assert.equal(canSeeDraftPrintTemplates({ isAdmin: false, permissions: ['module:templates'] }), true)
    assert.equal(canSeeDraftPrintTemplates({ isAdmin: false, permissions: ['module:print'] }), false)
    assert.equal(canSeeDraftPrintTemplates(null), false)
})

test('D-ACQUA splits marble and furniture labels by manufacturing process; contingency label stays as option', () => {
    const dacqua = { brand_scope: 'private_label', private_label_client_name: 'D-ACQUA' }
    const templates = [
        template('cod-desc', dacqua),
        template('ms', { ...dacqua, print_applicability: { manufacturing_processes: ['MÁRMOL SINTÉTICO'] } }),
        template('mble', { ...dacqua, print_applicability: { manufacturing_processes: ['MUEBLES NACIONAL', 'MUEBLES EXTERIOR'] } }),
    ]
    const dacquaMarble = { ...dacquaMueble, product_type: 'LAVARROPAS', manufacturing_process: 'MÁRMOL SINTÉTICO' }
    assert.deepEqual(rankCoreTemplatesForRecord(templates, dacquaMueble), ['mble', 'cod-desc'])
    assert.deepEqual(rankCoreTemplatesForRecord(templates, dacquaMarble), ['ms', 'cod-desc'])
})

test('label layout keys normalize decimals and drop incomplete layouts', () => {
    assert.deepEqual(normalizePrintApplicability({ label_layouts: ['2:35,0/65', '2:35/65', '3:30/40', 'x'] }).label_layouts, ['2:35/65'])
    assert.equal(describeLabelLayout('3:30/40/30'), '3 franjas: 30 / 40 / 30 mm')
})

test('labels match the exact panel layout of the reference in both directions', () => {
    const marble = { ...firplakMueble, product_type: 'LAVARROPAS', manufacturing_process: 'MÁRMOL SINTÉTICO' }
    const withLayout = (top: number, bottom: number) => ({
        ...marble,
        effective_attrs: { label_panel_count: 2, label_panel_top_mm: top, label_panel_center_mm: null, label_panel_bottom_mm: bottom },
    })
    const templates = [
        template('ms-generic', { print_applicability: { manufacturing_processes: ['MÁRMOL SINTÉTICO'] } }),
        template('ms-35-65', { print_applicability: { manufacturing_processes: ['MÁRMOL SINTÉTICO'], label_layouts: ['2:35/65'] } }),
        template('ms-60-40', { print_applicability: { manufacturing_processes: ['MÁRMOL SINTÉTICO'], label_layouts: ['2:60/40'] } }),
    ]
    assert.deepEqual(rankCoreTemplatesForRecord(templates, withLayout(35, 65)), ['ms-35-65'])
    assert.deepEqual(rankCoreTemplatesForRecord(templates, withLayout(60, 40)), ['ms-60-40'])
    assert.deepEqual(rankCoreTemplatesForRecord(templates, withLayout(40, 60)), [])
    assert.deepEqual(rankCoreTemplatesForRecord(templates, marble), ['ms-generic'])
})

test('panel layout only constrains labels, not other document types', () => {
    const marble = {
        ...firplakMueble,
        manufacturing_process: 'MÁRMOL SINTÉTICO',
        ref_attrs: { label_panel_count: 1, label_panel_top_mm: 100 },
    }
    const templates = [template('instructivo', { document_type: 'instruction', print_applicability: { label_layouts: ['2:35/65'] } })]
    assert.deepEqual(rankCoreTemplatesForRecord(templates, marble), ['instructivo'])
})
