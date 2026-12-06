// Offline candidate only; never writes or approves a production profile.
export function buildReferenceCandidate(lots, policy) {
 if(!policy||!policy.productId||!Number.isInteger(policy.minimumLots)||policy.minimumLots<2||!Array.isArray(policy.minutes)||policy.minutes.length<2||policy.minutes[0]!==0||policy.minutes.some((x,i)=>!Number.isFinite(x)||x<0||(i&&x<=policy.minutes[i-1])))throw Error("Invalid calibration policy");
 if(!Array.isArray(lots)||lots.length<policy.minimumLots||new Set(lots.map(l=>String(l.batchId))).size!==lots.length)throw Error("Insufficient distinct lots");
 const curves=lots.map(l=>{
  if(l.validated!==true||l.kind!=="real"||String(l.productId)!==String(policy.productId)||!Array.isArray(l.samples)||l.samples.length<3||l.samples.some(s=>s.sector!=="PRODUCTION"||s.valid!==true||!Number.isFinite(s.absorbance)||s.absorbance<0||!Number.isFinite(Date.parse(s.colorAt))))throw Error("Invalid historical lot");
  const origin=Date.parse(l.samples[0].colorAt);
  const points=l.samples.map(s=>({minute:(Date.parse(s.colorAt)-origin)/60000,absorbance:s.absorbance}));
  if(points.some((s,i)=>i&&s.minute<=points[i-1].minute))throw Error("Non-increasing historical time");
  return points;
 });
 const stages=policy.minutes.map(minute=>{
  const values=curves.map(c=>{const j=c.findIndex(s=>s.minute>=minute);if(j<0)return null;if(j===0)return c[0].absorbance;const a=c[j-1],b=c[j];return a.absorbance+(b.absorbance-a.absorbance)*(minute-a.minute)/(b.minute-a.minute)}).filter(v=>v!==null).sort((a,b)=>a-b);
  if(values.length<policy.minimumLots)throw Error("Insufficient coverage at stage");
  return {minute,min:values[0],max:values.at(-1),median:values.length%2?values[(values.length-1)/2]:(values[values.length/2-1]+values[values.length/2])/2,lotCount:values.length};
 });
 return {productId:String(policy.productId),approved:false,method:"historical-interpolation-envelope-v1",sourceBatchIds:lots.map(l=>String(l.batchId)),stages,policy,requiresBacktest:true};
}
