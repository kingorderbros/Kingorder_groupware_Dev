// 사용법: node tools/e2e-customer-id-server.js .   (맥 크롬 헤드리스 · npm run check 에는 넣지 않음)
// 2026-12-03 (v1.1.62) — 업체 번호를 서버(next_customer_ids)에서 받기
//   · 내 화면 목록이 늦어(남이 방금 등록한 업체가 없음) 있어도 서버 번호를 써서 겹치지 않는지
//   · 서버 함수가 없으면 예전 방식(화면 번호)으로 만드는지
//   · 엑셀 업로드 전 새 줄 수 세기
//   · 같은 번호로 거절(kob-db-dup)되면 새 번호로 다시 저장하는지
const http=require('http'),fs=require('fs'),path=require('path'),pp=require('puppeteer-core');const ROOT=process.argv[2]||'.';
const srv=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';if(p==='/config/app-config.js'){r.writeHead(200);return r.end("window.KOB_CONFIG={env:'dev',supabaseUrl:'',supabaseAnonKey:'',apiBase:''};");}
 if(p.startsWith('/api/')){r.writeHead(404);return r.end('{}');}
 fs.readFile(path.join(ROOT,p),(e,b)=>{if(e){r.writeHead(404);return r.end();}r.writeHead(200,{'content-type':p.endsWith('.html')?'text/html; charset=utf-8':p.endsWith('.js')?'text/javascript':p.endsWith('.png')?'image/png':'application/octet-stream'});r.end(b);});});
