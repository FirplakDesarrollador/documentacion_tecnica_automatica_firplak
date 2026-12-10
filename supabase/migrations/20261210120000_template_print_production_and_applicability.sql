-- Impresión productiva guiada por producto.
-- El operario elige tipo de documento y busca el registro; la plantilla se resuelve sola.
-- Se usan columnas en la tabla existente: los tres atributos pertenecen a la plantilla.

ALTER TABLE public.plantillas_doc_tec
  ADD COLUMN IF NOT EXISTS production_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS print_applicability jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS is_print_default boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.plantillas_doc_tec.production_enabled IS
  'Visible en /print para operarios. Apagada: solo administradores y diseñadores la ven.';
COMMENT ON COLUMN public.plantillas_doc_tec.print_applicability IS
  'Reglas "aplica a" para Core: {family_codes, product_types, use_destinations, reference_codes}. Vacío = todo el alcance de marca.';
COMMENT ON COLUMN public.plantillas_doc_tec.is_print_default IS
  'Desempate en /print cuando varias plantillas del mismo tipo aplican con la misma especificidad.';

-- Plantillas de formato carta/grande aún en pruebas: quedan apagadas para producción.
UPDATE public.plantillas_doc_tec
SET document_type = 'instruction'
WHERE id = 'edb60ed8-9df7-489d-9acf-990cec0b7f1c';

UPDATE public.plantillas_doc_tec
SET document_type = 'tech_sheet'
WHERE id IN (
  '84ed17a8-c200-4a0b-97a8-1efccbf2d7df',
  '70f52ea4-d8b6-45fa-bf49-b1e8ee820938',
  '10e7f195-85a1-4329-a94c-fcc0f60e73c9',
  '49d5eacc-3f05-408d-a081-f7315c99b087'
);

-- Las etiquetas ya usadas en planta conservan su visibilidad productiva.
UPDATE public.plantillas_doc_tec
SET production_enabled = true
WHERE active = true
  AND document_type = 'label';

ALTER TABLE public.plantillas_doc_tec
  DROP CONSTRAINT IF EXISTS plantillas_doc_tec_document_type_check;
ALTER TABLE public.plantillas_doc_tec
  ADD CONSTRAINT plantillas_doc_tec_document_type_check
  CHECK (document_type = ANY (ARRAY['label'::text, 'instruction'::text, 'tech_sheet'::text, 'manual'::text]));

ALTER TABLE public.plantillas_doc_tec
  DROP CONSTRAINT IF EXISTS plantillas_doc_tec_print_applicability_check;
ALTER TABLE public.plantillas_doc_tec
  ADD CONSTRAINT plantillas_doc_tec_print_applicability_check
  CHECK (jsonb_typeof(print_applicability) = 'object');
