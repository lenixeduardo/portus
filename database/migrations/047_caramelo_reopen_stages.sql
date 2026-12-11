BEGIN;

-- Use the same family and initial stage as the new-batch trigger.
CREATE TRIGGER trg_portus_caramelo_reopen_batch
AFTER UPDATE OF status ON public.batches
FOR EACH ROW
WHEN (OLD.status = 'closed' AND NEW.status = 'open')
EXECUTE FUNCTION public.portus_caramelo_new_batch();

-- Repair open lots already reopened before this migration.
INSERT INTO public.caramelo_batch_stages (batch_id)
SELECT b.id
  FROM public.batches b
  JOIN public.products p ON p.id = b.product_id
 WHERE b.status = 'open' AND NOT b.completed AND NOT b.production_closed
   AND public.portus_is_caramelo_family(p.name)
ON CONFLICT (batch_id) DO NOTHING;

COMMIT;
