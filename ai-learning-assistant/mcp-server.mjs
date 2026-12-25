// 明远·人工智能素养课程学情助手，Node.js 20+，无额外安装依赖。
// 用法：node mcp-server.mjs （stdio MCP）；仅传示例或脱敏 CSV。
// Shared by the browser, local MCP and hosted MCP. No remote data access.
const defaults={required:6,elective:4,expected:100};
const categories=['未启动','进度不足','结构性缺项','待核实','进度正常','已达标'];
const isRisk=r=>categories.slice(0,4).includes(r.status);
const s=x=>String(x??'').trim();
const aliases={
 id:['student_id','匿名编号','学生编号','学号','编号'],
 class:['class','class_name','教学班','教学班名称','班级','班级名称'],
 required:['required_done','required_completed','必修已完成','必修完成数','必修已完成数','必修完成主题数'],
 elective:['elective_done','elective_completed','选修已完成','选修完成数','选修已完成数','选修完成主题数'],
 started:['started','学习状态','是否启动','是否学习','是否开始'],
 topic:['topic_id','主题编号','主题ID','主题名称','任务点编号'],
 kind:['topic_type','主题类型','课程类型','类型'],
 done:['completed','是否完成','完成状态','任务点状态'],
 progress:['progress','学习进度','主题进度','进度']
};
const norm=x=>s(x).replace(/^\uFEFF/,'').toLowerCase().replace(/\s+/g,'');
const cin=(value,name,min,max)=>{const t=s(value);if(!/^\d+$/.test(t)||+t<min||+t>max)throw Error(name+'应为'+min+'至'+max+'的整数');return +t};
function rules(r={}){return {required:cin(r.required??6,'必修目标',1,30),elective:cin(r.elective??4,'选修目标',0,30),expected:cin(r.expected??100,'当前进度目标（%）',1,100)}}
function parseCSV(text){
 if(typeof text!=='string'||!text.trim())throw Error('请输入 CSV 数据');
 if(text.length>4_000_000)throw Error('文件过大，请分批导入（最大约4百万字符）');
 text=text.replace(/^\uFEFF/,'');
 // Detect tab, comma, semicolon on the header, respecting quoted fields.
 let counts={',':0,'\t':0,';':0},q=false;
 for(const c of text){if(c==='"')q=!q;else if(!q&&(c==='\n'||c==='\r'))break;else if(!q&&c in counts)counts[c]++}
 const delimiter=Object.keys(counts).sort((a,b)=>counts[b]-counts[a])[0];
 let rows=[],row=[],v='',quoted=false,closed=false;
 const col=()=>{row.push(v);v='';closed=false};
 const line=()=>{col();if(row.some(c=>c.trim()))rows.push(row);row=[]};
 for(let i=0;i<text.length;i++){
  let c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){v+='"';i++}else{quoted=false;closed=true}}else v+=c;continue}
  if(c===delimiter){col();continue}
  if(c==='\n'||c==='\r'){line();if(c==='\r'&&text[i+1]==='\n')i++;continue}
  if(closed){if(c===' ')continue;throw Error('CSV 引号后有非法字符')}
  if(c==='"'&&v===''){quoted=true;continue}
  v+=c;
 }
 if(quoted)throw Error('CSV 引号未闭合');if(v!==''||row.length||closed)line();
 if(rows.length<2)throw Error('至少需要一行表头与一行数据');
 if(rows.length>150001)throw Error('明细最多150000行，请分批导入');
 const n=rows[0].length;
 for(let i=1;i<rows.length;i++)if(rows[i].length!==n)throw Error('第'+(i+1)+'行列数与表头不一致');
 return rows;
}
function bool(x,mode){
 x=norm(x);if(!x||['未知','未填写','待核实','unknown'].includes(x))return null;
 let yes=mode==='started'?['1','true','yes','是','已启动','已开始','学习中','已学习','已完成','开始学习']:['1','true','yes','是','已完成','完成','达标','100%'];
 let no=mode==='started'?['0','false','no','否','未启动','未开始','未学习']:['0','false','no','否','未完成','未达标','学习中','未学习','0%'];
 if(yes.includes(x))return true;if(no.includes(x))return false;
 throw Error('无法识别'+(mode==='started'?'学习状态':'完成状态')+'：'+x);
}
function pct(x){x=s(x).replace(/%$/,'');if(!/^\d+(?:\.\d+)?$/.test(x)||+x>100)throw Error('主题学习进度需为0—100（百分比）');return +x}
function parseStudents(rows){
 const head=rows[0].map(norm);if(new Set(head).size!==head.length)throw Error('表头存在重复列');
 let ix={};for(let k in aliases){let found=head.map((v,i)=>aliases[k].map(norm).includes(v)?i:-1).filter(i=>i>=0);if(found.length>1)throw Error('同一字段有多列：'+k);ix[k]=found[0]??-1}
 if(ix.id<0||ix.class<0)throw Error('缺少“匿名编号/学号”或“教学班”列，请下载模板');
 const mode=ix.required>=0&&ix.elective>=0?'summary':ix.topic>=0&&ix.kind>=0&&(ix.done>=0||ix.progress>=0)?'detail':null;
 if(!mode)throw Error('缺少完成数，或缺少主题编号、主题类型、完成状态/进度列，请按模板导入');
 let map=new Map(),topics=new Map(),errors=[];
 for(let i=1;i<rows.length;i++)try{
  const g=k=>ix[k]<0?'':s(rows[i][ix[k]]);
  const id=g('id'),cl=g('class');if(!id||!cl)throw Error('匿名编号和教学班不能为空');if(id.length>80||cl.length>100)throw Error('编号或教学班过长');
  const declared=bool(g('started'),'started');
  if(mode==='summary'){
   if(map.has(id))throw Error('匿名编号重复：'+id+'（不同班级也应使用唯一编号）');
   const required=cin(g('required'),'必修完成数',0,100),elective=cin(g('elective'),'选修完成数',0,100);
   if(declared===false&&required+elective>0)throw Error('未启动与已完成主题数矛盾');
   map.set(id,{id,class:cl,required,elective,started:required+elective>0?true:declared});
  }else{
   const tp=g('topic');if(!tp)throw Error('主题编号不能为空');if(tp.length>100)throw Error('主题编号过长');
   const typ=norm(g('kind')),kind=['必修','required','must'].includes(typ)?'required':['选修','elective','optional'].includes(typ)?'elective':null;
   if(!kind)throw Error('主题类型应为必修或选修');
   if(topics.has(tp)&&topics.get(tp)!==kind)throw Error('同一主题的必选修类型不一致：'+tp);topics.set(tp,kind);
   let completed=ix.done>=0?bool(g('done'),'done'):null,progress=g('progress')!==''?pct(g('progress')):null;
   if(completed===null&&progress===null)throw Error('完成状态或主题进度至少填一项');if(completed===null)completed=progress===100;
   if(declared===false&&(completed||progress>0))throw Error('未启动与完成状态/进度矛盾');
   const activity=completed||progress>0||declared===true?true:declared===false||progress!==null?false:null;
   const st=map.get(id)||{id,class:cl,required:0,elective:0,started:null,topics:new Map(),anyUnknown:false,allInactive:true};
   if(st.class!==cl)throw Error('同一编号存在不同教学班');
   if(st.topics.has(tp))throw Error('同一学生的主题编号重复：'+tp+'（请合并重复导出记录）');
   st.topics.set(tp,kind);st[kind]+=Number(completed);
   if(activity===true)st.started=true;if(activity===null)st.anyUnknown=true;if(activity!==false)st.allInactive=false;
   map.set(id,st);
  }
 }catch(e){if(errors.length<12)errors.push('第'+(i+1)+'行：'+e.message)}
 if(errors.length)throw Error('数据未导入，请修正后重试。\n'+errors.join('\n'));
 if(map.size>10000)throw Error('最多10000名学生，请按教学班分批导入');
 if(mode==='detail')for(let st of map.values()){if(st.started!==true&&st.allInactive&&!st.anyUnknown&&st.topics.size===topics.size)st.started=false;delete st.topics;delete st.allInactive;delete st.anyUnknown}
 return {students:[...map.values()],mode,topics:topics.size};
}
function classify(st,p=defaults){
 const requiredMissing=Math.max(0,p.required-st.required),electiveMissing=Math.max(0,p.elective-st.elective),left=requiredMissing+electiveMissing,target=p.required+p.elective,done=st.required+st.elective,capped=target-left,stage=Math.ceil(target*p.expected/100);
 let status=left===0?'已达标':st.started===false?'未启动':st.started===null&&done===0?'待核实':done>=target?'结构性缺项':capped<stage?'进度不足':'进度正常';
 const items=[requiredMissing?'必修'+requiredMissing+'个':null,electiveMissing?'选修'+electiveMissing+'个':null].filter(Boolean).join('、')||'无';
 const msg=status==='已达标'?'你已完成本次慕课主题要求，请留意实践、考核等后续安排。':status==='未启动'?'系统显示你还未启动本阶段学习。请尽快进入课程平台开始学习，当前还需完成'+items+'。':status==='待核实'?'当前记录显示尚无完成主题，但无法确认是否已启动。请核对平台学习记录；还需完成'+items+'。':status==='结构性缺项'?'你的主题完成总数已经达到'+target+'，但必选修结构尚未满足要求。请优先补齐'+items+'。':status==='进度不足'?'当前有效完成'+capped+'/'+target+'个主题，低于本阶段目标'+stage+'个。建议优先补齐'+items+'，按课程通知的时间完成。':'已达到本阶段进度目标，距最终要求还差'+items+'，请继续学习。';
 return{...st,status,requiredMissing,electiveMissing,credited:capped,progress:Math.round(capped/target*100),feedback:msg};
}
const empty=()=>Object.fromEntries(categories.map(k=>[k,0]));
function analyze(csv,r={}){
 const policy=rules(r),parsed=parseStudents(Array.isArray(csv)?csv:parseCSV(csv)),rows=parsed.students.map(st=>classify(st,policy)).sort((a,b)=>categories.indexOf(a.status)-categories.indexOf(b.status)||a.class.localeCompare(b.class,'zh')||a.id.localeCompare(b.id));
 const counts=empty(),groups=new Map();
 for(const st of rows){counts[st.status]++;if(!groups.has(st.class))groups.set(st.class,{class:st.class,total:0,...empty()});let g=groups.get(st.class);g.total++;g[st.status]++}
 let classes=[...groups.values()].sort((a,b)=>a.class.localeCompare(b.class,'zh')).map(g=>({...g,risk:g['未启动']+g['进度不足']+g['结构性缺项']+g['待核实'],rate:Math.round(g['已达标']/g.total*1000)/10}));
 return {policy,mode:parsed.mode,topicCount:parsed.topics,total:rows.length,counts,risk:rows.filter(isRisk).length,rate:Math.round(counts['已达标']/rows.length*1000)/10,classes,rows,notes:['当前进度目标按必修与选修各自上限折算后的有效完成数判定；只有分别达到必选修目标才算达标。','未启动须有明确状态证据；缺乏启动信息且无完成记录列为待核实。','只分析慕课主题完成度，不计算平时作业、现场考核或课程总评。','主题明细模式需包含全部学生和所有主题（包括未完成项），否则未出现的学生无法统计；明细缺失时保留启动状态不确定性。']};
}
const cleanCell=x=>{let v=String(x??'');if(/^[\s\uFEFF]*[=+\-@]/.test(v)||/^[\t\r\n]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'};
const toCSV=rows=>rows.map(row=>row.map(cleanCell).join(',')).join('\r\n');
const riskCSV=(rows)=>toCSV([['学生编号','教学班','必修完成数','选修完成数','有效进度%','预警类型','缺必修','缺选修','个性化提醒'],...rows.map(x=>[x.id,x.class,x.required,x.elective,x.progress,x.status,x.requiredMissing,x.electiveMissing,x.feedback])]);
const classCSV=(report)=>toCSV([['教学班','总人数',...categories,'预警及待核实','达标率%'],...report.classes.map(x=>[x.class,x.total,...categories.map(k=>x[k]),x.risk,x.rate])]);
function sample(){
 const data=[['学生编号','教学班','必修完成数','选修完成数','学习状态']];
 for(let i=1;i<=60;i++){let n=i%12,st=n===0?[0,0,'未启动']:n===1?[1,2,'已启动']:n===2?[4,6,'已启动']:n===3?[0,0,'未知']:n===4?[5,4,'已启动']:n===5?[6,3,'已启动']:n===6?[6,0,'已启动']:[6,4,'已启动'];data.push(['S'+String(i).padStart(3,'0'),'示例'+(1+Math.floor((i-1)/20))+'班',...st])}
 return toCSV(data)
}

const P={type:'object',properties:{required:{type:'integer',minimum:1,maximum:30,default:6},elective:{type:'integer',minimum:0,maximum:30,default:4},expected:{type:'integer',minimum:1,maximum:100,default:100}},additionalProperties:false};
const csv={type:'string',description:'UTF-8 CSV data (paste text). Use synthetic or anonymized identifiers and no names/contact info. Required headers: 学生编号,教学班,必修完成数,选修完成数,学习状态. Or detail: 学生编号,教学班,主题编号,主题类型,完成状态,学习进度. Max 1 MB.'};
const page={offset:{type:'integer',minimum:0,default:0},limit:{type:'integer',minimum:1,maximum:100,default:20},class_name:{type:'string',description:'Optional exact class name'},status:{type:'string',enum:['all','risk',...categories]}};
const input=(props,required=['csv'])=>({type:'object',properties:props,required,additionalProperties:false});
const tools=[
 {name:'get_sample_data',description:'Return 60 synthetic student learning records as CSV, for testing only.',inputSchema:input({},[])},
 {name:'analyze_progress',description:'Analyze actual anonymized CSV with configurable course rules. Return class and status totals, achievement rate, and methodology. Do not equate missing data with non-start.',inputSchema:input({csv,policy:P})},
 {name:'check_requirements',description:'Check one anonymized student record against mandatory and optional topic thresholds and produce personalized feedback. No grades.',inputSchema:input({csv,policy:P,student_id:{type:'string'}},['csv','student_id'])},
 {name:'identify_risk_students',description:'Return paginated students matching learning status and optional class. Classify non-start, insufficient progress, missing mandatory/elective structure, and unknown start. Defaults to risk.',inputSchema:input({csv,policy:P,...page})},
 {name:'generate_feedback',description:'Generate individualized reminder text for review, filtered by class/status, paginated. Does not send anything.',inputSchema:input({csv,policy:P,...page})},
 {name:'export_class_report',description:'Generate Excel-compatible CSV text for class summaries or paginated student reminders. Client may save as CSV. No data stored or emailed.',inputSchema:input({csv,policy:P,report_type:{type:'string',enum:['classes','students'],default:'classes'},...page})}
].map(t=>({...t,annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}}));
function validate(name,args){
 if(!args||typeof args!=='object'||Array.isArray(args))throw Error('Invalid arguments');
 let schema=tools.find(t=>t.name===name)?.inputSchema;if(!schema)throw Error('Unknown tool');
 function check(obj,sch,path){if(sch.type==='object'){if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error(path+' must be object');for(let k of sch.required||[])if(!(k in obj))throw Error(path+'.'+k+' required');for(let [k,v] of Object.entries(obj)){if(!Object.hasOwn(sch.properties,k))throw Error('Unknown field '+path+'.'+k);check(v,sch.properties[k],path+'.'+k)}}
 else if(sch.type==='string'){if(typeof obj!=='string')throw Error(path+' must be string');if(sch.enum&&!sch.enum.includes(obj))throw Error('Invalid '+path)}
 else if(sch.type==='integer'&&(!Number.isInteger(obj)||obj<(sch.minimum??-Infinity)||obj>(sch.maximum??Infinity)))throw Error('Invalid '+path)}
 check(args,schema,'arguments');
}
function paginate(rows,args){let offset=args.offset??0,limit=args.limit??20;if(offset<0||limit<1||limit>100)throw Error('offset>=0, limit=1–100');return {total:rows.length,offset,limit,next_offset:offset+limit<rows.length?offset+limit:null,rows:rows.slice(offset,offset+limit)}}
function runTool(name,args={}){
 validate(name,args);if(name==='get_sample_data')return {source:'synthetic sample',csv:sample()};
 if(new TextEncoder().encode(args.csv).length>1_000_000)throw Error('MCP CSV input exceeds 1 MB; split by class or use local webpage.');
 const r=analyze(args.csv,args.policy),{rows,...summary}=r;
 if(name==='analyze_progress')return summary;
 if(name==='check_requirements'){const st=rows.find(s=>s.id===args.student_id);if(!st)throw Error('No matching student ID');return {policy:r.policy,student:st}}
 const f=args.status||'risk',filtered=rows.filter(x=>(!args.class_name||x.class===args.class_name)&&(f==='all'||f==='risk'&&isRisk(x)||x.status===f));
 const p=paginate(filtered,args);
 if(name==='identify_risk_students')return {...p,rows:p.rows.map(({feedback,...x})=>x)};
 if(name==='generate_feedback')return {...p,rows:p.rows.map(x=>({id:x.id,class:x.class,status:x.status,feedback:x.feedback}))};
 if(name==='export_class_report')return args.report_type==='students'?{filename:'student-reminders.csv',total:p.total,offset:p.offset,next_offset:p.next_offset,csv:riskCSV(p.rows)}:{filename:'class-report.csv',csv:classCSV(args.class_name?{classes:r.classes.filter(x=>x.class===args.class_name)}:r)};
 throw Error('Unknown tool');
}
function rpc(request){
 if(!request||request.jsonrpc!=='2.0'||typeof request.method!=='string')return {jsonrpc:'2.0',id:request?.id??null,error:{code:-32600,message:'Invalid request'}};
 let {id,method,params={}}=request;
 if(id===undefined){return null}
 const response=result=>({jsonrpc:'2.0',id,result});
 if(method==='server/discover')return response({supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
 if(method==='initialize')return response({protocolVersion:['2025-03-26','2025-06-18','2025-11-25'].includes(params.protocolVersion)?params.protocolVersion:'2025-11-25',capabilities:{tools:{listChanged:false}},serverInfo:{name:'mingyuan-learning-insights',version:'1.0.0'},instructions:'Use synthetic/anonymized CSV. Results are learning progress estimates, not final course grades. Messages are never sent.'});
 if(method==='ping')return response({});
 if(method==='tools/list')return response({tools});
 if(method==='tools/call'){try{const data=runTool(params.name,params.arguments??{});return response({structuredContent:data,content:[{type:'text',text:JSON.stringify(data)}],isError:false})}catch(e){return response({content:[{type:'text',text:e.message}],isError:true})}}
 return {jsonrpc:'2.0',id,error:{code:-32601,message:'Method not found'}};
}

import readline from 'node:readline';
// Node 20+; no npm dependencies. Use stdio for compatible AI clients.
const rl=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
for await(const line of rl){if(!line.trim())continue;try{let r=rpc(JSON.parse(line));if(r!==null)process.stdout.write(JSON.stringify(r)+'\n')}catch{process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}})+'\n')}}
