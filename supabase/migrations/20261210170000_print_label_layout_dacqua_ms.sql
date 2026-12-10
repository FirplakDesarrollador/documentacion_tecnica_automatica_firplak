-- Las etiquetas que se pegan dobladas sobre la pestaña declaran su distribución de franjas
-- (`label_layouts`, clave `franjas:superior/central/inferior` en mm) y solo se cruzan con referencias
-- que tengan exactamente esa distribución en sus atributos de empaque.
-- Es configuración: se mantiene desde /templates > Impresión en producción.

COMMENT ON COLUMN public.plantillas_doc_tec.print_applicability IS
  'Reglas "aplica a" para Core: {family_codes, product_types, use_destinations, manufacturing_processes, label_layouts, reference_codes}. label_layouts solo cuenta en etiquetas. Vacío = todo el alcance de marca.';

-- MS D-ACQUA: banda superior de 35 mm dibujada en la plantilla (140 px a 4 px/mm) + 65 mm inferior.
UPDATE public.plantillas_doc_tec
SET print_applicability = (print_applicability - 'label_panel_counts') || '{"label_layouts": ["2:35/65"]}'::jsonb,
    updated_at = now()
WHERE id = '3b44bb50-299d-404c-b2ff-c478f8d08f8c';
