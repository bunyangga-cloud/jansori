'use strict';
/* JANSORI 1단계. 글과 목소리는 이 휴대폰 안에만 저장한다. 서버로 보내는 코드는 없다 */
const $=id=>document.getElementById(id),wait=ms=>new Promise(r=>setTimeout(r,ms)),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
/* 시험용: 주소 끝에 ?fast 를 붙이면 지수가 5배로 오르고 20초 뒤에 다시 듣기를 권한다. 기록은 따로 저장된다 */
const FAST=new URLSearchParams(location.search).has('fast'),NS=FAST?'jansori-fast':'jansori';
const LATER=FAST?20e3:3*36e5,MAXSEC=180,FAST5=FAST?5:1;
const UA=navigator.userAgent,ALONE=navigator.standalone===true||matchMedia('(display-mode:standalone)').matches,IOS=/iPhone|iPad/.test(UA),KAKAO=/KAKAOTALK/i.test(UA);
const SR=window.SpeechRecognition||window.webkitSpeechRecognition,AC=window.AudioContext||window.webkitAudioContext;
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
const WHO={daughter:'딸',wife:'아내'},ROLE={daughter:'자녀',wife:'배우자'},NEUN={daughter:'딸은',wife:'아내는'};   /* 앞이 자녀, 뒤가 배우자 */
/* 사람마다 있는 영상과 탁자 색(FACE)은 people.js 에 있고, 도구/사이트-영상.py 가 만든다 */

const ASR=IOS||(/Macintosh/.test(UA)&&!/Chrome/.test(UA))?'애플':'구글';   /* 말을 글자로 바꿔주는 곳 */

