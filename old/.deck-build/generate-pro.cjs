const pptxgen = require('pptxgenjs');
const path = require('path');
const pptx = new pptxgen();
pptx.layout='LAYOUT_WIDE'; pptx.author='OpenAI'; pptx.subject='QA Control Room'; pptx.title='QA Control Room'; pptx.company='Binagora'; pptx.lang='en-US';
const S=pptx.ShapeType;
function text(s,t,x,y,w,h,fs,color='F8FAFC',bold=false,opt={}){s.addText(t,{x,y,w,h,fontFace:'Aptos',fontSize:fs,color,bold,margin:0,fit:'shrink',breakLine:false,align:opt.align||'left',valign:opt.valign||'mid',italic:opt.italic||false});}
function rect(s,x,y,w,h,fill,line=fill,r=.12){s.addShape(S.roundRect,{x,y,w,h,rectRadius:r,fill:{color:fill},line:{color:line,width:1.2}});}
function line(s,x1,y1,x2,y2,color='64748B',width=1.5,dash='solid',end='none'){s.addShape(S.line,{x:x1,y:y1,w:x2-x1,h:y2-y1,line:{color,width,dashType:dash,beginArrowType:'none',endArrowType:end}});}
function dot(s,x,y,r,fill){s.addShape(S.ellipse,{x,y,w:r,h:r,fill:{color:fill},line:{color:fill}});}
function notes(s,t){s.addNotes(t);}

// Slide 1: problem
let s=pptx.addSlide(); s.background={color:'0B1020'};
text(s,'QA CONTROL ROOM',.72,.52,3,.25,11,'7DD3FC',true); text(s,'The gap between a Jira Story\nand trusted QA evidence',.72,1.15,6.4,1.22,27,'F8FAFC',true); text(s,'Context fragments across backlog, conversations and test suites.',.72,2.72,5.7,.44,15,'CBD5E1');
// fragmented drawing
rect(s,8.1,.92,3.55,.86,'172554','334155'); text(s,'JIRA STORY',8.37,1.14,2.9,.2,13,'7DD3FC',true); text(s,'brief context',8.37,1.42,2.8,.18,10,'CBD5E1');
rect(s,7.42,2.62,2.65,.82,'1E293B','475569'); text(s,'COMMENTS',7.67,2.84,2.1,.2,12,'F8FAFC',true); text(s,'decisions drift',7.67,3.11,2.1,.18,10,'CBD5E1');
rect(s,10.45,2.62,2.65,.82,'1E293B','475569'); text(s,'QA NOTES',10.70,2.84,2.1,.2,12,'F8FAFC',true); text(s,'coverage is unclear',10.70,3.11,2.2,.18,10,'CBD5E1');
rect(s,8.34,4.50,3.05,.86,'312E81','5145A5'); text(s,'TEST SUITE',8.61,4.73,2.5,.2,12,'EDE9FE',true); text(s,'evidence arrives late',8.61,5.00,2.5,.18,10,'DDD6FE');
line(s,9.45,1.78,8.75,2.62,'64748B',1.5,'dash','triangle'); line(s,9.45,1.78,11.75,2.62,'64748B',1.5,'dash','triangle'); line(s,8.75,3.44,9.55,4.50,'64748B',1.5,'dash','triangle'); line(s,11.75,3.44,10.35,4.50,'64748B',1.5,'dash','triangle');
dot(s,7.0,6.25,.11,'F97316'); text(s,'Result: more handoffs, less confidence',7.23,6.18,4.5,.25,12,'F8FAFC',true); text(s,'01',12.32,.52,.35,.22,11,'64748B',true,{align:'right'});
notes(s,'Abrir con la pregunta: ¿cómo pasa una Story desde una intención de negocio hasta una evidencia de QA en la que podamos confiar?\n\nEn el flujo actual, la información se reparte entre la Story de Jira, comentarios, decisiones de equipo y suites de pruebas. Cada salto agrega una oportunidad para perder contexto. QA puede detectar que falta cobertura, pero esa señal aparece tarde y separada del trabajo original.\n\nLa consecuencia no es solo más trabajo manual. También baja la confianza: cuesta saber qué se verificó, por qué se verificó y si la evidencia corresponde a la Story correcta. Este proyecto parte de ese problema operativo.');

