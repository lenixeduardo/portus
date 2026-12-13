// PostgreSQL de teste com migrations e seed/reference.sql. Cada cenário é revertido.
import {Client} from "pg";
import {test} from "node:test";
import assert from "node:assert/strict";

function scenario(name,run) {
  test(name,async()=>{
    const db=new Client();
    await db.connect();
    const rows=async(sql,...params)=>(await db.query(sql,params)).rows;
    const one=async(...args)=>(await rows(...args))[0];
    try {
      await rows("BEGIN");
      const {uid}=await one("INSERT INTO users(username,password_hash,display_name,role) VALUES('qa_accept','unused','QA','operator') RETURNING id AS uid");
      const {prod,app,eq}=await one(`SELECT (SELECT id FROM sectors WHERE code='PRODUCTION') prod,
        (SELECT id FROM applications WHERE code='PORTUS') app,(SELECT id FROM equipments WHERE code='ESPECTROFOTOMETRO') eq`);
      await rows("INSERT INTO user_sector_permissions(user_id,sector_id,can_read,can_open,can_capture,can_move) VALUES($1,$2,true,true,true,true)",uid,prod);
      const product=async(name,min,max)=>(await one("SELECT portus_save_product_with_color(null,$1,null,'qa_accept',$2,$3) id",name,min,max)).id;
      const pid=await product("CORPAL QA",10,12);
      let seq=0;
      async function read(id,minute,value,options={}) {
        const {sid}=await one(`INSERT INTO capture_sessions(batch_id,user_id,sector_id,source_application_id,timeout_seconds,status,wavelength_equipment_id,wavelength_nm)
          VALUES($1,$2,$3,$4,30,'completed',$5,$6) RETURNING id sid`,id,uid,prod,app,eq,options.nm??610);
        await rows(`INSERT INTO readings(batch_id,equipment_id,capture_session_id,value_raw,value_parsed,captured_at,parse_failure_reason)
          SELECT $1,$2,$3,$4,$5,now()+$6*interval '1 min',$7 FROM generate_series(1,$8::int)`,
          id,eq,sid,options.raw??String(value),String(value),minute,options.error??null,options.repeat??1);
      }
      async function start(productId=pid) {
        const {id}=await one("SELECT id FROM open_batch($1,$2,$3,$4,$5,'A')",productId,"QA-ACCEPT-"+(++seq),uid,app,prod);
        await read(id,-120,1);
        await rows("SELECT portus_advance_caramelo_stage($1,$2,1)",id,uid);
        return id;
      }
      const finish=id=>rows("SELECT portus_advance_caramelo_stage($1,$2,2)",id,uid);
      const pending=id=>one(`SELECT pos,due_at<=now() active,extract(epoch FROM due_at-now())::float8/60 minutes
        FROM caramel_request WHERE batch_id=$1 AND resolved_at IS NULL`,id);
      const ref=pos=>one("SELECT seconds::float8/60 minutes,samples::int n FROM caramel_reference WHERE product_id=$1 AND pos=$2",pid,pos);
      const cycle=id=>one("SELECT * FROM caramel_cycle WHERE batch_id=$1",id);
      async function train(gap=15,count=5) {
        const id=await start();
        for(let i=0;i<count;i++)await read(id,[-100,-90,-90+gap,-75+gap,-60+gap][i],i+1);
        await finish(id);
        return id;
      }
      await run({rows,one,product,pid,read,start,finish,pending,ref,cycle,train,uid});
    } finally {await db.query("ROLLBACK");await db.end();}
  });
}

