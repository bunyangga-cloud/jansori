'use strict';
/* JANSORI 1단계. 글과 목소리는 이 휴대폰 안에만 저장한다. 서버로 보내는 코드는 없다 */
const $=id=>document.getElementById(id),wait=ms=>new Promise(r=>setTimeout(r,ms)),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
/* 시험용: 주소 끝에 ?fast 를 붙이면 지수가 5배로 오르고 20초 뒤에 다시 듣기를 권한다. 기록은 따로 저장된다 */
const FAST=new URLSearchParams(location.search).has('fast'),NS=FAST?'jansori-fast':'jansori';
const LATER=FAST?20e3:3*36e5,MAXSEC=180;
const UA=navigator.userAgent,ALONE=navigator.standalone===true||matchMedia('(display-mode:standalone)').matches,IOS=/iPhone|iPad/.test(UA),KAKAO=/KAKAOTALK/i.test(UA);
const SR=window.SpeechRecognition||window.webkitSpeechRecognition,AC=window.AudioContext||window.webkitAudioContext;
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
const WHO={daughter:'딸',wife:'아내'},ROLE={daughter:'자녀',wife:'배우자'},NEUN={daughter:'딸은',wife:'아내는'};   /* 앞이 자녀, 뒤가 배우자 */
/* 사람마다 있는 영상과 탁자 색(FACE)은 people.js 에 있고, 도구/사이트-영상.py 가 만든다 */

