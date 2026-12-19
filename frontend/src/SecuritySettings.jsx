import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useTranslation } from 'react-i18next';
import { api } from './api.js';

export default function SecuritySettings() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [enabled, setEnabled] = useState(null);
  const [emailLoginEnabled, setEmailLoginEnabled] = useState(false);
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) api('/auth/2fa/status').then(r => { setEnabled(r.enabled); setEmailLoginEnabled(Boolean(r.emailLoginEnabled)); }).catch(e => setError(e.message));
  }, [open]);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      if (enabled) {
        if (emailLoginEnabled && !window.confirm(t("Switch to Gmail login verification? Keep your Authenticator entry until the switch succeeds."))) return;
        await api('/auth/2fa/disable', { method: 'POST', body: { password, otp } });
        setEnabled(false); setCodes([]);
      } else if (setup) {
        const result = await api('/auth/2fa/enable', { method: 'POST', body: { otp } });
        setCodes(result.recoveryCodes); setEnabled(true); setSetup(null);
      } else {
        setSetup(await api('/auth/2fa/setup', { method: 'POST', body: { password } }));
      }
      setPassword(''); setOtp('');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  function close() {
    setOpen(false); setPassword(''); setOtp(''); setSetup(null); setCodes([]); setError(''); setEnabled(null); setEmailLoginEnabled(false);
  }
  return <>
    <button className="button button-outline" style={{position:'fixed',bottom:16,right:16,zIndex:40}} onClick={() => setOpen(true)}>{t('security')}</button>
    {open && <div role="dialog" aria-modal="true" aria-label={t('security')} style={{position:'fixed',inset:0,zIndex:1000,background:'rgba(0,0,0,.65)',display:'grid',placeItems:'center',padding:16}}>
      <section className="auth-card" style={{background:'var(--surface, white)',maxWidth:480,width:'100%',maxHeight:'90vh',overflow:'auto',padding:24,borderRadius:16}}>
        <h2>{t('twoFactor')}</h2>
        <p>{enabled === null ? t('loadingStatus') : enabled ? t("Google Authenticator enabled") : emailLoginEnabled ? t("Gmail login verification enabled") : t('disabled')}</p>
        {emailLoginEnabled && enabled === true && <p>{t("To switch to Gmail OTP, enter your password and a current authenticator code or unused recovery code. Delete the Authenticator entry only after the switch succeeds.")}</p>}
        {emailLoginEnabled && enabled === false && <p>{t("Login codes are sent to your verified Gmail only when requested. No authenticator setup is needed. You may remove the old WealthBridge Authenticator entry.")}</p>}
        {codes.length > 0 ? <><p>{t('saveRecovery')}</p><pre style={{whiteSpace:'pre-wrap'}}>{codes.join('\n')}</pre></> : enabled !== null && (!emailLoginEnabled || enabled) && <form className="form-stack" onSubmit={submit}>
          {!setup && <label>{t('currentPassword')}<input type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>}
          {setup && <><p>{t("Open Google Authenticator, tap +, then Scan a QR code.")}</p>{setup.uri && <div style={{background:'#fff',padding:12,alignSelf:'center',width:'fit-content',maxWidth:'100%'}}><QRCodeSVG value={setup.uri} size={240} level="M" marginSize={4} title={t("WealthBridge authenticator setup QR code")} style={{maxWidth:'100%',height:'auto'}} /></div>}<details><summary>{t("Enter setup key manually instead")}</summary><p>{t('setupHelp')}</p><code style={{overflowWrap:'anywhere'}}>{setup.secret}</code></details></>}
          {(setup || enabled) && <label>{enabled ? t('factorCode') : t('sixDigit')}<input required autoComplete="one-time-code" maxLength={enabled ? 24 : 6} value={otp} onChange={e => setOtp(e.target.value)} /></label>}
          <button className="button button-primary" disabled={busy}>{busy ? t('wait') : enabled ? (emailLoginEnabled ? t("Switch to Gmail OTP") : t('disable2fa')) : setup ? t('enable2fa') : t('setup2fa')}</button>
          {setup && <button type="button" className="button button-outline" onClick={() => {setSetup(null);setOtp('');}}>{t('restartSetup')}</button>}
        </form>}
        {error && <p role="alert" className="inline-error">{t(error)}</p>}
        <button className="button button-outline" disabled={busy} onClick={close}>{t('close')}</button>
      </section>
    </div>}
  </>;
}
