-- Etapas do caramelo são específicas da produção. Lotes de outros produtos
-- preservam o fluxo existente. Leituras anteriores ficam sem etapa atribuída.
BEGIN;
CREATE TABLE IF NOT EXISTS caramelo_batch_stages (
  batch_id BIGINT PRIMARY KEY REFERENCES batches(id) ON DELETE CASCADE,
  current_stage SMALLINT NOT NULL DEFAULT 1 CHECK (current_stage BETWEEN 1 AND 4),
  finished_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS caramelo_stage_completions (
  batch_id BIGINT NOT NULL REFERENCES caramelo_batch_stages(batch_id) ON DELETE CASCADE,
  stage_number SMALLINT NOT NULL CHECK (stage_number BETWEEN 1 AND 4),
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  PRIMARY KEY (batch_id, stage_number)
);

ALTER TABLE readings ADD COLUMN IF NOT EXISTS caramelo_stage_number SMALLINT
  CHECK (caramelo_stage_number BETWEEN 1 AND 4);
CREATE INDEX IF NOT EXISTS idx_readings_caramelo_stage
  ON readings(batch_id, caramelo_stage_number, captured_at, id);

-- O produto é identificado pelo nome cadastrado; a etapa é criada junto ao
-- lote e também para lotes anteriores, sem adivinhar a etapa das leituras antigas.
INSERT INTO caramelo_batch_stages(batch_id)
SELECT b.id FROM batches b JOIN products p ON p.id = b.product_id
 WHERE lower(trim(p.name)) = 'caramelo'
ON CONFLICT (batch_id) DO NOTHING;

CREATE OR REPLACE FUNCTION portus_caramelo_new_batch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM products WHERE id = NEW.product_id AND lower(trim(name)) = 'caramelo') THEN
    INSERT INTO caramelo_batch_stages(batch_id) VALUES (NEW.id)
    ON CONFLICT (batch_id) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_portus_caramelo_new_batch ON batches;
CREATE TRIGGER trg_portus_caramelo_new_batch AFTER INSERT ON batches
FOR EACH ROW EXECUTE FUNCTION portus_caramelo_new_batch();

-- Atribui a etapa no banco, no mesmo transaction da captura. O cliente não
-- escolhe a etapa e não pode alterar o vínculo de uma leitura existente.
CREATE OR REPLACE FUNCTION portus_caramelo_tag_reading() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE active_stage SMALLINT;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM capture_sessions cs JOIN sectors s ON s.id = cs.sector_id
     WHERE cs.id = NEW.capture_session_id AND s.code = 'PRODUCTION'
  ) THEN RETURN NEW; END IF;
  SELECT current_stage INTO active_stage FROM caramelo_batch_stages
   WHERE batch_id = NEW.batch_id AND finished_at IS NULL FOR UPDATE;
  IF active_stage IS NOT NULL THEN
    NEW.caramelo_stage_number := active_stage;
  ELSIF EXISTS (SELECT 1 FROM caramelo_batch_stages WHERE batch_id = NEW.batch_id) THEN
    RAISE EXCEPTION 'Etapas do caramelo concluídas; novas leituras de produção bloqueadas';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_portus_caramelo_tag_reading ON readings;
CREATE TRIGGER trg_portus_caramelo_tag_reading BEFORE INSERT ON readings
FOR EACH ROW EXECUTE FUNCTION portus_caramelo_tag_reading();

CREATE OR REPLACE FUNCTION portus_caramelo_completion_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.completed AND NOT OLD.completed AND EXISTS (
    SELECT 1 FROM caramelo_batch_stages WHERE batch_id = NEW.id AND finished_at IS NULL
  ) THEN RAISE EXCEPTION 'Conclua as quatro etapas do caramelo antes de concluir o lote'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_portus_caramelo_completion_guard ON batches;
CREATE TRIGGER trg_portus_caramelo_completion_guard BEFORE UPDATE OF completed ON batches
FOR EACH ROW EXECUTE FUNCTION portus_caramelo_completion_guard();

CREATE OR REPLACE FUNCTION portus_advance_caramelo_stage(p_batch_id BIGINT, p_user_id BIGINT)
RETURNS SMALLINT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_stage SMALLINT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_user_id AND active
    AND (sector_code = 'PRODUCTION' OR role = 'master')) THEN
    RAISE EXCEPTION 'Operador de Produção não autorizado';
  END IF;
  PERFORM 1 FROM batches WHERE id = p_batch_id AND status = 'open' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lote indisponível'; END IF;
  SELECT current_stage INTO v_stage FROM caramelo_batch_stages
    WHERE batch_id = p_batch_id AND finished_at IS NULL FOR UPDATE;
  IF v_stage IS NULL THEN RAISE EXCEPTION 'Lote ou etapa indisponível'; END IF;
  IF EXISTS (SELECT 1 FROM capture_sessions WHERE batch_id = p_batch_id AND status = 'active') THEN
    RAISE EXCEPTION 'Conclua a captura em andamento antes de avançar';
  END IF;
  INSERT INTO caramelo_stage_completions(batch_id, stage_number, completed_by)
    VALUES (p_batch_id, v_stage, p_user_id);
  UPDATE caramelo_batch_stages SET current_stage = LEAST(v_stage + 1, 4),
    finished_at = CASE WHEN v_stage = 4 THEN now() ELSE NULL END,
    updated_at = now() WHERE batch_id = p_batch_id;
  RETURN v_stage;
END $$;
REVOKE ALL ON FUNCTION portus_advance_caramelo_stage(BIGINT, BIGINT) FROM PUBLIC;
COMMIT;
