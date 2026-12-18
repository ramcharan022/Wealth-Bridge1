import { useEffect, useState } from 'react';
import { api } from './api.js';

export default function SecuritySettings() {
  const [open, setOpen] = useState(false);
  const [enabled, setEnabled] = useState(null);
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) api('/auth/2fa/status').then(r => setEnabled(r.enabled)).catch(e => setError(e.message));
  }, [open]);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      if (enabled) {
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
    setOpen(false); setPassword(''); setOtp(''); setSetup(null); setCodes([]); setError(''); setEnabled(null);
  }
  return <>
    <button className="button button-outline" style={{position:'fixed',bottom:16,right:16,zIndex:40}} onClick={() => setOpen(true)}>Account security</button>
    {open && <div role="dialog" aria-modal="true" aria-label="Account security" style={{position:'fixed',inset:0,zIndex:1000,background:'rgba(0,0,0,.65)',display:'grid',placeItems:'center',padding:16}}>
      <section className="auth-card" style={{background:'var(--surface, white)',maxWidth:480,width:'100%',maxHeight:'90vh',overflow:'auto',padding:24,borderRadius:16}}>
        <h2>Two-factor authentication</h2>
        <p>{enabled === null ? 'Loading status…' : enabled ? 'Enabled' : 'Disabled'}</p>
        {codes.length > 0 ? <><p>Save these recovery codes privately now. Each works only once. They will not be displayed again.</p><pre style={{whiteSpace:'pre-wrap'}}>{codes.join('\n')}</pre></> : enabled !== null && <form className="form-stack" onSubmit={submit}>
          {!setup && <label>Current password<input type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>}
          {setup && <><p>In your authenticator app, add a time-based account named WealthBridge using this setup key. Use six digits and a 30-second period.</p><code style={{overflowWrap:'anywhere'}}>{setup.secret}</code></>}
          {(setup || enabled) && <label>{enabled ? 'Authenticator or recovery code' : 'Six-digit authenticator code'}<input required autoComplete="one-time-code" maxLength={enabled ? 24 : 6} value={otp} onChange={e => setOtp(e.target.value)} /></label>}
          <button className="button button-primary" disabled={busy}>{busy ? 'Please wait…' : enabled ? 'Disable 2FA' : setup ? 'Confirm and enable' : 'Set up 2FA'}</button>
          {setup && <button type="button" className="button button-outline" onClick={() => {setSetup(null);setOtp('');}}>Restart setup</button>}
        </form>}
        {error && <p role="alert" className="inline-error">{error}</p>}
        <button className="button button-outline" disabled={busy} onClick={close}>Close</button>
      </section>
    </div>}
  </>;
}
