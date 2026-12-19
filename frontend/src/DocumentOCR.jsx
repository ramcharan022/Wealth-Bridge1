import {useTranslation} from 'react-i18next';
import {useState} from 'react';
export default function DocumentOCR(){
 const {t}=useTranslation();
 const [file,F]=useState(null),[text,T]=useState(''),[busy,B]=useState(false),[error,E]=useState('');
 async function scan(){if(!file||busy)return;B(true);T('');E('');let worker;try{const {createWorker}=await import('tesseract.js');worker=await createWorker('eng');const result=await worker.recognize(file);T(result.data.text)}catch(e){E('OCR unavailable. Check installation and language assets.')}finally{if(worker)await worker.terminate().catch(()=>{});B(false)}}
 return <section className="panel advanced-panel"><h2>{t("Document text extraction")}</h2><p>{t("Use synthetic English document images only. OCR runs in your browser, but the library may download language and worker assets. Extracted text is not proof of authenticity and is not saved or submitted.")}</p><input aria-label={t("Document image")} type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e=>{const f=e.target.files?.[0];T('');E('');F(null);if(f&&(!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>5*1024*1024)){E('Choose a PNG, JPEG or WebP image up to 5 MB.');return}F(f||null)}}/><button className="button button-primary" disabled={!file||busy} onClick={scan}>{t(busy?'Extracting…':'Extract text')}</button>{error&&<p role="alert">{t(error)}</p>}{text&&<label>{t("Extracted text")}<textarea readOnly rows={8} value={text}/></label>}</section>
}
