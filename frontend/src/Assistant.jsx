import {useTranslation} from 'react-i18next';
import {useState} from 'react';
import {api} from './api.js';
export default function Assistant(){
 const {t}=useTranslation();
 const [question,Q]=useState(''),[answer,A]=useState(''),[busy,B]=useState(false),[error,E]=useState('');
 async function submit(e){e.preventDefault();B(true);E('');A('');try{const result=await api('/assistant',{method:'POST',body:{question}});A(result.answer)}catch(err){E(err.message)}finally{B(false)}}
 return <section className="panel advanced-panel assistant-panel"><div className="assistant-heading"><span className="assistant-emblem" aria-hidden="true">✦</span><div><span className="eyebrow">WEALTHBRIDGE AI</span><h2>{t("AI financial education assistant")}</h2></div></div><p>Questions are sent to an external AI provider. Do not enter account numbers, documents or personal financial information. Responses may be inaccurate; catalog rates are illustrative.</p><form className="form-stack" onSubmit={submit}><label>{t("Ask about financial products")}<textarea required maxLength={1000} value={question} onChange={e=>Q(e.target.value)} placeholder={t("What is the difference between FD and RD?")}/></label><button className="button button-primary" disabled={busy}>{t(busy?'Thinking…':'Ask assistant')}</button></form>{error&&<p role="alert">{error}</p>}{answer&&<div className="assistant-answer" role="status">{answer}</div>}</section>
}
