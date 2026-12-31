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

const ASR=IOS||(/Macintosh/.test(UA)&&!/Chrome/.test(UA))?'애플':/Edg\//.test(UA)?'마이크로소프트':'구글';   /* 말을 글자로 바꿔주는 곳 */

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
/*<말투>*/
/* ===== 잔소리와 상처 주는 말 알아채기 ===== */
/* 지수는 말한 시간이 아니라 말의 내용으로 오른다. 말을 마디로 자르고, 잔소리나 상처 주는 말인 마디마다 1점이다.
   같은 말을 되풀이하면 되풀이한 만큼 오른다. 휴대폰 안의 목록으로만 하고, 아무 데도 보내지 않는다 */
const RX=(...a)=>new RegExp(a.join('|'));
/* 받침 없이 ㅏㅐㅓㅔㅕㅘㅙㅝ로 끝나는지: 치워, 씻어, 다녀, 와, 빼 같은 시키는 말끝 */
const openEnd=t=>{const c=t.charCodeAt(t.length-1)-44032;return c>=0&&c<11172&&c%28===0&&[0,1,4,5,6,9,10,14].includes((c/28|0)%21)};
const CUT=/(?:[^느]라|지마|^마|말아|지|냐|니|까|야|다|요|죠|네|걸|든가|든지|거든|잖아|구나|군|텐데|래|대)$/;
const VERB=/(?:[해돼봐줘와둬놔워춰쳐켜꺼써껴겨려여녀혀펴져빼매떼]|[^가-힣]?어|[가-힣]어|[가-힣]아|일어나|(?:들어|나|올라|내려|돌아|걸어|갖다)가|나가)$/;
const GLUE=/^(?:다|요|야|아|어|네|더|또|좀|가|나|와|지|래|여보|아니야?|이제야|이제와|아까|원래|노래|영어|국어|의자|나라|이라|아니라|필요|중요|학교|회사|너와|나와|거의|대체|도대체|모아|[내네니걔애얘누]가|가지|강아지|아버지|바지|휴지|먼지|반지|거지|돼지|편지|아가|우와|뭐|[그이저]걸|뭘|요새|아직|진짜야|때|후|왜|에라)$|(?:[해아어와가봐줘돼여워져써]야|엄마|아빠|얼마|설마|언니|어머니|할머니|아주머니|주머니|까지|이라|니까|(?:너|니|누구|언니|친구|동생|집|형|애|걔|자기|처)네|마다|보다|에다|에게다|한테다|이다|하고다|더니)$/;
const NEW=/^(?:그리고|근데|그런데|그러니까|그니까|아니|아무튼|하여튼|하여간|그래도|여보|어휴|아휴|에휴|아이고|얘|야)$/;
const AUX=/^(?:보|봐|줘|주|줬|준|줄|놔|놓|놨|두|둬|버려|버렸|버리|있|없|가지|빠|대|댔|치|와|왔|오|써|쓰|썼|갔|나가|냈|내|지지|드|달|먹여|하|했|처먹|먹었)/;
function split(text){
  const w=String(text).replace(/[.,!?~…"“”']+/g,' ').split(/\s+/).filter(Boolean),out=[];let c=[];const end=()=>{if(c.length)out.push(c.join(' '));c=[]};
  w.forEach((x,i)=>{const n=w[i+1]||'';if(c.length>1&&NEW.test(x))end();c.push(x);
    let e=(CUT.test(x)||VERB.test(x))&&!GLUE.test(x);
    if(/(?:라|냐|자|다|으라)니(?:까|깐)$/.test(x))e=true;
    if(/^나$/.test(x)&&/(?:냄새|짜증|화|소리|티|땀)$/.test(w[i-1]||''))e=true;else if(/^(?:자|와|가|개|빼|꺼|써|내|펴)$/.test(x)&&/(?:고|서|일찍|빨리|그만|안|못|좀|얼른|어서|먼저|집에|저리|저기|이리|이불|불)$/.test(w[i-1]||''))e=true;else if(/^(?:자|남자|여자|혼자|과자|피자|각자|부자)$/.test(x))e=false;else if(/[가-힣]자$/.test(x))e=true;
    if(/(?:라|냐|자|다)고(?:요)?$/.test(x))e=!/^(?:했|하|한|할|그랬|그러|말|시키|시켰|잔소리|얘기|몇|내가|엄마가|아빠가|입이|생각|믿|들었|해|좀|그렇게)/.test(n);
    if(/지$/.test(x)&&/^(?:마|말|않|못|도|는|를|좀|안)/.test(n))e=false;          /* 하지 마, 하지 않아 */
    if(VERB.test(x)&&AUX.test(n)&&!/^(?:치워|치우|내일|내가|내일모레|주말|오늘|하루|하는|하나|대체|대답|있잖|없어서|보자|드디어|오빠)/.test(n))e=false;   /* 해 봐, 벗어 놨어 */
    if(/[았었했뒀갔왔]다$/.test(x)&&/^(?:뭐|가|어|하|치)/.test(n))e=false;      /* 뒀다 뭐 해 */
    if(/^해/.test(n)&&/든[가지]$/.test(x))e=false;
    if(e)end()});
  end();return out;
}
/* 듣는 사람을 깎아내리거나 탓하는 말 */
const STING=RX('한심|지긋지긋|지겨(?:워|운)|지겹|꼴(?:도|이|보기|을|좋|값|통|에)|꼬락서니|꼬라지|쓸모없|쓸데없|밥값|밥만축|밥벌레|식충|빈대|기생|등골|빨대|백수|허세|개뿔|쥐뿔',
 '창피|쪽팔|부끄러(?:워서|운줄|워죽)|실망|정(?:이)?(?:뚝)?떨어|정나미|정내미|오만정|그렇지뭐|그럼그렇지|그러면그렇지|그럴줄알|[네니]가그렇지|당신이그렇지|그럼그렇|말을말(?:자|아|지)|말해(?:뭐|서뭐)해|말이안통|말도섞|(?:얘기|대화)가?안통|벽(?:이랑|하고|보고)|해도(?:안돼|안되|소용)',
 '누구?[굴를]?(?:을)?닮|뭘닮|커서(?:뭐|뭘)|뭐가?되려|뭐될|뭐가될|뭐먹고살|[네니]가(?:뭘|뭐를?|무슨)(?:알|안|할|했|잘)|[네니]까짓|[네니]깟|그까짓|주제(?:에|를|도|파악)|(?:너|니|네|당신|자기|오빠|여보|너희|너네)(?:들)?(?:때문|탓|땜에|땜|때메)',
 '이혼|헤어지자|갈라서|갈라설|차라리|혼자(?:살았|사는게|살걸|살지)|결혼(?:을|은)?(?:잘못|후회|왜했|한게죄|한게잘못|하는게아니|안했으면|했으면안)|괜히(?:낳|결혼|만났)|(?:왜|안|못)(?:결혼했|낳)|낳지말|낳은(?:게|내가)|낳는게아니|(?:너|널|너를|당신|당신을)(?:낳고|만나고|만나서|만난)|만난게|원수|웬수|팔자야|내팔자|신세야|(?:인생|청춘|신세|젊음)(?:을|이|은|만)?(?:다)?(?:꼬|망|버|조|허비|날|낭비|바)',
 '해준게|해준거|한게뭐|하는게(?:뭐|있|없)|할줄아는|잘하는게(?:뭐|하나|없|있)|제대로(?:하는게|하는거|된게|된거)|(?:하나|것도|거도)(?:제대로)?못|하나를?안|싹수|싸가지|싹퉁|버르장|버릇(?:이|도)?없|버릇이|말대꾸|대들|예의(?:가|라고|도)|뻔뻔|이기적|무책임|책임감(?:이|도|은)?(?:없|있)|양심(?:이|도|은)?(?:없|있)|염치|게을|게으|굼떠|느려터|굼벵|철(?:이|도|은|좀)?(?:없|들|안)',
 '정신(?:이|을|좀|머리)?(?:차려|차리|나갔|빠졌|빠진|있는|있냐|있어|있니|없는|좀차)|정신머리|(?:생각|개념|머리)(?:이|을|은|도|가|는)?(?:이라는|라는|있는|있긴|없|좀하|안하|안쓰|하고사|나쁘|안돌|장식)|장식(?:으로|이|이야)|눈치(?:가|도|는|좀)?(?:없|챙|코치)|센스(?:가|도)?없|핑계|변명|거짓말(?:하|좀|만|이|쟁)|남탓',
 '소용(?:이|도)?없|필요(?:가|도)?없(?:어|다|는|네)|가치(?:가|도)?없|값어치|자격(?:이|도)?(?:없|있)|안봐도|보나마나|뻔해|뻔하|뻔할|꿈도꾸|꿈깨|글렀|텄(?:다|어)|포기(?:했|한다|할래)|나이(?:가|도|는|를)?(?:몇|들어|먹|찼|값|꽉)|나잇값|그나이|[네니]나이|내일모레|서른(?:이|인|되|넘|다)|마흔',
 '(?:기|어이)가?(?:막혀|막히|차서|차네|차다|없)|기가차|환장|복장|속(?:이|을)?(?:터|뒤집|썩|상하게)|(?:못|안)살(?:아|겠)|못해먹|돌아버|미치겠|미쳐|열불|천불|누가(?:널|너를|데려|당신|좋아|너|봐도)|아무도(?:안|너|널|당신)|데려갈|그(?:럴|렇게)(?:거면|할거면)|뭐가?(?:힘들|잘났|자랑|대단|어렵|아쉬|바쁘|좋다고|그렇게)|잘나셨|잘났|나셨|대단하(?:다|셔|십|시)|상전|퍽이나|어련|효자났|효녀(?:야|났)|효자야|잘하는짓|잘한다잘해|아주잘',
 '하는(?:짓|꼬|꼴)|하는일이(?:없|뭐|왜|다)|질린다|질렸|질려|[그이저]모양|[그이저]따위|[그이저]딴|병이다|병이야|(?:문제|골칫)(?:야|다|가많|덩어리|거리)|돼지(?:우리|야|같|냐)?|뚱뚱|살(?:이|좀)?(?:또)?(?:쪘|쪄|찐|찌|디룩|올랐)|(?:배|뱃살|턱선|엉덩이|얼굴)(?:가|만|는|이|도)?(?:좀)?(?:나온|나왔|나와|나오|불뚝|없|사라|커|퍼|부|그게|왜)|못생|바람(?:피|났)|의심(?:스|하)|쫌생|찌질|등신|멍텅|무능|능력(?:이|도|은)?(?:없|안|되)|못나|못난|못됐|못돼|재수(?:가)?없|밉상|진상|노답|답이없|답없|구제불능|한물|투명인간|머슴|하인|종년|돈버는기계|돈벌어오는기계|현금지급기|에이티엠',
 '(?:너|니|당신|너랑|너하고|당신이랑|당신하고)(?:같은|랑은|랑못|이랑은)|(?:당신|[네니]|너희|너네|자기)(?:네)?(?:집안|집구석|집식구|식구|부모)|(?:건|사람은|게|사람이|놈은)(?:다|바로)?(?:너|당신|니|네)(?:야|이야|잖|네|다|이다)|들을(?:가치|필요)|듣기(?:도)?싫|(?:얼굴|꼴|목소리|쳐다)(?:도|보기도|보는것도)?(?:보기)?(?:도)?싫|너무(?:한거|한다|하네|해진|하는거|하잖|했)|관심(?:이|도|은|이라도)?(?:없|있긴|있|좀|가)|정(?:이|도)?없|인정머리|매정|냉정|차가');
/* 남과 견주는 말 */
const RIVAL=/(?:옆집|앞집|윗집|아랫집|남의집|누구네|친구네|딴집|딴사람|다른(?:집|애|남편|아내|와이프|사람|부모|며느리|사위|엄마|아빠)|남들|남편들|엄친|누구(?:는|집|아들|딸)|아무개|동창|사촌|(?:네|니|당신|내|엄마|[가-힣]{2})친구(?:는|들은|들|남편|아들|딸|와이프)?|(?:^|네|니)(?:형|언니|오빠|누나|동생)(?:은|는|반)|걔는|걔네|(?:이모|고모|삼촌|작은집|큰집|김부장|부장|과장)네?(?:딸|아들|는|남편)|[가-힣]{2,3}이는|(?:엄마|아빠)는네나이|나때는|우리때는)/;
const WINS=/취업|취직|대기업|공무원|합격|결혼|시집|장가|벌|승진|집(?:을)?(?:샀|사)|차(?:를)?(?:샀|사|뽑)|사줬|사준|도와|설거지|집안일|잘(?:하|해|만|벌|살|도|사|한)|효도|용돈|일등|1등|공부|반만|좀봐|봐라|알아서|척척|다(?:하|해|갔|한|그)|벌써|손주|보내|챙기|착실|부지런|날씬|이쁘|어떻게|안그|는데(?:너|넌|우리|당신|왜)|너는|닮아|본받|보고배/;
const MILD=/걱정(?:은)?(?:하지|을|하덜)?(?:는)?마|걱정말|울지마|무리하지|아프지마|미안해하지|기죽지|신경쓰지|기다리지|서두르지|부담|잘자|잘다녀|다녀와|다녀오|조심히|조심해서|맛있게|맛나게|푹(?:쉬|자)|쉬어|쉬면서|편하게|편히|힘내|힘내라|사랑|고마|건강하|행복|축하|즐겁|재밌게|재미있게|놀다와|천천히와|천천히해|괜찮|안해도|안그래도돼|안와도|하지않아도|필요하면|말만해|언제든|맘껏|마음껏|실컷|기다려|이리와|(?<!사람|똑|남들|애|이|같)같이|우리|들어봐|얘기해줘|알려줘|생일|선물|부탁|혹시|주실|줄래|줄수/;
const PUSH=/좀|빨리|얼른|당장|제발|제때|미리|일찍|어서|후딱|똑바로|제대로|알아서|그만|작작|적당히|진작|맨날|만날|몇번|도대체|대체|왜|하루종일|제시간|깨끗이|꼬박꼬박|열심히|부지런히|정신/;
const SELF1=/(?:^|\s)(?:(?<!(?:냄새|짜증|화|소리|티|땀)\s)나(?=\s\S)|난|나는|나도|내가|나만|저|전|저는|저도|제가|나를|내|나한테|우리|우리도|우리가|우리는)(?=\s|$)/;
const YOU=/(?:^|\s)(?:너|넌|너는|너도|너만|널|네가|니가|너가|너한테|너를|네|니|당신|당신은|당신이|당신도|당신한테|당신을|자기|자기는|자기가|자기도|여보|너희|너네|너희는|야|얘)(?=\s|$)/;
const TOPIC=/공부|숙제|학원|시험|책(?:은|을|좀|이|도|상)|영어|토익|자격증|이력서|자소서|면접|원서|취업|취직|취준|알바|결혼|시집|장가|연애|선좀|맞선|소개팅|살(?:좀|을|이|빼|쪄|쪘)|운동|다이어트|폰|유튜브|인스타|게임|컴퓨터|티비|테레비|텔레비|리모컨|돈|저축|적금|저금|카드|용돈|술|담배|방(?:좀|도|이|을|청|정)|청소|빨래|설거지|그릇|정리|이불|양말|신발|쓰레기|분리수거|재활용|일어|잠|씻|샤워|양치|이닦|머리(?:좀|도|감)|옷|밥|반찬|야식|배달|라면|편식|먹|집안일|집에|일찍|늦|연락|전화|문자|약속|말투|표정|대답|인사|시댁|처가|친정|어머님|장모|제사|기념일|애(?:들)?(?:은|는|좀|랑|를|도|숙제)|아이(?:들)?(?:좀|랑)|불(?:좀|끄|꺼)|문(?:좀|닫)|변기|수건|물(?:좀|컵)|효도|병원|약(?:좀|챙|먹)/;
const CHORE='공부|숙제|청소|정리|설거지|빨래|운동|저축|저금|취직|취업|결혼|연애|다이어트|양치|샤워|세수|대답|집중|노력|준비|절약|독립|연습|예습|복습|출근|분리수거|면도|인사|효도|적금|재활용';
const BARE=RX(`(?:${CHORE})(?:를|을|이나|나|부터|도|라도|만)?해$`,'(?:[^하]고자|치하고자|워하고자|수하고자|제하고자|부하고자|리하고자|거지하고자|앉아|다물어|비켜|저리가|조용히해|가만있어|가만히있어|치워|씻어|일어나|끊어|아껴|아껴써|줄여|갚아|꺼|닫아|빨아|벌어|벌어와|갖다놔|갖다버려|내다버려|버려|걸어놔|걸어|넣어놔|외워|읽어|들어와|들어가|집어넣어|내려놔|꺼라|끄고자|나가|개|빼|빼놔|감아|닦아|돌려|널어|내놔|내다놔|챙겨먹어)$');
const FEEL=/(?:[았었했였겠렀갔왔났됐샀쳤졌켰꼈컸봤줬뒀놨썼렸겼폈잤탔]어|있어|없어|같아|많아|좋아|싫어|아파|바빠|고파|나빠|비싸|졸려|힘들어|더워|추워|무서워|어려워|매워|쉬워|가까워|그리워|아쉬워|귀여워|고마워|예뻐|이뻐|피곤해|미안해|속상해|심심해|이상해|불편해|편해|답답해|궁금해|행복해|건강해|급해|심해|착해|조용해|편안해|든든해|뿌듯해|대단해|부족해|복잡해|그래|맞아|알아|몰라|괜찮아|늦어|멀어|작아|커|적어|남아|보여|들려|걸려|안돼|안되|생각해|사랑해|좋아해|싫어해|못해|못자|잘해|거야|이야|아니야|뭐야|헷갈려|떨려|설레|걱정돼|기대돼|거라|몰라|달라|올라|볼래|할래|갈래|먹을래|줄래|한대|간대|온대|이래|그래|저래|아빠|엄마|때|데|게|내|네|제|에|에서|세|개)$/;
const ASK=RX(`(?:${CHORE}|이력서|자소서|면접|취준|학원|학교|취업준비|시험공부|시험준비|원서|토익|자격증)(?:은|는|도|이|준비는|준비)?(?:다|좀|언제|왜|아직|안|못|하긴|하고는|하고있|했|하는거|한거|할생각|할거|됐|어떻게|잘돼|잘되|준비|넣|쓰|썼|내|냈|알아|보고)`,'(?:결혼|시집|장가|연애|손주|둘째|애)(?:은|는|도|를|을)?(?:언제|안|못|아직|할생각|생각|할거|소식|낳)','(?:남자친구|여자친구|남친|여친|애인|만나는사람|사귀는사람|만나는남자|만나는여자)(?:은|는|도|이)?(?:있|없|언제|아직|왜)','(?:월급|연봉|모아둔돈|모은돈|모아놓은돈)(?:은|는|이)?(?:얼마|왜|그게|그거|이게|좀|있|그것|쥐|고작|겨우)');
const WHY=RX('왜(?:이렇게|이리|그렇게|그리|저렇게|저러|맨날|만날|자꾸|또|안|못|아직|여태|말을|그러|이래|저래|그래|이러|한번|나만|내가|나한테|연락|전화|대답|거기|늦|하필|굳이|돈|방|밥|술|이제|다|너|당신|혼자|아무|그걸|그런|이런|했|샀|먹)','(?:무슨|뭔)(?:생각으로|정신|배짱|낯|염치|자랑|소리를|소용|핑계|벼슬)|뭐하(?:는거|는짓|냐|느라|다이제|다가이제|자는)|뭐했(?:냐|길래|니|어여태)|(?:여태|지금까지|하루종일|종일|그동안)(?:뭐|뭘|안|잠|놀|누)|어디서(?:뭐|배|큰|감|말)|어디(?:를|서)?(?:싸돌|놀다|또)','어떻게(?:하루|한번|된게|된애|된사람|그렇|그런|이렇|이런|매번|맨날|애|사람이|[네니]|당신|나한테|그걸|그것|저|돼먹|생겨먹)|어쩜(?:그렇|그리|이렇|이리|저)|어쩌면그렇|어쩌자고|어쩔(?:려|라|건|거|셈)');
const WHYOK=/왜(?:이렇게|이리|그렇게|이래)?(?:예|이쁘|이뻐|맛|귀|춥|추|덥|더워|잘|좋|고마|착|웃|재|멋|시간|빨리가|행복|안되지|안되나|막히|차가|비가|사람이|피곤|졸|배고|심심|떨|길|비싸)|무슨일|버스|지하철|택시|택배|날씨|비가|인터넷|엘리베이터|맛있|기특|대견/;
const AGAIN=/몇번(?:을|이나|째|말|얘기)|몇번(?:이)?고|한두번|(?:열|백|수십|수백|골백|천)번(?:도|은|을|이|말|얘)|입(?:이)?(?:아프|닳|아파|만아)|귀에?(?:못|딱지)|귓등|귀(?:가|는)?(?:먹|막|없|장식)|귀담|말(?:을|좀|은|도)?(?:안들|안듣|좀들|들어처|들어먹|씹|귓)|듣(?:고있|긴하|는거야|는척|냐|니)|들은척|내가.*라고(?:했|말)|내가(?:말|얘기|그랬|뭐랬|뭐라|언제까지|일일이|꼭|몇번)|(?:말|얘기)했(?:잖|지|는데|건만|냐|어안)|하랬|말랬|랬(?:잖|지|어안)|알아들|대답(?:을|좀|안|해)|또(?:말|얘기|잔소리)(?:하게|해야|시|하)|일일이/;
const ALWAYS=/(?:맨날|만날|매일|매번|항상|허구한날|허구헌날|날마다|하루종일|종일|온종일|밤새|툭하면|걸핏하면|(?<!오|하|바|그)늘|또|자꾸|주말마다|주말이면|틈만나면|눈만뜨면|들어오면|들어오자마자|집에오면|집에만오면|퇴근하면|아침마다|밤마다).*(?:폰|게임|유튜브|인스타|릴스|누워|누웠|눕|드러|티비|텔레비|테레비|소파|술|담배|늦|놀|잠|자빠|까먹|잊어|잃어|그러|그래|그렇|이러|이래|저러|안|못|만|시켜|시켰|어질|핑계|변명|거짓|짜증|화|소리|사|샀|질렀|주문|택배|먹|똑같|나가|외박|야근|깜빡|벗어|흘|싸우|대충|미루|미뤄|남기|잊|틀리)/;
const TELL=RX('겠(?:냐|니)$','(?<!안|안그래도)늦었(?:다|어|네|잖)|늦잠|해가?중천|지금(?:이)?몇시|몇시(?:인데|인줄|야|냐|까지|에들어)|시간이몇시|그러다(?:가)?|그래가지고|그래서(?:되|뭐가|어떻|언제|취|시집|장가|누가|대학)|그렇게(?:해서|살|놀|먹|입|하|자빠|누워|많|돈|펑펑|늦|게|만|공|안|어려|힘들|바|싫|귀찮)|이래가지고|이래서(?:되|뭐|어떻)|이러고(?:있|도|살)|(?:어쩌|어떡하|어떻게하|어쩔)려고',
 '언제까지(?!.*(?:제출|마감|내야|하면돼|까지야|해야돼))|언제(?:쯤)?(?:.*)(?:할거|할래|갈거|들거|들래|차릴|끊을|뺄|치울|일어날|철들|보여|낳|데려|취직|취업|시집|장가|독립|사람될|갚을|고칠|고쳐)','어지르|어질러|어질렀|벗어(?:놔|놓|던|두|놨)|아무데나|널브러|널려|늘어놔|늘어놓|늘어놨|쌓아(?:놓|두|놔|놨|뒀)|쌓여(?:있|가)|썩어(?:나|가)|안보여|그대로(?:두|둬|있|냅|놔)|묻어있|흘리|손하나|손가락하나|까딱|(?:나만|나혼자|내가다|혼자다|내가혼자|나는무슨|내가무슨|내가뭐).*(?:하|해|치우|키우|고생|봐|보|다|종|식모|파출부|야|냐)|식모|파출부|하녀|종이야|종이냐|몸종|가정부|머슴',
 '(?:이|그|저)돈(?:이면|가지고|으로|갖고)|돈(?:이|은|을)?(?:어딨|썩어|하늘|땅|없어죽|귀한|무서|안벌|못벌|밖에모|그것|그게|이게다|펑펑|물|또|그렇게|그만|안갖|안가져|쉽게|아까운줄)|쥐꼬리|코딱지|물쓰듯|펑펑|카드값|카드(?:를)?(?:또|그만|좀|긁)|과소비|사치|명품|벌어(?:오|와)|(?:안|못)벌',
 '또(?:샀|사들|사왔|사고|시켰|시켜|질렀|주문|먹어|먹냐|먹니|마셔|마시|마셨|나가|늦|까먹|잊|그|이|저|안|못|거짓|게임|폰|술|누워|시작|야근|외박)|눈(?:나빠|버려)|(?:폰|게임|유튜브|인스타|티비|텔레비|릴스|술|누워|잠|놀기|먹기)만|(?:폰|게임|유튜브|티비|텔레비|술|담배|배달)(?:이|을|를|은|는)?(?:밥먹|밥이|끼고|달고|붙들|붙잡|좀|그만|또|그렇게|손에서|냄새|그게|맨|안끊|안줄)|달고(?:살|사)|끼고(?:살|사)|처(?:먹|자|마|박|놀|누)|퍼(?:마시|마셔|먹|질러|자)|자빠|드러누|드러눕|빈둥|뒹굴|싸돌|쏘다|집구석|집(?:이|꼴)(?:이게|엉망|개판|왜|뭐)|방(?:이|꼴|구석)?(?:이게|이뭐|이왜|엉망|개판|구석|꼴|이돼)|이게(?:방|집|사람|뭐|밥|다뭐|공부|할|옷)|그게(?:뭐야|뭐니|뭐냐|옷이|말이|할소리|사람|공부|자랑)|엉망|개판|발디딜|냄새(?:나|가|난)|곰팡|벌레',
 '(?:나|엄마|아빠|내)(?:가)?(?:죽으면|없으면|죽어야)|내(?:말|얘기)(?:은|는|이|도)?(?:안|우습|개|귓|무시|듣|들|씹|장)|(?:나|엄마|아빠|사람)(?:을|를|한테)?(?:무시|뭘로|뭐로|우습)|나한테.*(?:도없이|안하)|(?:상의|말|연락|전화|인사|고맙다는말|미안하다는말|대답|얘기)(?:도|한마디도?|한통)?(?:없이|없고|없어|없네|안하|안해|안했)|한마디(?:도|를)?(?:없|안)|(?:너|넌|너는|너도|당신은|당신도)(?:도대체|대체|진짜|그것|그거|이거|이것|뭐니|뭐야|뭐하|뭘하|뭔데|왜|맨날|항상|어떻게|어쩜|아직|언제|손|입만|말만|말로만|참)',
 '언젠데|누군데|얼만데|얼마짜린데|몇갠데|몇살인데|줄(?:은|은좀|이나|만)?(?:알아$|아냐|아니$|알고|알았|모르지)|(?:하|보|듣|가|되|쓰|자|씻|벌|(?<!맛|재미)있)(?:기는|긴)(?:해|하|했|한)|한번(?:을|도|이라도)(?:안|못|제대로|좀|해)|하루(?:도|라도)|(?:다|라)더니|(?:다|라)면서$|다며$|너무(?:.*)(?:거아니|거아냐|늦|안|못)|면(?:은)?(?:어떡|어떻|어쩌|큰일|손목|어디덧|덧나)|(?:을|ㄹ|할|갈|될|할)거면|커녕|밖에(?:모르|안|못)|만하면|기만해|(?:시|하|먹|놀|자|눕)기만|입만(?:열|살)|말로만|말만|말뿐|건성|대충|덜렁|덤벙|칠칠|미루|미뤄|미적|꾸물|느릿|투정|징징|유난|예민하|오버|까다|잔소리하게|안(?:하|해)?고(?:가려|뭐|버티|놀)|고작|겨우(?:그|이)|기껏|꼭(?:말을|시켜야|말해야|내가|잔소리)|시켜야|시키는것|시키면|안시키면|누구(?:는|를위|때문|좋으라)|(?:다)?너(?:를)?(?:위해|잘되|생각해)|잘되라고');
const MUST=/야(?:지|죠|지요|할거|될거|되잖|하잖|되는데|하는데|된다|한다|돼|해$|되$)/,MUSTX=/야(?:할거아|될거아|되는거아|하는거아|되지않|하지않|할거아니)/;
const TOLD=/(?:라고|다고|냐고|자고)(?:하셨|하시|하더|하던|했대|한대|그랬대|그러더|들었|얘기해줬|하네$)|다더라|했다더|[했갔왔됐았었]대$|한대$|간대$|온대$|이래$|셨어|셨는데|셨다|습니다$|래요$|대요$/;
const GOOD=/고마워|고맙|고마웠|감사|사랑해|미안(?:해|하|했)|수고(?:했|많)|고생(?:했|많)|잘했|최고|자랑스|기특|대견|예쁘|예뻐|이쁘|이뻐|멋지|멋있|보고싶|축하|다행|응원|든든|덕분|맛있|기뻐|재밌|재미있/;
const OFFER=/(?:줄까|할까|갈까|볼까|먹을까|을까|릴까|올까|[할갈줄볼올을킬릴둘낼살놀쉴]게|자구?나?|려고|려구|네요|거든요?|답니다)(?:요)?$/;
const EVER=/맨날|만날|허구한날|허구헌날|툭하면|걸핏하면|하루가멀다|틈만나면|눈만뜨면/;
const EVEN=/(?<!하나|아무|나|너|아직|비|눈|아파|전혀|오늘|어제|내일|저|우리|감기|별일)도(?:안|못)[가-힣]/;
const WIDE=RX('(?:말투|태도|표정|행동|버릇|눈빛|소리|성적|점수|꼴|옷차림|화장|머리|방)(?:이|은|는|가)?(?:그게|이게|그거|왜|또)?(?:뭐야|뭐니|뭐냐|뭔데|그래|그러니|그모양)','내가(?:무슨)?(?:너|니|네|당신|너희)?(?:집)?(?:엄마|종|은행|기계|봉|호구|비서|하숙|남이|바보|시녀|노예|밥순이|가정부|운전기사)','말이라고|말이(?:돼|되냐|되니|되는소리|우습|같잖)|말같(?:은|지)|헛소리|개소리|입(?:좀)?다물|시끄러|조용히(?:좀)?해|닥치|저리가|꼴에|까불|나대|나서지','내가.*(?:너|널|당신|누구|자식|니들|너희|애들).*(?:키우|키웠|때문|위해|위하|고생|참|희생|살았|바쳤)','얼마나(?:더|고생|참|희생|말|창피|한심|속상)|(?:어디|누구|누가|뭐|뭘|뭐가|무슨|얼마나).*(?:려고(?:그래|해)?$|겠어$|겠니|겠냐|겠다고)','(?:하는|한|할)(?:거|게)(?:하고는|보니|보면|없|있긴)|보고(?:좀)?배워|닮아(?:라|봐|가지고)|닮아서|반만(?:큼)?(?:이라도|해|따라)','신경(?:을|도|은|좀)?(?:안|좀|꺼|써$)|관리(?:를|도|좀)?(?:안|좀|못)|노력(?:을|도|은)?(?:안|좀|하긴)|계획(?:이|도|은)?(?:없|있긴|있)|욕심만|고집(?:만|이|은|불|부)|자존심만|성질(?:만|머리|부|이|좀)|신경질|화(?:만|를|부터)?(?:내|낼)|짜증(?:만|좀|을|부터)?(?:내|부)|소리(?:좀)?(?:지르|질러)|삐(?:지|져|쳐|쳤)|토라|투덜','답답하(?:다|게|네)|답답한|답답해죽|한숨|지치게|지친다|지쳤|피곤하게|힘들게(?:하|해|좀)|귀찮게|실수(?:를)?(?:또|좀)|실수투성|엉터리|덤벙|칠푼|모자라|부족하(?:니|잖|다)|느려|늦어터|굼뜨|둔하|답답|눈높|눈만높|배부른소리|호강|복에겨|고마운줄|감사한줄|은혜|배은|불효|키워놨|키워줬|키운보람|낯|체면|동네(?:창피|사람)|남(?:부끄|사스|보기)|소문','왜.*(?:[뒀샀깼쳤]어|잃어버|그만뒀|망가|부쉈|버렸|냈어|끊었|안왔|안받|안했|안갔|안먹|안치|안씻)(?:$|냐|니)?','(?:살|돈|시간|나이|건강|몸|점수|성적)(?:이|은|을|좀)?(?:아깝|낭비|버리|버려|생각(?:은|좀)?(?:안|해)|관리)','(?:술|담배|게임|돈|친구|회사|일|폰|자기|지|너|본인)(?:밖에|만)(?:알|몰|아는|모르|중요|좋|챙|생각)','(?:집|가족|애들|나|엄마|아빠|부모)(?:은|는|한테는|생각은)?(?:안중|뒷전|생각도|안보여|안챙|신경)','(?:치마|바지|옷|머리|화장|손톱)(?:이|가)?(?:너무)?(?:짧|길|야하|지저분|진하|더럽|촌스)','(?:어른|엄마|아빠|사람)(?:이|가)?(?:말하|얘기하|묻|부르)(?:면|는데|시면)','(?:너|네|니|당신)(?:만|혼자만)(?:힘|바|잘|아|생각|좋|피곤)|너도(?:이제|좀)|넌이제|이제(?:좀)?(?:그만|철|정신|사람)','(?:시집|장가)(?:은|는|도|를)?(?:가|못|안|갈|언)|노처녀|노총각|혼기|혼자(?:늙|살거)|평생(?:혼자|그렇|그러|놀|그모|얹)','(?:실업|취직|취업)(?:도|이|을)?(?:못|안)|놀고먹|놀면서|백날|천날|만년|아직(?:도)?(?:안|못|자|누워|그|이|침대|준비|취)|여태(?:안|못|자|누워|그)','(?:먹|입|신|쓰|보|타|씻|마시|읽|놀)(?:었|았|고났|고나)?(?:으|았)?(?:면|거든|으면)?(?:좀)?(?:제자리|갖다|치우|치워|정리|버리|버려|닦|꺼|끄|닫|헹|담가)','(?:약속|기념일|생일|제사|전화|부탁|심부름)(?:을|도|은|를|한거)?(?:까먹|잊|깜빡|어기|안지|못지)|(?:변기|뚜껑|수건|불|에어컨|보일러|가스|문|창문|냉장고)(?:을|를|은|도|문)?(?:좀)?(?:안|왜|또|맨|켜놓|켜놨|열어놓|열어놨|틀어놓|틀어놨|덜)');
function why(c){
  const t=tight(c),me=SELF1.test(c),you=YOU.test(c),push=PUSH.test(t),topic=TOPIC.test(t),him=!me||you;
  if(hits(t,SWEAR))return'욕';
  if(GOOD.test(t)&&!/커녕|줄(?:도|을|은)?모르|하면(?:다|돼)|척|라고말|말도|한마디|왜|안예/.test(t)||/도(?:돼|되|괜찮|좋)(?:요|지|아|아요)?$/.test(t))return'';
  const told=TOLD.test(t);
  if(RIVAL.test(t)&&WINS.test(t)&&(!me||you||/우리(?:는|집|애|아)/.test(t)))return'비교';
  if(STING.test(t)&&!(told&&!you)&&!(me&&!you&&/나이|살|정신|배가?|눈치|포기|생각|환장|핑계|한심|창피|게을|실망|머리|속|얼굴|능력|관심|차가/.test(t)))return'상처';
  if(told&&!you)return'';
  if(AGAIN.test(t))return'되풀이';
  if(ASK.test(t)&&him)return'캐묻기';
  if(WHY.test(t)&&!WHYOK.test(t)&&(him||/나만|내가(?:꼭|왜|다|이런)|나한테/.test(t)))return'다그침';
  if(/지(?:를|좀)?(?:마|말)(?:라|고|라고|아|지|요|세요|라니까|란말|았|$)|지좀마|작작|그만(?!큼|한|뒀|두고싶|두려|둘까)/.test(t))return MILD.test(t)||me&&!you?'':'하지마';
  if((EVER.test(t)||EVEN.test(t)||WIDE.test(t))&&(him||/내가.*(?:너|당신|누구|자식|니들|애들|엄마|종|은행|기계|봉|호구|비서|하숙|바보|노예|남이)|나만|나는안중|얼마나/.test(t)))return'넓게';
  if(ALWAYS.test(t)&&(him||/나만|내가(?:다|혼자)|나한테/.test(t))&&(you||push||topic||/그러|그래|그렇|이러|이래|저러|똑같|말만|핑계|미루|누워|누웠|드러|소파/.test(t)))return'맨날';
  if(TELL.test(t)&&(him||/나만|나혼자|내가(?:다|혼자|무슨|뭐|죽으면|없으면)|나는무슨|내말|내얘기|나한테|나를|나무시|날/.test(t)))return'타박';
  if(MUSTX.test(t))return'해야지';
  if(OFFER.test(t))return'';
  if(MUST.test(t)&&him&&(/야[지죠]/.test(t)?you||topic||push:(you||push)&&topic))return'해야지';
  if(MILD.test(t)&&!/좀|제발|빨리|당장/.test(t))return'';
  if(!him)return'';
  if(/(?:[^더몰달올골빨놀졸불이아느]라|하라고|(?:으|[가보자나오하아어])라고(?:요)?|라니까|라니깐|랬지|랬잖|란말(?:이야|야)?)$/.test(t)&&!/아니라|이라$|몰라/.test(t))return'시킴';
  if(BARE.test(t))return'시킴';
  if(/좀|빨리|얼른|당장|제발|제때|미리|일찍|어서|후딱|똑바로|제대로|알아서|깨끗이|제시간|꼬박꼬박|적당히/.test(t)&&openEnd(t)&&!FEEL.test(t)&&!/(?:[다라까야냐네대래마사하]|[^어]나)$/.test(t))return'시킴';
  if(/좀.*(?:고|면서|든가|든지|던가|던지)$/.test(t)&&!FEEL.test(t))return'시킴';
  if(/(?:면안(?:돼|되|될)|수(?:는)?없(?:어|냐|니|나)|못(?:하|해)(?:냐|니|겠|주|줘)|안(?:하|해|가|자|먹|씻|치우|일어나|들어오|도와|벌|나가|끊|빼)(?:냐|니|고|잖|네|어?$))/.test(t)&&(you||push||topic))return'타박';
  return'';
}
/* 말투 표(words.js)는 예시 문장으로 익힌 글자 조각의 무게다. 도구/말투/익히기.mjs 가 만든다. 표가 없으면 위의 목록만으로 본다 */
function bits(c){
  const w=c.trim().split(/\s+/),t='^'+w.join('')+'$',f=new Set(),r=why(c);
  for(let n=1;n<=3;n++)for(let i=0;i+n<=t.length;i++)f.add(t.slice(i,i+n));
  w.forEach((x,i)=>{f.add('_'+x);if(i)f.add('_'+w[i-1]+'_'+x)});
  if(r){f.add('#'+r);f.add('#')}else f.add('#0');return[...f];
}
const feel=c=>{let v=0,n=0;for(const k of bits(c)){const x=WORDS.w[k];if(x!==undefined){v+=x;n++}}return WORDS.b+v/Math.sqrt(n||1)/WORDS.k};
const KNOW=new Map();   /* 말하는 동안 같은 마디를 여러 번 보므로 한 번 본 것은 기억한다 */
function nag(c){let v=KNOW.get(c);if(v===undefined){v=hits(tight(c),SWEAR)>0||(typeof WORDS==='undefined'?!!why(c):feel(c)>WORDS.t);if(KNOW.size>3000)KNOW.clear();KNOW.set(c,v)}return v}
const nags=text=>split(text).filter(nag);
/*</말투>*/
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
/* 지수: 말한 시간이 아니라 말의 내용으로 오른다. 잔소리나 상처 주는 말 하나에 1점, 되풀이하면 그만큼 더 오른다.
   그냥 하는 말은 길어도 1점이다. 말하는 동안 보이는 숫자와 저장되는 점수가 같아야 한다. 다르면 멈출 때 숫자가 튄다 */
const points=r=>Math.max(r.talk>.6||r.tx?1:0,r.n)*FAST5;
/* 아직 말하는 중인 마지막 마디는 글이 바뀔 수 있어서, 잠깐(0.7초) 그대로일 때만 센다 */
function weigh(r,now){const f=now-r.ta>700?1:0;if(!r.tx||r.tk===f+r.tx)return;r.tk=f+r.tx;const c=split(r.tx);if(!f)c.pop();r.n=Math.max(r.n,c.filter(nag).length)}
/* 말소리가 있었는지 본다. 기준에 위쪽 끝(.02)이 있어야 소리친 뒤 낮게 말해도 알아챈다 */
function hear(r,dt,now){const v=r.level();if(v>clamp(r.peak*.1,.01,.02))r.on=now;if(r.on&&now-r.on<700)r.talk+=dt/1000;return v}
async function recStart(onText){
  const r={peak:0,talk:0,on:0,n:0,tx:'',ta:0,tk:'',err:'',mv:0,chunks:[],base:'',now:'',end:true,tries:0};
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
    r.now=t;if(r.tries<9)r.tries=0;r.tx=r.text();r.ta=performance.now();onText(r.tx)};
  s.onerror=e=>{r.err=e.error;if(/not-allowed|service|language/.test(e.error))r.tries=9};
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
  return{ms,type,buf:await new Blob(r.chunks,{type}).arrayBuffer(),peak:r.peak,text:r.text(),err:r.err};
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
async function suffer(n=P().idx+1){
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
    r.tx=a.text;r.n=Math.max(r.n,nags(a.text).length);
    last={uid:uid(),who:S.who,kind:a.text?kindOf(a.text):'',text:a.text,at:Date.now(),ms:Math.round(a.ms),harsh:bad?0:r.n+hits(tight(a.text),SWEAR)+Math.min(1,a.peak),n:r.n,pts:0,lvl:0,risk:bad,heard:0,said:'',sorry:0,pain:0};
    last.add=bad?0:Math.max(FAST5,points(r));last.err=a.err;last.voice={uid:last.uid,buf:a.buf,type:a.type};
    await keep();
  },
  retry(){keep()},
  async kind(b){last.kind=b.dataset.k;try{await putSay(last)}catch{}saved()},
  pick(){panel({cls:'ask',line:'어떤 말이었나요?',sub:last.text?'':'글자로 바뀌지 않아서 여쭤봐요. 목소리는 저장됐어요'+(lost?`\n(${lost})`:''),ctl:`<div class="kinds">${NAMES.map(k=>`<button class="b o" data-do="kind" data-k="${k}">${k}</button>`).join('')}</div>`})},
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
/* 글자로 바뀌지 않은 까닭. 브라우저가 알려줄 때만 보여준다 */
const LOST={network:'글자로 바꿔주는 곳에 연결하지 못했어요','not-allowed':'이 브라우저가 글자로 바꾸기를 막았어요','service-not-allowed':'이 브라우저가 글자로 바꾸기를 막았어요','language-not-supported':'이 브라우저는 한국어를 글자로 바꾸지 못해요','audio-capture':'글자로 바꾸는 쪽에 마이크 소리가 안 들어왔어요','no-speech':'말소리를 알아듣지 못했어요'};let lost='';
async function keep(){
  pull();const p=P(),v=last.voice,add=last.add,r=Object.assign({},last);delete r.voice;delete r.add;delete r.err;
  if(!r.risk){r.pts=p.full?0:Math.min(100-p.idx,add);r.lvl=p.full?100:Math.min(100,p.idx+add)}else r.lvl=p.idx;
  lost=r.text?'':!S.stt?'설정에서 글자로 바꾸기가 꺼져 있어요':LOST[last.err]||'';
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
  const k=last.kind,note=!last.text?'':`<span class="got">${last.n?`잔소리나 상처 주는 말이 <b>${last.n}번</b> 들렸어요`:'잔소리로 들리는 말은 없었어요'}</span>`;let sub=LINK('pick','종류 바꾸기');
  if(IOS&&!ALONE&&!S.tip){S.tip=1;saveS();sub=LINK('guide','기록이 안 지워지게 홈 화면에 추가하기')}
  panel({line:!k||k==='그 밖의 말'?'이 말을 담았어요':k+' 얘기로 담았어요',subH:note+sub,ctl:DUO('close','그만하기','mic','더 말하기','r')});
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
  const ks=tally(r=>r.kind||'그 밖의 말'),hs=tally(r=>part(new Date(r.at).getHours())),top=ks.find(k=>k[0]!=='그 밖의 말')||ks[0],bad=b.filter(r=>hits(tight(r.text),SWEAR)).length,told=b.filter(r=>r.said==='told').length,heard=b.reduce((q,r)=>q+(r.n||0),0);
  const worst=[...b].filter(r=>r.text).sort((q,z)=>z.harsh-q.harsh||z.at-q.at)[0],[sok,mean]=SOK[(L-1)%SOK.length];
  page('100까지 돌아보기',`<div class="lv">${svg(L%10?'imp':'king')}<div><b>악마 레벨 ${L}</b><span>${date(x.at)} ${hm(x.at)}에 받았어요</span></div></div>
  <p class="big">${took(x.ms)} 만에 100이 됐어요</p>${L>1?'':`<p class="sub">${span(x)}</p>`}<p>${compare(a)}</p>${L>1?roundBars(a,4):''}
  <h2 class="hh">이번에 한 말</h2>${n?`<ul class="pts"><li>${WHO[w]}에게 할 말을 여기에 <b>${n}번</b> 했어요</li><li>${ks.slice(0,3).map(k=>`${k[0]} <b>${k[1]}번</b>`).join(', ')}</li><li><b>${hs[0][0]}</b>에 가장 많이 했어요</li>${heard?`<li>잔소리나 상처 주는 말이 <b>${heard}번</b> 들렸어요</li>`:''}${bad?`<li>욕이나 막말이 섞인 말은 <b>${bad}번</b>이에요</li>`:''}${more?`<li>100이 된 뒤에도 ${more}번 더 했어요</li>`:''}</ul>${worst?`<p class="qt">“${esc(short(worst.text,120))}”<small>가장 셌던 말, ${when(worst.at)}</small></p>`:''}`:'<p>이 기간에 한 말을 지워서 요점을 보여줄 수 없어요.</p>'}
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
ACT.where=()=>page('내 목소리는 어디로 가나요',`<p><b>한 말의 글과 목소리는 이 휴대폰에만 저장해요.</b> 이 사이트를 올려둔 곳(GitHub)에도, JANSORI를 만든 사람에게도 가지 않아요. 상대에게도 전달되지 않아요. 보내는 기능이 없고, 보낼 수 없게 막아뒀어요.</p><p><b>글자로 바꾸는 동안에만</b> 목소리가 ${ASR} 서버를 거칠 수 있어요. 싫으면 설정에서 “말을 글자로 바꾸기”를 꺼주세요. 꺼도 목소리는 저장돼요. 대신 쌓인 말에 글이 안 나오고, 무슨 말인지 몰라 지수가 한 번에 1만 오르고, 위험한 말을 해도 도움 안내가 뜨지 않아요.</p><p><b>사이트를 열 때는</b> 다른 사이트처럼 접속한 주소(IP)가 GitHub에 남아요. 무슨 말을 했는지는 남지 않아요.</p><p><b>비밀번호는</b> 다른 사람이 화면을 열어보지 못하게 가려줘요. 휴대폰 전체를 잠그는 것만큼 강하지는 않으니, 휴대폰 잠금도 같이 써주세요.</p><p><b>휴대폰을 바꾸거나 이 앱을 지우면</b> 기록도 사라져요. 남기고 싶으면 “기록 내보내기”를 해두세요.</p>`,settings);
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
    const c={uid:r.uid,who:r.who,kind:NAMES.includes(r.kind)?r.kind:'',text:String(r.text||'').slice(0,5000),at:num(r.at,0,Date.now()),ms:num(r.ms,0,1e7),harsh:num(r.harsh,0,99),n:num(r.n,0,999),pts:num(r.pts,0,100),lvl:num(r.lvl,0,100),risk:['self','hurt'].includes(r.risk)?r.risk:'',heard:num(r.heard,0,Date.now()),said:['held','told'].includes(r.said)?r.said:'',sorry:num(r.sorry,0,Date.now()),pain:r.pain?1:0};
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
  if(mode==='rec'&&rec){const s=(performance.now()-rec.t0)/1000;ampGoal=Math.min(1.5,hear(rec,dt,now)*7);weigh(rec,now);
    if(!rec.tx&&!rec.told&&(rec.talk>6||rec.talk>1&&!(S.stt&&SR))){rec.told=1;$('subl').textContent='말이 글자로 바뀌지 않고 있어요\n목소리는 저장되고, 지수는 1만 올라요'.replace('1만',FAST5+'만')}else if(rec.tx&&rec.told===1){rec.told=2;$('subl').textContent=''}goal=p.full?100:Math.min(100,p.idx+points(rec));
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
