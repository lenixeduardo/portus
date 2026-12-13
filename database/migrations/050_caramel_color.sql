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
  IF v_stage = 2 THEN
    UPDATE capture_sessions SET status = 'completed', ended_at = clock_timestamp()
      WHERE batch_id = p_batch_id AND status = 'active'
        AND sector_id=(SELECT id FROM sectors WHERE code='PRODUCTION');
  ELSIF EXISTS (SELECT 1 FROM capture_sessions WHERE batch_id = p_batch_id AND status = 'active') THEN
    RAISE EXCEPTION 'Conclua a captura em andamento antes de avançar';
  END IF;
  IF v_stage NOT IN (2,3) AND NOT EXISTS (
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

ALTER TABLE products ADD COLUMN color_min numeric, ADD COLUMN color_max numeric,
  ADD CONSTRAINT product_color_range CHECK (color_min <= color_max);

CREATE FUNCTION portus_save_product_with_color(bigint,text,text,text,numeric,numeric)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE pid bigint;
BEGIN
  pid := portus_save_product($1,$2,$3,$4);
  UPDATE products SET color_min=$5,color_max=$6 WHERE id=pid;
  RETURN pid;
END $$;
REVOKE ALL ON FUNCTION portus_save_product_with_color(bigint,text,text,text,numeric,numeric) FROM PUBLIC;

CREATE TABLE caramel_rule (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  activated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO caramel_rule DEFAULT VALUES;
CREATE TABLE caramel_cycle (
  batch_id bigint PRIMARY KEY REFERENCES batches ON DELETE CASCADE,
  product_id bigint NOT NULL REFERENCES products,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ended_at timestamptz,
  operator_name text,
  final_notice text,
  total integer NOT NULL DEFAULT 0
);
CREATE INDEX caramel_recent ON caramel_cycle(product_id,ended_at DESC) WHERE total>=4 AND operator_name IS NOT NULL;
CREATE TABLE caramel_point (
  batch_id bigint REFERENCES caramel_cycle ON DELETE CASCADE,
  pos integer NOT NULL,
  reading_id bigint UNIQUE NOT NULL,
  session_id bigint NOT NULL,
  at_time timestamptz NOT NULL,
  color numeric NOT NULL,
  elapsed numeric,
  speed numeric,
  long_gap boolean GENERATED ALWAYS AS (elapsed>3600) STORED,
  PRIMARY KEY(batch_id,pos),
  UNIQUE(batch_id,session_id,at_time,color)
);
CREATE TABLE caramel_request (
  batch_id bigint REFERENCES caramel_cycle ON DELETE CASCADE,
  pos integer NOT NULL,
  base_at timestamptz NOT NULL,
  due_at timestamptz NOT NULL,
  resolved_at timestamptz,
  outcome text,
  PRIMARY KEY(batch_id,pos)
);
CREATE UNIQUE INDEX caramel_pending ON caramel_request(batch_id) WHERE resolved_at IS NULL;

-- A janela é definida antes do agrupamento, inclusive para sequências curtas.
CREATE VIEW caramel_reference AS
WITH ranked AS (
  SELECT c.*,row_number() OVER(PARTITION BY product_id ORDER BY ended_at DESC,batch_id DESC) AS rn
  FROM caramel_cycle c WHERE ended_at IS NOT NULL AND operator_name IS NOT NULL
    AND total>=4 AND started_at>(SELECT activated_at FROM caramel_rule)
)
SELECT product_id,pos,avg(color) AS mean_color,avg(elapsed) AS seconds,
       count(*) AS samples,avg(speed) AS mean_speed,count(speed) AS speeds
FROM ranked JOIN caramel_point USING(batch_id) WHERE rn<=3 GROUP BY product_id,pos;

CREATE FUNCTION caramel_transition() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE stamp timestamptz:=clock_timestamp(); actor text; pending timestamptz;
BEGIN
  IF NEW.current_stage=2 AND NOT NEW.final_analysis_release AND OLD.current_stage<>2 THEN
    INSERT INTO caramel_cycle(batch_id,product_id)
      SELECT id,product_id FROM batches WHERE id=NEW.batch_id;
  ELSIF OLD.current_stage=2 AND NOT OLD.final_analysis_release
      AND (NEW.current_stage<>2 OR NEW.final_analysis_release) THEN
    IF NOT NEW.final_analysis_release THEN
      SELECT u.username INTO actor FROM caramelo_stage_completions c JOIN users u ON u.id=c.completed_by
        WHERE batch_id=NEW.batch_id AND stage_number=2;
    ELSE
      SELECT username INTO actor FROM users WHERE id=NEW.released_by;
    END IF;
    UPDATE caramel_request SET resolved_at=stamp,outcome='Encerrada'
      WHERE batch_id=NEW.batch_id AND resolved_at IS NULL RETURNING due_at INTO pending;
    UPDATE caramel_cycle SET ended_at=stamp,
      operator_name=CASE WHEN NOT NEW.final_analysis_release THEN actor END,
      final_notice=CASE WHEN NEW.final_analysis_release THEN 'Dispensada por '||actor||' · ' ELSE '' END ||
        CASE WHEN pending IS NULL THEN 'Sem pendência' WHEN pending<=stamp THEN 'Aviso ativo' ELSE 'Programado' END
      WHERE batch_id=NEW.batch_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER caramel_transition AFTER UPDATE ON caramelo_batch_stages
FOR EACH ROW EXECUTE FUNCTION caramel_transition();

CREATE FUNCTION caramel_record(item readings) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE
  cycle caramel_cycle%ROWTYPE; prev caramel_point%ROWTYPE;
  raw_color text; val numeric; delta numeric; rate numeric; n integer;
  low numeric; high numeric; duration numeric; historic numeric; factor numeric:=1;
BEGIN
  IF item.parse_failure_reason IS NOT NULL OR NOT EXISTS (
    SELECT 1 FROM capture_sessions cs JOIN sectors s ON s.id=cs.sector_id
    JOIN equipments e ON e.id=item.equipment_id
    LEFT JOIN stations st ON st.id=cs.station_id
    WHERE cs.id=item.capture_session_id AND cs.batch_id=item.batch_id AND s.code='PRODUCTION'
      AND cs.status<>'cancelled' AND (e.code='ESPECTROFOTOMETRO' OR cs.wavelength_equipment_id=e.id
        OR e.name ~* 'espectrofot[oô]metro|spectrophotometer|spectrometer'
        OR EXISTS (SELECT 1 FROM portus_station_equipment_profiles prof WHERE prof.station_code=st.code
          AND prof.equipment_id=e.id AND prof.config->>'name' ~* 'espectrofot[oô]metro|spectrophotometer|spectrometer'))
  ) THEN RETURN; END IF;
  raw_color:=replace(trim(coalesce(substring(item.value_raw FROM '(?i)\mA\s*=\s*([0-9]+(?:[.,][0-9]+)?)\M'),item.value_parsed)),',','.');
  IF raw_color IS NULL OR raw_color !~ '^[+]?([0-9]{1,30}([.][0-9]{1,30})?|[.][0-9]{1,30})$' THEN RETURN; END IF;
  val:=raw_color::numeric;
  SELECT * INTO cycle FROM caramel_cycle WHERE batch_id=item.batch_id AND ended_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  n:=cycle.total+1;
  SELECT * INTO prev FROM caramel_point WHERE batch_id=item.batch_id AND pos=n-1;
  delta:=extract(epoch FROM item.captured_at-prev.at_time);
  IF delta<0 THEN RETURN; END IF;
  IF delta>0 AND val>prev.color THEN rate:=(val-prev.color)/delta; END IF;
  INSERT INTO caramel_point(batch_id,pos,reading_id,session_id,at_time,color,elapsed,speed)
    VALUES(item.batch_id,n,item.id,item.capture_session_id,item.captured_at,val,delta,rate)
    ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE caramel_cycle SET total=n WHERE batch_id=item.batch_id;
  UPDATE caramel_request SET resolved_at=item.captured_at,
    outcome=CASE WHEN item.captured_at<due_at THEN 'Antecipada' ELSE 'Atendida' END
    WHERE batch_id=item.batch_id AND pos=n AND resolved_at IS NULL;
  SELECT color_min,color_max INTO low,high FROM products WHERE id=cycle.product_id;
  IF n<2 OR low IS NULL OR high IS NULL OR val>=low THEN RETURN; END IF;
  SELECT seconds INTO duration FROM caramel_reference WHERE product_id=cycle.product_id AND pos=n+1;
  IF duration IS NULL THEN RETURN; END IF;
  SELECT mean_speed INTO historic FROM caramel_reference WHERE product_id=cycle.product_id AND pos=n AND speeds=3;
  IF rate>0 AND historic>0 THEN factor:=greatest(0.75,least(1.25,historic/rate)); END IF;
  INSERT INTO caramel_request(batch_id,pos,base_at,due_at) VALUES(item.batch_id,n+1,
    item.captured_at+duration*interval '1 second',item.captured_at+duration*factor*interval '1 second');
  RETURN;
END $$;
REVOKE ALL ON FUNCTION caramel_record(readings) FROM PUBLIC;
CREATE FUNCTION caramel_capture() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM caramel_record(NEW);
  RETURN NEW;
END $$;
CREATE TRIGGER caramel_capture AFTER INSERT ON readings FOR EACH ROW
WHEN (NEW.caramelo_stage_number=2) EXECUTE FUNCTION caramel_capture();

-- Inclui ciclos em curso para consulta, sem habilitá-los para a referência.
INSERT INTO caramel_cycle(batch_id,product_id,started_at)
SELECT b.id,b.product_id,least(st.updated_at,r.activated_at)
FROM batches b JOIN caramelo_batch_stages st ON st.batch_id=b.id CROSS JOIN caramel_rule r
WHERE st.current_stage=2 AND st.finished_at IS NULL AND NOT st.final_analysis_release;

-- Reconstitui apenas trajetórias em andamento. A janela ainda está vazia.
DO $$
DECLARE item readings;
BEGIN
  FOR item IN SELECT r.* FROM readings r JOIN caramel_cycle c USING(batch_id)
    WHERE r.caramelo_stage_number=2 ORDER BY r.batch_id,r.captured_at,r.id LOOP
    PERFORM caramel_record(item);
  END LOOP;
END $$;

DO $$
DECLARE grantee_name text;
BEGIN
  FOR grantee_name IN SELECT DISTINCT r.rolname FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
    JOIN pg_roles r ON r.oid=a.grantee WHERE p.oid='public.portus_save_product(bigint,text,text,text)'::regprocedure
    AND a.privilege_type='EXECUTE' AND a.grantee<>p.proowner LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION portus_save_product_with_color(bigint,text,text,text,numeric,numeric) TO %I',grantee_name);
    EXECUTE format('GRANT SELECT ON caramel_cycle,caramel_point,caramel_request,caramel_reference TO %I',grantee_name);
  END LOOP;
END $$;
COMMIT;
