import{g as Ee,a as De,b as Oe,h as Ue,e as Be,cW as xe,dD as L,dE as Pe,dF as $e,dG as Fe,dH as ie,dI as Le,dJ as Ve,dK as Me,dL as je,dM as ze,dN as He,dO as We,dP as ee,dQ as Ge,dR as Ke}from"./index-BCEDl70k.js";import{a7 as ae,a9 as qe,A as ue,j as Xe,aa as Ye,ab as Ze}from"./documents-CSJIHATT.js";import{x as Je,y as Qe}from"./orgStructure-C4I1zwcg.js";const le="reviewCases",W=["待指派","待完成內容","待組長分派","審核中","待回覆"],G=["待指派","待完成內容","待組長分派","審核中"],et={專家:["申請人"],督導:["申請人"],組員審核:["申請人"],審查員:["申請人"],組長:["申請人","組員"],品管組召集人:["申請人","組員","組長"],副主任:["申請人","組員","組長"]};function ce(){return`att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`}function A(e,t,n=""){return{at:new Date().toISOString(),actorId:e.id,actorName:e.name,action:t,...n?{note:n}:{}}}function tt(){return`rc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`}function de(e){const t=new Date().toISOString(),n=e.flowVersion??"v3";let r=e.templateSteps,s=e.stepAssigneeDefaults;if(e.kind==="廢止"){if(n==="v3"){const i=[],a=new Set(["組長","品管組召集人","副主任","公告"]);r=e.templateSteps.filter((l,c)=>{const d=a.has(l.role);return d&&i.push(c),d}),s&&(s=i.map(l=>(s==null?void 0:s[l])??{assigneeId:"",assigneeName:""}))}else if(n==="v2"){const i=[];r=e.templateSteps.filter((a,l)=>{const c=a.phase==="行政審查";return c&&i.push(l),c}),s&&(s=i.map(a=>(s==null?void 0:s[a])??{assigneeId:"",assigneeName:""}))}}const o=Ye(r,s,n);return{id:tt(),kind:e.kind,status:n==="v1"?"待指派":"待完成內容",flowVersion:n,targetKind:e.targetKind,targetId:e.targetId,targetCode:e.targetCode,targetName:e.targetName,targetVersion:e.targetVersion,submittedBy:e.actor.id,submittedByName:e.actor.name,submittedAt:t,reviewGroupId:e.reviewGroupId,reviewWorkGroupId:e.reviewWorkGroupId,leaderIds:[...e.leaderIds],leaderNames:[...e.leaderNames],convenerIds:[...e.convenerIds],stepAssigneeIds:[...new Set(o.map(i=>{var a;return((a=i.assigneeId)==null?void 0:a.trim())??""}).filter(Boolean))],revisionContent:e.revisionContent,submitNote:e.submitNote,abolishReason:e.abolishReason,impactScope:e.impactScope,alternativeDoc:e.alternativeDoc,revisionOfVersion:e.revisionOfVersion,revisionDiff:[...e.revisionDiff],approvalSteps:o,flowKey:e.flowKey??"",reviewFormFields:e.reviewFormFields?ae(e.reviewFormFields):Ze(),assignedReviewerId:"",assignedReviewerName:"",assignedBy:"",assignedAt:"",docStatusBefore:e.docStatusBefore,lastReturnReason:"",returnCount:0,formChecklist:[],publicSignature:null,attachments:[],replyPending:null,replyRounds:[],replyCount:0,announceStatus:"待公告",announcedAt:"",announcedBy:"",announcedByName:"",announceChannels:[],history:[A(e.actor,`提出${e.kind}`,`${e.targetCode}｜${e.targetName}｜${e.targetVersion}｜流程 ${n}`)],createdAt:t,updatedAt:t}}function On(e,t,n,r,s,o,i=[],a){if(i.some(h=>h.targetId===e.id&&W.includes(h.status)))return{ok:!1,reason:"此文件已有進行中的審查表案，請先到「待我審核」追蹤。"};if(t==="制定"){if(e.status!=="草稿")return{ok:!1,reason:"只有草稿可以發起制定（正式文件請走修訂、審閱或廢止）。"};if(e.revisionOfVersion)return{ok:!1,reason:"已發起修訂的草稿請走修訂，不可再發起制定。"}}if(t==="修訂"&&!n.revisionContent.trim())return{ok:!1,reason:"請填寫修訂內容與理由。"};if(t==="廢止"&&!n.abolishReason.trim())return{ok:!1,reason:"廢止時必須填寫理由。"};if(t==="修訂"&&e.status!=="正式"&&!e.revisionOfVersion)return{ok:!1,reason:"只有正式文件可以發起修訂（或已發起修訂的草稿重提）。"};if((t==="審閱"||t==="廢止")&&e.status!=="正式"&&e.status!=="草稿")return{ok:!1,reason:"送審中的文件已有進行中的審查流程。"};let l=e,c="";if(t==="修訂"){if(e.status==="正式"){const h=qe(e,o);if(!h.ok||!h.doc)return{ok:!1,reason:h.reason};l=h.doc}c=l.revisionOfVersion}const d=(a==null?void 0:a.responsibleGroup)??{reviewGroupId:e.reviewGroupId,reviewWorkGroupId:e.reviewWorkGroupId},f=(a==null?void 0:a.flowVersion)??"v3",p=de({kind:t,targetKind:"文件",targetId:e.id,targetCode:e.code,targetName:e.name,targetVersion:e.version,reviewGroupId:d.reviewGroupId,reviewWorkGroupId:d.reviewWorkGroupId,leaderIds:s.leaderIds,leaderNames:s.leaderNames,convenerIds:s.convenerIds,revisionContent:n.revisionContent.trim(),abolishReason:n.abolishReason.trim(),submitNote:n.submitNote.trim(),impactScope:n.impactScope.trim(),alternativeDoc:n.alternativeDoc.trim(),revisionOfVersion:c,revisionDiff:n.revisionDiff,docStatusBefore:e.status,templateSteps:r,reviewFormFields:a==null?void 0:a.reviewFormFields,flowKey:ue(e.category,e.subCategory),flowVersion:f,stepAssigneeDefaults:a==null?void 0:a.stepAssigneeDefaults,actor:o}),m={...l,status:"送審中",...t==="修訂"?{revisionSummary:n.revisionContent.trim()}:{},history:[...l.history,A(o,`提出${t}審查表`,`審查表案已建立（流程 ${f}，${f==="v1"?"待指派":"待完成審查表內容"}），須走核准才生效`)]};return{ok:!0,reason:"",reviewCase:p,doc:m}}function Un(e,t,n,r){const s=e.flowVersion??"v1";if(s==="v3"){if(e.kind==="廢止")return{ok:!1,reason:"廢止案跳過組員審核、不需分派組員：請組長收案並送行政審查。"};if(e.status!=="審核中")return{ok:!1,reason:"v3 派工須在專業審查通過後（案件審核中、目前待審為組員審核關時）才可指派組員。"};const f=V(e),p=e.approvalSteps[f];if(!p||p.role!=="組員審核")return{ok:!1,reason:"目前尚未輪到組員審核（須等專家審查與督導全部通過），不可派工。"}}else if(s==="v2"){if(e.kind==="廢止")return{ok:!1,reason:"廢止案不需分派組員：組長收到後直接送行政審查。"};if(e.status!=="待組長分派")return{ok:!1,reason:"只有待組長分派的案件可以指派審查員（請提出人先完成審查表內容並送組長）。"}}else if(e.status!=="待指派")return{ok:!1,reason:"只有待指派的案件可以指派審查員。"};const o=Je(t.id,n.id,e.reviewWorkGroupId,r);if(!o.ok)return o;const i=s==="v3"?"組員審核":"審查員",a=e.approvalSteps.findIndex(f=>f.role===i);if(a<0)return{ok:!1,reason:`此案模板無${i}關卡，無法指派。`};const l=e.approvalSteps.map((f,p)=>p===a?{...f,assigneeId:n.id.trim(),assigneeName:n.name.trim()}:f),c=new Date().toISOString();return{ok:!0,reason:"",reviewCase:{...e,status:"審核中",approvalSteps:l,assignedReviewerId:n.id.trim(),assignedReviewerName:n.name.trim(),assignedBy:t.id,assignedAt:c,stepAssigneeIds:[...new Set([...e.stepAssigneeIds,n.id.trim()])],updatedAt:c,history:[...e.history,A(t,s==="v3"?`組長派工指派組員 ${n.name.trim()}`:`組長指派審查員 ${n.name.trim()}`,s==="v3"?"派工完成，組員審核關開放":"指派完成，案件進入審核中")]}}}function Bn(e,t){const n=e.flowVersion??"v1";if(n!=="v2"&&n!=="v3"||e.kind!=="廢止")return{ok:!1,reason:"此動作只適用於新流程（v2／v3）的廢止案。"};if(e.status!=="待組長分派")return{ok:!1,reason:`只有待組長分派的廢止案可以直接送行政審查（目前狀態：${e.status}）。`};if(!t.isAdmin&&!e.leaderIds.includes(t.id))return{ok:!1,reason:"只有負責小組的組長可以收案並送行政審查。"};const r=new Date().toISOString();return{ok:!0,reason:"",reviewCase:{...e,status:"審核中",updatedAt:r,history:[...e.history,A(t,"組長收案，直接送行政審查","廢止案不需分派組員")]}}}function xn(e,t,n){const r=e.flowVersion??"v1";if(r==="v1")return{ok:!1,reason:"舊流程（v1）案件建案即為待指派，不需送組長。"};if(e.status!=="待完成內容")return{ok:!1,reason:`只有待完成內容的案件可以送組長（目前狀態：${e.status}）。`};if(t.id!==e.submittedBy&&!t.isAdmin)return{ok:!1,reason:"只有提出人或管理員可以送組長。"};const s=n??nt(e);if(!s.ready)return{ok:!1,reason:`審查表內容尚未完成，無法送組長：${s.reasons.join("；")}`};if(r==="v3"&&e.kind!=="廢止"){const l=e.approvalSteps.filter(d=>d.role==="專家"),c=l.filter(d=>{var f;return!((f=d.assigneeId)!=null&&f.trim())});if(l.length<2)return{ok:!1,reason:"v3 流程至少須有 2 位專家（請檢查子類流程設定是否保留兩關專家）。"};if(c.length>0)return{ok:!1,reason:"請先選定 2 位專家（送審人自選），再送出開始專家審查。"}}const o=new Date().toISOString(),i=r==="v3"&&e.kind==="廢止";return{ok:!0,reason:"",reviewCase:{...e,status:i?"待組長分派":r==="v3"?"審核中":"待組長分派",updatedAt:o,history:[...e.history,A(t,i?"送組長（待組長分派）":r==="v3"?"送出，開始專家審查":"送組長（待組長分派）",i?"廢止案審查表內容已完成，請組長收案並送行政審查":r==="v3"?"審查表內容已完成，2 位專家審查開始":"審查表內容已完成，請組長分派組員審核")]}}}function nt(e){const t=[];if(e.kind==="廢止")return e.abolishReason.trim()||t.push("請填寫廢止理由"),{ready:t.length===0,reasons:t};e.targetCode.trim()||t.push("編號未填"),e.targetName.trim()||t.push("主題未填"),e.impactScope.trim()||t.push("影響範圍未填"),e.kind==="修訂"&&!e.revisionContent.trim()&&t.push("請填寫修訂內容與理由");const n=e.formChecklist.filter(r=>!r.checked&&!r.notApplicable);return n.length>0&&t.push(`確認事項尚有 ${n.length} 項未勾選或標不適用`),{ready:t.length===0,reasons:t}}function Pn(e,t,n,r,s){const o=e.approvalSteps[t];if(!o)return{ok:!1,reason:"無此關卡。"};if(o.decision!=="待審核")return{ok:!1,reason:"此關卡已決定，不可再指派。"};if(!n.trim()||!r.trim())return{ok:!1,reason:"請填寫指派對象的職編與姓名。"};const i=e.approvalSteps.map((c,d)=>d===t?{...c,assigneeId:n.trim(),assigneeName:r.trim()}:c),a=new Date().toISOString();return{ok:!0,reason:"",reviewCase:{...e,approvalSteps:i,stepAssigneeIds:[...new Set([...e.stepAssigneeIds,n.trim()])],updatedAt:a,history:[...e.history,A(s,`第 ${t+1} 關（${o.role}）指派 ${r.trim()}`,"")]}}}function $n(e){var r;if(e.status!=="審核中")return!1;const t=V(e),n=e.approvalSteps[t];return n?(n.role==="組員審核"||n.role==="審查員")&&!((r=n.assigneeId)!=null&&r.trim()):!1}function rt(e,t){const n=e.replyPending;return n?n.targetKind==="申請人"?t===e.submittedBy:n.targetKind==="組員"?t===e.assignedReviewerId:e.leaderIds.includes(t):!1}function Fn(e,t,n,r,s,o){if(e.status!=="審核中")return{ok:!1,reason:`只有審核中的案件可以要求修改（目前狀態：${e.status}）。`};if(e.replyPending)return{ok:!1,reason:"已有待回覆事項，請等被指定者回覆完成後再要求修改。"};if(t!==V(e))return{ok:!1,reason:"只能由目前待審的關卡要求修改。"};const i=K(e,t,n,o);if(!i.ok)return i;const a=e.approvalSteps[t],l=et[a.role];if(!l)return{ok:!1,reason:`「${a.role}」關不可要求修改。`};if(!l.includes(r))return{ok:!1,reason:`「${a.role}」關只能指定回覆${l.join("／")}，不可指定回覆${r}。`};if(!s.trim())return{ok:!1,reason:"要求修改時必須填寫原因。"};let c="",d="";if(r==="申請人"?(c=e.submittedBy,d=e.submittedByName):r==="組員"?(c=e.assignedReviewerId,d=e.assignedReviewerName):(c=e.leaderIds[0]??"",d=e.leaderNames[0]??""),!c.trim())return{ok:!1,reason:`無法指定回覆${r}（該角色目前無人）。`};const f=e.approvalSteps.findIndex(w=>w.role==="組員審核"||w.role==="審查員"),m=a.role==="專家"||a.role==="督導"||a.role==="組員審核"||a.role==="審查員"||f<0?t:f,h=e.approvalSteps[m],b=new Date().toISOString(),v={round:e.replyCount+1,fromStepIndex:t,fromStepRole:a.role,targetKind:r,targetId:c.trim(),targetName:d.trim(),reason:s.trim(),requestedBy:n.id,requestedByName:n.name,requestedAt:b,returnStepIndex:m,returnStepRole:(h==null?void 0:h.role)??a.role};return{ok:!0,reason:"",reviewCase:{...e,status:"待回覆",replyPending:v,updatedAt:b,history:[...e.history,A(n,`第 ${t+1} 關（${a.role}）要求修改，請${r} ${d.trim()} 回覆`,s.trim())]}}}function Ln(e,t,n){const r=e.replyPending;if(e.status!=="待回覆"||!r)return{ok:!1,reason:"目前沒有待回覆事項。"};if(!t.isAdmin&&!rt(e,t.id))return{ok:!1,reason:"只有被指定的回覆者可以提交回覆。"};const s=new Date().toISOString(),o={...r,repliedAt:s,repliedBy:t.id,repliedByName:t.name,replyNote:n.trim()},i=e.approvalSteps.map((l,c)=>{if(c<r.returnStepIndex||c>=r.fromStepIndex||l.decision!=="核准")return l;const{note:d,decidedBy:f,decidedAt:p,...m}=l;return{...m,decision:"待審核"}});return{ok:!0,reason:"",reviewCase:{...e,status:"審核中",approvalSteps:i,replyPending:null,replyRounds:[...e.replyRounds,o],replyCount:e.replyCount+1,updatedAt:s,history:[...e.history,A(t,`${r.targetKind} ${r.targetName} 回覆（第 ${r.round} 輪），回到「${r.returnStepRole}」關重審`,n.trim())]}}}function Vn(e,t,n){var a,l;if(!G.includes(e.status)&&e.status!=="待回覆")return{ok:!1,reason:"案件已結案，不可再加入附件。"};if(!t.fileName.trim()||!t.fileUrl.trim())return{ok:!1,reason:"請提供附件檔名與連結。"};if(!t.action.trim())return{ok:!1,reason:"請註明附件上傳動作（例：提出／組員審核／申請人回覆）。"};const r=t.stepIndex??-1;if(r!==-1&&(r<0||r>=e.approvalSteps.length))return{ok:!1,reason:"附件所屬關卡序號無效。"};const s=new Date().toISOString(),o={id:ce(),fileName:t.fileName.trim(),fileUrl:t.fileUrl.trim(),uploadedBy:n.id,uploadedByName:n.name,uploadedAt:s,stepIndex:r,stepRole:((a=t.stepRole)==null?void 0:a.trim())||(r>=0?e.approvalSteps[r].role:""),action:t.action.trim(),...typeof t.size=="number"?{size:t.size}:{},...(l=t.mimeType)!=null&&l.trim()?{mimeType:t.mimeType.trim()}:{}};return{ok:!0,reason:"",reviewCase:{...e,attachments:[...e.attachments,o],updatedAt:s,history:[...e.history,A(n,`加入附件「${o.fileName}」（${o.action}）`,"")]}}}function V(e){return e.approvalSteps.findIndex(t=>t.decision==="待審核")}function Mn(e,t,n){if(!G.includes(e.status))return{ok:!1,reason:"案件已結案，審核表內容不可再修改。"};const r=new Date().toISOString(),s=r.slice(0,10);let o={...e,updatedAt:r};const i=[];if(t.formChecklist!==void 0){const a=new Set,l=[];for(const c of t.formChecklist){if(!c||typeof c.id!="string")continue;const d=c.id.trim();!d||a.has(d)||(a.add(d),l.push({id:d,checked:c.checked===!0,notApplicable:c.notApplicable===!0}))}o={...o,formChecklist:l},i.push("更新審核表確認事項")}if(t.publicSignature!==void 0)if(t.publicSignature===null)o={...o,publicSignature:null},i.push("清除民眾簽名");else{const a=t.publicSignature;if(!a.signerName.trim())return{ok:!1,reason:"請填寫民眾簽名姓名（打字簽名或手寫簽名擇一）。"};o={...o,publicSignature:{readerName:a.readerName.trim(),readDate:a.readDate.trim(),contentUnderstood:a.contentUnderstood===!0,wordingUnderstood:a.wordingUnderstood===!0,signerName:a.signerName.trim(),method:a.method==="手寫"?"手寫":"打字",signedAt:s}},i.push("更新民眾簽名")}return i.length===0?{ok:!1,reason:"沒有要更新的審核表內容。"}:(o={...o,history:[...e.history,A(n,i.join("、"),"")]},{ok:!0,reason:"",reviewCase:o})}function jn(e,t,n){var i;if(!G.includes(e.status))return{ok:!1,reason:"案件已結案，審核表內容不可再修改。"};if(n.id!==e.submittedBy&&!n.isAdmin)return{ok:!1,reason:"只有提出人或管理員可以修改申請內容。"};const r={revisionContent:"修訂內容",submitNote:"審閱說明",abolishReason:"廢止理由",impactScope:"影響範圍",alternativeDoc:"替代文件"},s=[];let o={...e,updatedAt:new Date().toISOString()};for(const a of Object.keys(r)){if(t[a]===void 0)continue;const l=((i=t[a])==null?void 0:i.trim())??"";if(e.kind==="修訂"&&a==="revisionContent"&&!l)return{ok:!1,reason:"請填寫修訂內容與理由。"};if(e.kind==="廢止"&&a==="abolishReason"&&!l)return{ok:!1,reason:"廢止時必須填寫理由。"};l!==(e[a]??"")&&(o={...o,[a]:l},s.push(r[a]))}return s.length===0?{ok:!1,reason:"沒有要更新的申請內容。"}:(o={...o,history:[...e.history,A(n,`更新申請內容（${s.join("、")}）`,"")]},{ok:!0,reason:"",reviewCase:o})}function K(e,t,n,r){if(e.status!=="審核中"){const o=e.flowVersion??"v1";if(e.status==="待回覆"){const i=e.replyPending;return{ok:!1,reason:i?`案件待回覆：請等候${i.targetKind} ${i.targetName} 回覆完成後再審核。`:"案件待回覆：請等候回覆完成後再審核。"}}return o==="v3"&&e.status==="待組長分派"?{ok:!1,reason:"案件待組長收案：廢止案請組長收案並送行政審查。"}:o==="v3"&&e.status==="待完成內容"?{ok:!1,reason:"案件尚未送出：請先完成審查表內容並送出，開始專家審查後才開放審核。"}:o==="v2"&&e.status==="待完成內容"?{ok:!1,reason:"案件尚未送組長：請先完成審查表內容並送組長，組長分派後才開放審核。"}:o==="v2"&&e.status==="待組長分派"?{ok:!1,reason:"案件待組長分派，請組長先指派審查員。"}:{ok:!1,reason:e.status==="待指派"?"案件待指派，請組長先指派審查員。":"案件不在審核中，無法審核。"}}const s={status:"送審中",approvalSteps:e.approvalSteps,submittedBy:e.submittedBy,ownerId:""};return Xe(s,t,n,r)}function zn(e,t,n,r,s,o,i,a){var S;const l=K(e,t,n,o);if(!l.ok)return l;if(r==="退回"&&!s.trim())return{ok:!1,reason:"退回時必須填寫原因。"};const c=((S=e.approvalSteps[t])==null?void 0:S.role)==="公告";if(r==="核准"&&!c&&!s.trim())return{ok:!1,reason:"核准時請填寫審核意見（通過與要求修改皆須留下審核意見）。"};const d=(i==null?void 0:i.name.trim())??"";if(r==="核准"&&i&&!d)return{ok:!1,reason:"簽名模式須填寫簽名人姓名。"};if(r==="核准"&&a&&a.length>0){const w=t+1,y=e.approvalSteps[w];if(y&&y.role!=="組員審核"&&y.role!=="審查員"&&!Qe(y,o,a))return{ok:!1,reason:`下一關（${y.phase}・${y.role}）尚未設定承接人，請先指定承接人再核准。`}}const f=new Date().toISOString(),p=e.approvalSteps.map((w,y)=>y===t?{...w,decision:r,note:s.trim(),decidedBy:d||n.name,decidedAt:f}:w);if(r==="退回"){const w=p.map(R=>{const{note:O,decidedBy:P,decidedAt:Q,...U}=R;return{...U,decision:"待審核"}});return{ok:!0,reason:"",reviewCase:{...e,status:"退回",approvalSteps:w,lastReturnReason:s.trim(),returnCount:e.returnCount+1,updatedAt:f,history:[...e.history,A(n,`第 ${t+1} 關退回修改`,s.trim())]}}}const m=p.every(w=>w.decision==="核准"),h=[s.trim(),d?`簽核方式：${(i==null?void 0:i.method)??"打字簽名"}（簽名人 ${d}，經手 ${n.name}${d!==n.name?"，代寫":""}）`:""].filter(Boolean).join("；"),b={...e,approvalSteps:p,...m?{status:"核准生效"}:{},...c?{announceStatus:"已公告",announcedAt:f,announcedBy:n.id,announcedByName:n.name,announceChannels:["KM","站內公告"]}:{},updatedAt:f,history:[...e.history,A(n,m?"全部核准，核准生效":`第 ${t+1} 關核准`,h)]};if(!m)return{ok:!0,reason:"",reviewCase:b};const v={type:e.kind==="審閱"?"review":e.kind==="修訂"?"revision":e.kind==="廢止"?"abolish":"create",targetKind:e.targetKind,targetId:e.targetId,targetCode:e.targetCode,targetName:e.targetName,revisionOfVersion:e.revisionOfVersion,abolishReason:e.abolishReason,approvedAt:f.slice(0,10)};return{ok:!0,reason:"",reviewCase:b,effect:v}}function Hn(e,t,n){return{...e,status:"正式",revisionOfVersion:"",announceDate:e.announceDate||t.approvedAt,history:[...e.history,{at:new Date().toISOString(),actorId:n.id,actorName:n.name,action:"制定核准，列為正式文件",note:`${e.code}｜${e.name}｜${e.version}`}]}}function Wn(e,t,n,r,s){if(t<=0)return{ok:!1,reason:"第一關沒有上一關可以退回。"};if(t!==V(e))return{ok:!1,reason:"只能由目前待審的關卡退回上一關。"};const o=K(e,t,n,s);if(!o.ok)return o;if(!r.trim())return{ok:!1,reason:"退回上一關時必須填寫原因。"};const i=e.approvalSteps[t-1];if(!i||i.decision!=="核准")return{ok:!1,reason:"上一關尚未核准，沒有可以退回重審的關卡。"};const a=new Date().toISOString(),l=e.approvalSteps.map((d,f)=>{if(f!==t-1)return d;const{note:p,decidedBy:m,decidedAt:h,...b}=d;return{...b,decision:"待審核"}});return{ok:!0,reason:"",reviewCase:{...e,approvalSteps:l,updatedAt:a,history:[...e.history,A(n,`第 ${t+1} 關退回上一關（第 ${t} 關重新審核）`,r.trim())]}}}function Gn(e){return e.kind==="修訂"||e.kind==="制定"?"草稿":e.docStatusBefore||"正式"}function Kn(e,t,n,r,s,o,i=[],a){return t==="制定"?{ok:!1,reason:"指標制定不走審查表案（第一期只做文件制定）。"}:i.some(c=>c.targetId===e.id&&W.includes(c.status))?{ok:!1,reason:"此指標已有進行中的審查表案，請先到「待我審核」追蹤。"}:t==="修訂"&&!n.revisionContent.trim()?{ok:!1,reason:"請填寫修訂內容與理由。"}:t==="廢止"&&!n.abolishReason.trim()?{ok:!1,reason:"廢止時必須填寫理由。"}:t==="修訂"&&e.status!=="啟用"?{ok:!1,reason:"只有啟用中的指標可以發起修訂。"}:(t==="審閱"||t==="廢止")&&e.status!=="啟用"&&e.status!=="草稿"?{ok:!1,reason:"送審中的指標已有進行中的審查流程。"}:{ok:!0,reason:"",reviewCase:de({kind:t,targetKind:"指標",targetId:e.id,targetCode:e.code,targetName:e.name,targetVersion:e.version,reviewGroupId:e.groupId,reviewWorkGroupId:e.reviewWorkGroupId,leaderIds:s.leaderIds,leaderNames:s.leaderNames,convenerIds:s.convenerIds,revisionContent:n.revisionContent.trim(),abolishReason:n.abolishReason.trim(),submitNote:n.submitNote.trim(),impactScope:n.impactScope.trim(),alternativeDoc:n.alternativeDoc.trim(),revisionOfVersion:"",revisionDiff:n.revisionDiff,docStatusBefore:e.status,templateSteps:r,reviewFormFields:a==null?void 0:a.reviewFormFields,flowKey:ue("護理指標",e.subCategory),flowVersion:(a==null?void 0:a.flowVersion)??"v3",stepAssigneeDefaults:a==null?void 0:a.stepAssigneeDefaults,actor:o}),docStatusBefore:e.status}}function qn(e,t){return e.type==="create"?{status:t||"啟用",lastReviewDate:"",lastRevisionDate:""}:e.type==="review"?{status:t||"啟用",lastReviewDate:e.approvedAt,lastRevisionDate:""}:e.type==="abolish"?{status:"停用",lastReviewDate:"",lastRevisionDate:""}:{status:t||"啟用",lastReviewDate:"",lastRevisionDate:e.approvedAt}}function Xn(e,t){return t.find(n=>n.targetId===e&&W.includes(n.status))??null}function u(e,t=""){return typeof e=="string"?e:t}function D(e){return Array.isArray(e)?e.map(t=>String(t)).filter(Boolean):[]}function st(e){if(!Array.isArray(e))return[];const t=[];for(const n of e){if(!n||typeof n!="object")continue;const r=n,s=r.phase==="行政審查"?"行政審查":"專業審查",o=r.decision==="核准"||r.decision==="退回"?r.decision:"待審核";t.push({phase:s,role:u(r.role),...u(r.assigneeId)?{assigneeId:u(r.assigneeId)}:{},...u(r.assigneeName)?{assigneeName:u(r.assigneeName)}:{},decision:o,...u(r.note)?{note:u(r.note)}:{},...u(r.decidedBy)?{decidedBy:u(r.decidedBy)}:{},...u(r.decidedAt)?{decidedAt:u(r.decidedAt)}:{}})}return t}function ot(e){if(!Array.isArray(e))return[];const t=new Set,n=[];for(const r of e){if(!r||typeof r!="object")continue;const s=r,o=u(s.id).trim();!o||t.has(o)||(t.add(o),n.push({id:o,checked:s.checked===!0,notApplicable:s.notApplicable===!0}))}return n}function it(e){if(!e||typeof e!="object")return null;const t=e;return u(t.signerName).trim()?{readerName:u(t.readerName),readDate:u(t.readDate),contentUnderstood:t.contentUnderstood===!0,wordingUnderstood:t.wordingUnderstood===!0,signerName:u(t.signerName),method:t.method==="手寫"?"手寫":"打字",signedAt:u(t.signedAt)}:null}function at(e){if(!Array.isArray(e))return[];const t=[];for(const n of e){if(!n||typeof n!="object")continue;const r=n,s=u(r.fileName).trim(),o=u(r.fileUrl).trim();if(!s||!o)continue;const i=Number.isFinite(Number(r.stepIndex))?Math.floor(Number(r.stepIndex)):-1;t.push({id:u(r.id)||ce(),fileName:s,fileUrl:o,uploadedBy:u(r.uploadedBy),uploadedByName:u(r.uploadedByName),uploadedAt:u(r.uploadedAt),stepIndex:i,stepRole:u(r.stepRole),action:u(r.action),...typeof r.size=="number"?{size:r.size}:{},...u(r.mimeType)?{mimeType:u(r.mimeType)}:{}})}return t}function fe(e){if(!e||typeof e!="object")return null;const t=e,n=u(t.targetKind);return n!=="申請人"&&n!=="組員"&&n!=="組長"||!u(t.targetId).trim()?null:{round:Number.isFinite(Number(t.round))?Math.floor(Number(t.round)):1,fromStepIndex:Number.isFinite(Number(t.fromStepIndex))?Math.floor(Number(t.fromStepIndex)):0,fromStepRole:u(t.fromStepRole),targetKind:n,targetId:u(t.targetId),targetName:u(t.targetName),reason:u(t.reason),requestedBy:u(t.requestedBy),requestedByName:u(t.requestedByName),requestedAt:u(t.requestedAt),returnStepIndex:Number.isFinite(Number(t.returnStepIndex))?Math.floor(Number(t.returnStepIndex)):0,returnStepRole:u(t.returnStepRole),...u(t.repliedAt)?{repliedAt:u(t.repliedAt)}:{},...u(t.repliedBy)?{repliedBy:u(t.repliedBy)}:{},...u(t.repliedByName)?{repliedByName:u(t.repliedByName)}:{},...u(t.replyNote)?{replyNote:u(t.replyNote)}:{}}}function ut(e){if(!Array.isArray(e))return[];const t=[];for(const n of e){const r=fe(n);r&&t.push(r)}return t}function lt(e){return Array.isArray(e)?e.filter(t=>!!t&&typeof t=="object").map(t=>({at:u(t.at),actorId:u(t.actorId),actorName:u(t.actorName),action:u(t.action),...u(t.note)?{note:u(t.note)}:{}})).filter(t=>t.action!==""):[]}function ct(e,t){const n=t&&typeof t=="object"?t:{},r=u(n.kind),s=u(n.status),o=u(n.targetKind);return{id:e,kind:r==="修訂"||r==="廢止"||r==="制定"?r:"審閱",status:["待指派","待完成內容","待組長分派","審核中","待回覆","核准生效","退回"].includes(s)?s:"待指派",flowVersion:u(n.flowVersion)==="v2"?"v2":u(n.flowVersion)==="v3"?"v3":"v1",targetKind:o==="指標"?"指標":"文件",targetId:u(n.targetId),targetCode:u(n.targetCode),targetName:u(n.targetName),targetVersion:u(n.targetVersion,"v1.0"),submittedBy:u(n.submittedBy),submittedByName:u(n.submittedByName),submittedAt:u(n.submittedAt),reviewGroupId:u(n.reviewGroupId),reviewWorkGroupId:u(n.reviewWorkGroupId),leaderIds:D(n.leaderIds),leaderNames:D(n.leaderNames),convenerIds:D(n.convenerIds),stepAssigneeIds:D(n.stepAssigneeIds),revisionContent:u(n.revisionContent),submitNote:u(n.submitNote),abolishReason:u(n.abolishReason),impactScope:u(n.impactScope),alternativeDoc:u(n.alternativeDoc),revisionOfVersion:u(n.revisionOfVersion),revisionDiff:D(n.revisionDiff),approvalSteps:st(n.approvalSteps),flowKey:u(n.flowKey),reviewFormFields:ae(n.reviewFormFields),assignedReviewerId:u(n.assignedReviewerId),assignedReviewerName:u(n.assignedReviewerName),assignedBy:u(n.assignedBy),assignedAt:u(n.assignedAt),docStatusBefore:u(n.docStatusBefore),lastReturnReason:u(n.lastReturnReason),returnCount:Number.isFinite(Number(n.returnCount))?Math.floor(Number(n.returnCount)):0,formChecklist:ot(n.formChecklist),publicSignature:it(n.publicSignature),attachments:at(n.attachments),replyPending:fe(n.replyPending),replyRounds:ut(n.replyRounds),replyCount:Number.isFinite(Number(n.replyCount))?Math.floor(Number(n.replyCount)):0,announceStatus:u(n.announceStatus)==="已公告"?"已公告":"待公告",announcedAt:u(n.announcedAt),announcedBy:u(n.announcedBy),announcedByName:u(n.announcedByName),announceChannels:D(n.announceChannels),history:lt(n.history),createdAt:u(n.createdAt),updatedAt:u(n.updatedAt)}}const z=()=>Oe();async function Yn(){return(await Ee(De(z(),le))).docs.map(t=>ct(t.id,t.data())).sort((t,n)=>n.createdAt.localeCompare(t.createdAt)||t.targetCode.localeCompare(n.targetCode,"zh-Hant"))}async function Zn(e,t,n,r=""){const{id:s,...o}=e,i=new Date().toISOString();await Ue(Be(z(),le,s),{...o,updatedAt:i,...e.createdAt?{}:{createdAt:i}},{merge:!0}),xe(z(),{actor:t.id,actorName:t.name,action:n,targetType:"reviewCase",targetId:s,detail:r||`${e.targetCode}｜${e.targetName}｜${e.kind}｜${e.status}`})}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const pe="firebasestorage.googleapis.com",he="storageBucket",dt=120*1e3,ft=600*1e3;/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class _ extends ze{constructor(t,n,r=0){super(M(t),`Firebase Storage: ${n} (${M(t)})`),this.status_=r,this.customData={serverResponse:null},this._baseMessage=this.message,Object.setPrototypeOf(this,_.prototype)}get status(){return this.status_}set status(t){this.status_=t}_codeEquals(t){return M(t)===this.code}get serverResponse(){return this.customData.serverResponse}set serverResponse(t){this.customData.serverResponse=t,this.customData.serverResponse?this.message=`${this._baseMessage}
${this.customData.serverResponse}`:this.message=this._baseMessage}}var g;(function(e){e.UNKNOWN="unknown",e.OBJECT_NOT_FOUND="object-not-found",e.BUCKET_NOT_FOUND="bucket-not-found",e.PROJECT_NOT_FOUND="project-not-found",e.QUOTA_EXCEEDED="quota-exceeded",e.UNAUTHENTICATED="unauthenticated",e.UNAUTHORIZED="unauthorized",e.UNAUTHORIZED_APP="unauthorized-app",e.RETRY_LIMIT_EXCEEDED="retry-limit-exceeded",e.INVALID_CHECKSUM="invalid-checksum",e.CANCELED="canceled",e.INVALID_EVENT_NAME="invalid-event-name",e.INVALID_URL="invalid-url",e.INVALID_DEFAULT_BUCKET="invalid-default-bucket",e.NO_DEFAULT_BUCKET="no-default-bucket",e.CANNOT_SLICE_BLOB="cannot-slice-blob",e.SERVER_FILE_WRONG_SIZE="server-file-wrong-size",e.NO_DOWNLOAD_URL="no-download-url",e.INVALID_ARGUMENT="invalid-argument",e.INVALID_ARGUMENT_COUNT="invalid-argument-count",e.APP_DELETED="app-deleted",e.INVALID_ROOT_OPERATION="invalid-root-operation",e.INVALID_FORMAT="invalid-format",e.INTERNAL_ERROR="internal-error",e.UNSUPPORTED_ENVIRONMENT="unsupported-environment"})(g||(g={}));function M(e){return"storage/"+e}function q(){const e="An unknown error occurred, please check the error payload for server response.";return new _(g.UNKNOWN,e)}function pt(e){return new _(g.OBJECT_NOT_FOUND,"Object '"+e+"' does not exist.")}function ht(e){return new _(g.QUOTA_EXCEEDED,"Quota for bucket '"+e+"' exceeded, please view quota on https://firebase.google.com/pricing/.")}function mt(){const e="User is not authenticated, please authenticate using Firebase Authentication and try again.";return new _(g.UNAUTHENTICATED,e)}function gt(){return new _(g.UNAUTHORIZED_APP,"This app does not have permission to access Firebase Storage on this project.")}function _t(e){return new _(g.UNAUTHORIZED,"User does not have permission to access '"+e+"'.")}function yt(){return new _(g.RETRY_LIMIT_EXCEEDED,"Max retry time for operation exceeded, please try again.")}function wt(){return new _(g.CANCELED,"User canceled the upload/download.")}function vt(e){return new _(g.INVALID_URL,"Invalid URL '"+e+"'.")}function bt(e){return new _(g.INVALID_DEFAULT_BUCKET,"Invalid default bucket '"+e+"'.")}function Rt(){return new _(g.NO_DEFAULT_BUCKET,"No default bucket found. Did you set the '"+he+"' property when initializing the app?")}function kt(){return new _(g.CANNOT_SLICE_BLOB,"Cannot slice blob for upload. Please retry the upload.")}function At(){return new _(g.NO_DOWNLOAD_URL,"The given file does not have any download URLs.")}function It(e){return new _(g.UNSUPPORTED_ENVIRONMENT,`${e} is missing. Make sure to install the required polyfills. See https://firebase.google.com/docs/web/environments-js-sdk#polyfills for more information.`)}function H(e){return new _(g.INVALID_ARGUMENT,e)}function me(){return new _(g.APP_DELETED,"The Firebase app was deleted.")}function St(e){return new _(g.INVALID_ROOT_OPERATION,"The operation '"+e+"' cannot be performed on a root reference, create a non-root reference using child, such as .child('file.png').")}function x(e,t){return new _(g.INVALID_FORMAT,"String does not match format '"+e+"': "+t)}function B(e){throw new _(g.INTERNAL_ERROR,"Internal error: "+e)}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class I{constructor(t,n){this.bucket=t,this.path_=n}get path(){return this.path_}get isRoot(){return this.path.length===0}fullServerUrl(){const t=encodeURIComponent;return"/b/"+t(this.bucket)+"/o/"+t(this.path)}bucketOnlyServerUrl(){return"/b/"+encodeURIComponent(this.bucket)+"/o"}static makeFromBucketSpec(t,n){let r;try{r=I.makeFromUrl(t,n)}catch{return new I(t,"")}if(r.path==="")return r;throw bt(t)}static makeFromUrl(t,n){let r=null;const s="([A-Za-z0-9.\\-_]+)";function o(R){R.path.charAt(R.path.length-1)==="/"&&(R.path_=R.path_.slice(0,-1))}const i="(/(.*))?$",a=new RegExp("^gs://"+s+i,"i"),l={bucket:1,path:3};function c(R){R.path_=decodeURIComponent(R.path)}const d="v[A-Za-z0-9_]+",f=n.replace(/[.]/g,"\\."),p="(/([^?#]*).*)?$",m=new RegExp(`^https?://${f}/${d}/b/${s}/o${p}`,"i"),h={bucket:1,path:3},b=n===pe?"(?:storage.googleapis.com|storage.cloud.google.com)":n,v="([^?#]*)",S=new RegExp(`^https?://${b}/${s}/${v}`,"i"),y=[{regex:a,indices:l,postModify:o},{regex:m,indices:h,postModify:c},{regex:S,indices:{bucket:1,path:2},postModify:c}];for(let R=0;R<y.length;R++){const O=y[R],P=O.regex.exec(t);if(P){const Q=P[O.indices.bucket];let U=P[O.indices.path];U||(U=""),r=new I(Q,U),O.postModify(r);break}}if(r==null)throw vt(t);return r}}class Nt{constructor(t){this.promise_=Promise.reject(t)}getPromise(){return this.promise_}cancel(t=!1){}}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Ct(e,t,n){let r=1,s=null,o=null,i=!1,a=0;function l(){return a===2}let c=!1;function d(...v){c||(c=!0,t.apply(null,v))}function f(v){s=setTimeout(()=>{s=null,e(m,l())},v)}function p(){o&&clearTimeout(o)}function m(v,...S){if(c){p();return}if(v){p(),d.call(null,v,...S);return}if(l()||i){p(),d.call(null,v,...S);return}r<64&&(r*=2);let y;a===1?(a=2,y=0):y=(r+Math.random())*1e3,f(y)}let h=!1;function b(v){h||(h=!0,p(),!c&&(s!==null?(v||(a=2),clearTimeout(s),f(0)):v||(a=1)))}return f(0),o=setTimeout(()=>{i=!0,b(!0)},n),b}function Tt(e){e(!1)}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Et(e){return e!==void 0}function Dt(e){return typeof e=="object"&&!Array.isArray(e)}function X(e){return typeof e=="string"||e instanceof String}function te(e){return Y()&&e instanceof Blob}function Y(){return typeof Blob<"u"}function ne(e,t,n,r){if(r<t)throw H(`Invalid value for '${e}'. Expected ${t} or greater.`);if(r>n)throw H(`Invalid value for '${e}'. Expected ${n} or less.`)}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Z(e,t,n){let r=t;return n==null&&(r=`https://${t}`),`${n}://${r}/v0${e}`}function ge(e){const t=encodeURIComponent;let n="?";for(const r in e)if(e.hasOwnProperty(r)){const s=t(r)+"="+t(e[r]);n=n+s+"&"}return n=n.slice(0,-1),n}var T;(function(e){e[e.NO_ERROR=0]="NO_ERROR",e[e.NETWORK_ERROR=1]="NETWORK_ERROR",e[e.ABORT=2]="ABORT"})(T||(T={}));/**
 * @license
 * Copyright 2022 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Ot(e,t){const n=e>=500&&e<600,s=[408,429].indexOf(e)!==-1,o=t.indexOf(e)!==-1;return n||s||o}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class Ut{constructor(t,n,r,s,o,i,a,l,c,d,f,p=!0,m=!1){this.url_=t,this.method_=n,this.headers_=r,this.body_=s,this.successCodes_=o,this.additionalRetryCodes_=i,this.callback_=a,this.errorCallback_=l,this.timeout_=c,this.progressCallback_=d,this.connectionFactory_=f,this.retry=p,this.isUsingEmulator=m,this.pendingConnection_=null,this.backoffId_=null,this.canceled_=!1,this.appDelete_=!1,this.promise_=new Promise((h,b)=>{this.resolve_=h,this.reject_=b,this.start_()})}start_(){const t=(r,s)=>{if(s){r(!1,new $(!1,null,!0));return}const o=this.connectionFactory_();this.pendingConnection_=o;const i=a=>{const l=a.loaded,c=a.lengthComputable?a.total:-1;this.progressCallback_!==null&&this.progressCallback_(l,c)};this.progressCallback_!==null&&o.addUploadProgressListener(i),o.send(this.url_,this.method_,this.isUsingEmulator,this.body_,this.headers_).then(()=>{this.progressCallback_!==null&&o.removeUploadProgressListener(i),this.pendingConnection_=null;const a=o.getErrorCode()===T.NO_ERROR,l=o.getStatus();if(!a||Ot(l,this.additionalRetryCodes_)&&this.retry){const d=o.getErrorCode()===T.ABORT;r(!1,new $(!1,null,d));return}const c=this.successCodes_.indexOf(l)!==-1;r(!0,new $(c,o))})},n=(r,s)=>{const o=this.resolve_,i=this.reject_,a=s.connection;if(s.wasSuccessCode)try{const l=this.callback_(a,a.getResponse());Et(l)?o(l):o()}catch(l){i(l)}else if(a!==null){const l=q();l.serverResponse=a.getErrorText(),this.errorCallback_?i(this.errorCallback_(a,l)):i(l)}else if(s.canceled){const l=this.appDelete_?me():wt();i(l)}else{const l=yt();i(l)}};this.canceled_?n(!1,new $(!1,null,!0)):this.backoffId_=Ct(t,n,this.timeout_)}getPromise(){return this.promise_}cancel(t){this.canceled_=!0,this.appDelete_=t||!1,this.backoffId_!==null&&Tt(this.backoffId_),this.pendingConnection_!==null&&this.pendingConnection_.abort()}}class ${constructor(t,n,r){this.wasSuccessCode=t,this.connection=n,this.canceled=!!r}}function Bt(e,t){t!==null&&t.length>0&&(e.Authorization="Firebase "+t)}function xt(e,t){e["X-Firebase-Storage-Version"]="webjs/"+(t??"AppManager")}function Pt(e,t){t&&(e["X-Firebase-GMPID"]=t)}function $t(e,t){t!==null&&(e["X-Firebase-AppCheck"]=t)}function Ft(e,t,n,r,s,o,i=!0,a=!1){const l=ge(e.urlParams),c=e.url+l,d=Object.assign({},e.headers);return Pt(d,t),Bt(d,n),xt(d,o),$t(d,r),new Ut(c,e.method,d,e.body,e.successCodes,e.additionalRetryCodes,e.handler,e.errorHandler,e.timeout,e.progressCallback,s,i,a)}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Lt(){return typeof BlobBuilder<"u"?BlobBuilder:typeof WebKitBlobBuilder<"u"?WebKitBlobBuilder:void 0}function Vt(...e){const t=Lt();if(t!==void 0){const n=new t;for(let r=0;r<e.length;r++)n.append(e[r]);return n.getBlob()}else{if(Y())return new Blob(e);throw new _(g.UNSUPPORTED_ENVIRONMENT,"This browser doesn't seem to support creating Blobs")}}function Mt(e,t,n){return e.webkitSlice?e.webkitSlice(t,n):e.mozSlice?e.mozSlice(t,n):e.slice?e.slice(t,n):null}/**
 * @license
 * Copyright 2021 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function jt(e){if(typeof atob>"u")throw It("base-64");return atob(e)}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const N={RAW:"raw",BASE64:"base64",BASE64URL:"base64url",DATA_URL:"data_url"};class j{constructor(t,n){this.data=t,this.contentType=n||null}}function zt(e,t){switch(e){case N.RAW:return new j(_e(t));case N.BASE64:case N.BASE64URL:return new j(ye(e,t));case N.DATA_URL:return new j(Wt(t),Gt(t))}throw q()}function _e(e){const t=[];for(let n=0;n<e.length;n++){let r=e.charCodeAt(n);if(r<=127)t.push(r);else if(r<=2047)t.push(192|r>>6,128|r&63);else if((r&64512)===55296)if(!(n<e.length-1&&(e.charCodeAt(n+1)&64512)===56320))t.push(239,191,189);else{const o=r,i=e.charCodeAt(++n);r=65536|(o&1023)<<10|i&1023,t.push(240|r>>18,128|r>>12&63,128|r>>6&63,128|r&63)}else(r&64512)===56320?t.push(239,191,189):t.push(224|r>>12,128|r>>6&63,128|r&63)}return new Uint8Array(t)}function Ht(e){let t;try{t=decodeURIComponent(e)}catch{throw x(N.DATA_URL,"Malformed data URL.")}return _e(t)}function ye(e,t){switch(e){case N.BASE64:{const s=t.indexOf("-")!==-1,o=t.indexOf("_")!==-1;if(s||o)throw x(e,"Invalid character '"+(s?"-":"_")+"' found: is it base64url encoded?");break}case N.BASE64URL:{const s=t.indexOf("+")!==-1,o=t.indexOf("/")!==-1;if(s||o)throw x(e,"Invalid character '"+(s?"+":"/")+"' found: is it base64 encoded?");t=t.replace(/-/g,"+").replace(/_/g,"/");break}}let n;try{n=jt(t)}catch(s){throw s.message.includes("polyfill")?s:x(e,"Invalid character found")}const r=new Uint8Array(n.length);for(let s=0;s<n.length;s++)r[s]=n.charCodeAt(s);return r}class we{constructor(t){this.base64=!1,this.contentType=null;const n=t.match(/^data:([^,]+)?,/);if(n===null)throw x(N.DATA_URL,"Must be formatted 'data:[<mediatype>][;base64],<data>");const r=n[1]||null;r!=null&&(this.base64=Kt(r,";base64"),this.contentType=this.base64?r.substring(0,r.length-7):r),this.rest=t.substring(t.indexOf(",")+1)}}function Wt(e){const t=new we(e);return t.base64?ye(N.BASE64,t.rest):Ht(t.rest)}function Gt(e){return new we(e).contentType}function Kt(e,t){return e.length>=t.length?e.substring(e.length-t.length)===t:!1}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class C{constructor(t,n){let r=0,s="";te(t)?(this.data_=t,r=t.size,s=t.type):t instanceof ArrayBuffer?(n?this.data_=new Uint8Array(t):(this.data_=new Uint8Array(t.byteLength),this.data_.set(new Uint8Array(t))),r=this.data_.length):t instanceof Uint8Array&&(n?this.data_=t:(this.data_=new Uint8Array(t.length),this.data_.set(t)),r=t.length),this.size_=r,this.type_=s}size(){return this.size_}type(){return this.type_}slice(t,n){if(te(this.data_)){const r=this.data_,s=Mt(r,t,n);return s===null?null:new C(s)}else{const r=new Uint8Array(this.data_.buffer,t,n-t);return new C(r,!0)}}static getBlob(...t){if(Y()){const n=t.map(r=>r instanceof C?r.data_:r);return new C(Vt.apply(null,n))}else{const n=t.map(i=>X(i)?zt(N.RAW,i).data:i.data_);let r=0;n.forEach(i=>{r+=i.byteLength});const s=new Uint8Array(r);let o=0;return n.forEach(i=>{for(let a=0;a<i.length;a++)s[o++]=i[a]}),new C(s,!0)}}uploadData(){return this.data_}}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function ve(e){let t;try{t=JSON.parse(e)}catch{return null}return Dt(t)?t:null}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function qt(e){if(e.length===0)return null;const t=e.lastIndexOf("/");return t===-1?"":e.slice(0,t)}function Xt(e,t){const n=t.split("/").filter(r=>r.length>0).join("/");return e.length===0?n:e+"/"+n}function be(e){const t=e.lastIndexOf("/",e.length-2);return t===-1?e:e.slice(t+1)}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Yt(e,t){return t}class k{constructor(t,n,r,s){this.server=t,this.local=n||t,this.writable=!!r,this.xform=s||Yt}}let F=null;function Zt(e){return!X(e)||e.length<2?e:be(e)}function Re(){if(F)return F;const e=[];e.push(new k("bucket")),e.push(new k("generation")),e.push(new k("metageneration")),e.push(new k("name","fullPath",!0));function t(o,i){return Zt(i)}const n=new k("name");n.xform=t,e.push(n);function r(o,i){return i!==void 0?Number(i):i}const s=new k("size");return s.xform=r,e.push(s),e.push(new k("timeCreated")),e.push(new k("updated")),e.push(new k("md5Hash",null,!0)),e.push(new k("cacheControl",null,!0)),e.push(new k("contentDisposition",null,!0)),e.push(new k("contentEncoding",null,!0)),e.push(new k("contentLanguage",null,!0)),e.push(new k("contentType",null,!0)),e.push(new k("metadata","customMetadata",!0)),F=e,F}function Jt(e,t){function n(){const r=e.bucket,s=e.fullPath,o=new I(r,s);return t._makeStorageReference(o)}Object.defineProperty(e,"ref",{get:n})}function Qt(e,t,n){const r={};r.type="file";const s=n.length;for(let o=0;o<s;o++){const i=n[o];r[i.local]=i.xform(r,t[i.server])}return Jt(r,e),r}function ke(e,t,n){const r=ve(t);return r===null?null:Qt(e,r,n)}function en(e,t,n,r){const s=ve(t);if(s===null||!X(s.downloadTokens))return null;const o=s.downloadTokens;if(o.length===0)return null;const i=encodeURIComponent;return o.split(",").map(c=>{const d=e.bucket,f=e.fullPath,p="/b/"+i(d)+"/o/"+i(f),m=Z(p,n,r),h=ge({alt:"media",token:c});return m+h})[0]}function tn(e,t){const n={},r=t.length;for(let s=0;s<r;s++){const o=t[s];o.writable&&(n[o.server]=e[o.local])}return JSON.stringify(n)}class Ae{constructor(t,n,r,s){this.url=t,this.method=n,this.handler=r,this.timeout=s,this.urlParams={},this.headers={},this.body=null,this.errorHandler=null,this.progressCallback=null,this.successCodes=[200],this.additionalRetryCodes=[]}}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function Ie(e){if(!e)throw q()}function nn(e,t){function n(r,s){const o=ke(e,s,t);return Ie(o!==null),o}return n}function rn(e,t){function n(r,s){const o=ke(e,s,t);return Ie(o!==null),en(o,s,e.host,e._protocol)}return n}function Se(e){function t(n,r){let s;return n.getStatus()===401?n.getErrorText().includes("Firebase App Check token is invalid")?s=gt():s=mt():n.getStatus()===402?s=ht(e.bucket):n.getStatus()===403?s=_t(e.path):s=r,s.status=n.getStatus(),s.serverResponse=r.serverResponse,s}return t}function sn(e){const t=Se(e);function n(r,s){let o=t(r,s);return r.getStatus()===404&&(o=pt(e.path)),o.serverResponse=s.serverResponse,o}return n}function on(e,t,n){const r=t.fullServerUrl(),s=Z(r,e.host,e._protocol),o="GET",i=e.maxOperationRetryTime,a=new Ae(s,o,rn(e,n),i);return a.errorHandler=sn(t),a}function an(e,t){return e&&e.contentType||t&&t.type()||"application/octet-stream"}function un(e,t,n){const r=Object.assign({},n);return r.fullPath=e.path,r.size=t.size(),r.contentType||(r.contentType=an(null,t)),r}function ln(e,t,n,r,s){const o=t.bucketOnlyServerUrl(),i={"X-Goog-Upload-Protocol":"multipart"};function a(){let y="";for(let R=0;R<2;R++)y=y+Math.random().toString().slice(2);return y}const l=a();i["Content-Type"]="multipart/related; boundary="+l;const c=un(t,r,s),d=tn(c,n),f="--"+l+`\r
Content-Type: application/json; charset=utf-8\r
\r
`+d+`\r
--`+l+`\r
Content-Type: `+c.contentType+`\r
\r
`,p=`\r
--`+l+"--",m=C.getBlob(f,r,p);if(m===null)throw kt();const h={name:c.fullPath},b=Z(o,e.host,e._protocol),v="POST",S=e.maxUploadRetryTime,w=new Ae(b,v,nn(e,n),S);return w.urlParams=h,w.headers=i,w.body=m.uploadData(),w.errorHandler=Se(t),w}class cn{constructor(){this.sent_=!1,this.xhr_=new XMLHttpRequest,this.initXhr(),this.errorCode_=T.NO_ERROR,this.sendPromise_=new Promise(t=>{this.xhr_.addEventListener("abort",()=>{this.errorCode_=T.ABORT,t()}),this.xhr_.addEventListener("error",()=>{this.errorCode_=T.NETWORK_ERROR,t()}),this.xhr_.addEventListener("load",()=>{t()})})}send(t,n,r,s,o){if(this.sent_)throw B("cannot .send() more than once");if(ie(t)&&r&&(this.xhr_.withCredentials=!0),this.sent_=!0,this.xhr_.open(n,t,!0),o!==void 0)for(const i in o)o.hasOwnProperty(i)&&this.xhr_.setRequestHeader(i,o[i].toString());return s!==void 0?this.xhr_.send(s):this.xhr_.send(),this.sendPromise_}getErrorCode(){if(!this.sent_)throw B("cannot .getErrorCode() before sending");return this.errorCode_}getStatus(){if(!this.sent_)throw B("cannot .getStatus() before sending");try{return this.xhr_.status}catch{return-1}}getResponse(){if(!this.sent_)throw B("cannot .getResponse() before sending");return this.xhr_.response}getErrorText(){if(!this.sent_)throw B("cannot .getErrorText() before sending");return this.xhr_.statusText}abort(){this.xhr_.abort()}getResponseHeader(t){return this.xhr_.getResponseHeader(t)}addUploadProgressListener(t){this.xhr_.upload!=null&&this.xhr_.upload.addEventListener("progress",t)}removeUploadProgressListener(t){this.xhr_.upload!=null&&this.xhr_.upload.removeEventListener("progress",t)}}class dn extends cn{initXhr(){this.xhr_.responseType="text"}}function Ne(){return new dn}/**
 * @license
 * Copyright 2019 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */class E{constructor(t,n){this._service=t,n instanceof I?this._location=n:this._location=I.makeFromUrl(n,t.host)}toString(){return"gs://"+this._location.bucket+"/"+this._location.path}_newRef(t,n){return new E(t,n)}get root(){const t=new I(this._location.bucket,"");return this._newRef(this._service,t)}get bucket(){return this._location.bucket}get fullPath(){return this._location.path}get name(){return be(this._location.path)}get storage(){return this._service}get parent(){const t=qt(this._location.path);if(t===null)return null;const n=new I(this._location.bucket,t);return new E(this._service,n)}_throwIfRoot(t){if(this._location.path==="")throw St(t)}}function fn(e,t,n){e._throwIfRoot("uploadBytes");const r=ln(e.storage,e._location,Re(),new C(t,!0),n);return e.storage.makeRequestWithTokens(r,Ne).then(s=>({metadata:s,ref:e}))}function pn(e){e._throwIfRoot("getDownloadURL");const t=on(e.storage,e._location,Re());return e.storage.makeRequestWithTokens(t,Ne).then(n=>{if(n===null)throw At();return n})}function hn(e,t){const n=Xt(e._location.path,t),r=new I(e._location.bucket,n);return new E(e.storage,r)}/**
 * @license
 * Copyright 2017 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */function mn(e){return/^[A-Za-z]+:\/\//.test(e)}function gn(e,t){return new E(e,t)}function Ce(e,t){if(e instanceof J){const n=e;if(n._bucket==null)throw Rt();const r=new E(n,n._bucket);return t!=null?Ce(r,t):r}else return t!==void 0?hn(e,t):e}function _n(e,t){if(t&&mn(t)){if(e instanceof J)return gn(e,t);throw H("To use ref(service, url), the first argument must be a Storage instance.")}else return Ce(e,t)}function re(e,t){const n=t==null?void 0:t[he];return n==null?null:I.makeFromBucketSpec(n,e)}function yn(e,t,n,r={}){e.host=`${t}:${n}`;const s=ie(t);s&&(Le(`https://${e.host}/b`),Ve("Storage",!0)),e._isUsingEmulator=!0,e._protocol=s?"https":"http";const{mockUserToken:o}=r;o&&(e._overrideAuthToken=typeof o=="string"?o:Me(o,e.app.options.projectId))}class J{constructor(t,n,r,s,o,i=!1){this.app=t,this._authProvider=n,this._appCheckProvider=r,this._url=s,this._firebaseVersion=o,this._isUsingEmulator=i,this._bucket=null,this._host=pe,this._protocol="https",this._appId=null,this._deleted=!1,this._maxOperationRetryTime=dt,this._maxUploadRetryTime=ft,this._requests=new Set,s!=null?this._bucket=I.makeFromBucketSpec(s,this._host):this._bucket=re(this._host,this.app.options)}get host(){return this._host}set host(t){this._host=t,this._url!=null?this._bucket=I.makeFromBucketSpec(this._url,t):this._bucket=re(t,this.app.options)}get maxUploadRetryTime(){return this._maxUploadRetryTime}set maxUploadRetryTime(t){ne("time",0,Number.POSITIVE_INFINITY,t),this._maxUploadRetryTime=t}get maxOperationRetryTime(){return this._maxOperationRetryTime}set maxOperationRetryTime(t){ne("time",0,Number.POSITIVE_INFINITY,t),this._maxOperationRetryTime=t}async _getAuthToken(){if(this._overrideAuthToken)return this._overrideAuthToken;const t=this._authProvider.getImmediate({optional:!0});if(t){const n=await t.getToken();if(n!==null)return n.accessToken}return null}async _getAppCheckToken(){if(je(this.app)&&this.app.settings.appCheckToken)return this.app.settings.appCheckToken;const t=this._appCheckProvider.getImmediate({optional:!0});return t?(await t.getToken()).token:null}_delete(){return this._deleted||(this._deleted=!0,this._requests.forEach(t=>t.cancel()),this._requests.clear()),Promise.resolve()}_makeStorageReference(t){return new E(this,t)}_makeRequest(t,n,r,s,o=!0){if(this._deleted)return new Nt(me());{const i=Ft(t,this._appId,r,s,n,this._firebaseVersion,o,this._isUsingEmulator);return this._requests.add(i),i.getPromise().then(()=>this._requests.delete(i),()=>this._requests.delete(i)),i}}async makeRequestWithTokens(t,n){const[r,s]=await Promise.all([this._getAuthToken(),this._getAppCheckToken()]);return this._makeRequest(t,n,r,s).getPromise()}}const se="@firebase/storage",oe="0.13.14";/**
 * @license
 * Copyright 2020 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */const Te="storage";function wn(e,t,n){return e=L(e),fn(e,t,n)}function vn(e){return e=L(e),pn(e)}function bn(e,t){return e=L(e),_n(e,t)}function Rn(e=Fe(),t){e=L(e);const r=Pe(e,Te).getImmediate({identifier:t}),s=$e("storage");return s&&kn(r,...s),r}function kn(e,t,n,r={}){yn(e,t,n,r)}function An(e,{instanceIdentifier:t}){const n=e.getProvider("app").getImmediate(),r=e.getProvider("auth-internal"),s=e.getProvider("app-check-internal");return new J(n,r,s,t,Ge)}function In(){He(new We(Te,An,"PUBLIC").setMultipleInstances(!0)),ee(se,oe,""),ee(se,oe,"esm2017")}In();const Sn=10*1024*1024,Nn="reviewCases";function Cn(e,t){const n=t.replace(/[\\/:*?"<>|#%]/g,"_").slice(0,120)||"未命名檔案";return`${Nn}/${e}/${Date.now()}-${n}`}async function Jn(e,t){if(!e.name.trim())throw new Error("請選擇要上傳的檔案。");if(e.size<=0)throw new Error(`「${e.name}」是空檔案，無法上傳。`);if(e.size>Sn)throw new Error(`「${e.name}」超過 10MB 上限，無法上傳。`);if(!t.trim())throw new Error("案件編號缺失，無法上傳附件。");const n=Rn(Ke()),r=Cn(t,e.name.trim()),s=await wn(bn(n,r),e,{contentType:e.type||void 0}),o=await vn(s.ref);return{fileName:e.name.trim(),fileUrl:o,size:e.size,mimeType:e.type||""}}function Qn(e,t){return{title:`${e.targetCode} ${e.targetName}（${e.kind}）已公告`,body:`${e.targetCode} ${e.targetName}（${e.targetVersion}）${e.kind}審查表案已於 ${t} 核准公告，公告管道：KM 與站內公告。`,audience:"all",startDate:t,endDate:"",active:!0}}export{et as R,Vn as a,On as b,Kn as c,V as d,K as e,rt as f,Ln as g,xn as h,$n as i,jn as j,Mn as k,Yn as l,Bn as m,Un as n,Xn as o,Pn as p,zn as q,Wn as r,Zn as s,Fn as t,Jn as u,qn as v,Hn as w,Qn as x,Gn as y};
