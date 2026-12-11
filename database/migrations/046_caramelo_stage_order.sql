BEGIN;
CREATE OR REPLACE FUNCTION portus_advance_caramelo_stage(p_batch_id BIGINT, p_user_id BIGINT, p_expected_stage INTEGER)
RETURNS SMALLINT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_stage SMALLINT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_user_id AND active
    AND (sector_code = 'PRODUCTION' OR role = 'master')) THEN
    RAISE EXCEPTION 'Operador de Produção não autorizado';
  END IF;
  PERFORM 1 FROM batches WHERE id = p_batch_id AND status = 'open' AND NOT production_closed AND NOT completed FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lote indisponível'; END IF;
  SELECT current_stage INTO v_stage FROM caramelo_batch_stages
    WHERE batch_id = p_batch_id AND finished_at IS NULL FOR UPDATE;
  IF v_stage IS NULL THEN RAISE EXCEPTION 'Lote ou etapa indisponível'; END IF;
  IF p_expected_stage IS DISTINCT FROM v_stage THEN
    RAISE EXCEPTION 'A etapa do lote mudou. Atualize o lote antes de avançar' USING ERRCODE = '40001';
  END IF;
  IF EXISTS (SELECT 1 FROM capture_sessions WHERE batch_id = p_batch_id AND status = 'active') THEN
    RAISE EXCEPTION 'Conclua a captura em andamento antes de avançar';
  END IF;
  IF NOT EXISTS (
    SELECT 1
      FROM readings r
      JOIN capture_sessions cs ON cs.id = r.capture_session_id AND cs.batch_id = r.batch_id
      JOIN sectors s ON s.id = cs.sector_id
     WHERE r.batch_id = p_batch_id AND r.caramelo_stage_number = v_stage
       AND cs.status = 'completed' AND s.code = 'PRODUCTION'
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
REVOKE ALL ON FUNCTION portus_advance_caramelo_stage(BIGINT, BIGINT, INTEGER) FROM PUBLIC;

-- Preserve existing runtime grants on a migrations-only upgrade.
DO $$
DECLARE v_grantee text;
BEGIN
  FOR v_grantee IN
    SELECT rolname FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(p.proacl) a
    JOIN pg_roles r ON r.oid = a.grantee
    WHERE p.oid = 'public.portus_advance_caramelo_stage(bigint,bigint)'::regprocedure
      AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.portus_advance_caramelo_stage(bigint,bigint,integer) TO %I', v_grantee);
  END LOOP;
END $$;

-- Old clients lack the stage the operator confirmed.
CREATE OR REPLACE FUNCTION portus_advance_caramelo_stage(p_batch_id BIGINT, p_user_id BIGINT)
RETURNS SMALLINT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'Atualize o PORTUS para confirmar a etapa atual do lote' USING ERRCODE = '0A000';
END $$;
COMMIT;
