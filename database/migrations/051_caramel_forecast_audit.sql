BEGIN;
ALTER TABLE caramel_point ADD COLUMN classification text;
ALTER TABLE caramel_request ADD COLUMN reference_ids bigint[], ADD COLUMN method text,
 ADD COLUMN trend_factor numeric, ADD COLUMN color_min_used numeric, ADD COLUMN color_max_used numeric;
CREATE OR REPLACE FUNCTION caramel_record(item readings) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE
  cycle caramel_cycle%ROWTYPE; prev caramel_point%ROWTYPE;
  raw_color text; val numeric; delta numeric; rate numeric; n integer;
  low numeric; high numeric; duration numeric; historic numeric; factor numeric:=1;
  refs bigint[]; source text:='posição'; target_seconds numeric; recent_rate numeric;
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
  SELECT color_min,color_max INTO low,high FROM products WHERE id=cycle.product_id;
  INSERT INTO caramel_point(batch_id,pos,reading_id,session_id,at_time,color,elapsed,speed,classification)
    VALUES(item.batch_id,n,item.id,item.capture_session_id,item.captured_at,val,delta,rate,CASE WHEN low IS NULL OR high IS NULL THEN 'Faixa incompleta' WHEN val<low THEN 'Abaixo' WHEN val>high THEN 'Acima' ELSE 'Na faixa' END)
    ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE caramel_cycle SET total=n WHERE batch_id=item.batch_id;
  UPDATE caramel_request SET resolved_at=item.captured_at,
    outcome=CASE WHEN item.captured_at<due_at THEN 'Antecipada' ELSE 'Atendida' END
    WHERE batch_id=item.batch_id AND pos=n AND resolved_at IS NULL;
  SELECT color_min,color_max INTO low,high FROM products WHERE id=cycle.product_id;
  IF n<2 OR low IS NULL OR high IS NULL OR val>=low THEN RETURN; END IF;
  SELECT array_agg(batch_id ORDER BY ended_at DESC,batch_id DESC) INTO refs FROM (
    SELECT batch_id,ended_at FROM caramel_cycle WHERE product_id=cycle.product_id AND ended_at IS NOT NULL
      AND operator_name IS NOT NULL AND total>=4 AND started_at>(SELECT activated_at FROM caramel_rule)
    ORDER BY ended_at DESC,batch_id DESC LIMIT 3
  ) eligible;
  IF coalesce(cardinality(refs),0)=0 THEN RETURN; END IF;
  SELECT avg(elapsed) INTO duration FROM caramel_point WHERE batch_id=ANY(refs) AND pos=n+1 AND elapsed>0;
  IF duration IS NULL THEN
    source:='último intervalo histórico';
    SELECT avg(p.elapsed) INTO duration FROM unnest(refs) AS ids(id)
      CROSS JOIN LATERAL (SELECT elapsed FROM caramel_point WHERE batch_id=ids.id AND elapsed>0 ORDER BY pos DESC LIMIT 1) p;
  END IF;
  IF duration IS NULL THEN RETURN; END IF;
  IF cardinality(refs)=3 THEN
    SELECT avg(speed) INTO historic FROM caramel_point WHERE batch_id=ANY(refs) AND pos=n HAVING count(speed)=3;
    IF historic IS NULL THEN
      SELECT avg(p.speed) INTO historic FROM unnest(refs) AS ids(id)
        CROSS JOIN LATERAL (SELECT speed FROM caramel_point WHERE batch_id=ids.id AND speed>0 ORDER BY pos DESC LIMIT 1) p HAVING count(*)=3;
    END IF;
    SELECT CASE WHEN count(*)>=2 AND max(at_time)>min(at_time) THEN
      ((array_agg(color ORDER BY pos DESC))[1]-(array_agg(color ORDER BY pos))[1])/extract(epoch FROM max(at_time)-min(at_time)) END
      INTO recent_rate FROM caramel_point WHERE batch_id=item.batch_id AND pos>=greatest(1,n-2);
    IF recent_rate>0 AND historic>0 AND rate>0 THEN
      -- Preserve the direction of the last measured segment; smooth only when both estimates agree.
      IF (rate-historic)*(recent_rate-historic)>0 THEN
        rate:=(rate+recent_rate)/2;
      END IF;
      target_seconds:=(low-val)/rate;
      factor:=greatest(0.75,least(1.25,historic/rate,target_seconds/duration));
    END IF;
  END IF;
  INSERT INTO caramel_request(batch_id,pos,base_at,due_at,reference_ids,method,trend_factor,color_min_used,color_max_used)
    VALUES(item.batch_id,n+1,item.captured_at+duration*interval '1 second',
      item.captured_at+duration*factor*interval '1 second',refs,source,factor,low,high);
  RETURN;
END $$;

-- Encerrar pedidos quando um lote deixa de estar operacional, sem concluir a etapa automaticamente.
CREATE FUNCTION caramel_close_inactive_batch() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.status<>'open' OR NEW.production_closed OR NEW.completed THEN
   UPDATE caramel_request SET resolved_at=clock_timestamp(),outcome='Lote encerrado' WHERE batch_id=NEW.id AND resolved_at IS NULL;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER caramel_close_inactive_batch AFTER UPDATE OF status,production_closed,completed ON batches
FOR EACH ROW EXECUTE FUNCTION caramel_close_inactive_batch();
-- A leitura do marco de ativação é necessária para a elegibilidade no histórico.
DO $caramel_grants$
DECLARE role_name text;
BEGIN
 FOR role_name IN SELECT DISTINCT r.rolname FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
   JOIN pg_roles r ON r.oid=a.grantee WHERE c.oid='public.caramel_cycle'::regclass
   AND a.privilege_type='SELECT' AND a.grantee<>c.relowner LOOP
   EXECUTE format('GRANT SELECT ON caramel_rule TO %I',role_name);
 END LOOP;
END $caramel_grants$;
COMMIT;