// Slide 2: solution
s=pptx.addSlide(); s.background={color:'F8FAFC'}; text(s,'A bounded chain of agents',.72,.50,7,.42,25,'0F172A',true); text(s,'Each status change activates one clear responsibility.',.72,1.04,7,.3,14,'475569'); text(s,'FROM STORY TO EVIDENCE',.72,1.65,3.2,.22,10,'2563EB',true);
// flow baseline
line(s,1.25,3.35,11.95,3.35,'CBD5E1',2,'solid');
const nodes=[{x:1.0,fill:'DBEAFE',stroke:'2563EB',title:'REFINE',sub:'Turn ambiguity\ninto acceptance criteria',num:'01'},{x:4.1,fill:'EDE9FE',stroke:'7C3AED',title:'DISCOVER',sub:'Find missing\ncoverage in e2e/',num:'02'},{x:7.2,fill:'DCFCE7',stroke:'16A34A',title:'AUTHOR',sub:'Create and run\nonly missing tests',num:'03'}];
for(const n of nodes){dot(s,n.x+1.22,3.21,.28,n.stroke); rect(s,n.x,2.02,2.75,1.05,n.fill,n.stroke,.16); text(s,n.num,n.x+.18,2.18,.35,.2,10,n.stroke,true); text(s,n.title,n.x+.18,2.48,2.2,.2,15,n.stroke,true); text(s,n.sub,n.x,3.75,2.75,.55,12,'334155',false,{align:'center'});}
line(s,3.78,3.35,4.05,3.35,'64748B',1.6,'solid','triangle'); line(s,6.88,3.35,7.15,3.35,'64748B',1.6,'solid','triangle');
rect(s,10.35,2.25,2.25,2.2,'0F172A','0F172A',.18); text(s,'DONE',10.63,2.55,1.7,.22,16,'86EFAC',true,{align:'center'}); text(s,'Story +\nQA evidence',10.63,3.08,1.7,.6,17,'F8FAFC',true,{align:'center'}); line(s,9.95,3.35,10.3,3.35,'64748B',1.6,'solid','triangle');
text(s,'The system keeps each agent narrow, observable and attributable.',.72,6.35,8,.3,14,'0F172A',true); text(s,'02',12.32,.52,.35,.22,11,'94A3B8',true,{align:'right'});
notes(s,'Esta slide muestra la decisión de diseño principal: dividir el problema en responsabilidades pequeñas y observables.\n\nRefinement Bot toma una Story breve y la transforma en criterios que se pueden probar. QA Discovery Bot inspecciona esos criterios y los tests existentes en e2e/ para señalar la cobertura que falta. Test Author Bot crea únicamente las pruebas necesarias, las ejecuta con Playwright y deja el resultado asociado a la misma Story.\n\nEl cambio de estado en Jira funciona como el ritmo del flujo. Eso evita que los agentes actúen fuera de contexto y permite atribuir cada comentario, cambio y resultado a una identidad concreta. La salida de negocio es una Story que llega a Done junto con evidencia verificable.');

// Slide 3: technical definition
s=pptx.addSlide(); s.background={color:'0B1020'}; text(s,'Technical definition',.72,.50,6.2,.42,25,'F8FAFC',true); text(s,'Signed events, serialized orchestration and executable proof.',.72,1.04,9,.3,14,'94A3B8'); text(s,'CONTROL PLANE',.72,1.65,2.2,.22,10,'7DD3FC',true);
// architecture layers
rect(s,.72,2.05,2.1,1.08,'172554','2563EB'); text(s,'JIRA',.97,2.34,1.6,.2,15,'7DD3FC',true,{align:'center'}); text(s,'issue state',.97,2.68,1.6,.18,10,'CBD5E1',{align:'center'});
rect(s,3.32,2.05,2.35,1.08,'1E3A8A','60A5FA'); text(s,'NEXT.JS WEBHOOK',3.57,2.28,1.85,.22,13,'F8FAFC',true,{align:'center'}); text(s,'HMAC validation',3.57,2.67,1.85,.18,10,'DBEAFE',{align:'center'});
rect(s,6.22,2.05,2.35,1.08,'312E81','A78BFA'); text(s,'ORCHESTRATOR',6.47,2.28,1.85,.22,13,'F8FAFC',true,{align:'center'}); text(s,'dedupe + queue',6.47,2.67,1.85,.18,10,'EDE9FE',{align:'center'});
rect(s,9.12,2.05,2.35,1.08,'14532D','4ADE80'); text(s,'PLAYWRIGHT',9.37,2.28,1.85,.22,13,'F8FAFC',true,{align:'center'}); text(s,'test evidence',9.37,2.67,1.85,.18,10,'DCFCE7',{align:'center'});
line(s,2.86,2.59,3.25,2.59,'7DD3FC',1.7,'solid','triangle'); line(s,5.72,2.59,6.15,2.59,'A78BFA',1.7,'solid','triangle'); line(s,8.62,2.59,9.05,2.59,'4ADE80',1.7,'solid','triangle');
// feedback loop
text(s,'BOT IDENTITIES',.72,4.08,2.2,.22,10,'F97316',true); rect(s,.72,4.45,3.25,.72,'1E293B','475569'); text(s,'Refinement Bot',.95,4.67,2.7,.2,12,'F8FAFC',true); rect(s,4.35,4.45,3.25,.72,'1E293B','475569'); text(s,'QA Discovery Bot',4.58,4.67,2.7,.2,12,'F8FAFC',true); rect(s,7.98,4.45,3.25,.72,'1E293B','475569'); text(s,'Test Author Bot',8.21,4.67,2.7,.2,12,'F8FAFC',true);
text(s,'Security and reliability are part of the workflow, not an afterthought.',.72,6.35,9,.3,14,'F8FAFC',true); text(s,'03',12.32,.52,.35,.22,11,'64748B',true,{align:'right'});
notes(s,'La definición técnica tiene cuatro piezas. Primero, Jira emite el evento de cambio de estado. Segundo, el endpoint de Next.js valida la firma HMAC antes de aceptar el payload. Tercero, el orquestador deduplica por identificador de webhook y serializa el trabajo por issue para evitar carreras, reintentos duplicados y loops. Cuarto, Playwright ejecuta la prueba y produce evidencia que puede volver a la Story.\n\nLas tres identidades de bot son deliberadas. Permiten distinguir quién refinó el requisito, quién detectó la brecha de cobertura y quién creó y ejecutó el test. Ese límite de responsabilidad hace que el sistema sea más fácil de auditar y de depurar.\n\nPara operar el flujo completo se necesita un proceso persistente con Node.js, OpenCode autenticado, acceso al MCP de Jira y Playwright instalado.');

pptx.writeFile({fileName:path.resolve('QA-Control-Room-professional.pptx')});
