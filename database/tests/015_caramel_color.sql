\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  uid bigint; pid bigint; prod bigint; app bigint; eq bigint; sid bigint; lot bigint;
  j int; k int; t timestamptz; span int; v text; expected numeric;
BEGIN
  SELECT id INTO STRICT prod FROM sectors WHERE code='PRODUCTION';
  SELECT id INTO STRICT app FROM applications WHERE code='PORTUS';
  SELECT id INTO STRICT eq FROM equipments WHERE code='ESPECTROFOTOMETRO';
  INSERT INTO users(username,password_hash,display_name,role) VALUES('qa_caramel','unused','QA','master') RETURNING id INTO uid;
  BEGIN
    PERFORM portus_save_product_with_color(null,'CORPAL QA color',null,'qa_caramel',12,10);
    RAISE EXCEPTION 'CA-04: faixa invertida aceita';
  EXCEPTION WHEN check_violation THEN NULL; END;
  pid:=portus_save_product_with_color(null,'CORPAL QA color',null,'qa_caramel',10,10);
  FOR j IN -2..6 LOOP
    SELECT id INTO STRICT lot FROM open_batch(pid,'QA-COLOR-'||j,uid,app,prod,'A');
    INSERT INTO capture_sessions(batch_id,user_id,sector_id,source_application_id,timeout_seconds,status)
      VALUES(lot,uid,prod,app,30,'completed') RETURNING id INTO sid;
    INSERT INTO readings(batch_id,equipment_id,capture_session_id,value_raw,value_parsed) VALUES(lot,eq,sid,'1','1');
    PERFORM portus_advance_caramelo_stage(lot,uid,1);
    ASSERT (SELECT total=0 FROM caramel_cycle WHERE batch_id=lot),'CA-02';
    IF j=-1 THEN UPDATE caramel_cycle SET started_at=(SELECT activated_at FROM caramel_rule) WHERE batch_id=lot; END IF;
    span:=CASE WHEN j<=0 THEN 61 WHEN j=5 THEN 22 ELSE 6+6*j END;
    t:=date_trunc('day',now())-interval '1 day'+interval '8 hours';
    FOR k IN 1..(CASE WHEN j=-2 THEN 0 WHEN j=0 THEN 3 WHEN j=6 THEN 2 ELSE 5 END) LOOP
      t:=t+CASE k WHEN 1 THEN interval '0' WHEN 2 THEN interval '60 minutes' WHEN 3 THEN span*interval '1 min' ELSE interval '15 minutes' END;
      v:=CASE WHEN j=6 THEN '2' ELSE k::text END;
      INSERT INTO capture_sessions(batch_id,user_id,sector_id,source_application_id,timeout_seconds,status,wavelength_equipment_id,wavelength_nm)
        VALUES(lot,uid,prod,app,30,'completed',eq,600+k) RETURNING id INTO sid;
      INSERT INTO readings(batch_id,equipment_id,capture_session_id,value_raw,value_parsed,captured_at)
        VALUES(lot,eq,sid,v,v,t),(lot,eq,sid,v,v,t),(lot,eq,sid,'bad','bad',t);
      ASSERT (SELECT total=k FROM caramel_cycle WHERE batch_id=lot),'CA-02: duplicada ou inválida';
      IF j<=1 OR k<2 THEN
        ASSERT NOT EXISTS(SELECT FROM caramel_request WHERE batch_id=lot),'CA-05/06';
      ELSIF k<5 THEN
        ASSERT (SELECT count(*)=1 FROM caramel_request WHERE batch_id=lot AND pos=k+1 AND resolved_at IS NULL),'CA-07/11';
        IF k=2 THEN
          expected:=(ARRAY[12,15,18,24,76.0/3])[j-1];
          ASSERT (SELECT abs(extract(epoch FROM due_at-t)-expected*60)<0.001 FROM caramel_request WHERE batch_id=lot AND pos=3),'CA-08/12';
        END IF;
      END IF;
      IF j=5 AND k=3 THEN
        ASSERT (SELECT outcome='Antecipada' FROM caramel_request WHERE batch_id=lot AND pos=3),'CA-09';
      END IF;
    END LOOP;
    IF j=0 THEN
      ASSERT (SELECT array_agg(pos)=ARRAY[3] FROM caramel_point WHERE batch_id=lot AND long_gap),'CA-03';
    END IF;
    IF j=-2 THEN
      INSERT INTO capture_sessions(batch_id,user_id,sector_id,source_application_id,timeout_seconds,status)
        VALUES(lot,uid,prod,app,30,'active');
    END IF;
    PERFORM portus_advance_caramelo_stage(lot,uid,2);
    ASSERT NOT EXISTS(SELECT FROM caramel_request WHERE batch_id=lot AND resolved_at IS NULL),'CA-01';
    ASSERT (SELECT operator_name='qa_caramel' AND ended_at IS NOT NULL FROM caramel_cycle WHERE batch_id=lot),'CA-01 histórico';
    IF j=6 THEN ASSERT (SELECT final_notice='Aviso ativo' FROM caramel_cycle WHERE batch_id=lot),'CA-01 aviso'; END IF;
    IF j=4 THEN
      ASSERT (SELECT due_at>base_at FROM caramel_request WHERE batch_id=lot AND pos=4),'RF-13 postergação';
    END IF;
    IF j=5 THEN
      ASSERT (SELECT due_at<base_at FROM caramel_request WHERE batch_id=lot AND pos=4),'RF-13 antecipação';
    END IF;
    IF j<=0 THEN ASSERT NOT EXISTS(SELECT FROM caramel_reference WHERE product_id=pid),'CA-05'; END IF;
  END LOOP;
END $$;
ROLLBACK;
