BEGIN;
CREATE OR REPLACE FUNCTION public.portus_is_caramelo_family(p_name text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$ SELECT coalesce(lower(trim(p_name)) ~ '^(caramelo$|corpal([[:space:]]|$)|naturcor([[:space:]]|$))',false) $$;
CREATE OR REPLACE FUNCTION public.portus_caramelo_new_batch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM products WHERE id=NEW.product_id AND public.portus_is_caramelo_family(name)) THEN
 INSERT INTO caramelo_batch_stages(batch_id) VALUES (NEW.id) ON CONFLICT (batch_id) DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
-- Existing open production lots enter the new workflow; old readings remain unassigned.
INSERT INTO caramelo_batch_stages(batch_id)
SELECT b.id FROM batches b JOIN products p ON p.id=b.product_id
WHERE b.status='open' AND NOT b.completed AND NOT b.production_closed AND public.portus_is_caramelo_family(p.name)
ON CONFLICT (batch_id) DO NOTHING;
COMMIT;
