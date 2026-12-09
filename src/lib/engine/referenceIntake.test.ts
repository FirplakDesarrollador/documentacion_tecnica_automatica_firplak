import assert from 'node:assert/strict'
import test from 'node:test'
import {
    buildIntakePatches, defineIntakeFields, hasPackagingProfile, readIntakeFields, usesMarbleIntake,
    withoutFurnitureFields, type ReferenceIntakeContext,
} from './referenceIntake'

const newVersa: ReferenceIntakeContext = {
    familyExists: true,
    referenceExists: false,
    isMarble: true,
    stackingMax: null,
    schema: defineIntakeFields([], { flange: 'required', panels: 'optional' }),
    referenceAttrs: {},
    versionAttrs: {},
}

const versaInputs = {
    packaging_flange_height_mm: '70',
    label_panel_count: '2',
    label_panel_top_mm: '35',
    label_panel_bottom_mm: '65',
}

test('the Versa saves the physical flange and label panels as separate numbers', () => {
    const { referencePatch, versionPatch } = buildIntakePatches(newVersa, {
        packagingScope: 'reference', values: versaInputs,
    })
    assert.deepEqual(referencePatch, {
        packaging_flange_height_mm: 70,
        label_panel_count: 2,
        label_panel_top_mm: 35,
        label_panel_center_mm: null,
        label_panel_bottom_mm: 65,
    })
    assert.deepEqual(versionPatch, {})
})

test('an existing reference keeps its packaging when another version inherits it', () => {
    const { referencePatch } = buildIntakePatches(newVersa, { values: versaInputs })
    const dac = { ...newVersa, referenceExists: true, referenceAttrs: referencePatch }
    const saved = buildIntakePatches(dac, { packagingScope: 'inherit', values: versaInputs })
    assert.deepEqual(saved.referencePatch, {})
    assert.deepEqual(saved.versionPatch, {})
})

test('a two-panel version masks the middle panel of a three-panel reference', () => {
    const dac = {
        ...newVersa,
        referenceExists: true,
        referenceAttrs: { ...versaInputs, label_panel_count: 3, label_panel_center_mm: 75 },
    }
    const { referencePatch, versionPatch } = buildIntakePatches(dac, {
        packagingScope: 'version', values: { ...versaInputs, packaging_flange_height_mm: '58,5' },
    })
    assert.deepEqual(referencePatch, {})
    assert.equal(versionPatch.packaging_flange_height_mm, 58.5)
    assert.equal(versionPatch.label_panel_center_mm, null)
    assert.equal(dac.referenceAttrs.label_panel_center_mm, 75)
})

test('missing or invalid measures and a version override before the reference are rejected', () => {
    assert.throws(() => buildIntakePatches(newVersa, { values: { ...versaInputs, packaging_flange_height_mm: '0' } }), /mayor que cero/)
    assert.throws(() => buildIntakePatches(newVersa, { values: { ...versaInputs, label_panel_count: '3' } }), /todas las franjas/)
    for (const invalid of ['0', '4', '1.5']) {
        assert.throws(() => buildIntakePatches(newVersa, { values: { ...versaInputs, label_panel_count: invalid } }), /mayor que cero|1, 2 o 3/)
    }
    assert.throws(() => buildIntakePatches(newVersa, { packagingScope: 'version', values: versaInputs }), /primero/)
})

test('one panel saves its height and masks lower and middle panels', () => {
    const { referencePatch } = buildIntakePatches(newVersa, {
        values: { ...versaInputs, label_panel_count: '1', label_panel_top_mm: '100', label_panel_center_mm: '20' },
    })
    assert.equal(referencePatch.label_panel_count, 1)
    assert.equal(referencePatch.label_panel_top_mm, 100)
    assert.equal(referencePatch.label_panel_center_mm, null)
    assert.equal(referencePatch.label_panel_bottom_mm, null)
})

test('family fields validate data types and leave legacy furniture fields out of marble defaults', () => {
    assert.equal(usesMarbleIntake('MUEBLE', 'MUEBLES NACIONAL'), false)
    assert.equal(usesMarbleIntake('MESÓN', 'MÁRMOL SINTÉTICO'), true)
    assert.deepEqual(withoutFurnitureFields({ rh: 'RH', door_color_text: 'NA', stacking_max: 15 }), { stacking_max: 15 })
    const drafts = [{ key: 'tiene_perforacion', label: 'Perforación', type: 'boolean', required: true }]
    const schema = readIntakeFields(defineIntakeFields(drafts))
    const { referencePatch } = buildIntakePatches({ ...newVersa, schema }, { values: { tiene_perforacion: 'false' } })
    assert.deepEqual(referencePatch, { tiene_perforacion: false })
    assert.throws(() => defineIntakeFields([{ ...drafts[0], key: 'height_cm' }]), /reservada/)
})

test('a family activates only the packaging fields chosen at creation, regardless of material', () => {
    const context = { ...newVersa, familyExists: false, schema: {} }
    const marbleWithoutPackaging = buildIntakePatches(context, {}, { manufacturing_process: 'MÁRMOL SINTÉTICO' })
    assert.deepEqual(marbleWithoutPackaging.newSchema, {})
    assert.deepEqual(marbleWithoutPackaging.referencePatch, {})

    const flangeOnly = { product_type: 'LAVAMANOS', packagingSettings: { flange: 'required', panels: 'off' } }
    const flange = buildIntakePatches(context, { values: versaInputs }, flangeOnly)
    assert.deepEqual(Object.keys(flange.newSchema ?? {}), ['packaging_flange_height_mm'])
    assert.deepEqual(flange.referencePatch, { packaging_flange_height_mm: 70 })

    const panelsOnly = { product_type: 'MESÓN', packagingSettings: { flange: 'off', panels: 'required' } }
    assert.throws(() => buildIntakePatches(context, {}, panelsOnly), /cantidad de franjas/)
    const panels = buildIntakePatches(context, { values: versaInputs }, panelsOnly)
    const savedSchema = readIntakeFields(panels.newSchema)
    assert.ok(!Object.hasOwn(savedSchema, 'packaging_flange_height_mm'))
    assert.ok(hasPackagingProfile(savedSchema, panels.referencePatch))
    assert.equal(panels.referencePatch.label_panel_count, 2)
})