scenario("RF-01 / CA-01 · conclusão vazia e aviso vencido",async({start,read,finish,cycle,pending,train})=>{
  const empty=await start();await finish(empty);
  assert.equal((await cycle(empty)).total,0);
  await train();
  const id=await start();await read(id,-30,1);await read(id,-20,2);
  assert.ok((await pending(id)).active);
  await finish(id);
  const c=await cycle(id);
  assert.ok(c.ended_at);assert.equal(c.operator_name,"qa_accept");assert.equal(c.total,2);
  assert.equal(c.final_notice,"Aviso ativo");assert.equal(await pending(id),undefined);
});
scenario("RF-02 / CA-02 · contador e repetição do evento",async({start,read,cycle,rows})=>{
  const id=await start();assert.equal((await cycle(id)).total,0);
  await read(id,-2,1,{repeat:2});await read(id,-1,2,{error:"bad"});await read(id,0,3);
  await rows("SELECT caramel_record(r) FROM readings r WHERE r.batch_id=$1 AND caramelo_stage_number=2",id);
  assert.equal((await cycle(id)).total,2);
  assert.deepEqual(await rows("SELECT pos,color::int FROM caramel_point WHERE batch_id=$1 ORDER BY pos",id),[{pos:1,color:1},{pos:2,color:3}]);
});
scenario("RF-03 / CA-02,10 · duas ondas sem peso, isolamento de produto e etapa",async({product,start,read,cycle,pending,train,rows,uid})=>{
  await train();const id=await start(await product("CORPAL B",10,12));
  await read(id,-5,1,{nm:610});await read(id,0,2,{nm:620});
  assert.equal((await cycle(id)).total,2);assert.equal(await pending(id),undefined);
  await rows("SELECT portus_release_caramelo_final_analysis($1,$2)",id,uid);await read(id,1,5);
  assert.equal((await cycle(id)).total,2);
});
scenario("RF-04 / CA-03 · 60 e 61 minutos, intervalo integral na referência",async({start,read,finish,ref,rows,pending})=>{
  const id=await start();for(const m of [-130,-70,-9,0])await read(id,m,2);
  assert.deepEqual(await rows("SELECT pos,elapsed::int FROM caramel_point WHERE batch_id=$1 AND long_gap",id),[{pos:3,elapsed:3660}]);
  assert.equal(await pending(id),undefined);await finish(id);assert.equal((await ref(3)).minutes,61);
});
scenario("RF-05 / CA-04 · validação e igualdade dos limites",async({one,product,rows})=>{
  await rows("SAVEPOINT invalid_range");
  await assert.rejects(product("CORPAL C",12,10),{code:"23514"});
  await rows("ROLLBACK TO invalid_range");
  const id=await product("CORPAL C",10,10);
  assert.ok((await one("SELECT color_min=10 AND color_max=10 ok FROM products WHERE id=$1",id)).ok);
});
scenario("RF-06 / CA-05 · início anterior à ativação",async({start,read,rows,finish,cycle,ref})=>{
  const id=await start();await rows("UPDATE caramel_cycle SET started_at=(SELECT activated_at FROM caramel_rule)-interval '1 day' WHERE batch_id=$1",id);
  for(let i=1;i<=4;i++)await read(id,i-5,i);
  await finish(id);assert.equal((await cycle(id)).total,4);assert.equal(await ref(3),undefined);
});
scenario("RF-07 / CA-05,06 · mínimo de quatro após conclusão apenas da etapa",async({train,start,read,ref,finish,one,pending})=>{
  await train(15,3);assert.equal(await ref(3),undefined);
  const id=await start();for(let i=1;i<=4;i++)await read(id,i-5,i);
  assert.equal(await ref(3),undefined);assert.equal(await pending(id),undefined);
  await finish(id);assert.equal((await ref(3)).n,1);
  assert.equal((await one("SELECT status FROM batches WHERE id=$1",id)).status,"open");
});
scenario("RF-08 / CA-08 · janela móvel e reprocessamento",async({train,ref,rows})=>{
  for(const [gap,mean] of [[12,12],[18,15],[24,18],[30,24]]){
    const id=await train(gap);await rows("SELECT caramel_record(r) FROM readings r WHERE batch_id=$1 AND caramelo_stage_number=2",id);
    assert.equal((await ref(3)).minutes,mean);
  }
  assert.equal((await ref(3)).n,3);
});
scenario("RF-09 / CA-07 · sem pedido inicial e 15 minutos após a segunda",async({train,start,read,pending,pid,rows,cycle})=>{
  await train();const id=await start();await read(id,-10,1);assert.equal(await pending(id),undefined);
  await read(id,0,2);assert.deepEqual(await pending(id),{pos:3,active:false,minutes:15});
  await rows("UPDATE products SET color_max=null WHERE id=$1",pid);
  const partial=await start();
  await read(partial,-10,1);await read(partial,0,2);
  assert.equal((await cycle(partial)).total,2);assert.equal(await pending(partial),undefined);
});
scenario("RF-10 / CA-07,10 · uma pendência por lote no vencimento",async({train,start,read,pending,rows})=>{
  await train();const a=await start(),b=await start();
  for(const id of [a,b]){await read(id,-25,1);await read(id,-15,2,{repeat:2});}
  assert.deepEqual(await pending(a),{pos:3,active:true,minutes:0});
  await read(b,0,10);assert.equal(await pending(b),undefined);
  assert.equal((await rows("SELECT * FROM caramel_request WHERE batch_id=$1 AND resolved_at IS NULL",a)).length,1);
});
scenario("RF-11 / CA-09,10 · leitura antecipada, inválida e externa",async({train,start,read,pending,one,rows,uid})=>{
  const old=await train();const id=await start();await read(id,-23,1);await read(id,-13,2);
  await rows("SELECT portus_release_caramelo_final_analysis($1,$2)",old,uid);await read(old,0,4);
  await read(id,-1,"inválida");assert.equal((await pending(id)).minutes,2);
  await read(id,0,10);assert.equal(await pending(id),undefined);
  assert.equal((await one("SELECT outcome FROM caramel_request WHERE batch_id=$1 AND pos=3",id)).outcome,"Antecipada");
});
scenario("RF-12 / CA-11 · 3ª, 4ª, 5ª e extrapolação de intervalo seguinte",async({train,start,read,pending})=>{
  await train(15,4);await train();const id=await start();await read(id,-50,1);
  for(let i=2;i<=4;i++){await read(id,-50+i*10,i);assert.equal((await pending(id)).pos,i+1);}
  await read(id,0,5);assert.equal((await pending(id)).pos,6);
  for(const color of [10,12,13]){
    const other=await start();await read(other,-30,1);await read(other,-20,2);
    await read(other,-10,color);assert.equal(await pending(other),undefined);
    await read(other,0,3);assert.equal((await pending(other)).pos,5);
  }
});
scenario("RF-13 / CA-12 · tendência rápida, lenta e sem estimativa",async({train,start,read,pending})=>{
  async function forecast(value,expected){
    const id=await start();await read(id,-10,1);await read(id,0,value);
    assert.equal((await pending(id)).minutes,expected);
  }
  await train();await train();await forecast(5,15);
  await train();await forecast(5,11.25);await forecast(1.1,18.75);await forecast(1,15);
});

scenario("RF-12/13 · extrapolação após quatro pontos, auditoria e classificação",async({train,start,read,pending,one,rows})=>{
  const refs=[];
  for(let i=0;i<3;i++) refs.push(String(await train(15,4)));
  const id=await start();
  for(let i=1;i<=5;i++) await read(id,-60+i*10,i);
  assert.equal((await pending(id)).pos,6);
  const audit=await one("SELECT method,reference_ids::text[] refs,trend_factor::float8 factor,color_min_used::int min FROM caramel_request WHERE batch_id=$1 AND pos=6",id);
  assert.equal(audit.method,"último intervalo histórico");
  assert.deepEqual(audit.refs,[...refs].reverse());
  assert.ok(audit.factor>=0.75&&audit.factor<=1.25);
  assert.equal(audit.min,10);
  await read(id,0,10);
  assert.equal(await pending(id),undefined);
  assert.equal((await one("SELECT classification FROM caramel_point WHERE batch_id=$1 AND pos=6",id)).classification,"Na faixa");
});
