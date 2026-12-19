import assert from 'node:assert/strict'
import test from 'node:test'

// El módulo solo necesita que existan; la prueba no se conecta a la base de datos.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'prueba'
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'prueba'
const loadModule = () => import('./longestPreview')

const rows = [
    { code: 'A', final_name_es: 'Mueble corto', color_name: 'Blanco artico', rh: 'RH', canto_puertas: 'NA' },
    { code: 'BB', final_name_es: 'Mueble con un nombre mucho mas largo', color_name: 'Taroa', rh: 'NA', canto_puertas: 'CANTO 1.5 MM' },
]

test('toma el valor más largo de cada variable aunque sean de productos distintos', async () => {
    const { buildLongestPreview, composeLongestPreview, COMPOSITE_PREVIEW_KEY, getPreviewFields } = await loadModule()
    const elements = [
        { type: 'text', content: '{final_name_es} {color_name}' },
        { type: 'dynamic_image', dataField: 'icon_rh', caption: 'RH' },
        { type: 'dynamic_image', dataField: 'icon_canto', caption: '{caption_es}' },
    ]
    const { fields, iconFields } = getPreviewFields(elements)
    assert.deepEqual([...fields].sort(), ['color_name', 'final_name_es'])
    const preview = buildLongestPreview(rows, fields, iconFields)
    assert.ok(preview)
    assert.equal(preview.values.final_name_es, rows[1].final_name_es)
    assert.equal(preview.values.color_name, rows[0].color_name)

    const result = composeLongestPreview(preview.base, preview, { 'Icono RH Fijo': '/rh.png', 'Icono Canto': '/canto.png' })
    assert.equal(result.icon_rh_url, '/rh.png')
    assert.equal(result.icon_canto_url, '/canto.png')
    assert.equal(result.icon_canto_caption_es, 'Canto 1.5 mm')
    assert.equal(result[COMPOSITE_PREVIEW_KEY], true)
    assert.equal(result.partes_texto, 'Caja 2/2')
    assert.equal(buildLongestPreview([...rows, { code: 'C', q_package: '12 CAJAS' }], fields, [])?.values.partes_texto, 'Caja 12/12')
})

test('sin productos no inventa una vista previa', async () => {
    const { buildLongestPreview } = await loadModule()
    assert.equal(buildLongestPreview([], ['code'], []), null)
})
