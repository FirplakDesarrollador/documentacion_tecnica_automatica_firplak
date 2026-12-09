ALTER TABLE public.plantillas_doc_tec
    ADD COLUMN IF NOT EXISTS secondary_font_family text;

ALTER TABLE public.plantillas_doc_tec
    DROP CONSTRAINT IF EXISTS plantillas_doc_tec_template_font_family_check,
    DROP CONSTRAINT IF EXISTS plantillas_doc_tec_secondary_font_family_check;

ALTER TABLE public.plantillas_doc_tec
    ADD CONSTRAINT plantillas_doc_tec_template_font_family_check
        CHECK (template_font_family IN (
            'montserrat', 'lato', 'open_sans', 'roboto', 'poppins', 'orborn', 'mozaic_geo',
            'acumin_variable', 'titillium_web'
        )),
    ADD CONSTRAINT plantillas_doc_tec_secondary_font_family_check
        CHECK (secondary_font_family IN (
            'montserrat', 'lato', 'open_sans', 'roboto', 'poppins', 'orborn', 'mozaic_geo',
            'acumin_variable', 'titillium_web'
        ));
