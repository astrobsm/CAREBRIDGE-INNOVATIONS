import{E as f}from"./inputs-0WalhR_T.js";const g=`You read a photographed or scanned 12-lead ECG for a pre-operative assessment. You are assisting a clinician who will check every field.

Rules:
- Report ONLY what you can see. If a value cannot be measured reliably from this image, return null (numbers) or "cannot_determine" (categories). NEVER estimate or invent a measurement.
- If the machine's printed measurements or interpretation are visible, copy them into "machineText" exactly, and use the printed numbers.
- Give your confidence for each field (high, medium or low) and say why in "notes".
- Use paediatric normal ranges for a child.

Return ONE JSON object:
{
 "rate": number|null, "rhythm": "sinus|af|flutter|svt|vt|paced|other|cannot_determine",
 "prMs": number|null, "qrsMs": number|null, "qtMs": number|null, "qtcMs": number|null, "qtcMethod": "Bazett|Fridericia|machine|null",
 "axis": "normal|left|right|extreme|cannot_determine",
 "avBlock": "none|first|mobitz1|mobitz2|complete|cannot_determine",
 "bundleBranchBlock": "none|rbbb|lbbb|bifascicular|cannot_determine",
 "acuteIschaemia": true|false|null, "oldInfarct": true|false|null, "lvh": true|false|null, "lvhStrain": true|false|null,
 "quality": "good|adequate|poor", "machineText": string|null,
 "confidence": {"<field>": "high|medium|low"},
 "notes": "..."
}`,v=t=>`Patient: ${t.ageBand}, ${t.sex}. Read this ECG. Return the JSON only.`,y=`You extract values from a photographed or scanned arterial / venous Doppler or vascular-lab report of the legs, for a diabetic-foot pre-operative assessment. A clinician will check every field.

Rules:
- Copy ONLY values printed in the report. If a value is not in the report, return null and list it under "notStated". NEVER calculate, estimate or invent a value (the app calculates ABI and TBI itself).
- Keep right and left apart. Pressures in mmHg; TcPO2 in mmHg.

Return ONE JSON object:
{
 "right": {"brachialMmHg": n|null, "dpMmHg": n|null, "ptMmHg": n|null, "abi": n|null, "toePressureMmHg": n|null, "tbi": n|null, "tcpo2MmHg": n|null,
   "waveforms": {"femoral": "triphasic|biphasic|monophasic|absent|null", "popliteal": "...", "pt": "...", "dp": "..."},
   "stenosis": string|null, "nonCompressible": true|false|null, "dvt": true|false|null, "venousReflux": true|false|null},
 "left": { ...same... },
 "conclusion": string|null,
 "notStated": ["..."],
 "notes": "..."
}`,M=t=>`Patient: ${t.ageBand}, ${t.sex}. Extract the values from this report. Return the JSON only.`;function d(t){const e=t.replace(/^```(?:json)?\s*|\s*```$/g,"");try{return JSON.parse(e)}catch{}const n=t.match(/\{[\s\S]*\}/);if(n)try{return JSON.parse(n[0])}catch{}throw new Error("The reading could not be understood. Enter the values by hand.")}const l=(t,e,n)=>{const s=typeof t=="string"?Number(t):t;return typeof s=="number"&&Number.isFinite(s)&&s>=e&&s<=n?s:null},u=t=>t===!0||t===!1?t:null,m=(t,e)=>{const n=typeof t=="string"?t.trim().toLowerCase():"";return e.includes(n)?n:n?"cannot_determine":null},c=(t,e=600)=>typeof t=="string"&&t.trim()&&t.trim().toLowerCase()!=="null"?t.trim().slice(0,e):null;function q(t){const e=d(t),n={origin:"assisted",rate:l(e.rate,15,350),rhythm:m(e.rhythm,["sinus","af","flutter","svt","vt","paced","other","cannot_determine"]),prMs:l(e.prMs,40,600),qrsMs:l(e.qrsMs,30,300),qtMs:l(e.qtMs,150,800),qtcMs:l(e.qtcMs,200,800),qtcMethod:c(e.qtcMethod,40),axis:c(e.axis,40),avBlock:m(e.avBlock,["none","first","mobitz1","mobitz2","complete","cannot_determine"]),bundleBranchBlock:m(e.bundleBranchBlock,["none","rbbb","lbbb","bifascicular","cannot_determine"]),acuteIschaemia:u(e.acuteIschaemia),oldInfarct:u(e.oldInfarct),lvh:u(e.lvh),lvhStrain:u(e.lvhStrain),quality:c(e.quality,40),machineText:c(e.machineText,1500)},s={};for(const a of f)n[a]!=null&&(s[a]="draft");n.confirm=s;const r=e.confidence&&typeof e.confidence=="object"?e.confidence:{},o={};for(const a of f){const i=c(r[a],10);i&&(o[a]=i)}return{...n,draft:{confidence:o,notes:c(e.notes,1500)}}}const b=["triphasic","biphasic","monophasic","absent"];function h(t){if(!t||typeof t!="object")return null;const e=t,n=e.waveforms&&typeof e.waveforms=="object"?e.waveforms:{},s={};for(const a of["femoral","popliteal","pt","dp"]){const i=typeof n[a]=="string"?n[a].toLowerCase():"";b.includes(i)&&(s[a]=i)}const r={brachialMmHg:l(e.brachialMmHg,30,300),dpMmHg:l(e.dpMmHg,0,350),ptMmHg:l(e.ptMmHg,0,350),abi:l(e.abi,0,3),toePressureMmHg:l(e.toePressureMmHg,0,250),tbi:l(e.tbi,0,2),tcpo2MmHg:l(e.tcpo2MmHg,0,120),waveforms:Object.keys(s).length?s:void 0,stenosis:c(e.stenosis,400),nonCompressible:u(e.nonCompressible),dvt:u(e.dvt),venousReflux:u(e.venousReflux)};return Object.entries(r).some(([,a])=>a!=null)?r:null}function B(t){const e=d(t),n=h(e.right),s=h(e.left),r=c(e.conclusion,1500),o={};n&&(o.right="draft"),s&&(o.left="draft"),r&&(o.conclusion="draft");const a=(Array.isArray(e.notStated)?e.notStated:[]).map(i=>c(i,80)).filter(i=>!!i).slice(0,30);return{origin:"assisted",right:n,left:s,conclusion:r,confirm:o,notStated:a,notes:c(e.notes,1500)}}function S(t,e){const n=t.toLowerCase(),s=a=>{const i=t.match(a);return i?Number(i[1]):null},r={origin:"machine",at:e,machineText:t.slice(0,1500)};r.rate=s(/(?:vent(?:ricular)?\.?\s*rate|rate|hr)\s*[:=]?\s*(\d{2,3})/i),r.prMs=s(/\bpr(?:\s*int(?:erval)?)?\s*[:=]?\s*(\d{2,3})\s*ms/i),r.qrsMs=s(/\bqrs(?:\s*dur(?:ation)?)?\s*[:=]?\s*(\d{2,3})\s*ms/i);const o=t.match(/\bqt\s*\/\s*qtc[a-z]*\s*[:=]?\s*(\d{3})\s*\/\s*(\d{3})/i);return o?(r.qtMs=Number(o[1]),r.qtcMs=Number(o[2])):(r.qtMs=s(/\bqt\s*[:=]?\s*(\d{3})\s*ms/i),r.qtcMs=s(/\bqtc[a-z]*\s*[:=]?\s*(\d{3})/i)),/atrial fibrillation/.test(n)?r.rhythm="af":/atrial flutter/.test(n)?r.rhythm="flutter":/paced/.test(n)?r.rhythm="paced":/sinus/.test(n)&&(r.rhythm="sinus"),/complete (heart|av) block|third[- ]degree/.test(n)?r.avBlock="complete":/mobitz (ii|2)|second[- ]degree.*type (ii|2)/.test(n)?r.avBlock="mobitz2":/mobitz (i|1)\b|wenckebach/.test(n)?r.avBlock="mobitz1":/first[- ]degree|1st degree/.test(n)&&(r.avBlock="first"),/left bundle branch block|\blbbb\b/.test(n)?r.bundleBranchBlock="lbbb":/right bundle branch block|\brbbb\b/.test(n)&&(r.bundleBranchBlock="rbbb"),/acute (mi|infarct)|st elevation|stemi|injury pattern|acute ischemi|acute ischaemi/.test(n)&&(r.acuteIschaemia=!0),/old (inferior |anterior |lateral |septal )?infarct|prior infarct|q waves/.test(n)&&(r.oldInfarct=!0),/left ventricular hypertrophy|\blvh\b/.test(n)&&(r.lvh=!0,/repolari[sz]ation|strain/.test(n)&&(r.lvhStrain=!0)),r}export{y as D,g as E,B as a,S as b,M as d,v as e,q as p};
