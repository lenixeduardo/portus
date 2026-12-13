\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  operator_id bigint;
  product_id_value bigint;
  batch_id_value bigint;
  production_id bigint;
  application_id_value bigint;
  equipment_id_value bigint;
  session_id_value bigint;
  step integer;
BEGIN
  SELECT id INTO STRICT production_id FROM sectors WHERE code = 'PRODUCTION';
  SELECT id INTO STRICT application_id_value FROM applications WHERE code = 'PORTUS';
  SELECT min(id) INTO equipment_id_value FROM equipments;
  INSERT INTO users (username, password_hash, display_name, role)
  VALUES ('qa_stage_order', 'unused', 'QA Stage Order', 'master') RETURNING id INTO operator_id;
  INSERT INTO products (name, description, created_by)
  VALUES ('CORPAL QA Stage Order', 'QA', operator_id) RETURNING id INTO product_id_value;
  SELECT id INTO STRICT batch_id_value FROM open_batch(
    product_id_value, 'QA-STAGE-ORDER', operator_id, application_id_value, production_id, 'A');

  BEGIN
    PERFORM portus_advance_caramelo_stage(batch_id_value, operator_id);
    RAISE EXCEPTION 'A versão anterior conseguiu concluir a Inversão sem análise';
  EXCEPTION WHEN feature_not_supported THEN NULL;
  END;

  FOR step IN 1..4 LOOP
    BEGIN
      PERFORM portus_advance_caramelo_stage(batch_id_value, operator_id, step + 1);
      RAISE EXCEPTION 'Uma solicitação fora de ordem foi aceita';
    EXCEPTION WHEN serialization_failure THEN NULL;
    END;
    IF step IN (1,4) THEN
      BEGIN
        PERFORM portus_advance_caramelo_stage(batch_id_value, operator_id, step);
        RAISE EXCEPTION 'Uma etapa sem leitura foi concluída';
      EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL;
      END;

      INSERT INTO capture_sessions (batch_id, user_id, sector_id, source_application_id, timeout_seconds, status)
      VALUES (batch_id_value, operator_id, production_id, application_id_value, 30, 'completed')
      RETURNING id INTO session_id_value;
      INSERT INTO readings (capture_session_id, batch_id, equipment_id, value_raw, parse_failure_reason)
      VALUES (session_id_value, batch_id_value, equipment_id_value, 'inválida', 'QA_PARSE_ERROR');
      BEGIN
        PERFORM portus_advance_caramelo_stage(batch_id_value, operator_id, step);
        RAISE EXCEPTION 'Uma leitura inválida habilitou o avanço';
      EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL;
      END;
      INSERT INTO readings (capture_session_id, batch_id, equipment_id, value_raw, value_parsed)
      VALUES (session_id_value, batch_id_value, equipment_id_value, '0.4', '0.4');
    ELSIF step = 3 THEN
      INSERT INTO capture_sessions (batch_id, user_id, sector_id, source_application_id, timeout_seconds, status)
      VALUES (batch_id_value, operator_id, production_id, application_id_value, 30, 'active')
      RETURNING id INTO session_id_value;
      BEGIN
        PERFORM portus_advance_caramelo_stage(batch_id_value, operator_id, step);
        RAISE EXCEPTION 'A Evaporação avançou durante uma captura ativa';
      EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'Conclua a captura em andamento antes de avançar' THEN RAISE; END IF;
      END;
      UPDATE capture_sessions SET status = 'completed', ended_at = now() WHERE id = session_id_value;
    END IF;

    IF portus_advance_caramelo_stage(batch_id_value, operator_id, step) <> step THEN
      RAISE EXCEPTION 'A etapa atual não foi concluída';
    END IF;
    IF step < 4 THEN
      BEGIN
        PERFORM portus_advance_caramelo_stage(batch_id_value, operator_id, step);
        RAISE EXCEPTION 'Uma confirmação antiga avançou a etapa seguinte';
      EXCEPTION WHEN serialization_failure THEN NULL;
      END;
    END IF;
  END LOOP;

  IF (SELECT array_agg(stage_number::integer ORDER BY stage_number)
        FROM caramelo_stage_completions WHERE batch_id = batch_id_value) IS DISTINCT FROM ARRAY[1,2,3,4]
     OR NOT EXISTS (SELECT 1 FROM caramelo_batch_stages
                     WHERE batch_id = batch_id_value AND current_stage = 4 AND finished_at IS NOT NULL) THEN
    RAISE EXCEPTION 'O processo não registrou as quatro etapas em ordem';
  END IF;

  PERFORM portus_release_caramelo_final_analysis(batch_id_value, operator_id);
  IF NOT EXISTS (SELECT 1 FROM caramelo_batch_stages WHERE batch_id = batch_id_value
      AND final_analysis_release AND released_at IS NOT NULL AND finished_at IS NOT NULL)
    OR (SELECT count(*) FROM caramelo_stage_completions WHERE batch_id = batch_id_value) <> 4
    OR (SELECT count(*) FROM readings WHERE batch_id = batch_id_value AND caramelo_stage_number IN (1, 2, 4)) <> 4 THEN
    RAISE EXCEPTION 'A liberação alterou o histórico das quatro etapas';
  END IF;
  INSERT INTO capture_sessions (batch_id, user_id, sector_id, source_application_id, timeout_seconds, status)
  VALUES (batch_id_value, operator_id, production_id, application_id_value, 30, 'completed')
  RETURNING id INTO session_id_value;
  INSERT INTO readings (capture_session_id, batch_id, equipment_id, value_raw, value_parsed)
  VALUES (session_id_value, batch_id_value, equipment_id_value, '0.5', '0.5');
  IF NOT EXISTS (SELECT 1 FROM readings WHERE capture_session_id = session_id_value
      AND caramelo_stage_number IS NULL) THEN
    RAISE EXCEPTION 'A análise final foi vinculada a uma etapa concluída';
  END IF;
END $$;
ROLLBACK;