/* ===== 그림 기호 ===== */
const I={mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',set:'<path d="M4 8h7M17 8h3M4 16h3M13 16h7"/><circle cx="14" cy="8" r="2.6"/><circle cx="10" cy="16" r="2.6"/>',list:'<path d="M4 6h16M4 12h16M4 18h10"/>',chart:'<path d="M4 6h15M4 12h10M4 18h6"/>',play:'<path d="M8 5l11 7-11 7z"/>',pause:'<path d="M8 5v14M16 5v14"/>',stop:'<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',back:'<path d="M15 5l-7 7 7 7"/>',go:'<path d="M9 5l7 7-7 7"/>'};
const ic=n=>`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;

/* ===== 저장 ===== */
const FRESH=()=>({v:1,who:'wife',p:Object.fromEntries(Object.keys(WHO).map(w=>[w,{idx:0,peak:0,full:0,start:0,days:0,scars:[]}])),pin:null,miss:0,hold:0,stt:true,seen:0,tip:0});
let S=FRESH(),stored=false;
/* 창이 두 개 열려 있으면 옛 창이 새 지수와 배지를 덮어쓴다. 그래서 고치기 전에는 늘 저장된 것을 먼저 다시 읽는다 */
function pull(first){
  try{const w=S.who,t=localStorage.getItem(NS);if(!t){if(stored){S=FRESH();S.who=w;stored=false}return}
    const o=JSON.parse(t);if(!o||o.v!==1)return;const n=FRESH(),p=Object.assign(n.p,o.p);S=Object.assign(n,o,{p});stored=true;if(!first)S.who=w;if(!WHO[S.who])S.who='wife'}catch{}
}
pull(true);
const saveS=()=>{try{localStorage.setItem(NS,JSON.stringify(S));stored=true}catch{}};
const P=()=>S.p[S.who];
let M=[];                       /* 말 목록 (목소리는 들을 때만 꺼낸다) */
let DB=null;
const db=()=>DB??=new Promise((ok,no)=>{const q=indexedDB.open(NS,1);q.onupgradeneeded=()=>{q.result.createObjectStore('say',{keyPath:'uid'});q.result.createObjectStore('voice',{keyPath:'uid'})};q.onsuccess=()=>{q.result.onclose=()=>{DB=null};ok(q.result)};q.onerror=()=>{DB=null;no(q.error)}});
async function tx(mode,fn){const d=await db();return new Promise((ok,no)=>{const t=d.transaction(['say','voice'],mode),q=fn(t.objectStore('say'),t.objectStore('voice'));t.oncomplete=()=>ok(q&&q.result);t.onerror=t.onabort=()=>no(t.error||new Error('저장 실패'))})}
/* 배지가 지워졌어도 100을 채운 말이 남아 있으면 그 말로 되살린다 */
function mend(){
  let fix=false;const near=(a,b)=>Math.abs(a-b)<6e5;
  for(const w in WHO){
    const p=S.p[w],a=M.filter(r=>r.who===w&&!r.risk&&r.pts>0).sort((x,y)=>x.at-y.at),top=a.filter(r=>r.lvl>=100);
    top.forEach((r,i)=>{const nx=top[i+1]?.at||Infinity,pv=top[i-1]?.at||0;
      if(p.full&&near(p.full,r.at)||p.scars.some(x=>x.start?near(x.at,r.at):x.at>=r.at&&x.at<nx))return;
      const st=a.find(q=>q.at>pv).at;p.scars.push({at:r.at,days:Math.max(1,Math.round((D0(r.at)-D0(st))/864e5)+1),start:st,end:r.at});fix=true});
    if(fix)p.scars.sort((x,y)=>x.at-y.at)}
  if(fix)saveS();return fix;
}
/* 다른 창에서 바뀐 것을 가져온다. 녹음하거나 듣는 중에는 건드리지 않는다 */
const idle=()=>mode==='home'&&!rec&&!busy&&pg.hidden;
async function refresh(){
  if(!idle())return;const was=JSON.stringify(S.p)+M.length;let a;try{a=await tx('readonly',s=>s.getAll())}catch{return}
  if(!idle()||!a)return;pull();M=a;mend();if(JSON.stringify(S.p)+M.length!==was){goal=shown=P().idx;home()}
}
const putSay=r=>tx('readwrite',s=>{s.put(r)}),getVoice=u=>tx('readonly',(s,v)=>v.get(u)),delSay=u=>tx('readwrite',(s,v)=>{s.delete(u);v.delete(u)});
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);

/* ===== 날짜 말 ===== */
const D0=t=>{const d=new Date(t);d.setHours(0,0,0,0);return d.getTime()};
const part=h=>h<5?'새벽':h<11?'아침':h<17?'낮':h<21?'저녁':'밤';
function day(t){const d=new Date(t),n=Math.round((D0(Date.now())-D0(t))/864e5),p=part(d.getHours());return n===0?'오늘 '+p:n===1?(p==='밤'?'어젯밤':'어제 '+p):`${d.getFullYear()===new Date().getFullYear()?'':d.getFullYear()+'년 '}${d.getMonth()+1}월 ${d.getDate()}일`}
const clock=t=>{const d=new Date(t);return `${d.getHours()%12||12}:${String(d.getMinutes()).padStart(2,'0')}`};
const DOW='일월화수목금토',md=t=>{const d=new Date(t);return `${d.getMonth()+1}월 ${d.getDate()}일`},yy=t=>new Date(t).getFullYear()+'년 ',dow=t=>' '+DOW[new Date(t).getDay()]+'요일';
const hm=t=>(new Date(t).getHours()<12?'오전 ':'오후 ')+clock(t),date=t=>yy(t)+md(t)+dow(t);          /* 2026년 12월 31일 목요일 */
const when=t=>(yy(t)===yy(Date.now())?'':yy(t))+md(t)+dow(t)+' '+hm(t);                              /* 12월 31일 목요일 오후 3:22 */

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
/* 말한 만큼 바로 오른다. 처음 1.5초에 3점, 그 뒤로 말한 5초마다 1점. 크게 말하면 1점, 욕이나 막말이 섞이면 2점 더.
   말하는 동안 보이는 숫자와 저장되는 점수가 같아야 한다. 다르면 멈출 때 숫자가 튄다 */
const points=r=>(Math.min(3,r.talk*2)+Math.max(0,r.talk-1.5)/5+(r.peak>.2?1:0)+(r.sw?2:0))*FAST5;
/* 조용한 동안에는 오르지 않는다. 낱말 사이의 짧은 틈은 말하는 것으로 본다.
   기준에 위쪽 끝(.02)이 있어야 한다. 없으면 한 번 소리친 뒤 낮게 말할 때 멈춘다 */
function hear(r,dt,now){const v=r.level();if(v>clamp(r.peak*.1,.01,.02))r.on=now;if(r.on&&now-r.on<700)r.talk+=dt/1000;return v}
async function recStart(onText){
  const r={peak:0,talk:0,on:0,sw:0,mv:0,chunks:[],base:'',now:'',end:true,tries:0};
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
  /* 아이폰은 말을 쉬었다 이으면 앞의 글을 버리고 새로 시작할 때가 있다. 글이 갑자기 절반 아래로 줄면 앞의 글을 따로 지켜둔다 */
  let kept=null;
  s.onresult=e=>{let t='';for(const x of e.results)t+=x[0].transcript+' ';t=t.trim();const a=tight(r.now),b=tight(t);
    if(kept&&b.startsWith(kept.t)){r.base=kept.base;kept=null}
    else if(a.length>=6&&b.length&&b.length<=a.length/2){kept={base:r.base,t:a};r.base=r.text()}
    r.now=t;if(r.tries<9)r.tries=0;r.sw=Math.max(r.sw,hits(tight(r.text()),SWEAR));onText(r.text())};
  s.onerror=e=>{if(/not-allowed|service|language/.test(e.error))r.tries=9};
  /* 말하는 도중에 글자 바꾸기만 멈추면 다시 켠다. 목소리 저장은 계속된다 */
  s.onend=()=>{r.end=true;r.base=r.text();r.now='';if(!r.over&&r.mr.state==='recording'&&r.tries++<8)setTimeout(()=>{if(!r.over)try{listen(r,onText)}catch{r.end=true}},250)};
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
  tok++;veil(false);stopAt=null;only(null);HOLD.forEach(h=>h.pause());pic.src=src(lvl(P().idx)+'.jpg');
  if(FACE[S.who].film)live.src=src('change.mp4');else{live.removeAttribute('src');live.load()}
  shade=face=lvl(P().idx);$('app').style.setProperty('--table',table(shade));
  [...$('tabs').children].forEach(b=>{const on=b.dataset.w===S.who;b.className=on?'on':'';b.setAttribute('aria-pressed',on)});
}
live.addEventListener('loadedmetadata',()=>{if(isFinite(live.duration))dur=live.duration-.06});
const at=n=>{let t=n/100*dur;for(const[a,b]of FACE[S.who].skip)   /* 눈을 감고 있는 짧은 구간에서는 멈추지 않는다 */
  if(t>a&&t<b)t=b;return Math.min(t,dur)};
const only=v=>VID.forEach(x=>x.classList.toggle('on',x===v)),veil=on=>pic.parentElement.classList.toggle('veiled',on);
function seek(v,t){return new Promise(ok=>{if(v.readyState<1){ok(false);return}const end=()=>{clearTimeout(d);v.removeEventListener('seeked',end);ok(Math.abs(v.currentTime-t)<.6)},d=setTimeout(end,1500);v.addEventListener('seeked',end);v.currentTime=t})}
async function settle(L=lvl(P().idx)){
  const my=++tok;stopAt=null;face=L;veil(false);pic.src=src(L+'.jpg');
  if(still){only(null);live.pause();return}
  const f=FACE[S.who].loop.includes(L)?src(`loop-${L}.mp4`):'',cur=HOLD.find(h=>h.classList.contains('on'));
  if(!f&&!FACE[S.who].film){only(null);live.pause();HOLD.forEach(h=>h.pause());return}
  if(!f){live.pause();const ok=await seek(live,at(L));if(my!==tok)return;only(ok?live:null);HOLD.forEach(h=>h.pause());return}
  if(cur&&cur.dataset.f===f){if(cur.paused)cur.play().catch(()=>only(null));return}
  const h=HOLD.find(x=>x!==cur);if(h.dataset.f!==f){h.src=f;h.dataset.f=f}
  const cover=cur||live.classList.contains('on')&&Math.abs(live.currentTime-at(L))>.8;   /* 변하는 도중에 멈춰도 얼굴이 튀지 않게 덮는다 */
  try{await h.play();if(my!==tok)return;if(cover){veil(true);await wait(300);if(my!==tok)return}only(h);live.pause();cur?.pause();if(cover){await wait(60);if(my===tok)veil(false)}}catch{if(my===tok){only(null);veil(false)}}
}
/* 말을 듣는 동안 얼굴이 천천히 나빠진다 */
async function suffer(n=P().idx+3){
  if(still)return;veil(false);const my=++tok,a=face,b=lvl(Math.min(100,n)),from=b>a?at(a):at(Math.min(a,90)),to=b>a?at(b):at(Math.min(100,a+12));
  if(!FACE[S.who].film){settle(b);return}
  live.pause();const ok=await seek(live,from);if(my!==tok)return;if(!ok){settle(b);return}
  live.playbackRate=Math.min(2,1.1*Math.max(1,(b-a)/25));try{await live.play()}catch{if(my===tok)settle(b);return}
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
const ONE=(c,d)=>`<div class="duo one"><button class="b p" data-do="${c}">${d}</button></div>`;   /* 반성을 미루는 버튼은 두지 않는다 */
const LINK=(d,t)=>`<button class="chg" data-do="${d}">${t}</button>`;
function panel(o){
  $('low').className='low '+(o.cls||'');$('line').className='say'+((o.line||'').length>34?' long':'');$('line').textContent=o.line||'';
  if(o.subH)$('subl').innerHTML=o.subH;else $('subl').textContent=o.sub||'';
  $('ctl').innerHTML=o.ctl===undefined?TRIO:o.ctl;
  const bare=!!(o.seat||o.back);$('tabs').hidden=$('set').hidden=bare;$('back').hidden=!o.back;$('seat').hidden=!bare;$('seat').textContent=o.seat||'';
  $('num').hidden=$('ilab').hidden=!!o.noidx;$('bdg').hidden=!!o.noidx||!level();$('seat').style.cssText=o.back?'margin:0 auto;padding-right:34px':'';$('line').setAttribute('aria-live',mode==='rec'?'off':'polite');
}
/* 다시 0부터 시작한 뒤에는 그 전에 한 말을 다시 들으라고 권하지 않는다 */
const done=()=>{const x=P().scars.at(-1);return x?x.end||x.at:0};
const waiting=()=>M.filter(r=>r.who===S.who&&!r.risk&&!r.heard&&r.at>done()&&Date.now()-r.at>=LATER).sort((a,b)=>a.at-b.at);
/* 역지사지에서 들을 말: 100까지 오는 동안 한 말 중 가장 센 5마디 */
const five=()=>M.filter(r=>r.who===S.who&&!r.risk&&r.at>=P().start).sort((a,b)=>b.harsh-a.harsh||b.at-a.at).slice(0,5).sort((a,b)=>a.at-b.at);
/* 악마 배지: 100이 될 때마다 하나, 10개가 모이면 왕 배지 하나. 좋은 배지가 아니다 */
const level=(w=S.who)=>S.p[w].scars.length+(S.p[w].full?1:0),svg=(n,c='')=>`<svg class="${n} ${c}" aria-hidden="true"><use href="#${n}"/></svg>`;
const badges=(n,pop)=>{const k=n/10|0,o=n%10,a=k>3?[svg('king')+`<span>${k}</span>`]:Array.from({length:k},(_,i)=>svg('king',pop&&!o&&i===k-1?'pop':''));return `<span class="kg">${a.join('')}</span><span class="im">${Array.from({length:o},(_,i)=>svg('imp',pop&&i===o-1?'pop':'')).join('')}</span>`};
const seen={};
function scar(){
  const n=level(),b=$('bdg'),k=S.who+n;$('scar').textContent=n?`악마 레벨 ${n}`:'';if(b.dataset.k===k)return;b.dataset.k=k;
  b.innerHTML=badges(n,seen[S.who]!==undefined&&n>seen[S.who]);seen[S.who]=n;b.setAttribute('aria-label',`악마 배지, 레벨 ${n}. 돌아보기 열기`);b.hidden=!n||$('num').hidden;
}
function home(){
  mode='home';au.pause();queue=[];const p=P();goal=p.idx;scar();settle();
  const w=waiting(),L=level();
  if(p.full)return panel({cls:'ask',line:'지수가 100이 됐어요\n'+(L%10?'악마 배지가 하나 붙었어요':'배지 10개가 모여 왕 배지가 됐어요'),sub:'그동안 한 말을 돌아보고 반성해야 다시 말할 수 있어요',ctl:ONE('rep','돌아보고 반성하기')+TRIO});
  if(w.length&&!nap[S.who]){const d=new Set(w.map(r=>day(r.at)));return panel({cls:'ask',line:`${d.size===1?[...d][0]+'에':'지난번에'} 한 말이 ${w.length}개 있어요\n지금 들어볼래요?`,ctl:ONE('hear','들어보기')+TRIO})}
  if(!M.length)return panel({line:'하려던 말, 여기에 다 하세요',sub:'가라앉으면 내가 다시 듣고 돌아보는 곳이에요\n'+NEUN[S.who]+' 듣지 못하고, 이 휴대폰에만 저장돼요'+(S.stt&&SR?`\n글자로 바꾸는 동안에만 ${ASR}을 거칠 수 있어요`:'')});
  panel({line:'하려던 말, 여기에 다 하세요',sub:NEUN[S.who]+' 듣지 못해요'});
}
const recCtl=(on)=>`<div class="trio"><span class="side time" id="sec">0:00</span><button class="mic" data-do="stop" aria-label="그만 말하기"${on?'':' disabled'}>${ic(on?'stop':'mic')}</button><span></span></div>`;
const tail=t=>'“'+(t.length>46?'…'+t.slice(-44).replace(/^\S*\s/,''):t);
function fail(e){
  mode='home';goal=P().idx;
  const no=e.name==='NotAllowedError'||e.name==='SecurityError';
  panel({line:no?'마이크를 쓸 수 없어요':'녹음을 시작하지 못했어요',sub:KAKAO?'카카오톡 안에서는 안 될 수 있어요. 사파리로 열어주세요':no?IOS?'닫았다가 다시 열고, 마이크를 물으면 “허용”을 눌러주세요':'주소창 왼쪽 단추에서 마이크를 허용해 주세요\n앱 안의 창이면 크롬이나 엣지로 열어주세요':'잠시 뒤 다시 눌러주세요 ('+(e.name||'오류')+')'});
}
const ACT={
  async mic(){
    if(busy||rec)return;pull();if(P().full){ACT.rep();return}   /* 100이면 돌아보고 반성해야 다시 말할 수 있다 */
    busy=true;au.pause();run++;mode='open';panel({line:'마이크를 여는 중이에요',ctl:recCtl(false)});
    let r;try{r=await recStart(t=>{if(rec!==r||mode!=='rec')return;$('line').textContent=tail(t);$('line').className='say';if(risk(t))ACT.stop()})}catch(e){busy=false;fail(e);return}
    rec=r;busy=false;mode='rec';panel({line:'듣고 있어요',ctl:recCtl(true)});r.mv=1;suffer().finally(()=>{r.mv=0});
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
    last.add=bad?0:Math.max(3*FAST5,Math.round(points(r)));last.voice={uid:last.uid,buf:a.buf,type:a.type};
    await keep();
  },
  retry(){keep()},
  async kind(b){last.kind=b.dataset.k;try{await putSay(last)}catch{}saved()},
  pick(){panel({cls:'ask',line:'어떤 말이었나요?',sub:last.text?'':'글자로 바뀌지 않아서 여쭤봐요. 목소리는 저장됐어요',ctl:`<div class="kinds">${NAMES.map(k=>`<button class="b o" data-do="kind" data-k="${k}">${k}</button>`).join('')}</div>`})},
  close(){if(mode==='heard')nap[S.who]=1;home()},
  who(b){if(rec||busy||!['home','saved','heard','picks','heal'].includes(mode)||S.who===b.dataset.w)return;turnTo(b.dataset.w);home()},
  back(){au.pause();if(mode==='heard'||mode==='listen'){nap[S.who]=1;home()}},
  hear(){queue=waiting().map(r=>r.uid);gate(()=>nextHear(),true)},
  turn(){gate(()=>turnRun(),true)},
  rep(){gate(()=>report())},
  zero(){restart()},
  set(){gate(settings,false,true)},
  list(){gate(()=>list())},
  stats(){gate(()=>stats())},
  replay(){if(au.paused){if(au.ended)au.currentTime=0;au.play().catch(()=>{})}else au.pause()},
  said(b){const r=last;r.said=b.dataset.v;putSay(r).catch(()=>{});if(!r.sorry&&r.heard){answered();return}
    b.parentElement.querySelectorAll('button').forEach(x=>{x.classList.toggle('on',x===b);x.setAttribute('aria-pressed',x===b)});if(!r.sorry&&relief(r))$('askl').textContent='다 들으면 지수가 조금 내려가요'},
  next(){nextHear()},
  quit(){endTurn();goal=P().idx;nap[S.who]=1;home();panel({line:'괜찮아요, 여기까지만 들어도 돼요',subH:LINK('rep','돌아보고 반성하기')})},
  pain(b){const r=M.find(x=>x.uid===b.dataset.u);mode='home';if(!r){home();return}r.pain=1;putSay(r).catch(()=>{});panel({line:'이 말은 기억해 둘게요',sub:'“'+short(r.text||'글자로 남지 않은 말',40)+'”'})}
};
function turnTo(w){if(S.who===w)return;pull();S.who=w;saveS();goal=shown=P().idx;dress()}
async function keep(){
  pull();const p=P(),v=last.voice,add=last.add,r=Object.assign({},last);delete r.voice;delete r.add;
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
  if(P().full){home();return}mode='saved';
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
  const one=(v,t)=>`<button class="b o${r.said===v?' on':''}" data-do="said" data-v="${v}" aria-pressed="${r.said===v}">${t}</button>`;
  const ask=r.risk?'':`<p class="sub" id="askl">그 사람에게도 말했나요?</p><div class="duo" style="margin-top:8px">${one('held','참았어요')}${one('told','결국 말했어요')}</div>`;
  panel({cls:'ask read',back:true,seat:when(r.at),noidx:true,line:r.text?'“'+r.text+'”':'글자로 남지 않은 말이에요',
    ctl:`<button class="wave" data-do="replay" aria-label="듣기와 멈추기"><i id="pp" style="all:unset">${ic('pause')}</i><span id="wv">${Array.from({length:BARS},(_,i)=>`<i style="height:${7+Math.abs(Math.sin(i*1.7)+Math.sin(i*.6))*13|0}px"></i>`).join('')}</span></button>${ask}`
      +(r.risk?'<button class="b o gap" data-do="helpr">도움받을 곳 보기</button>':'')});
  /* 한 말은 끝까지 다 보여준다. 길면 글만 밀어서 본다 */
  const l=$('line');if(r.text.length>70)l.classList.add('all');l.scrollTop=0;if(l.scrollHeight>l.clientHeight+4)$('subl').textContent='글을 밀면 끝까지 볼 수 있어요';
  let v=null;try{v=await getVoice(r.uid)}catch{}
  if(last!==r||mode!=='listen')return;
  if(!v){$('subl').textContent='목소리를 찾지 못했어요';heardAll();return}
  setAu(new Blob([v.buf],{type:v.type}));
  try{await au.play()}catch(e){if(last===r&&mode==='listen')$('subl').textContent=e.name==='NotAllowedError'?'물결을 누르면 들을 수 있어요':'목소리를 재생하지 못했어요';if(e.name!=='NotAllowedError'&&e.name!=='AbortError')heardAll()}
}
function heardAll(){const r=last;if(mode!=='listen'||!r)return;if(!r.heard){r.heard=Date.now();putSay(r).catch(()=>{})}if(r.said&&!r.sorry&&!r.risk)answered()}
au.addEventListener('ended',()=>{if(mode==='listen')heardAll()});
for(const e of['play','pause','ended'])au.addEventListener(e,()=>{const p=$('pp');if(p)p.innerHTML=ic(au.paused?'play':'pause')});
/* 끝까지 듣고 답하면 지수가 조금 내려간다. 솔직하게 답하도록 어느 쪽을 눌러도 똑같이 내려간다. sorry 는 답을 마친 시각이다 */
const relief=r=>{const p=P();return p.full||!p.start||r.at<p.start?0:Math.min(p.idx,Math.ceil(r.pts/2))};
function answered(){
  pull();const r=last,p=P();if(r.sorry)return;const down=relief(r);r.sorry=Date.now();p.idx-=down;putSay(r).catch(()=>{});saveS();au.pause();
  mode='heard';settle();goal=p.idx;const more=queue.some(u=>M.some(x=>x.uid===u));
  panel({line:r.said==='held'?'참은 말로 남겨뒀어요':'말한 것으로 남겨뒀어요',sub:down?`다시 들어서 지수가 ${down} 내려갔어요`:'',ctl:more?DUO('close','닫기','next','다음 말 듣기'):'<button class="b o gap" data-do="close">닫기</button>'});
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
    panel({cls:'turn',seat:'이번엔 당신이 듣는 자리예요',sub:when(c.r.at)+', 내가 한 말',ctl:ctl(k+1)});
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
  closeRound();
  for(const r of items)if(!r.heard){r.heard=Date.now();putSay(r).catch(()=>{})}
  run++;goal=shown=0;scar();settle(0);mode='picks';
  panel({cls:'ask',line:'가장 아팠던 말은 뭐였나요?',ctl:`<div class="picks">${items.map(r=>`<button data-do="pain" data-u="${r.uid}">${esc(short(r.text||'글자로 남지 않은 말, '+day(r.at),40))}</button>`).join('')}<button class="skip" data-do="close">고르지 않을래요</button></div>`});
}

/* ===== 100이 되면: 악마 배지, 그동안의 요점과 충고, 다시 0부터 ===== */
/* 요점과 충고는 휴대폰 안에서만 고른다. 미리 써 둔 글에 종류, 횟수, 시간, 걸린 날을 넣는다 */
const ADVICE={
 '공부':n=>`걱정에서 나온 말이었을 거예요. 그래도 공부 얘기를 ${n}번 들으면, 걱정보다 “나는 늘 모자란 사람”이라는 말로 남을 수 있어요.`,
 '스마트폰':n=>`화면을 그만 보라는 말이 ${n}번이었어요. 되풀이할수록 잔소리로만 들리고, 정작 하고 싶던 얘기는 묻혀요.`,
 '외모·살':n=>`외모 얘기가 ${n}번이었어요. 웃으며 한 말이라도 거울을 볼 때마다 떠오를 수 있어요.`,
 '취업·결혼':n=>`취업과 결혼은 본인이 가장 많이 고민하는 일이에요. ${n}번의 재촉은 응원보다 무게로 남을 수 있어요.`,
 '돈':n=>`돈 얘기가 ${n}번이었어요. 형편이 답답해서 한 말이라도, 듣는 사람은 자기 탓으로 들을 수 있어요.`,
 '생활 습관':n=>`생활 습관 얘기가 ${n}번이었어요. 하나하나는 작아도, 모이면 “너는 늘 틀렸다”는 말처럼 들릴 수 있어요.`,
 '식사':n=>`밥 얘기가 ${n}번이었어요. 챙기는 마음에서 나온 말도 자꾸 들으면 밥상이 불편한 자리가 될 수 있어요.`,
 '비난·욕':n=>`비난하거나 거친 말이 ${n}번이었어요. 말한 사람은 금방 잊어도, 들은 사람은 오래 기억해요.`,
 '그 밖의 말':n=>`${n}번의 말이 쌓였어요. 하나씩은 짧아도 모이면 무거워요.`};
const HOUR={새벽:'새벽에 가장 많이 말했어요. 잠이 모자라고 지친 시간에는 말이 더 날카로워지기 쉬워요.',아침:'아침에 가장 많이 말했어요. 하루를 여는 첫마디는 온종일 남을 수 있어요.',낮:'낮에 가장 많이 말했어요. 그 시간에 무엇이 나를 답답하게 했는지 떠올려 보세요.',저녁:'저녁에 가장 많이 말했어요. 하루를 보내고 다시 만나는 시간이라 더 아쉬워요.',밤:'밤에 가장 많이 말했어요. 하루 끝의 피곤함이 말에 섞였을 수 있어요.'};
const SOK=[['말 한마디에 천 냥 빚도 갚는다','한마디가 마음을 풀기도 하고, 닫기도 해요.'],['가랑비에 옷 젖는 줄 모른다','작은 말도 조금씩 쌓이면 마음이 흠뻑 젖어요.'],['가루는 칠수록 고와지고 말은 할수록 거칠어진다','같은 말을 되풀이할수록 말은 험해지기 쉬워요.'],['가는 말이 고와야 오는 말이 곱다','내가 건넨 말이 그대로 나에게 돌아와요.'],['말이 씨가 된다','무심코 한 말이 그 사람 마음에 뿌리를 내려요.'],['말은 할수록 늘고 되질은 할수록 준다','말은 줄이려고 마음먹어야 줄어요.'],['같은 말이라도 아 다르고 어 다르다','작은 차이가 듣는 사람에게는 크게 남아요.'],['말 많은 집은 장맛도 쓰다','말이 줄면 집안이 편안해져요.']];
const took=ms=>{const m=Math.max(1,Math.round(ms/6e4)),d=m/1440|0,h=m%1440/60|0,n=m%60;return d?d+'일'+(h?` ${h}시간`:''):h?h+'시간'+(n?` ${n}분`:''):n+'분'};   /* 3일 5시간, 2시간 10분, 40분 */
const mdhm=t=>(yy(t)===yy(Date.now())?'':yy(t))+md(t)+' '+hm(t);
/* 지금까지 100이 된 기록. 예전 기록에는 시작한 때가 없어서 걸린 날만 안다 */
const rounds=w=>{const p=S.p[w],a=p.scars.map(x=>({ms:x.start?Math.max(6e4,x.at-x.start):x.days*864e5,start:x.start||0,at:x.at}));if(p.full)a.push({ms:Math.max(6e4,p.full-p.start),start:p.start,at:p.full});return a};
const span=x=>x.start?mdhm(x.start)+' ~ '+(D0(x.start)===D0(x.at)?hm(x.at):mdhm(x.at)):mdhm(x.at)+'에 받음';
const roundBars=(a,k=6)=>{const s=a.slice(-k),m=Math.max(...s.map(x=>x.ms));return `<ul class="bars day">${s.map((x,i)=>`<li${i===s.length-1?' class="now"':''}><span>레벨 ${a.length-s.length+i+1}</span><i style="width:${Math.max(2,x.ms/m*100)}%"></i><b>${took(x.ms)}</b><small>${span(x)}</small></li>`).join('')}</ul>`};
function compare(a){
  const x=a.at(-1).ms,y=a.length>1?a.at(-2).ms:0;
  if(!y)return'다음에는 이보다 오래 걸리게 해봐요. 길어질수록 잔소리가 줄어든 거예요.';
  if(x>=y*2)return`지난번에는 ${took(y)}, 이번에는 ${took(x)} 걸렸어요. 잔소리가 절반${x>y*2.1?' 넘게':'으로'} 줄었어요.`;
  if(Math.abs(x-y)<6e4)return'지난번과 똑같이 걸렸어요. 다음에는 조금이라도 더 늘려봐요.';
  return x>y?`지난번보다 ${took(x-y)} 더 걸렸어요. 그만큼 잔소리가 줄었어요.`:`지난번보다 ${took(y-x)} 빨리 찼어요. 이번에는 말이 더 잦았어요.`;
}
function past(w){
  const a=rounds(w),p=S.p[w],now=p.start&&!p.full?`<p class="sub">지금 지수는 ${p.idx}. ${mdhm(p.start)}에 시작해서 ${took(Date.now()-p.start)} 지났어요.</p>`:'';
  return a.length?`<div class="mark"><b>${WHO[w]}, 악마 레벨 ${a.length}</b><span class="bdg flat">${badges(a.length)}</span><p>100이 될 때까지 걸린 시간이에요. 길수록 잔소리가 줄어든 거예요.</p>${roundBars(a)}</div>${now}`:now&&`<div class="mark">${now}</div>`;
}
function report(){
  pull();const p=P(),w=S.who;if(!p.full){home();return}
  const a=rounds(w),L=a.length,x=a.at(-1),all=M.filter(r=>r.who===w&&!r.risk&&r.at>=p.start),b=all.filter(r=>r.at<=p.full),more=all.length-b.length,n=b.length;
  const tally=f=>{const c={};for(const r of b){const k=f(r);c[k]=(c[k]||0)+1}return Object.entries(c).sort((q,z)=>z[1]-q[1])};
  const ks=tally(r=>r.kind||'그 밖의 말'),hs=tally(r=>part(new Date(r.at).getHours())),top=ks.find(k=>k[0]!=='그 밖의 말')||ks[0],bad=b.filter(r=>hits(tight(r.text),SWEAR)).length,told=b.filter(r=>r.said==='told').length;
  const worst=[...b].filter(r=>r.text).sort((q,z)=>z.harsh-q.harsh||z.at-q.at)[0],[sok,mean]=SOK[(L-1)%SOK.length];
  page('100까지 돌아보기',`<div class="lv">${svg(L%10?'imp':'king')}<div><b>악마 레벨 ${L}</b><span>${date(x.at)} ${hm(x.at)}에 받았어요</span></div></div>
  <p class="big">${took(x.ms)} 만에 100이 됐어요</p>${L>1?'':`<p class="sub">${span(x)}</p>`}<p>${compare(a)}</p>${L>1?roundBars(a,4):''}
  <h2 class="hh">이번에 한 말</h2>${n?`<ul class="pts"><li>${WHO[w]}에게 할 말을 여기에 <b>${n}번</b> 했어요</li><li>${ks.slice(0,3).map(k=>`${k[0]} <b>${k[1]}번</b>`).join(', ')}</li><li><b>${hs[0][0]}</b>에 가장 많이 했어요</li>${bad?`<li>욕이나 막말이 섞인 말은 <b>${bad}번</b>이에요</li>`:''}${more?`<li>100이 된 뒤에도 ${more}번 더 했어요</li>`:''}</ul>${worst?`<p class="qt">“${esc(short(worst.text,120))}”<small>가장 셌던 말, ${when(worst.at)}</small></p>`:''}`:'<p>이 기간에 한 말을 지워서 요점을 보여줄 수 없어요.</p>'}
  <h2 class="hh">JANSORI의 충고</h2>${n?`<p>${ADVICE[top[0]](top[1])}</p><p>${HOUR[hs[0][0]]}</p>`:''}<p>${told?`이 가운데 ${told}번은 결국 ${WHO[w]}에게도 말했다고 답했어요. 한 번 나간 말은 되돌릴 수 없어요. 소중한 사람이니 다음에는 여기에서 멈춰봐요.`:`${NEUN[w]} 여기에 한 말을 듣지 못해요. 소중한 사람에게 갈 말이 여기서 멈춘 거예요. 다음에는 여기에 할 말도 줄여봐요.`}</p><p class="sok"><b>${sok}</b>${mean}</p>
  <h2 class="hh q">내가 한 말을 돌아봤나요?</h2><p class="sub">“반성해요”를 누르면 지수가 0이 되고 다시 말할 수 있어요. 배지와 쌓인 말은 그대로 남아요.</p><button class="b r gap" data-do="zero">반성해요</button>${five().length?`<p class="mid"><button class="chg" data-do="turn">내가 한 말, 상대가 되어 들어보기</button></p>`:''}`);
}
function closeRound(){pull();const p=P();if(!p.full)return;p.scars.push({at:p.full,days:p.days||1,start:p.start,end:Date.now()});p.idx=0;p.peak=0;p.full=0;p.start=0;p.days=0;saveS()}
/* 숫자가 0으로 내려가고, 얼굴이 다시 밝아진다 */
async function restart(){
  pull();const w=S.who,p=P();if(!p.full){page();home();return}const d=took(p.full-p.start);
  closeRound();page();const my=++run;mode='heal';panel({line:'다시 0부터 시작해요',sub:`이번에는 ${d}보다 오래 걸리게 해봐요`});scar();
  settle(100);for(let t=0,lit=false;t<=1;t+=.02){if(run!==my||mode!=='heal'||S.who!==w)return;goal=100*(1-t)**2;if(t>.45&&!lit){lit=true;settle(0)}await wait(40)}
  goal=0;if(run===my&&mode==='heal'&&S.who===w)mode='home';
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
  pull();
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
  page('쌓인 말',(M.length?`<div class="tabs">${Object.keys(ROLE).map(q=>`<button data-do="list1" data-w="${q}" class="${q===w?'on':''}" aria-pressed="${q===w}">${ROLE[q]} ${M.filter(r=>r.who===q).length}개</button>`).join('')}</div>`:'')+(a.length?`<p class="sub">글을 누르면 보여요</p><ul class="list">${a.slice(0,n).map((r,i)=>`${i&&D0(a[i-1].at)===D0(r.at)?'':`<li class="dh"><h2>${date(r.at)}</h2></li>`}<li><small><b>${md(r.at)} ${hm(r.at)}</b>${r.kind?', '+r.kind:''}${r.pain?', 가장 아팠던 말':''}</small><button class="w" data-do="see" data-u="${r.uid}" aria-label="가려진 말 보기"><span>${esc(r.text||'글자로 남지 않은 말')}</span></button><button class="pl" data-do="playone" data-u="${r.uid}" aria-label="목소리 듣기">${ic('play')}</button></li>`).join('')}</ul>${a.length>n?`<button class="b o gap" data-do="more" data-w="${w}" data-n="${n+60}">더 보기</button>`:''}`:`<p class="big">${M.length?WHO[w]+'에게 한 말은 아직 없어요':'아직 쌓인 말이 없어요'}</p><p class="sub">말을 하면 여기에 흐릿하게 쌓여요.</p>${M.length?'':`<p class="sub">${FAST?'':'전에 한 말이 안 보이면, 그 말을 했던 곳으로 열어보세요. '}${place()}</p>`}`));
}
ACT.more=b=>{const y=pg.scrollTop;list(b.dataset.w,+b.dataset.n);pg.scrollTop=y};
ACT.list1=b=>{list(b.dataset.w);pg.querySelector('.tabs .on')?.focus({preventScroll:true})};
ACT.see=b=>{const on=b.classList.toggle('see');b.removeAttribute('aria-label');const li=b.parentElement;li.querySelector('.rm')?.remove();if(on)li.insertAdjacentHTML('beforeend',`<button class="rm" data-do="rm" data-u="${b.dataset.u}">이 말 지우기</button>`);else b.setAttribute('aria-label','가려진 말 보기')};
ACT.rm=async b=>{if(!b.dataset.ok){b.dataset.ok=1;b.textContent='정말 지울까요? 한 번 더 누르면 지워져요';return}try{await delSay(b.dataset.u);const w=M.find(r=>r.uid===b.dataset.u)?.who;M=M.filter(r=>r.uid!==b.dataset.u);const li=b.closest('li'),h=li.previousElementSibling,nx=li.nextElementSibling;li.remove();if(h?.classList.contains('dh')&&(!nx||nx.classList.contains('dh')))h.remove();const k=M.filter(r=>r.who===w).length,t=pg.querySelector('.tabs .on');if(t)t.textContent=ROLE[w]+' '+k+'개';if(!k)list(w)}catch{b.textContent='지우지 못했어요. 다시 눌러주세요'}};
ACT.playone=b=>{wake();queue=[];nextHear(b.dataset.u)};

function stats(w){
  const y=new Date().getFullYear(),all=M.filter(r=>!r.risk&&new Date(r.at).getFullYear()===y);
  if(!all.length){page('돌아보기','<p class="big">올해 쌓인 말이 아직 없어요</p><p class="sub">말이 쌓이면 누구에게 어떤 말을 많이 했는지 보여줘요.</p>'+past(S.who));return}
  const cnt=q=>all.filter(r=>r.who===q).length;if(!WHO[w])w=cnt(S.who)?S.who:Object.keys(WHO).find(cnt);
  const a=all.filter(r=>r.who===w),c={};for(const r of a){const k=r.kind||'그 밖의 말';c[k]=(c[k]||0)+1}
  const k=Object.entries(c).sort((x,z)=>z[1]-x[1]),m=k.length?k[0][1]:1,an=a.filter(r=>r.said),held=an.filter(r=>r.said==='held').length,top=k.find(x=>x[0]!=='그 밖의 말');
  page('돌아보기',`<p class="big">${!a.length?`올해 ${WHO[w]}에게 한 말은 아직 없어요`:top?`올해 ${WHO[w]}에게 ${top[0]} 얘기를 가장 많이 했어요`:`올해 ${WHO[w]}에게 ${a.length}번 말했어요`}</p><div class="pair">${Object.keys(WHO).map(q=>`<button data-do="see1" data-w="${q}" class="${q===w?'on':''}" aria-pressed="${q===w}"><img src="${src(lvl(S.p[q].idx)+'.jpg',q)}" alt="지금 ${WHO[q]}의 모습"><span><b>${WHO[q]}</b><b>${cnt(q)}번</b></span></button>`).join('')}</div>${k.length?`<ul class="bars">${k.map(x=>`<li><span>${x[0]}</span><i style="width:${x[1]/m*100}%"></i><b>${x[1]}번</b></li>`).join('')}</ul>`:''}`
   +past(w)+(an.length?`<p class="sub push">다시 들은 말 ${an.length}개 중 ${held}개는 참았어요</p>`:''));
}
ACT.see1=b=>{const y=pg.scrollTop;stats(b.dataset.w);pg.scrollTop=y;pg.querySelector('.pair .on')?.focus({preventScroll:true})};

/* 기록은 연 곳마다 따로 저장된다. 시험용 주소 얘기는 시험용 주소로 열었을 때만 한다 */
const place=()=>FAST?`<b>지금은 빨리 보는 시험용 주소예요.</b> 여기서 한 말은 진짜 기록과 섞이지 않아요.</p><p><button class="chg" data-do="real">진짜 JANSORI 열기</button>`:`지금은 <b>${ALONE?'홈 화면의 JANSORI</b>로':'브라우저 창</b>으로'} 열었어요. 홈 화면의 JANSORI와 사파리는 기록이 따로 저장돼요.`;
ACT.real=()=>{location.href='./'};
function settings(){
  const row=(d,a,b)=>`<li><button data-do="${d}">${a} ${b===undefined?ic('go'):`<span>${b}</span>`}</button></li>`;
  page('설정',`<ul class="set"><li><div>자녀 <span>${WHO.daughter}</span></div></li><li><div>배우자 <span>${WHO.wife}</span></div></li>${row('pin',S.pin?'비밀번호 바꾸기':'비밀번호 정하기')}${SR?row('stt','말을 글자로 바꾸기',S.stt?'켜짐':'꺼짐'):''}${row('guide2','홈 화면에 추가하기')}${row('out1','기록 내보내기')}${row('in1','기록 불러오기')}${row('where','내 목소리는 어디로 가나요')}${row('helps','도움받을 곳')}<li><button class="del" data-do="wipe">전체 삭제</button></li></ul><p class="sub push">화면 속 사람은 JANSORI가 AI로 만든 가상의 인물이에요. 실제 인물이 아니에요.</p><p class="sub">쌓인 말 ${M.length}개. ${place()}</p>`);
}
ACT.pin=()=>newPin(()=>settings(),false,settings);
ACT.stt=()=>{S.stt=!S.stt;saveS();settings()};
ACT.where=()=>page('내 목소리는 어디로 가나요',`<p><b>한 말의 글과 목소리는 이 휴대폰에만 저장해요.</b> 이 사이트를 올려둔 곳(GitHub)에도, JANSORI를 만든 사람에게도 가지 않아요. 상대에게도 전달되지 않아요. 보내는 기능이 없고, 보낼 수 없게 막아뒀어요.</p><p><b>글자로 바꾸는 동안에만</b> 목소리가 ${ASR} 서버를 거칠 수 있어요. 싫으면 설정에서 “말을 글자로 바꾸기”를 꺼주세요. 꺼도 목소리는 저장돼요. 대신 쌓인 말에 글이 안 나오고, 위험한 말을 해도 도움 안내가 뜨지 않아요.</p><p><b>사이트를 열 때는</b> 다른 사이트처럼 접속한 주소(IP)가 GitHub에 남아요. 무슨 말을 했는지는 남지 않아요.</p><p><b>비밀번호는</b> 다른 사람이 화면을 열어보지 못하게 가려줘요. 휴대폰 전체를 잠그는 것만큼 강하지는 않으니, 휴대폰 잠금도 같이 써주세요.</p><p><b>휴대폰을 바꾸거나 이 앱을 지우면</b> 기록도 사라져요. 남기고 싶으면 “기록 내보내기”를 해두세요.</p>`,settings);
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
  au.pause();au.removeAttribute('src');if(auUrl){URL.revokeObjectURL(auUrl);auUrl=''}M=[];S=FRESH();stored=false;try{localStorage.removeItem(NS)}catch{}open=false;last=null;items=[];queue=[];nap={};shown=goal=0;dress();page();home();panel({line:'모두 지웠어요',sub:'처음부터 다시 시작해요'})};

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
  if(!had&&o.p){for(const q in WHO){const w=o.p[q],p=S.p[q];if(!w)continue;p.idx=num(w.idx,0,100);p.peak=num(w.peak,0,100);p.full=p.idx>=100?num(w.full,1,Date.now()):0;p.start=num(w.start,0,Date.now());p.days=num(w.days,0,9999);p.scars=(Array.isArray(w.scars)?w.scars:[]).slice(0,999).map(x=>({at:num(x.at,0,Date.now()),days:num(x.days,1,9999),start:num(x.start,0,Date.now()),end:num(x.end,0,Date.now())}))}saveS();goal=P().idx;dress()}
  return add.length;
}

/* ===== 움직임 ===== */
document.addEventListener('click',e=>{const b=e.target.closest('[data-do]');if(b&&!b.disabled)ACT[b.dataset.do]?.(b)});
let prev=0,was=-1,wasP=-1,wasA=0;
function loop(now){
  const dt=Math.min(1000,now-prev);prev=now;const p=P();
  if(mode==='rec'&&rec){const s=(performance.now()-rec.t0)/1000;ampGoal=Math.min(1.5,hear(rec,dt,now)*7);goal=p.full?100:Math.min(100,p.idx+points(rec));
    if(!still&&!rec.mv&&stopAt===null&&lvl(goal)>face){const r=rec;r.mv=1;suffer(goal).finally(()=>{r.mv=0})}   /* 길게 말하면 얼굴도 따라 나빠진다 */
    const e=$('sec'),t=`${s/60|0}:${String(s%60|0).padStart(2,'0')}`;if(e&&e.textContent!==t)e.textContent=t;if(s>=MAXSEC)ACT.stop()}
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
  if(Date.now()-away>18e5)nap={};pack=null;if(mode==='home'&&pg.hidden){pull();home();refresh()}else if(mode!=='rec'&&mode!=='saving')settle();
});
addEventListener('pageshow',e=>{if(e.persisted)refresh()});
addEventListener('storage',e=>{if(e.key===NS||e.key===null)refresh()});
addEventListener('pagehide',()=>{if(rec)ACT.stop()});
if(FAST)$('ilab').firstChild.textContent='시험용 지수';
$('ctl').innerHTML=TRIO;dress();requestAnimationFrame(loop);
(async()=>{try{M=await tx('readonly',s=>s.getAll())||[]}catch{panel({line:'기록을 열지 못했어요',sub:'비공개 탭에서는 저장되지 않을 수 있어요'});mode='home';settle();return}mend();goal=shown=P().idx;home()})();