/* ===== 그림 기호 ===== */
const I={mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',set:'<path d="M4 8h7M17 8h3M4 16h3M13 16h7"/><circle cx="14" cy="8" r="2.6"/><circle cx="10" cy="16" r="2.6"/>',list:'<path d="M4 6h16M4 12h16M4 18h10"/>',chart:'<path d="M4 6h15M4 12h10M4 18h6"/>',play:'<path d="M8 5l11 7-11 7z"/>',pause:'<path d="M8 5v14M16 5v14"/>',stop:'<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',back:'<path d="M15 5l-7 7 7 7"/>',go:'<path d="M9 5l7 7-7 7"/>'};
const ic=n=>`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;

/* ===== 저장 ===== */
const FRESH=()=>({v:1,who:'wife',p:Object.fromEntries(Object.keys(WHO).map(w=>[w,{idx:0,peak:0,full:0,start:0,days:0,scars:[]}])),pin:null,miss:0,hold:0,stt:true,seen:0,tip:0});
let S=FRESH();try{const o=JSON.parse(localStorage.getItem(NS));if(o&&o.v===1){const p=Object.assign(S.p,o.p);S=Object.assign(S,o,{p});if(!WHO[S.who])S.who='wife'}}catch{}
const saveS=()=>{try{localStorage.setItem(NS,JSON.stringify(S))}catch{}};
const P=()=>S.p[S.who];
let M=[];                       /* 말 목록 (목소리는 들을 때만 꺼낸다) */
let DB=null;
const db=()=>DB??=new Promise((ok,no)=>{const q=indexedDB.open(NS,1);q.onupgradeneeded=()=>{q.result.createObjectStore('say',{keyPath:'uid'});q.result.createObjectStore('voice',{keyPath:'uid'})};q.onsuccess=()=>{q.result.onclose=()=>{DB=null};ok(q.result)};q.onerror=()=>{DB=null;no(q.error)}});
async function tx(mode,fn){const d=await db();return new Promise((ok,no)=>{const t=d.transaction(['say','voice'],mode),q=fn(t.objectStore('say'),t.objectStore('voice'));t.oncomplete=()=>ok(q&&q.result);t.onerror=t.onabort=()=>no(t.error||new Error('저장 실패'))})}
const putSay=r=>tx('readwrite',s=>{s.put(r)}),getVoice=u=>tx('readonly',(s,v)=>v.get(u)),delSay=u=>tx('readwrite',(s,v)=>{s.delete(u);v.delete(u)});
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);

/* ===== 날짜 말 ===== */
const D0=t=>{const d=new Date(t);d.setHours(0,0,0,0);return d.getTime()};
const part=h=>h<5?'새벽':h<11?'아침':h<17?'낮':h<21?'저녁':'밤';
function day(t){const d=new Date(t),n=Math.round((D0(Date.now())-D0(t))/864e5),p=part(d.getHours());return n===0?'오늘 '+p:n===1?(p==='밤'?'어젯밤':'어제 '+p):`${d.getFullYear()===new Date().getFullYear()?'':d.getFullYear()+'년 '}${d.getMonth()+1}월 ${d.getDate()}일`}
const clock=t=>{const d=new Date(t);return `${d.getHours()%12||12}:${String(d.getMinutes()).padStart(2,'0')}`};
const when=t=>day(t)+' '+clock(t);

/* ===== 말 나누기: 휴대폰 안의 낱말 목록으로만 한다 ===== */
const KINDS={
 '공부':/공부|숙제|학원|성적|시험|책(좀|을|은|이라도)|점수|수학|영어|학교|대학|문제집|등수|과외/g,
 '스마트폰':/스마트폰|휴대폰|핸드폰|폰좀|유튜브|인스타|게임|카톡|틱톡|릴스|쇼츠|컴퓨터/g,
 '외모·살':/살좀|살빼|살쪘|살쪄|다이어트|뚱뚱|몸무게|외모|못생|화장|머리꼴|옷이그|배나/g,
 '취업·결혼':/취업|취직|이력서|면접|백수|결혼|시집|장가|애인|직장|손주/g,
 '돈':/돈|카드값|월급|생활비|용돈|적금|대출|빚|사치|명품|아껴|벌어|통장/g,
 '생활 습관':/일어나|늦잠|늦었|일찍|늦게|치워|청소|빨래|정리|설거지|씻어|양말|담배|(?<![기수예미])술|잠좀|집안일/g,
 '식사':/밥|반찬|먹어|먹지|먹고|먹는|요리|식사|간식|배달|편식|국이/g,
 '비난·욕':/맨날|때문에|제대로|지긋지긋|뭐했어|뭘했어|말을말자|네가그렇지|니가그렇지|그런식|도대체|답답|짜증|정신차|못해|못하|어휴|싫어/g};
const SWEAR=/꺼져|닥쳐|미친|멍청|바보|새끼|씨발|시발|개새|병신|지랄|한심|쓰레기같|또라이|나가죽|\*\*|♥♥/g;
const NAMES=[...Object.keys(KINDS),'그 밖의 말'];
const tight=t=>t.replace(/\s+/g,''),hits=(t,r)=>(t.match(r)||[]).length;
function kindOf(text){
  const t=tight(text),bad=hits(t,SWEAR);let best='그 밖의 말',top=0;
  for(const[k,r]of Object.entries(KINDS)){const n=hits(t,r)+(k==='비난·욕'?bad*2:0);if(n>top){top=n;best=k}}
  return best;
}
/* 자해나 심한 폭력을 암시하는 말. 글자로 바뀐 말에서만 알 수 있다 */
const SELF=/죽고싶|죽어버리고싶|죽는게(낫|나을|나아)|자살|자해|(?<!랑|하고|같이|과|와)살(기싫|고싶지않)|뛰어내리|목을?(매달|매고|매버)|손목을?(긋|그어)|생을(끝|마감)|세상을?끝내|사라지고싶|없어지고싶/;
const HURT=/죽여(버|줄|놓)|죽일거|죽이고싶|칼로(?!리)|칼들|찔러(버|죽)|때려(죽|버)|패(죽|버리)|두들겨패|목을?졸|불을?(질러|지르)/;
const risk=t=>{t=tight(t);return SELF.test(t)?'self':HURT.test(t)?'hurt':''};

/* ===== 소리 ===== */
const au=$('au');let auUrl='';
function wav(x,sr){const b=new DataView(new ArrayBuffer(44+x.length*2)),s=(o,t)=>[...t].forEach((c,i)=>b.setUint8(o+i,c.charCodeAt()));s(0,'RIFF');b.setUint32(4,36+x.length*2,true);s(8,'WAVEfmt ');b.setUint32(16,16,true);b.setUint16(20,1,true);b.setUint16(22,1,true);b.setUint32(24,sr,true);b.setUint32(28,sr*2,true);b.setUint16(32,2,true);b.setUint16(34,16,true);s(36,'data');b.setUint32(40,x.length*2,true);for(let i=0;i<x.length;i++)b.setInt16(44+i*2,clamp(x[i],-1,1)*32767,true);return new Blob([b],{type:'audio/wav'})}
function setAu(blob){au.pause();if(auUrl)URL.revokeObjectURL(auUrl);auUrl=URL.createObjectURL(blob);au.src=auUrl}
/* 아이폰은 손으로 누른 순간에 한 번 소리를 내야 그 뒤에 이어서 재생할 수 있다 */
function wake(){try{setAu(wav(new Float32Array(800),8000));au.play().catch(()=>{})}catch{}}
function stretch(x,sr,f){
  const W=Math.round(sr*.02)*2,H=W/2,R=Math.round(sr*.01),n=Math.floor(x.length*f),o=new Float32Array(n+W),w=new Float32Array(W);for(let i=0;i<W;i++)w[i]=.5-.5*Math.cos(2*Math.PI*i/W);
  let prev=0;for(let p=0,k=0;p<n;p+=H,k++){const id=Math.round(p/f);let b=id;if(k){let bs=-Infinity;for(let d=-R;d<=R;d+=4){const q=id+d;if(q<0||q+W>=x.length)continue;let c=0;for(let i=0;i<W;i+=6)c+=x[q+i]*(x[prev+H+i]||0);if(c>bs){bs=c;b=q}}}
    for(let i=0;i<W;i++)o[p+i]+=(x[b+i]||0)*w[i];prev=b}
  return o.subarray(0,n);
}
function pitch(x,sr,p){const y=stretch(x,sr,p),o=new Float32Array(x.length);for(let i=0;i<o.length;i++){const t=i*p,a=t|0;o[i]=(y[a]||0)+((y[a+1]||0)-(y[a]||0))*(t-a)}return o}
/* 조용한 앞뒤를 자르고, 길면 가장 크게 말한 7초만 고른다 */
const LONG=7;
function cut(x,sr){
  const F=Math.round(sr*.05),n=Math.floor(x.length/F);if(n<2)return[0,x.length];
  const e=Array.from({length:n},(_,k)=>{let s=0;for(let i=k*F;i<(k+1)*F;i+=3)s+=x[i]*x[i];return s}),th=Math.max(...e)*.012;
  let a=e.findIndex(v=>v>th),b=n-1;while(b>a&&e[b]<=th)b--;a=Math.max(0,a-3);b=Math.min(n,b+5);
  const L=Math.round(LONG/.05);
  if(b-a>L){let s=0,best=-1,at=a;for(let i=a;i<b;i++){s+=e[i];if(i-a>=L)s-=e[i-L];if(i-a>=L-1&&s>best){best=s;at=i-L+1}}
    let q=at;for(let i=Math.max(a,at-10);i<=Math.min(b-L,at+10);i++)if(e[i]<e[q])q=i;a=q;b=a+L}
  return[a*F,Math.min(x.length,b*F)];
}
/* 역지사지에 쓸 목소리: 사용자가 고른 "높게". 휴대폰 안에서만 바꾼다 */
async function clipOf(r){
  const v=await getVoice(r.uid);if(!v)return{r,sec:2.5,text:short(r.text||'')};
  const c=new AC();try{
    const a=await c.decodeAudioData(v.buf.slice(0)),sr=a.sampleRate,x=a.getChannelData(0),[s,e]=cut(x,sr);
    const y=pitch(x.slice(s,e),sr,1.32);let m=0;for(const q of y)m=Math.max(m,Math.abs(q));const g=m>.001?Math.min(8,.85/m):1,f=Math.min(y.length/2,sr*.02);
    for(let i=0;i<y.length;i++)y[i]*=g*Math.min(1,i/f,(y.length-i)/f);
    let t=r.text||'';if(t.length>24&&(s>0||e<x.length)&&(e-s)/x.length<.92){let i=Math.round(t.length*s/x.length),j=Math.round(t.length*e/x.length);while(i>0&&t[i-1]!==' ')i--;while(j<t.length&&t[j]!==' ')j++;t=(i?'…':'')+t.slice(i,j).trim()+(j<t.length?'…':'')}
    return{r,sec:y.length/sr,blob:wav(y,sr),text:short(t,70)};
  }catch{return{r,sec:Math.min(LONG,r.ms/1000),blob:new Blob([v.buf],{type:v.type}),text:short(r.text||'')}}
  finally{c.close().catch(()=>{})}
}
const short=(t,n=60)=>t.length>n?t.slice(0,n).trim()+'…':t;

/* ===== 녹음 ===== */
let rec=null;
async function recStart(onText){
  const r={peak:0,chunks:[],base:'',now:'',end:true,tries:0};
  r.ctx=new AC();r.ctx.resume().catch(()=>{});
  try{if(navigator.audioSession)navigator.audioSession.type='play-and-record'}catch{}
  try{r.st=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}})}catch(e){r.ctx.close().catch(()=>{});throw e}
  const type=['audio/mp4','audio/webm;codecs=opus','audio/webm'].find(t=>window.MediaRecorder&&MediaRecorder.isTypeSupported(t));
  r.mr=new MediaRecorder(r.st,Object.assign({audioBitsPerSecond:64000},type?{mimeType:type}:{}));r.mr.ondataavailable=e=>{if(e.data.size)r.chunks.push(e.data)};
  r.done=new Promise(ok=>{r.mr.onstop=ok;r.mr.onerror=ok});
  const an=r.ctx.createAnalyser();an.fftSize=1024;r.ctx.createMediaStreamSource(r.st).connect(an);const buf=new Float32Array(1024);
  r.level=()=>{an.getFloatTimeDomainData(buf);let s=0;for(const x of buf)s+=x*x;const v=Math.sqrt(s/1024);r.peak=Math.max(r.peak,v);return v};
  r.text=()=>(r.base+' '+r.now).trim();
  r.st.getTracks().forEach(t=>t.onended=()=>{if(rec===r)ACT.stop()});
  r.mr.start(1000);r.t0=performance.now();
  if(S.stt&&SR)listen(r,onText);
  return r;
}
function listen(r,onText){
  const s=r.sr=new SR();r.end=false;s.lang='ko-KR';s.interimResults=true;s.continuous=true;
  s.onresult=e=>{let t='';for(const x of e.results)t+=x[0].transcript+' ';r.now=t.trim();onText(r.text())};
  s.onerror=e=>{if(/not-allowed|service|language/.test(e.error))r.tries=9};
  /* 말하는 도중에 글자 바꾸기만 멈추면 다시 켠다. 목소리 저장은 계속된다 */
  s.onend=()=>{r.end=true;r.base=r.text();r.now='';if(!r.over&&r.mr.state==='recording'&&r.tries++<5)setTimeout(()=>{if(!r.over)try{listen(r,onText)}catch{r.end=true}},250)};
  try{s.start()}catch{r.end=true;r.tries=9}
}
async function recStop(r){
  r.over=true;const ms=performance.now()-r.t0;
  if(r.sr&&!r.end){try{r.sr.stop()}catch{}for(let i=0;i<22&&!r.end;i++)await wait(80)}
  if(r.mr.state!=='inactive')r.mr.stop();await Promise.race([r.done,wait(4000)]);
  r.st.getTracks().forEach(t=>{t.onended=null;t.stop()});r.ctx.close().catch(()=>{});try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch{}
  const type=r.mr.mimeType||r.chunks[0]?.type||'audio/mp4';
  return{ms,type,buf:await new Blob(r.chunks,{type}).arrayBuffer(),peak:r.peak,text:r.text()};
}

/* ===== 얼굴 ===== */
const pic=$('pic'),live=$('live'),turnV=$('turn'),HOLD=[$('h1'),$('h2')],VID=[live,...HOLD,turnV];
/* 첫마디부터 웃음이 사라진다 */
const lvl=n=>n<=0?0:n<=30?25:n<=55?50:n<=80?75:100;
let dur=31.06,face=0,tok=0,stopAt=null,onStop=null,shade=0;
const src=(f,w=S.who)=>`media/${w}/${f}`;
/* 상대를 바꾸면 그림, 변하는 영상, 탁자 색을 그 사람 것으로 바꾼다 */
function dress(){
  tok++;stopAt=null;only(null);HOLD.forEach(h=>h.pause());pic.src=src(lvl(P().idx)+'.jpg');
  if(FACE[S.who].film)live.src=src('change.mp4');else{live.removeAttribute('src');live.load()}
  shade=face=lvl(P().idx);$('app').style.setProperty('--table',table(shade));
  [...$('tabs').children].forEach(b=>{const on=b.dataset.w===S.who;b.className=on?'on':'';b.setAttribute('aria-pressed',on)});
}
live.addEventListener('loadedmetadata',()=>{if(isFinite(live.duration))dur=live.duration-.06});
const at=n=>{let t=n/100*dur;for(const[a,b]of FACE[S.who].skip)   /* 눈을 감고 있는 짧은 구간에서는 멈추지 않는다 */
  if(t>a&&t<b)t=b;return Math.min(t,dur)};
const only=v=>VID.forEach(x=>x.classList.toggle('on',x===v));
function seek(v,t){return new Promise(ok=>{if(v.readyState<1){ok(false);return}const end=()=>{clearTimeout(d);v.removeEventListener('seeked',end);ok(Math.abs(v.currentTime-t)<.6)},d=setTimeout(end,1500);v.addEventListener('seeked',end);v.currentTime=t})}
async function settle(L=lvl(P().idx)){
  const my=++tok;stopAt=null;face=L;pic.src=src(L+'.jpg');
  if(still){only(null);live.pause();return}
  const f=FACE[S.who].loop.includes(L)?src(`loop-${L}.mp4`):'',cur=HOLD.find(h=>h.classList.contains('on'));
  if(!f&&!FACE[S.who].film){only(null);live.pause();HOLD.forEach(h=>h.pause());return}
  if(!f){live.pause();const ok=await seek(live,at(L));if(my!==tok)return;only(ok?live:null);HOLD.forEach(h=>h.pause());return}
  if(cur&&cur.dataset.f===f){if(cur.paused)cur.play().catch(()=>only(null));return}
  const h=HOLD.find(x=>x!==cur);if(h.dataset.f!==f){h.src=f;h.dataset.f=f}
  try{await h.play();if(my!==tok){return}only(h);live.pause();cur?.pause()}catch{if(my===tok)only(null)}
}
/* 말을 듣는 동안 얼굴이 천천히 나빠진다 */
async function suffer(){
  if(still)return;const my=++tok,a=face,b=lvl(Math.min(100,P().idx+3)),from=b>a?at(a):at(Math.min(a,90)),to=b>a?at(b):at(Math.min(100,a+12));
  if(!FACE[S.who].film){settle(b);return}
  live.pause();const ok=await seek(live,from);if(my!==tok)return;if(!ok){settle(b);return}
  live.playbackRate=1.1;try{await live.play()}catch{if(my===tok)settle(b);return}
  if(my!==tok)return;only(live);HOLD.forEach(h=>h.pause());face=b;stopAt=to;onStop=()=>setTimeout(()=>{if(my===tok)settle(b)},900);
}
/* 탁자 색: 영상 맨 아래 색에 맞춰 버튼 자리까지 이어지게 한다 */
const table=n=>{const TABLE=FACE[S.who].table,k=Math.min(3,n/25|0),f=n/25-k;return `rgb(${TABLE[k].map((v,i)=>Math.round(v+(TABLE[k+1][i]-v)*f))})`};

/* ===== 첫 화면 ===== */
let mode='',goal=P().idx,shown=goal,amp=0,ampGoal=0,nap={},last=null,queue=[],busy=false,items=[],away=0;
$('gauge').innerHTML='<i></i>'.repeat(100);const ticks=[...$('gauge').children];
$('set').innerHTML=ic('set');$('back').innerHTML=ic('back');
const TRIO=`<div class="trio"><button class="side" data-do="list">${ic('list')}쌓인 말</button><button class="mic" data-do="mic" aria-label="말하기">${ic('mic')}</button><button class="side" data-do="stats">${ic('chart')}돌아보기</button></div>`;
const DUO=(a,b,c,d,cls='p')=>`<div class="duo"><button class="b o" data-do="${a}">${b}</button><button class="b ${cls}" data-do="${c}">${d}</button></div>`;
const LINK=(d,t)=>`<button class="chg" data-do="${d}">${t}</button>`;
function panel(o){
  $('low').className='low '+(o.cls||'');$('line').className='say'+((o.line||'').length>34?' long':'');$('line').textContent=o.line||'';
  if(o.subH)$('subl').innerHTML=o.subH;else $('subl').textContent=o.sub||'';
  $('ctl').innerHTML=o.ctl===undefined?TRIO:o.ctl;
  const bare=!!(o.seat||o.back);$('tabs').hidden=$('set').hidden=bare;$('back').hidden=!o.back;$('seat').hidden=!bare;$('seat').textContent=o.seat||'';
  $('num').hidden=$('ilab').hidden=!!o.noidx;$('seat').style.cssText=o.back?'margin:0 auto;padding-right:34px':'';$('line').setAttribute('aria-live',mode==='rec'?'off':'polite');
}
const waiting=()=>M.filter(r=>r.who===S.who&&!r.risk&&!r.heard&&Date.now()-r.at>=LATER).sort((a,b)=>a.at-b.at);
/* 역지사지에서 들을 말: 100까지 오는 동안 한 말 중 가장 센 5마디 */
const five=()=>M.filter(r=>r.who===S.who&&!r.risk&&r.at>=P().start).sort((a,b)=>b.harsh-a.harsh||b.at-a.at).slice(0,5).sort((a,b)=>a.at-b.at);
function scar(){const n=P().scars.length;$('scar').textContent=n?`100이 된 적 ${n}번`:''}
function home(){
  mode='home';au.pause();queue=[];const p=P();goal=p.idx;scar();settle();
  const w=waiting(),n=five().length,ready=p.full&&Date.now()-p.full>=LATER;
  if(ready&&n&&!nap[S.who])return panel({cls:'ask',line:'이번엔 당신이\n들을 차례예요',sub:`그동안 한 말 ${n}마디, 1분이 안 걸려요`,ctl:DUO('later','나중에','turn','들어보기')+TRIO});
  if(w.length&&!nap[S.who]){const d=new Set(w.map(r=>day(r.at)));return panel({cls:'ask',line:`${d.size===1?[...d][0]+'에':'지난번에'} 한 말이 ${w.length}개 있어요\n지금 들어볼래요?`,ctl:DUO('later','나중에','hear','들어보기')+TRIO})}
  if(p.full)return panel({line:'지수가 100이 됐어요',subH:n?LINK('turn','지금 들어보기'):'지운 말은 들을 수 없어요. 새로 한 말부터 들어요'});
  if(!M.length)return panel({line:'하려던 말, 여기에 다 하세요',sub:'가라앉으면 내가 다시 듣고 돌아봐요\n'+NEUN[S.who]+' 듣지 못해요'+(S.stt&&SR?'\n글자로 바꿀 때만 애플이나 구글 서버를 거칠 수 있어요':'')});
  panel({line:'하려던 말, 여기에 다 하세요',sub:NEUN[S.who]+' 듣지 못해요'});
}
const recCtl=(on)=>`<div class="trio"><span class="side time" id="sec">0:00</span><button class="mic" data-do="stop" aria-label="그만 말하기"${on?'':' disabled'}>${ic(on?'stop':'mic')}</button><span></span></div>`;
const tail=t=>'“'+(t.length>46?'…'+t.slice(-44).replace(/^\S*\s/,''):t);
function fail(e){
  mode='home';goal=P().idx;
  const no=e.name==='NotAllowedError'||e.name==='SecurityError';
  panel({line:no?'마이크를 쓸 수 없어요':'녹음을 시작하지 못했어요',sub:KAKAO?'카카오톡 안에서는 안 될 수 있어요. 사파리로 열어주세요':no?'페이지를 새로 열고 “허용”을 눌러주세요':'잠시 뒤 다시 눌러주세요 ('+(e.name||'오류')+')'});
}
const ACT={
  async mic(){
    if(busy||rec)return;busy=true;au.pause();mode='open';panel({line:'마이크를 여는 중이에요',ctl:recCtl(false)});
    let r;try{r=await recStart(t=>{if(rec!==r||mode!=='rec')return;$('line').textContent=tail(t);$('line').className='say';if(risk(t))ACT.stop()})}catch(e){busy=false;fail(e);return}
    rec=r;busy=false;mode='rec';panel({line:'듣고 있어요',ctl:recCtl(true)});suffer();
    if(document.hidden)ACT.stop();
  },
  async stop(){
    if(!rec||mode!=='rec')return;const r=rec;mode='saving';rec=null;ampGoal=0;panel({line:'담는 중이에요',ctl:recCtl(false)});
    let a;try{a=await recStop(r)}catch(e){fail(e);settle();return}
    const p=P(),bad=risk(a.text);
    if((a.peak<.004&&!a.text)||a.buf.byteLength<600||a.ms<500){mode='home';goal=p.idx;settle();if(bad){nap[S.who]=1;home();help(bad);return}   /* 아주 짧게 끊겨도 도움 안내는 꼭 보여준다 */
      panel({line:'말이 들리지 않았어요',sub:'빨간 버튼을 누르고 다시 말해보세요'});return}
    const loud=a.peak>.2,sw=hits(tight(a.text),SWEAR),base=bad?0:Math.min(7,3+(a.ms>6000?1:0)+(loud?1:0)+(sw?2:0));
    last={uid:uid(),who:S.who,kind:a.text?kindOf(a.text):'',text:a.text,at:Date.now(),ms:Math.round(a.ms),harsh:base+sw+Math.min(1,a.peak),pts:0,lvl:0,risk:bad,heard:0,said:'',sorry:0,pain:0};
    last.add=base*(FAST?5:1);last.voice={uid:last.uid,buf:a.buf,type:a.type};
    await keep();
  },
  retry(){keep()},
  async kind(b){last.kind=b.dataset.k;try{await putSay(last)}catch{}saved()},
  pick(){panel({line:'어떤 말이었나요?',ctl:`<div class="kinds">${NAMES.map(k=>`<button class="b o" data-do="kind" data-k="${k}">${k}</button>`).join('')}</div>`})},
  close(){if(mode==='heard')nap[S.who]=1;home()},
  later(){nap[S.who]=1;home()},
  who(b){if(rec||busy||!['home','saved','heard','picks'].includes(mode)||S.who===b.dataset.w)return;turnTo(b.dataset.w);home()},
  back(){au.pause();if(mode==='heard'||mode==='listen'){nap[S.who]=1;home()}},
  hear(){queue=waiting().map(r=>r.uid);gate(()=>nextHear(),true)},
  turn(){gate(()=>turnRun(),true)},
  set(){gate(settings,false,true)},
  list(){gate(()=>list())},
  stats(){gate(()=>stats())},
  replay(){if(au.paused){if(au.ended)au.currentTime=0;au.play().catch(()=>{})}else au.pause()},
  said(b){const r=last;r.said=b.dataset.v;putSay(r).catch(()=>{});b.parentElement.querySelectorAll('button').forEach(x=>{x.classList.toggle('on',x===b);x.setAttribute('aria-pressed',x===b)})},
  sorry(){sorry()},
  next(){nextHear()},
  quit(){endTurn();goal=P().idx;nap[S.who]=1;home();panel({line:'괜찮아요, 준비되면 다시 들어요',sub:'끝까지 들어야 0으로 돌아가요'})},
  pain(b){const r=M.find(x=>x.uid===b.dataset.u);mode='home';if(!r){home();return}r.pain=1;putSay(r).catch(()=>{});panel({line:'이 말은 기억해 둘게요',sub:'“'+short(r.text||'글자로 남지 않은 말',40)+'”'})}
};
function turnTo(w){if(S.who===w)return;S.who=w;saveS();goal=shown=P().idx;dress()}
async function keep(){
  const p=P(),v=last.voice,add=last.add,r=Object.assign({},last);delete r.voice;delete r.add;
  if(!r.risk){r.pts=p.full?0:Math.min(100-p.idx,add);r.lvl=p.full?100:Math.min(100,p.idx+add)}else r.lvl=p.idx;
  try{await tx('readwrite',(s,q)=>{s.put(r);q.put(v)})}
  catch(e){mode='home';goal=p.idx;settle();panel({line:'저장하지 못했어요',sub:e&&e.name==='QuotaExceededError'?'휴대폰 저장 공간이 모자라요':'한 번 더 눌러보세요',ctl:DUO('close','버리기','retry','다시 저장하기')});return}
  last=r;M.push(r);const now=Date.now();
  if(!r.risk&&!p.full){if(!p.start)p.start=r.at;p.idx=r.lvl;p.peak=Math.max(p.peak,p.idx);if(p.idx>=100){p.idx=100;p.full=now;p.days=Math.max(1,Math.round((D0(now)-D0(p.start))/864e5)+1);delete nap[S.who]}}
  saveS();goal=p.idx;try{navigator.storage?.persist?.()}catch{}
  if(r.risk){mode='home';nap[S.who]=1;settle();panel({line:'하려던 말, 여기에 다 하세요',sub:NEUN[S.who]+' 듣지 못해요'});help(r.risk);return}
  settle();r.kind?saved():(saved(),ACT.pick());
}
function saved(){
  mode='saved';if(P().full&&Date.now()-P().full<4000){panel({line:'지수가 100이 됐어요',subH:LINK('turn','지금 들어보기')});mode='home';return}
  const k=last.kind;let sub=LINK('pick','종류 바꾸기');
  if(IOS&&!ALONE&&!S.tip){S.tip=1;saveS();sub=LINK('guide','기록이 안 지워지게 홈 화면에 추가하기')}
  panel({line:!k||k==='그 밖의 말'?'이 말을 담았어요':k+' 얘기로 담았어요',subH:sub,ctl:DUO('close','그만하기','mic','더 말하기','r')});
}
ACT.guide=()=>guide();

/* ===== 다시 듣기 ===== */
const BARS=26;
async function nextHear(u){
  const id=u||queue.shift(),r=M.find(x=>x.uid===id);if(!r){home();return}
  page();turnTo(r.who);mode='listen';last=r;settle(lvl(r.lvl));goal=P().idx;
  const ask=!r.said&&!r.risk?`<p class="sub">그 사람에게도 말했나요?</p><div class="duo" style="margin-top:8px"><button class="b o" data-do="said" data-v="held" aria-pressed="false">참았어요</button><button class="b o" data-do="said" data-v="told" aria-pressed="false">결국 말했어요</button></div>`:'';
  panel({cls:'ask',back:true,seat:when(r.at),noidx:true,line:r.text?'“'+short(r.text,70)+'”':'글자로 남지 않은 말이에요',
    ctl:`<button class="wave" data-do="replay" aria-label="듣기와 멈추기"><i id="pp" style="all:unset">${ic('pause')}</i><span id="wv">${Array.from({length:BARS},(_,i)=>`<i style="height:${7+Math.abs(Math.sin(i*1.7)+Math.sin(i*.6))*13|0}px"></i>`).join('')}</span></button>${ask}`
      +(r.risk?'<button class="b o gap" data-do="helpr">도움받을 곳 보기</button>':r.sorry?'<p class="sub">반성한 말이에요</p>':`<button class="b p gap" data-do="sorry" id="sr" disabled>끝까지 들으면 누를 수 있어요</button>`)});
  let v=null;try{v=await getVoice(r.uid)}catch{}
  if(last!==r||mode!=='listen')return;
  if(!v){$('subl').textContent='목소리를 찾지 못했어요';heardAll();return}
  setAu(new Blob([v.buf],{type:v.type}));
  try{await au.play()}catch(e){if(last===r&&mode==='listen')$('subl').textContent=e.name==='NotAllowedError'?'물결을 누르면 들을 수 있어요':'목소리를 재생하지 못했어요';if(e.name!=='NotAllowedError'&&e.name!=='AbortError')heardAll()}
}
function heardAll(){const r=last;if(mode!=='listen'||!r)return;if(!r.heard){r.heard=Date.now();putSay(r).catch(()=>{})}const b=$('sr');if(b){b.disabled=false;b.textContent='반성했어요'}}
au.addEventListener('ended',()=>{if(mode==='listen')heardAll()});
for(const e of['play','pause','ended'])au.addEventListener(e,()=>{const p=$('pp');if(p)p.innerHTML=ic(au.paused?'play':'pause')});
function sorry(){
  const r=last,p=P();if(r.sorry)return;r.sorry=Date.now();const down=p.full?0:Math.min(p.idx,Math.ceil(r.pts/2));p.idx-=down;putSay(r).catch(()=>{});saveS();au.pause();
  mode='heard';settle();goal=p.idx;const more=queue.some(u=>M.some(x=>x.uid===u));
  panel({line:p.full?'반성한 말로 남겨뒀어요':down?'조금 나아졌어요':'반성한 말로 남겨뒀어요',sub:p.full?'지수는 들을 차례를 마치면 내려가요':'들은 말은 흔적으로 남아요',ctl:more?DUO('close','닫기','next','다음 말 듣기'):'<button class="b o gap" data-do="close">닫기</button>'});
}

/* ===== 역지사지: 내가 한 말을 내가 듣는다 ===== */
const HEARSEC=5,HEALSEC=2,SEG=HEARSEC+HEALSEC;let run=0;
function endTurn(){run++;au.pause();turnV.pause();mode='home'}
async function turnRun(){
  items=five();const N=items.length;if(!N){home();return}
  const my=++run,ok=()=>my===run;page();mode='turn';goal=100;tok++;stopAt=null;
  const ctl=k=>`<div class="tctl"><span>${k} / ${N}</span><button data-do="quit">그만 듣기</button></div>`;
  panel({cls:'turn',seat:'이번엔 당신이 듣는 자리예요',line:'목소리를 준비하고 있어요',ctl:ctl(1)});
  const film0=!still&&FACE[S.who].film,tf=src('turn.mp4');if(film0&&turnV.getAttribute('src')!==tf){turnV.preload='auto';turnV.src=tf}
  const clips=[];for(const r of items){clips.push(await clipOf(r));if(!ok())return;await wait(0)}
  if(film0&&turnV.readyState<3)await Promise.race([new Promise(o=>turnV.addEventListener('canplay',o,{once:true})),wait(6000)]);
  if(!ok())return;let film=film0&&turnV.readyState>=2;
  for(let k=0;k<N;k++){
    const c=clips[k],seg=N===1?4:Math.round(k*4/(N-1)),t0=seg*SEG,from=100-100*k/N,to=100-100*(k+1)/N;
    panel({cls:'turn',seat:'이번엔 당신이 듣는 자리예요',sub:day(c.r.at)+', 내가 한 말',ctl:ctl(k+1)});
    if(film){if(Math.abs(turnV.currentTime-t0)>.2&&!await seek(turnV,t0)&&ok())film=false;if(!ok())return}
    if(film){turnV.playbackRate=clamp(HEARSEC/c.sec,.7,1.6);turnV.play().catch(()=>{});only(turnV);HOLD.forEach(h=>h.pause());live.pause()}else{turnV.pause();settle(lvl(from))}
    const full=c.text?'“'+c.text+'”':'글자로 남지 않은 말이에요';$('line').className='say'+(full.length>34?' long':'');
    let began=performance.now(),snd=false;
    if(c.blob){setAu(c.blob);try{await au.play();snd=true}catch{if(!ok())return;await new Promise(o=>{$('ctl').innerHTML=`<div class="tctl"><button id="goon">이어서 듣기</button><button data-do="quit">그만 듣기</button></div>`;$('goon').onclick=()=>{au.play().then(()=>{snd=true}).catch(()=>{});$('ctl').innerHTML=ctl(k+1);o()}});}if(!ok())return}
    began=performance.now();
    for(;;){
      await wait(50);if(!ok())return;const s=snd?au.currentTime:(performance.now()-began)/1000,spent=(performance.now()-began)/1000,done=snd?au.ended||spent>c.sec+4:s>=c.sec;
      const i=Math.min(full.length,Math.ceil(full.length*Math.min(1,s/(c.sec*.92)))),txt=done?full:full.slice(0,i);if($('line').textContent!==txt)$('line').textContent=txt;
      ampGoal=done?0:.5+.7*Math.abs(Math.sin(spent*7)*Math.sin(spent*3.1));
      const vid=!film||turnV.currentTime>=t0+HEARSEC-.12;if(film&&vid&&!done)turnV.pause();
      if(done&&(vid||spent>c.sec+5))break;
    }
    ampGoal=0;if(film){turnV.playbackRate=1;turnV.play().catch(()=>{})}
    const h=performance.now();for(;;){await wait(40);if(!ok())return;const e=clamp((performance.now()-h)/1000/HEALSEC,0,1);goal=shown=from+(to-from)*(1-(1-e)**3);if(e>=1&&(!film||turnV.currentTime>=t0+SEG-.1||performance.now()-h>4500))break}
    if(film)turnV.pause();
  }
  const p=P();p.scars.push({at:Date.now(),days:p.days||1});p.idx=0;p.peak=0;p.full=0;p.start=0;saveS();
  for(const r of items)if(!r.heard){r.heard=Date.now();putSay(r).catch(()=>{})}
  run++;goal=shown=0;scar();settle(0);mode='picks';
  panel({cls:'ask',line:'가장 아팠던 말은 뭐였나요?',ctl:`<div class="picks">${items.map(r=>`<button data-do="pain" data-u="${r.uid}">${esc(short(r.text||'글자로 남지 않은 말, '+day(r.at),40))}</button>`).join('')}<button class="skip" data-do="close">고르지 않을래요</button></div>`});
}

/* ===== 따로 뜨는 화면 ===== */
const pg=$('page');let leave=null;
function page(title,html,back){
  if(!title){pg.hidden=true;pg.innerHTML='';leave=null;return}
  pg.innerHTML=`<div class="top"><button class="tap" data-do="out" aria-label="뒤로">${ic('back')}</button><h1 tabindex="-1">${title===true?'':title}</h1></div>`+html;pg.hidden=false;pg.scrollTop=0;leave=back||null;pg.querySelector('h1').focus({preventScroll:true});
}
ACT.out=()=>{const f=leave;page();f?f():home()};
/* 비밀번호: 휴대폰 화면을 가리는 잠금이다 */
let open=false,pinDo=null;
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
async function hash(n,salt){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(n),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new TextEncoder().encode(salt),iterations:120000},k,256))}
function gate(next,sound,easy){
  if(busy||rec)return;if(open||(easy&&!S.pin)){if(sound)wake();next();return}
  S.pin?ask('비밀번호 4자리를\n눌러주세요',async n=>{
    if(await hash(n,S.pin.salt)===S.pin.hash){S.miss=0;S.hold=0;saveS();open=true;page();next();return''}
    S.miss++;if(S.miss>=5){S.hold=Date.now()+30e3;S.miss=0}saveS();return S.hold>Date.now()?'다섯 번 틀렸어요. 30초 뒤에 다시 눌러주세요':'비밀번호가 달라요'},sound,true):newPin(next,sound);
}
function newPin(next,sound,back){
  ask('기록을 볼 때 쓸\n비밀번호 4자리를 정해주세요',async a=>{ask('한 번 더 눌러주세요',async b=>{if(a!==b){newPin(next,sound,back);$('pm').textContent='두 번호가 달라요. 처음부터 다시 정해주세요';return}
    const salt=uid()+uid();S.pin={salt,hash:await hash(b,salt)};S.miss=0;S.hold=0;saveS();open=true;page();next()},sound,false,back)},sound,false,back);
}
function ask(t,fn,sound,forgot,back){
  page(true,`<p class="say mid" style="margin-top:4vh">${t}</p><div class="dots" role="img" aria-label="0자리 눌렀어요"><i></i><i></i><i></i><i></i></div><p class="mid" id="pm" aria-live="assertive" style="min-height:26px;color:var(--red-d);font-weight:500"></p><div class="pad">${[1,2,3,4,5,6,7,8,9].map(n=>`<button data-n="${n}">${n}</button>`).join('')}<span></span><button data-n="0">0</button><button class="n" data-n="x">지우기</button></div>`+(forgot?`<p class="mid push"><button class="chg" data-do="forgot" style="color:var(--soft)">비밀번호를 잊었어요</button></p>`:`<p class="sub mid push">잊어버리면 찾을 수 없어요. 모두 지우고 새로 시작해야 해요.</p>`),back);
  let n='',lock=false;const me=pg.querySelector('.pad'),dots=pg.querySelector('.dots');
  const key=async k=>{
    if(lock||!me.isConnected)return;if(S.hold>Date.now()){$('pm').textContent=`${Math.ceil((S.hold-Date.now())/1000)}초 뒤에 다시 눌러주세요`;return}
    if(k==='x')n=n.slice(0,-1);else if(n.length<4)n+=k;$('pm').textContent='';
    const paint=()=>{[...dots.children].forEach((e,i)=>e.className=i<n.length?'on':'');dots.setAttribute('aria-label',n.length+'자리 눌렀어요')};paint();
    if(n.length===4){lock=true;if(sound)wake();const m=await fn(n);if(me.isConnected&&m){n='';paint();$('pm').textContent=m}lock=false}
  };
  me.onclick=e=>{const b=e.target.closest('button');if(b)key(b.dataset.n)};
  pinDo=e=>{if(!me.isConnected)return;if(/^\d$/.test(e.key))key(e.key);else if(e.key==='Backspace')key('x')};
}
addEventListener('keydown',e=>pinDo&&pinDo(e));
ACT.forgot=()=>wipe('비밀번호는 찾을 수 없어요. 새로 시작하려면 지금까지의 기록을 모두 지워야 해요.');

function list(w=S.who,n=60){
  const a=M.filter(r=>r.who===w).sort((x,y)=>y.at-x.at);
  page('쌓인 말',(M.length?`<div class="tabs">${Object.keys(ROLE).map(q=>`<button data-do="list1" data-w="${q}" class="${q===w?'on':''}" aria-pressed="${q===w}">${ROLE[q]} ${M.filter(r=>r.who===q).length}개</button>`).join('')}</div>`:'')+(a.length?`<p class="sub">글을 누르면 보여요</p><ul class="list">${a.slice(0,n).map(r=>`<li><small>${when(r.at)}${r.kind?', '+r.kind:''}${r.pain?', 가장 아팠던 말':''}</small><button class="w" data-do="see" data-u="${r.uid}" aria-label="가려진 말 보기"><span>${esc(r.text||'글자로 남지 않은 말')}</span></button><button class="pl" data-do="playone" data-u="${r.uid}" aria-label="목소리 듣기">${ic('play')}</button></li>`).join('')}</ul>${a.length>n?`<button class="b o gap" data-do="more" data-w="${w}" data-n="${n+60}">더 보기</button>`:''}`:`<p class="big">${M.length?WHO[w]+'에게 한 말은 아직 없어요':'아직 쌓인 말이 없어요'}</p><p class="sub">말을 하면 여기에 흐릿하게 쌓여요.</p>`));
}
ACT.more=b=>{const y=pg.scrollTop;list(b.dataset.w,+b.dataset.n);pg.scrollTop=y};
ACT.list1=b=>{list(b.dataset.w);pg.querySelector('.tabs .on')?.focus({preventScroll:true})};
ACT.see=b=>{const on=b.classList.toggle('see');b.removeAttribute('aria-label');const li=b.parentElement;li.querySelector('.rm')?.remove();if(on)li.insertAdjacentHTML('beforeend',`<button class="rm" data-do="rm" data-u="${b.dataset.u}">이 말 지우기</button>`);else b.setAttribute('aria-label','가려진 말 보기')};
ACT.rm=async b=>{if(!b.dataset.ok){b.dataset.ok=1;b.textContent='정말 지울까요? 한 번 더 누르면 지워져요';return}try{await delSay(b.dataset.u);const w=M.find(r=>r.uid===b.dataset.u)?.who;M=M.filter(r=>r.uid!==b.dataset.u);b.closest('li').remove();const k=M.filter(r=>r.who===w).length,t=pg.querySelector('.tabs .on');if(t)t.textContent=ROLE[w]+' '+k+'개';if(!k)list(w)}catch{b.textContent='지우지 못했어요. 다시 눌러주세요'}};
ACT.playone=b=>{wake();queue=[];nextHear(b.dataset.u)};

function stats(w){
  const y=new Date().getFullYear(),all=M.filter(r=>!r.risk&&new Date(r.at).getFullYear()===y);
  if(!all.length){page('돌아보기','<p class="big">올해 쌓인 말이 아직 없어요</p><p class="sub">말이 쌓이면 누구에게 어떤 말을 많이 했는지 보여줘요.</p>');return}
  const cnt=q=>all.filter(r=>r.who===q).length;if(!WHO[w])w=cnt(S.who)?S.who:Object.keys(WHO).find(cnt);
  const a=all.filter(r=>r.who===w),c={};for(const r of a){const k=r.kind||'그 밖의 말';c[k]=(c[k]||0)+1}
  const k=Object.entries(c).sort((x,z)=>z[1]-x[1]),m=k.length?k[0][1]:1,an=a.filter(r=>r.said),held=an.filter(r=>r.said==='held').length,top=k.find(x=>x[0]!=='그 밖의 말'),s=S.p[w].scars;
  page('돌아보기',`<p class="big">${!a.length?`올해 ${WHO[w]}에게 한 말은 아직 없어요`:top?`올해 ${WHO[w]}에게 ${top[0]} 얘기를 가장 많이 했어요`:`올해 ${WHO[w]}에게 ${a.length}번 말했어요`}</p><div class="pair">${Object.keys(WHO).map(q=>`<button data-do="see1" data-w="${q}" class="${q===w?'on':''}" aria-pressed="${q===w}"><img src="${src(lvl(S.p[q].idx)+'.jpg',q)}" alt="지금 ${WHO[q]}의 모습"><span><b>${WHO[q]}</b><b>${cnt(q)}번</b></span></button>`).join('')}</div>${k.length?`<ul class="bars">${k.map(x=>`<li><span>${x[0]}</span><i style="width:${x[1]/m*100}%"></i><b>${x[1]}번</b></li>`).join('')}</ul>`:''}`
   +(s.length?`<p class="mark"><b>100이 된 적 ${s.length}번</b>${s.length>1?`처음엔 ${s[0].days}일, 이번엔 ${s[s.length-1].days}일 만에 100이 됐어요`:`${s[0].days}일 만에 100이 됐어요`}</p>`:'')+(an.length?`<p class="sub push">다시 들은 말 ${an.length}개 중 ${held}개는 참았어요</p>`:''));
}
ACT.see1=b=>{const y=pg.scrollTop;stats(b.dataset.w);pg.scrollTop=y;pg.querySelector('.pair .on')?.focus({preventScroll:true})};

function settings(){
  const row=(d,a,b)=>`<li><button data-do="${d}">${a} ${b===undefined?ic('go'):`<span>${b}</span>`}</button></li>`;
  page('설정',`<ul class="set"><li><div>자녀 <span>${WHO.daughter}</span></div></li><li><div>배우자 <span>${WHO.wife}</span></div></li>${row('pin',S.pin?'비밀번호 바꾸기':'비밀번호 정하기')}${SR?row('stt','말을 글자로 바꾸기',S.stt?'켜짐':'꺼짐'):''}${row('guide2','홈 화면에 추가하기')}${row('out1','기록 내보내기')}${row('in1','기록 불러오기')}${row('where','내 목소리는 어디로 가나요')}${row('helps','도움받을 곳')}<li><button class="del" data-do="wipe">전체 삭제</button></li></ul><p class="sub push">화면 속 사람은 JANSORI가 AI로 만든 가상의 인물이에요. 실제 인물이 아니에요.${FAST?' 지금은 빨리 보기 시험 중이에요.':''}</p>`);
}
ACT.pin=()=>newPin(()=>settings(),false,settings);
ACT.stt=()=>{S.stt=!S.stt;saveS();settings()};
ACT.where=()=>page('내 목소리는 어디로 가나요',`<p><b>한 말의 글과 목소리는 이 휴대폰에만 저장돼요.</b> JANSORI 서버로 보내지 않아요. 상대에게도 전달되지 않아요.</p><p><b>글자로 바꾸는 동안에는</b> 휴대폰의 기능을 써요. 이때 목소리가 애플이나 구글 서버를 거칠 수 있어요. 싫으면 설정에서 “말을 글자로 바꾸기”를 꺼주세요. 꺼도 목소리는 저장돼요.</p><p><b>비밀번호는</b> 다른 사람이 화면을 열어보지 못하게 가려줘요. 휴대폰 전체를 잠그는 것만큼 강하지는 않으니, 휴대폰 잠금도 같이 써주세요.</p><p><b>휴대폰을 바꾸거나 이 앱을 지우면</b> 기록도 사라져요. 남기고 싶으면 “기록 내보내기”를 해두세요.</p>`,settings);
function guide(back){page('홈 화면에 추가하기',(ALONE?'<p>지금 홈 화면에서 열려 있어요. 이대로 쓰면 돼요.</p>':`<p>사파리에서 그냥 쓰면 7일 동안 안 들어왔을 때 기록이 지워질 수 있어요. 홈 화면에 추가해서 쓰면 괜찮아요.</p><ol><li>사파리의 공유 단추를 눌러요.</li><li><b>홈 화면에 추가</b>를 골라요.</li><li>홈 화면의 JANSORI를 눌러 열어요.</li></ol><p class="sub">지금까지 한 말은 저절로 옮겨지지 않아요. 옮기려면 여기서 “기록 내보내기”를 하고, 홈 화면에서 연 뒤 “기록 불러오기”를 하세요.</p>`),back)}
ACT.guide2=()=>guide(settings);

/* ===== 도움 안내. 번호는 2026-12-31에 공식 사이트에서 확인했다 (기획서 "도움 전화번호") ===== */
const TEL={
  109:`<a class="b" href="tel:109"><b>109 자살예방 상담전화</b><span>죽고 싶은 마음이 들 때, 24시간</span></a>`,
  1366:`<a class="b" href="tel:1366"><b>1366 여성긴급전화</b><span>가정폭력 상담과 긴급 보호, 24시간</span></a>`,
  112:`<a class="b" href="tel:112"><b>112 경찰</b><span>지금 위험하거나 폭력이 있을 때</span></a>`};
function help(k,back){
  live.pause();const o=k==='hurt'?[112,1366,109]:[109,112,1366];
  page(true,`<p class="big" style="margin-top:3vh">${k?'지금 많이 힘드시군요':'도움받을 곳'}</p><p class="sub">${k==='hurt'?'누군가 다칠 수 있다면 잠시 그 자리를 떠나세요. 지금 이야기할 수 있는 곳이 있어요.':'혼자 버티지 않아도 돼요. 지금 이야기할 수 있는 곳이 있어요.'}</p><div class="tel">${o.map((n,i)=>TEL[n].replace('class="b"',`class="b ${i?'o':'p'}"`)).join('')}</div><p class="mid push"><button class="chg" data-do="out" style="color:var(--soft)">${k?'첫 화면 보기':'닫기'}</button></p>`,back);
}
ACT.helps=()=>help('',settings);ACT.helpr=()=>{au.pause();help(last&&last.risk)};

/* ===== 전체 삭제 ===== */
function wipe(why){page('전체 삭제',`<p class="big">지금까지 한 말을<br>모두 지울까요?</p><p>${why||'글, 목소리, 지수, 비밀번호가 모두 지워져요.'} 지우면 되돌릴 수 없어요.</p><button class="b r gap" data-do="wipe2">모두 지우기</button><button class="b o gap" data-do="out">그만두기</button>`)}
ACT.wipe=()=>wipe();
ACT.wipe2=async b=>{if(!b.dataset.ok){b.dataset.ok=1;b.textContent='한 번 더 누르면 모두 지워져요';return}
  try{await tx('readwrite',(s,v)=>{s.clear();v.clear()})}catch{b.textContent='지우지 못했어요. 다시 눌러주세요';return}
  au.pause();au.removeAttribute('src');if(auUrl){URL.revokeObjectURL(auUrl);auUrl=''}M=[];S=FRESH();try{localStorage.removeItem(NS)}catch{}open=false;last=null;items=[];queue=[];nap={};shown=goal=0;dress();page();home();panel({line:'모두 지웠어요',sub:'처음부터 다시 시작해요'})};

/* ===== 내보내기, 불러오기 ===== */
const b64=buf=>new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok(f.result.slice(f.result.indexOf(',')+1));f.onerror=()=>no(f.error);f.readAsDataURL(new Blob([buf]))});
ACT.out1=()=>page('기록 내보내기',`<p>한 말과 목소리를 파일 하나로 만들어요. 휴대폰을 바꾸거나 홈 화면으로 옮길 때 써요.</p><p><b>이 파일은 비밀번호로 잠기지 않아요.</b> 다른 사람이 열어볼 수 있으니, 옮긴 뒤에는 지우세요.</p><button class="b p gap" data-do="mk"${M.length?'':' disabled'}>${M.length?'파일 만들기':'내보낼 말이 없어요'}</button>`,settings);
let pack=null;
ACT.mk=async b=>{
  b.disabled=true;b.textContent='만드는 중이에요';
  try{const parts=[`{"app":"jansori","v":1,"p":${JSON.stringify(S.p)},"say":[`];for(let i=0;i<M.length;i++){const v=await getVoice(M[i].uid);parts.push((i?',':'')+JSON.stringify({r:M[i],type:v?v.type:'',b:v?await b64(v.buf):''}))}parts.push(']}');
    const d=new Date();pack=new File(parts,`JANSORI-${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}.json`,{type:'application/json'});
    b.disabled=false;b.dataset.do='sv';b.textContent=`파일 저장하기 (${M.length}개)`}catch{b.disabled=false;b.textContent='만들지 못했어요. 다시 눌러주세요'}
};
ACT.sv=async b=>{
  if(IOS&&navigator.canShare&&navigator.canShare({files:[pack]})){try{await navigator.share({files:[pack]});b.textContent='다시 저장하기'}catch(e){if(e.name!=='AbortError')b.textContent='저장하지 못했어요. 다시 눌러주세요'}return}
  const u=URL.createObjectURL(pack),a=document.createElement('a');a.href=u;a.download=pack.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),60e3);b.textContent='다시 저장하기'};
ACT.in1=()=>{page('기록 불러오기',`<p>내보낸 파일을 고르면 지금 기록에 더해져요. 같은 말은 두 번 들어가지 않아요.</p><div class="file gap"><span class="b p" id="fl">파일 고르기</span><input type="file" id="fi" accept=".json,application/json" aria-label="내보낸 파일 고르기"></div>`,settings);
  $('fi').onchange=async e=>{const f=e.target.files[0];if(!f)return;$('fl').textContent='불러오는 중이에요';try{const n=await load(await f.text());$('fl').textContent=n?`${n}개를 불러왔어요`:'이미 다 들어 있어요'}catch{$('fl').textContent='이 파일은 불러올 수 없어요'}e.target.value=''}};
async function load(t){
  const o=JSON.parse(t);if(o.app!=='jansori'||o.v!==1||!Array.isArray(o.say))throw 0;
  const had=M.length,have=new Set(M.map(r=>r.uid)),num=(v,a,b)=>clamp(+v||0,a,b),add=[];
  for(const{r,type,b}of o.say){if(!r||typeof r.uid!=='string'||!/^[a-z0-9]{6,40}$/.test(r.uid)||have.has(r.uid)||!WHO[r.who])continue;
    const c={uid:r.uid,who:r.who,kind:NAMES.includes(r.kind)?r.kind:'',text:String(r.text||'').slice(0,5000),at:num(r.at,0,Date.now()),ms:num(r.ms,0,1e7),harsh:num(r.harsh,0,99),pts:num(r.pts,0,100),lvl:num(r.lvl,0,100),risk:['self','hurt'].includes(r.risk)?r.risk:'',heard:num(r.heard,0,Date.now()),said:['held','told'].includes(r.said)?r.said:'',sorry:num(r.sorry,0,Date.now()),pain:r.pain?1:0};
    let v=null;if(b){const s=atob(b),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);v={uid:c.uid,buf:u.buffer,type:/^audio\/[\w.+-]+(;\s*codecs=[\w.,"-]+)?$/.test(type)?type:'audio/mp4'}}
    add.push([c,v]);have.add(c.uid)}
  if(add.length){await tx('readwrite',(s,q)=>{for(const[c,v]of add){s.put(c);if(v)q.put(v)}});M.push(...add.map(x=>x[0]))}
  if(!had&&o.p){for(const q in WHO){const w=o.p[q],p=S.p[q];if(!w)continue;p.idx=num(w.idx,0,100);p.peak=num(w.peak,0,100);p.full=p.idx>=100?num(w.full,1,Date.now()):0;p.start=num(w.start,0,Date.now());p.days=num(w.days,0,9999);p.scars=(Array.isArray(w.scars)?w.scars:[]).slice(0,999).map(x=>({at:num(x.at,0,Date.now()),days:num(x.days,1,9999)}))}saveS();goal=P().idx;dress()}
  return add.length;
}

/* ===== 움직임 ===== */
document.addEventListener('click',e=>{const b=e.target.closest('[data-do]');if(b&&!b.disabled)ACT[b.dataset.do]?.(b)});
let prev=0,was=-1,wasP=-1,wasA=0;
function loop(now){
  const dt=Math.min(1000,now-prev);prev=now;const p=P();
  if(mode==='rec'&&rec){const s=(performance.now()-rec.t0)/1000;ampGoal=Math.min(1.5,rec.level()*7);goal=p.full?100:Math.min(100,p.idx+Math.min(3*(FAST?5:1),s*.6));const e=$('sec'),t=`${s/60|0}:${String(s%60|0).padStart(2,'0')}`;if(e&&e.textContent!==t)e.textContent=t;if(s>=MAXSEC)ACT.stop()}
  shown+=(goal-shown)*(1-Math.exp(-dt/160));if(Math.abs(goal-shown)<.3)shown=goal;amp+=((mode==='rec'||mode==='turn'?ampGoal:0)-amp)*.2;
  if(stopAt!==null&&live.currentTime>=stopAt-.03){live.pause();stopAt=null;onStop?.()}
  const n=Math.round(shown),pk=mode==='turn'?0:p.peak;
  if(n!==was||pk!==wasP){was=n;wasP=pk;$('num').textContent=n;ticks.forEach((e,i)=>e.className=i<n?'f':i<pk?'t':'')}
  if(amp>.02||wasA){wasA=amp>.02;ticks.forEach((e,i)=>e.style.transform=wasA?`scaleY(${1+amp*Math.abs(Math.sin(now/90+i*1.7)*Math.sin(now/140+i*.6))*.9})`:'')}
  const to=mode==='turn'?shown:live.classList.contains('on')?Math.min(100,live.currentTime/dur*100):face;if(Math.abs(to-shade)>.2){shade+=(to-shade)*(1-Math.exp(-dt/200));$('app').style.setProperty('--table',table(clamp(shade,0,100)))}
  if(mode==='listen'&&$('wv')&&au.duration){const k=au.ended?BARS:Math.round(au.currentTime/au.duration*BARS);[...$('wv').children].forEach((e,i)=>e.className=i<k?'f':'')}
  requestAnimationFrame(loop);
}
/* 화면을 벗어나면: 녹음은 저장하고, 듣던 것은 멈추고, 잠근다 */
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){away=Date.now();if(rec)ACT.stop();if(mode==='turn')endTurn();au.pause();const wasOpen=open;open=false;if(wasOpen||!pg.hidden){if(!$('fi')&&!pack){page();mode==='saving'||home()}}return}
  if(Date.now()-away>18e5)nap={};pack=null;if(mode==='home'&&pg.hidden)home();else if(mode!=='rec'&&mode!=='saving')settle();
});
addEventListener('pagehide',()=>{if(rec)ACT.stop()});
$('ctl').innerHTML=TRIO;dress();requestAnimationFrame(loop);
(async()=>{try{M=await tx('readonly',s=>s.getAll())||[]}catch{panel({line:'기록을 열지 못했어요',sub:'비공개 탭에서는 저장되지 않을 수 있어요'});mode='home';settle();return}home()})();
