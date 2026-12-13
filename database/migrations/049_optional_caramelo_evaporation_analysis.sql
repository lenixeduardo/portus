BEGIN;
CREATE OR REPLACE FUNCTION portus_advance_caramelo_stage(p_batch_id BIGINT, p_user_id BIGINT, p_expected_stage INTEGER)
RETURNS SMALLINT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_stage SMALLINT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_user_id AND active
    AND (sector_code IN ('PRODUCTION', 'LABORATORY') OR role = 'master')) THEN
    RAISE EXCEPTION 'Operador não autorizado';
  END IF;
  PERFORM 1 FROM batches WHERE id = p_batch_id AND status = 'open' AND NOT production_closed AND NOT completed FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lote indisponível'; END IF;
  SELECT current_stage INTO v_stage FROM caramelo_batch_stages
    WHERE batch_id = p_batch_id AND finished_at IS NULL AND NOT final_analysis_release FOR UPDATE;
  IF v_stage IS NULL THEN RAISE EXCEPTION 'Lote ou etapa indisponível'; END IF;
  IF p_expected_stage IS DISTINCT FROM v_stage THEN
    RAISE EXCEPTION 'A etapa do lote mudou. Atualize o lote antes de avançar' USING ERRCODE = '40001';
  END IF;
  IF EXISTS (SELECT 1 FROM capture_sessions WHERE batch_id = p_batch_id AND status = 'active') THEN
    RAISE EXCEPTION 'Conclua a captura em andamento antes de avançar';
  END IF;
  IF v_stage <> 3 AND NOT EXISTS (
    SELECT 1
      FROM readings r
      JOIN capture_sessions cs ON cs.id = r.capture_session_id AND cs.batch_id = r.batch_id
      JOIN sectors s ON s.id = cs.sector_id
     WHERE r.batch_id = p_batch_id AND r.caramelo_stage_number = v_stage
       AND cs.status = 'completed' AND s.code IN ('PRODUCTION', 'LABORATORY')
       AND nullif(btrim(r.value_parsed), '') IS NOT NULL AND r.parse_failure_reason IS NULL
  ) THEN
    RAISE EXCEPTION 'Registre uma análise válida e conclua a captura da etapa atual antes de avançar'
      USING ERRCODE = '55000';
  END IF;
  INSERT INTO caramelo_stage_completions(batch_id, stage_number, completed_by)
    VALUES (p_batch_id, v_stage, p_user_id);
  UPDATE caramelo_batch_stages SET current_stage = LEAST(v_stage + 1, 4),
    finished_at = CASE WHEN v_stage = 4 THEN now() ELSE NULL END,
    updated_at = now() WHERE batch_id = p_batch_id;
  RETURN v_stage;
END $$;

-- A liberação também pode ocorrer depois da conclusão das quatro etapas.
-- Mantemos finished_at e as conclusões para preservar o histórico do processo.
CREATE OR REPLACE FUNCTION portus_release_caramelo_final_analysis(p_batch_id BIGINT, p_user_id BIGINT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_user_id AND active
    AND (sector_code IN ('PRODUCTION', 'LABORATORY') OR role = 'master')) THEN
    RAISE EXCEPTION 'Operador não autorizado';
  END IF;
  PERFORM 1 FROM batches WHERE id = p_batch_id AND status = 'open'
    AND NOT production_closed AND NOT completed FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lote indisponível'; END IF;
  IF EXISTS (SELECT 1 FROM capture_sessions WHERE batch_id = p_batch_id AND status = 'active') THEN
    RAISE EXCEPTION 'Conclua a captura em andamento antes da liberação';
  END IF;
  UPDATE caramelo_batch_stages SET final_analysis_release = true,
    released_by = p_user_id, released_at = now(), updated_at = now()
    WHERE batch_id = p_batch_id AND NOT final_analysis_release;
  IF NOT FOUND THEN RAISE EXCEPTION 'Liberação indisponível ou já registrada'; END IF;
END $$;

-- Após a liberação, leituras novas de Produção não pertencem a uma etapa.
CREATE OR REPLACE FUNCTION portus_caramelo_tag_reading() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE active_stage SMALLINT;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM capture_sessions cs JOIN sectors s ON s.id = cs.sector_id
     WHERE cs.id = NEW.capture_session_id AND s.code = 'PRODUCTION'
  ) THEN RETURN NEW; END IF;
  SELECT current_stage INTO active_stage FROM caramelo_batch_stages
   WHERE batch_id = NEW.batch_id AND finished_at IS NULL AND NOT final_analysis_release FOR UPDATE;
  IF active_stage IS NOT NULL THEN
    NEW.caramelo_stage_number := active_stage;
  ELSIF EXISTS (SELECT 1 FROM caramelo_batch_stages WHERE batch_id = NEW.batch_id
    AND finished_at IS NOT NULL AND NOT final_analysis_release) THEN
    RAISE EXCEPTION 'Etapas do caramelo concluídas; novas leituras de produção bloqueadas';
  END IF;
  RETURN NEW;
END $$;
COMMIT;
