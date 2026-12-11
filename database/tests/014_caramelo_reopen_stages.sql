\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  operator_id bigint;
  product_id_value bigint;
  batch_id_value bigint;
  unrelated_batch_id bigint;
  staged_batch_id bigint;
  production_id bigint;
  application_id_value bigint;
BEGIN
  SELECT id INTO STRICT production_id FROM sectors WHERE code = 'PRODUCTION';
  SELECT id INTO STRICT application_id_value FROM applications WHERE code = 'PORTUS';
  INSERT INTO users (username, password_hash, display_name, role)
  VALUES ('qa_reopen_stages', 'unused', 'QA Reopen Stages', 'master') RETURNING id INTO operator_id;
  INSERT INTO products (name, created_by)
  VALUES ('QA Reopen Stages', operator_id) RETURNING id INTO product_id_value;

  SELECT id INTO STRICT batch_id_value FROM open_batch(
    product_id_value, 'QA-LEGACY-STAGE', operator_id, application_id_value, production_id, 'A');
  SELECT id INTO STRICT unrelated_batch_id FROM open_batch(
    product_id_value, 'QA-NON-CARAMEL', operator_id, application_id_value, production_id, 'A');
  PERFORM set_batch_completed(batch_id_value, operator_id, application_id_value, production_id, true);
  PERFORM supervisor_finalize_batch(batch_id_value, operator_id, application_id_value, production_id);
  PERFORM set_batch_completed(unrelated_batch_id, operator_id, application_id_value, production_id, true);
  PERFORM supervisor_finalize_batch(unrelated_batch_id, operator_id, application_id_value, production_id);
  PERFORM master_reopen_batch(unrelated_batch_id, operator_id, application_id_value, production_id, 'Reabertura para teste');
  IF EXISTS (SELECT 1 FROM caramelo_batch_stages WHERE batch_id = unrelated_batch_id) THEN
    RAISE EXCEPTION 'O lote de outro produto recebeu etapas de caramelo';
  END IF;

  -- Simula um lote encerrado antes de o produto entrar no fluxo por etapas.
  UPDATE products SET name = 'CORPAL QA Reopen Stages' WHERE id = product_id_value;
  PERFORM master_reopen_batch(batch_id_value, operator_id, application_id_value, production_id, 'Reabertura para teste');
  IF NOT EXISTS (SELECT 1 FROM caramelo_batch_stages
                  WHERE batch_id = batch_id_value AND current_stage = 1 AND finished_at IS NULL) THEN
    RAISE EXCEPTION 'A reabertura não iniciou a Inversão';
  END IF;

  BEGIN
    PERFORM set_batch_completed(batch_id_value, operator_id, application_id_value, production_id, true);
    RAISE EXCEPTION 'O lote reaberto foi concluído sem passar pelas etapas';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Conclua as quatro etapas ou libere para análise final antes de concluir o lote' THEN RAISE; END IF;
  END;

  SELECT id INTO STRICT staged_batch_id FROM open_batch(
    product_id_value, 'QA-EXISTING-STAGE', operator_id, application_id_value, production_id, 'A');
  INSERT INTO caramelo_stage_completions(batch_id, stage_number, completed_by)
  SELECT staged_batch_id, stage, operator_id FROM generate_series(1, 4) AS stage;
  UPDATE caramelo_batch_stages SET current_stage = 4, finished_at = now() WHERE batch_id = staged_batch_id;
  PERFORM set_batch_completed(staged_batch_id, operator_id, application_id_value, production_id, true);
  PERFORM supervisor_finalize_batch(staged_batch_id, operator_id, application_id_value, production_id);
  PERFORM master_reopen_batch(staged_batch_id, operator_id, application_id_value, production_id, 'Reabertura para teste');
  IF NOT EXISTS (SELECT 1 FROM caramelo_batch_stages
                  WHERE batch_id = staged_batch_id AND current_stage = 4 AND finished_at IS NOT NULL)
     OR (SELECT count(*) FROM caramelo_stage_completions WHERE batch_id = staged_batch_id) <> 4 THEN
    RAISE EXCEPTION 'A reabertura alterou as etapas já registradas';
  END IF;
END $$;
ROLLBACK;