srv.listen(8806,async()=>{const br=await pp.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:'new'});const pg=await br.newPage();await pg.setViewport({width:1400,height:900});
 const errs=[];pg.on('pageerror',e=>errs.push(String(e).slice(0,160)));pg.on('dialog',d=>d.accept());
 await pg.goto('http://localhost:8806/',{waitUntil:'networkidle0'});await pg.evaluate(()=>enterApp({email:'daniel@kingorder.co.kr',dept:'admin',name:'정장훈'}));
 const out=await pg.evaluate(async()=>{
   const r={};
   const real=window.kobDb;
   // 가짜 서버 — 서버에는 c50 까지 있고, 내 화면에는 c40 까지만 있음(늦게 따라온 화면)
   let serverMax=50, counter=0, rpcCalls=0, rpcFail=false;
   const fake=Object.create(real);
   Object.defineProperty(fake,'mode',{get:()=> 'supabase'});
   Object.defineProperty(fake,'authed',{get:()=> true});
   fake.rpc=async(name,args)=>{ rpcCalls++; if(rpcFail||name!=='next_customer_ids') throw new Error('함수 없음'); const k=args.p_count||1; counter=Math.max(counter,serverMax)+k; return counter-k+1; };
   window.kobDb=fake;
   customers.splice(0,customers.length);
   for(let i=1;i<=40;i++) customers.push({id:'c'+i,name:'업체'+i,kind:'direct',status:'미거래'});
   customerIdPool.length=0; syncCustomerIdCounter();
   r.localNext='c'+customerIdCounter;                        // 예전 방식이면 c41 (서버에 이미 있는 번호)
   await fillCustomerIdPool(3);
   r.pool=customerIdPool.slice();                             // [51,52,53]
   r.id1=newCompanyId(); r.id2=newCompanyId();                // c51, c52
   await new Promise(s=>setTimeout(s,20));
   r.poolAfter=customerIdPool.length;                         // 다시 3개 이상
   // 서버 함수가 없을 때 — 예전 방식
   customerIdPool.length=0; rpcFail=true;
   await fillCustomerIdPool(1);
   r.fallback=newCompanyId();
   rpcFail=false;
   // 엑셀 새 줄 수
   customers.push({id:'c900',name:'기존 사업자',businessNo:'111-11-11111',kind:'direct'});
   r.countNew=countNewCompanyRows([['업체 1',''],['새 가게',''],['기존사업자다른이름','1111111111'],['',''],['다른 새 가게','222-22-22222']], x=>x[0], x=>x[1]);   // 업체1(상호 같음)·기존 사업자 제외 → 2
   await reserveCustomerIds(r.countNew);
   r.reserved=customerIdPool.length>=2;
   // 같은 번호로 거절됨 → 새 번호로 다시 저장
   const saved=[]; fake.save=(t,row)=>{ saved.push(row.id+':'+row.name); return Promise.resolve(); };
   const before=customers.length;
   window.dispatchEvent(new CustomEvent('kob-db-dup',{detail:{table:'customers',id:'c41',mine:{id:'c41',name:'7번가 본사',kind:'direct',contactName:'킹오더'}}}));
   await new Promise(s=>setTimeout(s,100));
   const again=customers.find(c=>c.name==='7번가 본사');
   r.dupResaved=again?again.id:'(없음)';
   r.dupSavedCall=saved.find(x=>x.endsWith(':7번가 본사'))||'(저장 안 함)';
   r.dupAdded=customers.length-before;
   // v1.1.64 — 같은 번호 거절 때 열려 있던 가맹점 상세 창이 남의 업체를 고치지 않는지
   customers.push({id:'c77',name:'남의 업체',kind:'direct',status:'미거래',contactName:'남'});
   openCustomerModal('c77');                                   // (내가 방금 등록해 c77 로 연 창이라고 가정)
   await fillCustomerIdPool(3);
   window.dispatchEvent(new CustomEvent('kob-db-dup',{detail:{table:'customers',id:'c77',mine:{id:'c77',name:'내 가게',kind:'direct'}}}));
   await new Promise(s=>setTimeout(s,100));
   r.repointed=document.getElementById('edit-customer-id').value;
   try { submitCustomer({preventDefault(){}}); } catch(e) { r.submitErr=String(e).slice(0,80); }
   r.otherKept=(customers.find(c=>c.id==='c77')||{}).name;
   try{closeCustomerModal();}catch(e){}
   // 업체 등록 창을 열면 저장 전에 번호를 받아 둠 (v1.1.63)
   customerIdPool.length=0; openPartnerModal(); await new Promise(s=>setTimeout(s,50));
   r.modalPrefill=customerIdPool.length; closePartnerModal();
   customerIdPool.length=0; openCustomerModal(); await new Promise(s=>setTimeout(s,50));
   r.custModalPrefill=customerIdPool.length; try{closeCustomerModal();}catch(e){}
   window.kobDb=real;
   return r;
 });
 const ok={
   '예전 방식이면 c41(서버와 겹침)':out.localNext==='c41',
   '서버 번호 51~53 받음':JSON.stringify(out.pool)==='[51,52,53]',
   '새 번호 c51 · c52':out.id1==='c51'&&out.id2==='c52',
   '쓰고 나면 다시 받아 둠':out.poolAfter>=3,
   '서버 함수 없으면 화면 번호':/^c\d+$/.test(out.fallback),
   '엑셀 새 줄 수 2':out.countNew===2,
   '엑셀 전 번호 미리 받음':out.reserved,
   '같은 번호 거절 → 새 번호로 다시 저장':out.dupResaved!=='c41'&&out.dupResaved!=='(없음)'&&out.dupSavedCall.startsWith(out.dupResaved+':')&&out.dupAdded===1,
   '같은 번호 거절 때 열린 창은 새 번호로 바뀜':!!out.repointed&&out.repointed!=='c77',
   '열린 창을 저장해도 남의 업체는 그대로':out.otherKept==='남의 업체',
   '업체 등록 창 열면 번호 미리 받음':out.modalPrefill>=3&&out.custModalPrefill>=3,
   '화면 오류 없음':errs.length===0,
 };
 console.log(JSON.stringify(out,null,1));
 Object.entries(ok).forEach(([k,v])=>console.log((v?'통과':'실패')+' — '+k));
 if(errs.length)console.log('화면 오류:',errs);
 const fail=Object.values(ok).filter(v=>!v).length;
 console.log(fail?`실패 ${fail}건`:'모두 통과');
 await br.close();srv.close();process.exit(fail?1:0);});
