import { useCallback, useEffect, useState } from 'react';
import i18n from './language.js';
import { useTranslation } from 'react-i18next';
import { io } from 'socket.io-client';
import {
  Activity, ArrowDownToLine, ArrowRight, Bell, BriefcaseBusiness, Check, CheckCircle2,
  ChevronDown, CircleDollarSign, ClipboardList, FileCheck2, FileText, HeartPulse, LayoutDashboard,
  LineChart, LogOut, Menu, Plus, Search, Settings, ShieldCheck, TrendingUp, Users, X
} from 'lucide-react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis
} from 'recharts';
import { api, downloadDocument } from './api.js';
import AdvancedProducts, { FinancialTools } from './AdvancedProducts.jsx';
import Recommendations, { Planner } from './Recommendations.jsx';
import Assistant from './Assistant.jsx';
import DocumentOCR from './DocumentOCR.jsx';
import SecuritySettings from './SecuritySettings.jsx';

const stages = ['Submitted', 'Documents Under Review', 'Bank Review', 'Approved', 'Disbursed'];
const applicationStatuses = [...stages, 'Rejected'];
const navItems = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'users', label: 'User Management', icon: Users },
  { id: 'loan', label: 'Loan Applications', icon: CircleDollarSign },
  { id: 'investment', label: 'Investment Applications', icon: TrendingUp },
  { id: 'insurance', label: 'Insurance Applications', icon: HeartPulse },
  { id: 'documents', label: 'Document Verification', icon: FileCheck2 },
  { id: 'products', label: 'Financial Products', icon: BriefcaseBusiness },
  { id: 'analytics', label: 'Analytics & Reports', icon: LineChart },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'activity', label: 'Activity Logs', icon: Activity },
  { id: 'settings', label: 'Settings', icon: Settings }
];
const categoryNames = { loan: 'Loan', investment: 'Investment', insurance: 'Insurance' };
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const monthLabel = (month) => {
  const date = new Date(`${month}-01T00:00:00`);
  return Number.isNaN(date.getTime()) ? month : date.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
};

function App() {
  const {t,i18n}=useTranslation();
  const languagePicker=<label className="language-picker">{t('language')} <select value={i18n.language} onChange={e=>{localStorage.setItem('wealthbridge-language',e.target.value);i18n.changeLanguage(e.target.value);document.documentElement.lang=e.target.value;}}><option value="en">English</option><option value="hi">हिन्दी</option><option value="te">తెలుగు</option></select></label>;
  useEffect(()=>{document.documentElement.lang=i18n.language;},[i18n.language]);
  const [dark, setDark] = useState(() => localStorage.getItem('wealthbridge-theme') === 'dark');
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; localStorage.setItem('wealthbridge-theme', dark ? 'dark' : 'light'); }, [dark]);
  const themeToggle = <button className="theme-toggle button button-outline" onClick={() => setDark(v => !v)} aria-pressed={dark}>{dark ? t('light') : t('dark')}</button>;
  const [session, setSession] = useState(null);
  const [booting, setBooting] = useState(true);

  useEffect(() => {
    localStorage.removeItem('wealthbridge-token');
    api('/auth/me')
      .then(({ user }) => setSession(user))
      .catch(() => localStorage.removeItem('wealthbridge-token'))
      .finally(() => setBooting(false));
  }, []);

  const onAuthenticated = (result) => {
    localStorage.removeItem('wealthbridge-token');
    setSession(result.user);
  };
  const logout = async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
      localStorage.removeItem('wealthbridge-token');
      setSession(null);
    } catch (error) {
      window.alert(error.message || 'Logout failed. Please retry.');
    }
  };

  if (booting) return <div className="boot-screen"><div className="spinner" /><span>Loading your workspace…</span></div>;
  if (!session) return <><div className="auth-preferences header-preferences">{languagePicker}{themeToggle}</div><AuthPage onAuthenticated={onAuthenticated} /></>;
  if (session.role === 'user' && !session.isVerified) return <><div className="auth-preferences header-preferences">{languagePicker}{themeToggle}</div><EmailVerification user={session} onLogout={logout} onVerified={async () => { const { user } = await api('/auth/me'); setSession(user); }} /></>;
  return <>{session.role === 'admin' ? <AdminPanel user={session} onLogout={logout} controls={<><div className="auth-preferences header-preferences">{languagePicker}{themeToggle}</div></>} /> : <UserPortal user={session} onLogout={logout} controls={<><div className="auth-preferences header-preferences">{languagePicker}{themeToggle}</div></>} />}<SecuritySettings /></>;
}

function EmailVerification({ user, onLogout, onVerified }) {
  const {t}=useTranslation();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const remaining = Math.max(0, Math.ceil((until - now) / 1000));
  const send = async () => {
    setBusy(true); setError(''); setMessage('');
    try { await api('/auth/email-verification/send', { method: 'POST' }); setUntil(Date.now() + 60000); setMessage('Code sent. Check your inbox or spam folder.'); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const confirm = async (event) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try { await api('/auth/email-verification/confirm', { method: 'POST', body: { code } }); await onVerified(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  return <main className="auth-layout"><section className="auth-brand"><div className="brand-lockup"><span className="brand-mark">W</span>WealthBridge</div><div className="brand-copy"><h1>Verify your email address.</h1><p>Protect your account before accessing your financial workspace.</p></div></section><section className="auth-panel"><div className="auth-card"><div className="auth-heading"><h2>{t("Email verification")}</h2><p>Request a six-digit code for {user.email}. The code expires in five minutes.</p></div><form className="form-stack" onSubmit={confirm}><button type="button" className="button button-outline" disabled={busy || remaining > 0} onClick={send}>{remaining > 0 ? t("Resend in")+" " + remaining + 's' : t("Send verification code")}</button><label>{t("Verification code")}<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g, ''))} /></label>{error && <div className="inline-error" role="alert">{t(error)}</div>}{message && <p role="status">{t(message)}</p>}<button className="button button-primary" disabled={busy || code.length !== 6}>{t("Verify email")}</button><button type="button" className="button button-outline" disabled={busy} onClick={onLogout}>{t("Sign out")}</button></form></div></section></main>;
}

function FinanceArtwork() {
  return <div className="finance-art" aria-hidden="true"><div className="finance-orbit"/><div className="finance-card finance-card-back"/><div className="finance-card finance-card-front"><span>WealthBridge</span><ShieldCheck size={25}/><div className="finance-chip"/><div className="finance-card-lines"/><small>FINANCIAL WORKSPACE</small></div><div className="finance-coin"><TrendingUp size={32}/></div></div>;
}

function AuthPage({ onAuthenticated }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState('login');
  const [accountType, setAccountType] = useState('user');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [requiresTwoFactor, setRequiresTwoFactor] = useState(false);
  const [emailChallenge, setEmailChallenge] = useState(null);
  const [optionalEmailOtp, setOptionalEmailOtp] = useState(false);
  const [emailNotice, setEmailNotice] = useState('');
  const [resendUntil, setResendUntil] = useState(0);
  const [expiresAt, setExpiresAt] = useState(0);
  const [clock, setClock] = useState(Date.now());
  useEffect(() => {
    if (!emailChallenge) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [emailChallenge]);
  const resendRemaining = Math.max(0, Math.ceil((resendUntil - clock) / 1000));
  const expiryRemaining = Math.max(0, Math.ceil((expiresAt - clock) / 1000));
  const acceptEmailChallenge = result => {
    const now = Date.now();
    setClock(now); setEmailChallenge(result.challenge); setOtp('');
    setResendUntil(now + result.resendAfter * 1000);
    setExpiresAt(now + result.expiresIn * 1000);
    setEmailNotice('Code sent. Check your Gmail inbox or spam folder.');
  };
  const resendEmailCode = async () => {
    setBusy(true); setError(''); setEmailNotice('');
    try {
      const result = await api('/auth/login/resend-otp', { method: 'POST', body: { email: form.email.trim().toLowerCase(), password: form.password } });
      acceptEmailChallenge(result);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const [otp, setOtp] = useState('');
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryHelp, setRecoveryHelp] = useState(false);
  const resetChallenge = () => { setEmailChallenge(null); setEmailNotice(''); setRequiresTwoFactor(false); setOtp(''); setRecoveryMode(false); setRecoveryHelp(false); setError(''); setForm(previous => ({ ...previous, password: '' })); };
  const isRegister = mode === 'register' && accountType === 'user';
  const adminAccess = mode === 'register' && accountType === 'admin';

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    const email = form.email.trim().toLowerCase();
    const expectedDomain = '@gmail.com';
    if (adminAccess && !/^[^\s@]+@admin\.com$/i.test(email)) { setError('Use your authorized @admin.com email.'); return; }
    if (isRegister ? !email.endsWith(expectedDomain) : !/^[^\s@]+@(gmail|admin)\.com$/i.test(email)) {
      setError(isRegister ? `Use an ${expectedDomain} email address for this account type.` : 'Use your registered @gmail.com or @admin.com email.');
      return;
    }
    setBusy(true);
    try {
      if (emailChallenge) {
        const result = await api('/auth/login/verify-otp', { method: 'POST', body: { email, challenge: emailChallenge, code: otp } });
        resetChallenge(); onAuthenticated(result); return;
      }
      const path = !isRegister
        ? '/auth/login'
        : '/auth/register';
      const result = await api(path, {
        method: 'POST',
        body: !isRegister
          ? { email, password: form.password, emailOtp: !requiresTwoFactor && email.endsWith('@gmail.com') && optionalEmailOtp, ...(requiresTwoFactor ? { otp } : {}) }
          : {
              name: form.name,
              email,
              password: form.password,
              role: 'user'
            }
      });
      if (result.requiresEmailOtp) { acceptEmailChallenge(result); return; }
      if (result.requiresTwoFactor) { setRequiresTwoFactor(true); setOtp(''); return; }
      setOtp('');
      onAuthenticated(result);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-layout">
      <section className="auth-brand">
        <div className="brand-lockup"><span className="brand-mark">W</span><span>WealthBridge</span></div>
        <div className="brand-copy">
          <span className="eyebrow">A clearer path to financial confidence</span>
          <h1>Make your next financial move a confident one.</h1>
          <p>Compare products, manage applications, and keep every important update in one place.</p>
        </div>
        <FinanceArtwork /><div className="brand-foot"><ShieldCheck size={17} /> Secure access for every account</div>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <div className="auth-heading">
            <div className="auth-emblem" aria-hidden="true"><ShieldCheck size={26}/></div>
            <span className="eyebrow">{emailChallenge ? t("Email login verification") : requiresTwoFactor ? t("Security verification") : isRegister ? t('createAccount') : t('welcomeBack')}</span>
            <h2>{emailChallenge ? t("Check your Gmail") : requiresTwoFactor ? t("Verify your identity") : isRegister ? t('registerHeading') : t('signInHeading')}</h2>
            <p>{emailChallenge ? t("Enter the six-digit code sent to your registered email.") : requiresTwoFactor ? t("Complete your second security check to sign in.") : isRegister ? t('Create your user account') : t('enterCredentials')}</p>
          </div>
          {mode === 'register' && !requiresTwoFactor && !emailChallenge && <div className="account-switch" role="group" aria-label="Account type">
            <button type="button" className={accountType === 'user' ? 'selected' : ''} onClick={() => { setAccountType('user'); setError(''); setForm({ name: '', email: '', password: '' }); }}>{t('user')}</button>
            <button type="button" className={accountType === 'admin' ? 'selected' : ''} onClick={() => { setAccountType('admin'); setError(''); setForm({ name: '', email: '', password: '' }); }}>{t('admin')}</button>
          </div>}
          {adminAccess && !requiresTwoFactor && <p className="security-note">{t('Sign in with your authorized administrator account. Contact your administrator if you need access.')}</p>}
          <form onSubmit={submit} className="form-stack">
            {isRegister && <label>{t('fullName')}<input required minLength="2" maxLength="120" autoComplete="name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Your name" /></label>}
            {!requiresTwoFactor && !emailChallenge && <><label>{t('email')}<input required type="email" autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder={adminAccess ? 'you@admin.com' : isRegister ? 'you@gmail.com' : 'Your registered email'} /></label>
            <label>{t('password')}<input required type="password" minLength={8} autoComplete={isRegister ? 'new-password' : 'current-password'} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} placeholder={isRegister ? 'At least 8 characters' : 'Enter your password'} /></label></>}

            {!isRegister && !adminAccess && !requiresTwoFactor && !emailChallenge && !form.email.toLowerCase().endsWith('@admin.com') && <div className="security-note"><label style={{display:'flex', alignItems:'center', gap:10}}><input type="checkbox" style={{width:18,height:18,minHeight:0,flexShrink:0}} checked={optionalEmailOtp} disabled={busy} onChange={e => setOptionalEmailOtp(e.target.checked)} />{t("Use email verification for extra security (optional)")}</label><small>{t("Leave unchecked to sign in with your email and password.")}</small></div>}
            {emailChallenge && <><p className="otp-account">{t("Signing in as")} {form.email}</p><label>{t("Six-digit email code")}<input autoFocus required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={otp} onChange={e => setOtp(e.target.value.replace(/[^0-9]/g, ''))} /></label><p>{expiryRemaining > 0 ? t("Code expires in")+" " + Math.floor(expiryRemaining / 60) + ':' + String(expiryRemaining % 60).padStart(2, '0') : t("Code expired. Request a new code.")}</p>{emailNotice && <p role="status">{t(emailNotice)}</p>}<button type="button" className="button button-outline" disabled={busy || resendRemaining > 0} onClick={resendEmailCode}>{resendRemaining > 0 ? t("Resend in")+" " + resendRemaining + 's' : t("Resend OTP")}</button></>}
            {!isRegister && requiresTwoFactor && <><p>{t("Signing in as")} {form.email}</p><label>{recoveryMode ? t("Recovery code") : t("Six-digit authenticator code")}<input key={recoveryMode ? 'recovery' : 'otp'} autoFocus required autoComplete="one-time-code" inputMode={recoveryMode ? 'text' : 'numeric'} pattern={recoveryMode ? '[A-Fa-f0-9]{24}' : '[0-9]{6}'} maxLength={recoveryMode ? 24 : 6} value={otp} onChange={e => setOtp(e.target.value.trim())} /></label><button type="button" className="button button-outline" disabled={busy} onClick={() => {setRecoveryMode(!recoveryMode);setOtp('');setError('');}}>{recoveryMode ? t("Use authenticator code") : t("Use recovery code")}</button><button type="button" className="button button-outline" disabled={busy} aria-expanded={recoveryHelp} onClick={() => setRecoveryHelp(!recoveryHelp)}>Lost access to Authenticator?</button>{recoveryHelp && <div role="status"><p>Use an unused recovery code saved during setup. After signing in, open Account security to disable and set up 2FA again. Disabling requires your password and another unused recovery code or valid authenticator code.</p><p>If you have neither, contact the account administrator for identity-verified recovery. There is no automatic reset or password-only bypass.</p></div>}</>}
            {error && <div className="inline-error" role="alert">{t(error)}</div>}
            <button type="submit" className="button button-primary button-wide" disabled={busy || (Boolean(emailChallenge) && (otp.length !== 6 || expiryRemaining === 0))}>{busy ? t('wait') : (requiresTwoFactor || emailChallenge) ? t("Verify and sign in") : isRegister ? t('createAccount') : t('signIn')}<ArrowRight size={17} /></button>
          </form>
          {(requiresTwoFactor || emailChallenge) ? <button type="button" className="button button-outline" disabled={busy} onClick={resetChallenge}>{t("Back to sign in")}</button> : <p className="auth-switch">{mode === 'register' ? t("Already have an account?") : t("New to WealthBridge?")} <button type="button" onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); setAccountType('user'); setError(''); setRequiresTwoFactor(false); setOtp(''); }}>{mode === 'register' ? t('signIn') : t('createAccount')}</button></p>}

        </div>
      </section>
    </main>
  );
}

function useLiveNotifications(onNotification) {
  useEffect(() => {
    const socket = io({ transports: ['websocket', 'polling'] });
    socket.on('notification', onNotification);
    return () => socket.disconnect();
  }, [onNotification]);
}

function AdminPanel({ user, onLogout, controls }) {
  const {t:translate}=useTranslation();
  const [section, setSection] = useState('dashboard');
  const [mobileNav, setMobileNav] = useState(false);
  const [stats, setStats] = useState(null);
  const [records, setRecords] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [reportCategory, setReportCategory] = useState('');
  const [reports, setReports] = useState(null);
  const [banks, setBanks] = useState([]);
  const [selected, setSelected] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [productForm, setProductForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState('');
  const [page, setPage] = useState(1);

  const announce = useCallback((notification) => {
    setNotifications((current) => [notification, ...current.filter((item) => item._id !== notification._id)]);
    setRefresh((current) => current + 1);
  }, []);
  useLiveNotifications(announce);

  const loadData = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const query = new URLSearchParams();
      if (search) query.set('search', search);
      if (statusFilter) query.set('status', statusFilter);
      if (dateFrom) query.set('from', dateFrom);
      if (dateTo) query.set('to', dateTo);
      if (['users', 'loan', 'investment', 'insurance', 'documents', 'activity'].includes(section)) query.set('page', String(page));
      if (section === 'analytics' && reportCategory) query.set('category', reportCategory);
      let response;
      if (section === 'dashboard') {
        response = await api('/admin/stats');
        setStats(response.data);
      } else if (section === 'users') {
        response = await api(`/admin/users?${query}`);
        setRecords(response.data);
        setPagination(response.pagination);
      } else if (['loan', 'investment', 'insurance', 'documents'].includes(section)) {
        if (section !== 'documents') query.set('category', section);
        response = await api(`/admin/applications?${query}`);
        const apps = response.data || [];
        setRecords(section === 'documents' ? apps.filter((app) => app.documents?.some((doc) => doc.status !== 'Verified')) : apps);
        setPagination(response.pagination);
      } else if (section === 'products') {
        const [loan, investment, insurance, bankResponse] = await Promise.all([
          api('/admin/products/loan'), api('/admin/products/investment'), api('/admin/products/insurance'), api('/products/banks')
        ]);
        setRecords([
          ...loan.data.map((item) => ({ ...item, category: 'loan' })),
          ...investment.data.map((item) => ({ ...item, category: 'investment' })),
          ...insurance.data.map((item) => ({ ...item, category: 'insurance' }))
        ]);
        setBanks(bankResponse.data || []);
      } else if (section === 'analytics') {
        response = await api(`/admin/reports?${query}`);
        setReports(response.data);
      } else if (section === 'notifications') {
        response = await api('/notifications');
        setNotifications(response.data);
        setRecords(response.data);
      } else if (section === 'activity') {
        response = await api(`/admin/activity?${query}`);
        setRecords(response.data);
        setPagination(response.pagination);
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }, [section, search, statusFilter, dateFrom, dateTo, reportCategory, page, refresh]);

  useEffect(() => { loadData(); }, [loadData]);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  const saveStatus = async (id, status, remarks) => {
    await api(`/admin/applications/${id}/status`, { method: 'PATCH', body: { status, remarks } });
    setSelected(null);
    setNotice('Application status updated.');
    setRefresh((value) => value + 1);
  };
  const reviewDocument = async (applicationId, documentId, action, reason) => {
    await api(`/admin/applications/${applicationId}/documents/${documentId}`, {
      method: 'PATCH', body: { action, reason }
    });
    const { data } = await api(`/admin/applications/${applicationId}`);
    setSelected(data);
    setNotice('Document review saved and the applicant was notified.');
    setRefresh((value) => value + 1);
  };
  const toggleUser = async (userId, status) => {
    await api(`/admin/users/${userId}/status`, { method: 'PATCH', body: { status: status === 'active' ? 'inactive' : 'active' } });
    setNotice(`User ${status === 'active' ? 'deactivated' : 'activated'}.`);
    setRefresh((value) => value + 1);
  };
  const openApplication = async (id) => {
    setError('');
    try {
      const { data } = await api(`/admin/applications/${id}`);
      setSelected(data);
    } catch (requestError) { setError(requestError.message); }
  };
  const openUser = async (id) => {
    setError('');
    try {
      const { data } = await api(`/admin/users/${id}`);
      setUserProfile(data);
    } catch (requestError) { setError(requestError.message); }
  };
  const openInvitation = async () => {
    const email = window.prompt('Enter the new administrator’s @admin.com email address:');
    if (!email) return;
    try {
      const { invitation } = await api('/auth/admin-invitations', { method: 'POST', body: { email } });
      window.alert(`Share this one-time invitation token with ${invitation.email}:\n\n${invitation.token}\n\nIt expires in 24 hours.`);
      setNotice('Invitation created.');
    } catch (requestError) { setError(requestError.message); }
  };

  const title = navItems.find((item) => item.id === section)?.label || 'Dashboard';
  const searchEnabled = ['users', 'loan', 'investment', 'insurance', 'documents', 'activity'].includes(section);
  const applicationSection = ['loan', 'investment', 'insurance', 'documents'].includes(section);
  const unreadCount = notifications.filter((notification) => !notification.read).length;

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand"><span className="brand-mark">W</span><span>WealthBridge</span></div>
        <div className="workspace-label">{i18n.t("ADMIN WORKSPACE")}</div>
        <nav className="side-nav">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${section === id ? 'active' : ''}`} onClick={() => { setSection(id); setMobileNav(false); setSearch(''); setStatusFilter(''); setPage(1); }}>
              <Icon size={18} /><span>{translate(label)}</span>
              {id === 'notifications' && unreadCount > 0 && <span className="nav-count">{unreadCount}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-help"><ShieldCheck size={18} /><span><b>{i18n.t("Protected workspace")}</b><small>{i18n.t("Admin access enabled")}</small></span></div>
          <button className="nav-item logout-link" onClick={onLogout}><LogOut size={18} /><span>{i18n.t("Logout")}</span></button>
        </div>
      </aside>

      <main className="main-shell">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="Open menu" onClick={() => setMobileNav(!mobileNav)}><Menu size={20} /></button>
          <div className="topbar-title"><span className="eyebrow">WealthBridge / Admin</span><h1>{translate(title)}</h1></div>
          <div className="topbar-actions"><div className="header-preferences">{controls}</div>
            <button className="icon-button notification-button" aria-label={i18n.t("Notifications")} onClick={() => setSection('notifications')}><Bell size={19} />{unreadCount > 0 && <i />}</button>
            <div className="user-chip"><span className="avatar">{initials(user.name)}</span><span><b>{user.name}</b><small>{i18n.t("Administrator")}</small></span><ChevronDown size={15} /></div>
          </div>
        </header>

        <section className="page-content">
          {error && <div className="alert alert-error"><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError('')}><X size={16} /></button></div>}
          {notice && <div className="alert alert-success"><CheckCircle2 size={17} />{notice}<button aria-label="Dismiss message" onClick={() => setNotice('')}><X size={16} /></button></div>}
          {searchEnabled && (
            <div className="toolbar">
              <label className="search-field"><Search size={17} /><input placeholder={section === 'users' ? 'Search name or email' : section === 'activity' ? 'Search action or record' : 'Search application ID or applicant'} value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label>
              {section === 'users' && <select aria-label="Filter users by status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}><option value="">All account statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>}
              {applicationSection && <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}><option value="">All statuses</option>{applicationStatuses.map((status) => <option key={status} value={status}>{i18n.t(status)}</option>)}</select>}
              <div className="date-filter"><input aria-label="From date" type="date" value={dateFrom} onChange={(event) => { setDateFrom(event.target.value); setPage(1); }} /><span>to</span><input aria-label="To date" type="date" value={dateTo} onChange={(event) => { setDateTo(event.target.value); setPage(1); }} /></div>
              <button className="button button-quiet" onClick={() => { setSearch(''); setStatusFilter(''); setDateFrom(''); setDateTo(''); setPage(1); }}>{i18n.t("Clear filters")}</button>
            </div>
          )}

          {busy && <div className="loading-line"><span />Refreshing live data…</div>}
          {section === 'dashboard' && <Dashboard stats={stats} onOpen={setSection} />}
          {section === 'users' && <UsersTable users={records} onView={openUser} onToggle={toggleUser} />}
          {applicationSection && <ApplicationsTable applications={records} onOpen={openApplication} documentsOnly={section === 'documents'} />}
          {section === 'products' && <ProductsTable products={records} onAdd={() => setProductForm({ category: 'loan' })} onEdit={(product) => setProductForm(product)} onRefresh={() => setRefresh((value) => value + 1)} onNotice={setNotice} />}
          {section === 'analytics' && <Reports reports={reports} dateFrom={dateFrom} dateTo={dateTo} setDateFrom={setDateFrom} setDateTo={setDateTo} category={reportCategory} setCategory={setReportCategory} />}
          {section === 'notifications' && <NotificationsList items={records} onRead={async (id) => { await api(`/notifications/${id}/read`, { method: 'PATCH' }); setRefresh((value) => value + 1); }} onReadAll={async () => { await api('/notifications/read-all', { method: 'PATCH' }); setRefresh((value) => value + 1); }} />}
          {section === 'activity' && <ActivityTable logs={records} />}
          {section === 'settings' && <SettingsPage user={user} onInvite={openInvitation} />}
          {pagination?.pages > 1 && <div className="pagination"><span>Page {pagination.page} of {pagination.pages} · {pagination.total} records</span><div><button className="button button-outline" disabled={pagination.page <= 1} onClick={() => setPage(pagination.page - 1)}>{i18n.t("Previous")}</button><button className="button button-outline" disabled={pagination.page >= pagination.pages} onClick={() => setPage(pagination.page + 1)}>{i18n.t("Next")}</button></div></div>}
        </section>
      </main>

      {selected && <ApplicationModal application={selected} onClose={() => setSelected(null)} onSaveStatus={saveStatus} onReviewDocument={reviewDocument} onRequestVerification={async (id, reissue = false) => { await api(`/admin/applications/${id}/verification`, { method: 'POST', body: { reissue } }); await openApplication(id); }} onDownload={(doc) => downloadDocument(selected._id, doc._id, doc.originalName)} />}
      {userProfile && <UserModal data={userProfile} onClose={() => setUserProfile(null)} onOpenApplication={(id) => { setUserProfile(null); openApplication(id); }} />}
      {productForm && <ProductModal product={productForm} banks={banks} onClose={() => setProductForm(null)} onSaved={() => { setProductForm(null); setRefresh((value) => value + 1); setNotice('Financial product saved.'); }} />}
      {mobileNav && <button className="mobile-backdrop" aria-label="Close menu" onClick={() => setMobileNav(false)} />}
    </div>
  );
}

function Dashboard({ stats, onOpen }) {
  useTranslation();
  if (!stats) return <EmptyState title="Dashboard data is loading" description="Statistics are retrieved from the WealthBridge database." />;
  const cards = [
    { label: 'Registered users', value: stats.totalUsers, icon: Users, tone: 'blue', target: 'users' },
    { label: 'Loan applications', value: stats.categoryCounts.loan, icon: CircleDollarSign, tone: 'teal', target: 'loan' },
    { label: 'Investment applications', value: stats.categoryCounts.investment, icon: TrendingUp, tone: 'purple', target: 'investment' },
    { label: 'Insurance applications', value: stats.categoryCounts.insurance, icon: HeartPulse, tone: 'orange', target: 'insurance' }
  ];
  const statusItems = [
    ['Pending', stats.pendingApplications, 'Submitted', 'amber'],
    ['Approved', stats.statusCounts.approved, 'Disbursed', 'green'],
    ['Rejected', stats.statusCounts.rejected, 'Rejected', 'red'],
    ['Disbursed', stats.statusCounts.disbursed, 'Disbursed', 'blue']
  ];
  const monthly = stats.monthlyApplications.map((item) => ({ ...item, label: monthLabel(item.month) }));
  const userMonthly = stats.monthlyUsers.map((item) => ({ ...item, label: monthLabel(item.month) }));
  const categoryData = [
    { name: 'Loans', value: stats.categoryCounts.loan, color: '#6358df' },
    { name: 'Investments', value: stats.categoryCounts.investment, color: '#15a88a' },
    { name: 'Insurance', value: stats.categoryCounts.insurance, color: '#8b74e8' }
  ];
  const statusData = Object.entries(stats.statusCounts).map(([name, value]) => ({
    name: name.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase()),
    value
  }));
  return (
    <div className="dashboard-stack">
      <div className="welcome-strip"><div><span className="eyebrow">{i18n.t("OVERVIEW")}</span><h2>{i18n.t("Good to see you. Here's your financial services snapshot.")}</h2><p>{i18n.t("Application and registration metrics update from your database.")}</p></div><div className="welcome-icon"><ClipboardList size={29} /></div></div>
      <div className="stat-grid">{cards.map(({ label, value, icon: Icon, tone, target }) => <button className="stat-card" key={label} onClick={() => onOpen(target)}><span className={`stat-icon ${tone}`}><Icon size={20} /></span><span className="stat-label">{label}</span><strong>{formatNumber(value)}</strong><span className="stat-foot">View records <ArrowRight size={13} /></span></button>)}</div>
      <div className="status-grid">{statusItems.map(([label, value, _status, tone]) => <div className="status-card" key={label}><span className={`status-dot ${tone}`} /><span>{label}</span><b>{formatNumber(value)}</b></div>)}</div>
      <div className="chart-grid">
        <article className="panel chart-panel"><PanelHeading title={i18n.t("Monthly applications")} subtitle={i18n.t("Applications submitted over the last 12 months")} /><div className="chart-area"><ResponsiveContainer width="100%" height="100%"><AreaChart data={monthly} margin={{ top: 10, right: 12, left: -20, bottom: 0 }}><defs><linearGradient id="appFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6358df" stopOpacity={0.24} /><stop offset="95%" stopColor="#6358df" stopOpacity={0.01} /></linearGradient></defs><CartesianGrid stroke="#dce3ef" vertical={false} /><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#8b98a8', fontSize: 11 }} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#8b98a8', fontSize: 11 }} /><Tooltip /><Area type="monotone" dataKey="count" name={i18n.t("Applications")} stroke="#6358df" strokeWidth={2.5} fill="url(#appFill)" /></AreaChart></ResponsiveContainer></div></article>
        <article className="panel chart-panel"><PanelHeading title={i18n.t("Applications by category")} subtitle={i18n.t("Distribution across financial products")} /><div className="chart-area chart-donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={categoryData} dataKey="value" nameKey="name" innerRadius={62} outerRadius={88} paddingAngle={4} stroke="none">{categoryData.map((item) => <Cell key={item.name} fill={item.color} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer><div className="donut-legend">{categoryData.map((item) => <span key={item.name}><i style={{ background: item.color }} />{item.name}<b>{item.value}</b></span>)}</div></div></article>
      </div>
      <div className="chart-grid chart-grid-bottom">
        <article className="panel chart-panel"><PanelHeading title={i18n.t("Application status distribution")} subtitle={i18n.t("Current workflow status")} /><div className="chart-area"><ResponsiveContainer width="100%" height="100%"><BarChart data={statusData} margin={{ top: 10, right: 12, left: -20, bottom: 12 }}><CartesianGrid stroke="#dce3ef" vertical={false} /><XAxis dataKey="name" interval={0} angle={-12} textAnchor="end" height={48} axisLine={false} tickLine={false} tick={{ fill: '#8b98a8', fontSize: 10 }} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#8b98a8', fontSize: 11 }} /><Tooltip /><Bar dataKey="value" name={i18n.t("Applications")} fill="#16a88a" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div></article>
        <article className="panel insight-panel"><PanelHeading title={i18n.t("Decision performance")} subtitle="Based on decided applications" /><div className="rate-value"><span>{i18n.t("Approval rate")}</span><strong>{stats.approvalRate}%</strong></div><div className="rate-track"><span style={{ width: `${Math.min(100, stats.approvalRate)}%` }} /></div><div className="rate-value rate-secondary"><span>{i18n.t("Rejection rate")}</span><strong>{stats.rejectionRate}%</strong></div><div className="rate-track rejection-track"><span style={{ width: `${Math.min(100, stats.rejectionRate)}%` }} /></div><div className="processing-note"><span className="processing-icon"><Activity size={17} /></span><span>Average processing time<b>{stats.averageProcessingDays} days</b></span></div><div className="registration-mini"><span>User registrations · last 12 months</span><b>{stats.monthlyUsers.reduce((sum, item) => sum + item.count, 0)}</b></div></article>
      </div>
      <article className="panel chart-panel"><PanelHeading title={i18n.t("User registration trend")} subtitle="Monthly new user accounts over the last 12 months" /><div className="chart-area"><ResponsiveContainer width="100%" height="100%"><BarChart data={userMonthly} margin={{ top: 10, right: 12, left: -20, bottom: 0 }}><CartesianGrid stroke="#dce3ef" vertical={false} /><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#8b98a8', fontSize: 11 }} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#8b98a8', fontSize: 11 }} /><Tooltip /><Bar dataKey="count" name="New users" fill="#8b74e8" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div></article>
    </div>
  );
}

function UsersTable({ users, onView, onToggle }) {
  return <section className="panel table-panel"><PanelHeading title={i18n.t("Registered users")} subtitle="Search accounts, review profiles, and manage access" /><div className="table-scroll"><table><thead><tr><th>{i18n.t("User")}</th><th>{i18n.t("Email")}</th><th>{i18n.t("Registered")}</th><th>{i18n.t("Status")}</th><th>{i18n.t("Applications")}</th><th /></tr></thead><tbody>{users.map((user) => <tr key={user._id}><td><div className="table-person"><span className="avatar avatar-small">{initials(user.name)}</span><span><b>{user.name}</b><small>User account</small></span></div></td><td>{user.email}</td><td>{formatDate(user.createdAt)}</td><td><StatusBadge status={user.status} /></td><td><button className="text-button" onClick={() => onView(user._id)}>View profile</button></td><td><button className="button button-outline button-small" onClick={() => onToggle(user._id, user.status)}>{user.status === 'active' ? 'Deactivate' : 'Activate'}</button></td></tr>)}</tbody></table>{users.length === 0 && <EmptyState title="No users found" description="Try adjusting your search or filters." />}</div></section>;
}

function ApplicationsTable({ applications, onOpen, documentsOnly }) {
  return <section className="panel table-panel"><PanelHeading title={documentsOnly ? 'Documents to review' : 'Applications'} subtitle={documentsOnly ? 'Review submitted documents and send secure updates to applicants' : 'Open an application to review details, documents, and status history'} /><div className="table-scroll"><table><thead><tr><th>{i18n.t("Application")}</th><th>{i18n.t("Applicant")}</th><th>{i18n.t("Category")}</th><th>{i18n.t("Submitted")}</th><th>{i18n.t("Status")}</th><th>{i18n.t("Documents")}</th><th /></tr></thead><tbody>{applications.map((application) => <tr key={application._id}><td><b className="mono">#{application._id.slice(-8).toUpperCase()}</b></td><td><div className="table-person"><span className="avatar avatar-small">{initials(application.applicantName)}</span><span><b>{application.applicantName}</b><small>{application.applicantEmail}</small></span></div></td><td><span className={`category-pill ${application.category}`}>{categoryNames[application.category]}</span></td><td>{formatDate(application.createdAt)}</td><td><StatusBadge status={application.status} /></td><td>{application.documents?.length || 0}</td><td><button className="button button-outline button-small" onClick={() => onOpen(application._id)}>Review <ArrowRight size={13} /></button></td></tr>)}</tbody></table>{applications.length === 0 && <EmptyState title="No applications found" description="Submitted applications will appear here automatically." />}</div></section>;
}

function ProductsTable({ products, onAdd, onEdit, onRefresh, onNotice }) {
  const deactivate = async (product) => {
    if (!window.confirm(`Deactivate ${product.type || product.companyName}?`)) return;
    try {
      await api(`/products/${product.category}/${product._id}`, { method: 'DELETE' });
      onNotice('Product deactivated.');
      onRefresh();
    } catch (error) { onNotice(error.message); }
  };
  return <section className="panel table-panel"><div className="panel-heading panel-heading-action"><div><h2>{i18n.t("Financial products")}</h2><p>Manage products shown in user-facing comparisons</p></div><button className="button button-primary" onClick={onAdd}><Plus size={16} />{i18n.t("Add product")}</button></div><div className="table-scroll"><table><thead><tr><th>{i18n.t("Product")}</th><th>{i18n.t("Category")}</th><th>{i18n.t("Provider")}</th><th>{i18n.t("Rate / premium")}</th><th>{i18n.t("Status")}</th><th /></tr></thead><tbody>{products.map((product) => <tr key={`${product.category}-${product._id}`}><td><b>{product.type || product.companyName}</b><small className="table-subline">{product.eligibilityCriteria || product.description || '—'}</small></td><td><span className={`category-pill ${product.category}`}>{categoryNames[product.category]}</span></td><td>{product.bank?.name || product.companyName || '—'}</td><td>{product.category === 'insurance' ? currency.format(product.premiumBase || 0) : `${product.interestRate || 0}%`}</td><td><StatusBadge status={product.active === false ? 'inactive' : 'active'} /></td><td><div className="row-actions"><button className="text-button" onClick={() => onEdit(product)}>Edit</button>{product.active !== false && <button className="text-button danger-text" onClick={() => deactivate(product)}>Deactivate</button>}</div></td></tr>)}</tbody></table>{products.length === 0 && <EmptyState title="No products yet" description="Create a product to make it available in the user portal." />}</div></section>;
}

function Reports({ reports, dateFrom, dateTo, setDateFrom, setDateTo, category, setCategory }) {
  if (!reports) return <EmptyState title="Report data is loading" description="Analytics are calculated from application records." />;
  const monthData = reports.monthly.map((item) => ({ ...item, label: monthLabel(item.month) }));
  const categoryData = reports.byCategory.map((item) => ({ ...item, category: categoryNames[item.category] || item.category }));
  const cards = [
    ['Total applications', reports.total],
    ['Approved', reports.approved],
    ['Rejected', reports.rejected],
    ['Pending', reports.pending],
    ['Approval rate', `${reports.approvalRate}%`],
    ['Avg. processing time', `${reports.averageProcessingDays} days`]
  ];
  return <div className="dashboard-stack"><div className="report-filters"><div><span className="eyebrow">{i18n.t("REPORT FILTERS")}</span><h2>{i18n.t("Application analytics")}</h2></div><div className="report-controls"><select aria-label="Filter reports by category" value={category} onChange={(event) => setCategory(event.target.value)}><option value="">{i18n.t("All categories")}</option><option value="loan">{i18n.t("Loans")}</option><option value="investment">{i18n.t("Investments")}</option><option value="insurance">{i18n.t("Insurance")}</option></select><div className="date-filter"><input aria-label="Report start date" type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} /><span>to</span><input aria-label="Report end date" type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} /></div></div></div><div className="report-kpis">{cards.map(([label, value]) => <div className="report-kpi" key={label}><span>{label}</span><b>{value}</b></div>)}</div><div className="chart-grid"><article className="panel chart-panel"><PanelHeading title="Application trend" subtitle="Monthly submissions within the selected range" /><div className="chart-area"><ResponsiveContainer width="100%" height="100%"><AreaChart data={monthData}><CartesianGrid stroke="#dce3ef" vertical={false} /><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#8b98a8', fontSize: 11 }} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#8b98a8', fontSize: 11 }} /><Tooltip /><Area type="monotone" dataKey="count" name={i18n.t("Applications")} stroke="#6358df" fill="#dbeafe" /></AreaChart></ResponsiveContainer></div></article><article className="panel chart-panel"><PanelHeading title="Category comparison" subtitle="Applications by product type" /><div className="chart-area"><ResponsiveContainer width="100%" height="100%"><BarChart data={categoryData}><CartesianGrid stroke="#dce3ef" vertical={false} /><XAxis dataKey="category" axisLine={false} tickLine={false} tick={{ fill: '#8b98a8', fontSize: 11 }} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#8b98a8', fontSize: 11 }} /><Tooltip /><Bar dataKey="count" name={i18n.t("Applications")} fill="#15a88a" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div></article></div><section className="panel report-status"><PanelHeading title="Status breakdown" subtitle="Current status counts for this report" /><div className="report-status-grid">{reports.byStatus.map((item) => <div key={item.status}><StatusBadge status={item.status} /><strong>{item.count}</strong></div>)}</div></section></div>;
}

function localizedNotification(message,t) {
  let match;
  const category = value => t(value[0].toUpperCase()+value.slice(1));
  if ((match=/^Your (loan|investment|insurance) application has been submitted\.$/.exec(message))) return t('Your {{category}} application has been submitted.',{category:category(match[1])});
  if ((match=/^New (loan|investment|insurance) application received from (.+)\.$/.exec(message))) return t('New {{category}} application received from {{name}}.',{category:category(match[1]),name:match[2]});
  if ((match=/^Additional documents received for application #([A-Fa-f0-9]+)\.$/.exec(message))) return t('Additional documents received for application #{{id}}.',{id:match[1]});
  return t(message,{defaultValue:message});
}
function NotificationsList({ items, onRead, onReadAll }) {
  const {t}=useTranslation();
  const [filter,setFilter]=useState('all');
  const visible=items.filter(item=>filter==='all'||(filter==='read'?item.read:!item.read));
  return <section className="panel notifications-panel"><div className="panel-heading panel-heading-action"><div><h2>{i18n.t("Notification history")}</h2><p>{i18n.t("Live application and account updates")}</p></div><button className="button button-outline" onClick={onReadAll}><Check size={15} />{i18n.t("Mark all as read")}</button></div><div className="notification-filters" aria-label="Filter notifications">{["all","unread","read"].map(value=><button key={value} className={filter===value?"button button-primary":"button button-outline"} aria-pressed={filter===value} onClick={()=>setFilter(value)}>{t(value[0].toUpperCase()+value.slice(1))} ({items.filter(item=>value==="all"||(value==="read"?item.read:!item.read)).length})</button>)}</div><div className="notification-list">{visible.map((item) => <article className={`notification-row ${item.read ? '' : 'unread'}`} key={item._id}><span className={`notification-icon ${item.type}`}><Bell size={17} /></span><div className="notification-copy"><b>{localizedNotification(item.message,t)}</b><small>{formatDateTime(item.createdAt)}{item.application ? ` · Application #${String(item.application).slice(-8).toUpperCase()}` : ''}</small></div>{!item.read && <button className="text-button" onClick={() => onRead(item._id)}>{t("Mark read")}</button>}</article>)}{visible.length === 0 && <EmptyState title="No matching notifications" description="New application activity will appear here in real time." />}</div></section>;
}

function ActivityTable({ logs }) {
  return <section className="panel table-panel"><PanelHeading title={i18n.t("Administrator activity")} subtitle="Important account, application, document, and product changes" /><div className="table-scroll"><table><thead><tr><th>{i18n.t("Administrator")}</th><th>{i18n.t("Action")}</th><th>{i18n.t("Record")}</th><th>{i18n.t("Details")}</th><th>{i18n.t("Date and time")}</th></tr></thead><tbody>{logs.map((log) => <tr key={log._id}><td>{log.admin?.name || '—'}<small className="table-subline">{log.admin?.email}</small></td><td><span className="action-label">{log.action}</span></td><td>{log.recordType} · <span className="mono">{String(log.affectedRecord).slice(-8)}</span></td><td>{log.details?.status ? `${log.details.previousStatus || 'New'} → ${log.details.status}` : log.details?.email || Object.keys(log.details || {}).join(', ') || '—'}</td><td>{formatDateTime(log.createdAt)}</td></tr>)}</tbody></table>{logs.length === 0 && <EmptyState title="No activity recorded" description="Admin actions will be recorded here." />}</div></section>;
}

function SettingsPage({ user, onInvite }) {
  return <div className="settings-grid"><section className="panel settings-card"><span className="settings-icon"><ShieldCheck size={20} /></span><h2>Account & security</h2><p>Administrator access is protected by role-based permissions, a signed session, and an invitation-only account flow.</p><div className="setting-row"><span>Signed in as</span><b>{user.email}</b></div><div className="setting-row"><span>Account role</span><StatusBadge status="admin" /></div><div className="setting-row"><span>Access</span><b>{i18n.t("Administrator")}</b></div></section><section className="panel settings-card"><span className="settings-icon violet"><Users size={20} /></span><h2>Administrator access</h2><p>Invite a new administrator. Invitations are single-use and expire after 24 hours.</p><button className="button button-primary" onClick={onInvite}><Plus size={16} />Create admin invitation</button></section><section className="panel settings-card"><span className="settings-icon teal"><FileText size={20} /></span><h2>Data and privacy</h2><p>User documents are stored outside public static paths and are delivered only through authenticated ownership/admin checks.</p><div className="security-line"><CheckCircle2 size={16} />Private document access enabled</div><div className="security-line"><CheckCircle2 size={16} />Admin actions are audit logged</div></section></div>;
}

function ApplicationModal({ application, onClose, onSaveStatus, onReviewDocument, onDownload, onRequestVerification }) {
  const [nextStatus, setNextStatus] = useState(application.status);
  const [remarks, setRemarks] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [docReasons, setDocReasons] = useState({});
  const transitionsFor = {
    Submitted: ['Documents Under Review', 'Rejected'],
    'Documents Under Review': ['Bank Review', 'Rejected'],
    'Bank Review': ['Approved', 'Rejected'],
    Approved: ['Disbursed'],
    Rejected: [],
    Disbursed: []
  };
  const updateStatus = async () => {
    if (nextStatus === application.status) return;
    setWorking(true); setError('');
    try { await onSaveStatus(application._id, nextStatus, remarks); }
    catch (requestError) { setError(requestError.message); }
    finally { setWorking(false); }
  };
  const review = async (document, action) => {
    const reason = docReasons[document._id] || '';
    if (action !== 'verify' && !reason.trim()) {
      setError('Add a reason before rejecting a document or requesting additional documents.');
      return;
    }
    setWorking(true); setError('');
    try { await onReviewDocument(application._id, document._id, action, reason); }
    catch (requestError) { setError(requestError.message); }
    finally { setWorking(false); }
  };
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="application-modal-title"><div className="modal-header"><div><span className="eyebrow">{categoryNames[application.category]} application</span><h2 id="application-modal-title">Application #{application._id.slice(-8).toUpperCase()}</h2></div><button className="icon-button" aria-label="Close" onClick={onClose}><X size={19} /></button></div>{error && <div className="inline-error">{error}</div>}<div className="application-detail-grid"><div className="detail-column"><div className="detail-card"><h3>Applicant information</h3><div className="detail-pair"><span>Name</span><b>{application.applicantName}</b></div><div className="detail-pair"><span>{i18n.t("Email")}</span><b>{application.applicantEmail}</b></div><div className="detail-pair"><span>{i18n.t("Submitted")}</span><b>{formatDateTime(application.submittedAt || application.createdAt)}</b></div><div className="detail-pair"><span>{i18n.t("Requested amount")}</span><b>{currency.format(application.amount || 0)}</b></div><div className="detail-pair"><span>{i18n.t("Product")}</span><b>{application.product?.type || application.product?.companyName || '—'}</b></div><div className="detail-pair"><span>{i18n.t("Status")}</span><StatusBadge status={application.status} /></div></div><div className="detail-card"><h3>Application details</h3>{Object.entries(application.details || {}).length ? Object.entries(application.details).map(([key, value]) => <div className="detail-pair" key={key}><span>{humanize(key)}</span><b>{String(value)}</b></div>) : <p className="muted-copy">No additional eligibility details submitted.</p>}{application.officerRemarks && <div className="remarks-box"><small>Latest officer remarks</small><p>{application.officerRemarks}</p></div>}</div><div className="detail-card"><h3>User verification</h3><p>Status: {application.consent?.state || 'Not Requested'}</p><ConsentTerms terms={application.consent?.terms} /><button className="button button-outline" disabled={working} onClick={async () => { setWorking(true); setError(''); try { const reissue = application.consent?.state === 'Pending'; if (reissue && !window.confirm('Replace the pending verification request? All previous codes will become invalid.')) return; await onRequestVerification(application._id, reissue); } catch (e) { setError(e.message); } finally { setWorking(false); } }} hidden={application.status !== 'Bank Review' || !application.documents?.length || !application.documents.every(doc => doc.status === 'Verified') || application.consent?.state === 'Verified'}>{application.consent?.state === 'Pending' ? 'Reissue user verification' : 'Request user verification'}</button></div><div className="detail-card"><h3>Update application status</h3><label className="field-label">Next status<select value={nextStatus} onChange={(event) => setNextStatus(event.target.value)}><option value={application.status}>{application.status} (current)</option>{transitionsFor[application.status].filter(status => status !== 'Approved' || (application.consent?.state === 'Verified' && application.documents?.length > 0 && application.documents.every(doc => doc.status === 'Verified'))).map((status) => <option key={status}>{status}</option>)}</select></label><label className="field-label">Officer remarks<textarea rows="3" maxLength="2000" value={remarks} onChange={(event) => setRemarks(event.target.value)} placeholder="Add a note for the applicant…" /></label><button className="button button-primary" disabled={working || nextStatus === application.status} onClick={updateStatus}>Save status update</button></div></div><div className="detail-column"><div className="detail-card"><h3>Uploaded documents <span className="count-bubble">{application.documents?.length || 0}</span></h3>{application.documents?.length ? <div className="document-list">{application.documents.map((doc) => <div className="document-card" key={doc._id}><div className="document-top"><span className="file-icon"><FileText size={17} /></span><span className="document-title"><b>{doc.originalName}</b><small>{formatBytes(doc.size)} · {formatDate(doc.uploadedAt)}</small></span><StatusBadge status={doc.status} /></div><button className="text-button download-button" onClick={() => onDownload(doc)}><ArrowDownToLine size={14} />Download securely</button>{doc.status !== 'Verified' && <><textarea rows="2" maxLength="2000" placeholder="Reason required for reject / request" value={docReasons[doc._id] || ''} onChange={(event) => setDocReasons({ ...docReasons, [doc._id]: event.target.value })} /><div className="document-actions"><button className="button button-success button-small" disabled={working} onClick={() => review(doc, 'verify')}><Check size={14} />Verify</button><button className="button button-danger button-small" disabled={working} onClick={() => review(doc, 'reject')}>Reject</button><button className="button button-outline button-small" disabled={working} onClick={() => review(doc, 'request-additional')}>Request more</button></div></>}</div>)}</div> : <p className="muted-copy">No documents uploaded for this application.</p>}</div><div className="detail-card"><h3>Application timeline</h3><div className="timeline">{[...(application.history || [])].reverse().map((entry, index) => <div className="timeline-item" key={`${entry._id || entry.timestamp}-${index}`}><span className={`timeline-marker ${index === 0 ? 'current' : ''}`} /><div><b>{i18n.t(entry.status)}</b><small>{formatDateTime(entry.timestamp)}{entry.adminId?.name ? ` · ${entry.adminId.name}` : ''}</small>{entry.remarks && <p>{entry.remarks}</p>}</div></div>)}</div></div></div></div></section></div>;
}

function UserModal({ data, onClose, onOpenApplication }) {
  const { user, applications } = data;
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="modal" role="dialog" aria-modal="true"><div className="modal-header"><div><span className="eyebrow">User profile</span><h2>{user.name}</h2></div><button className="icon-button" aria-label="Close" onClick={onClose}><X size={19} /></button></div><div className="profile-summary"><span className="avatar avatar-large">{initials(user.name)}</span><div><b>{user.email}</b><small>Registered {formatDate(user.createdAt)}</small></div><StatusBadge status={user.status} /></div><div className="detail-card"><h3>Registration details</h3><div className="detail-pair"><span>Account status</span><b>{user.status}</b></div><div className="detail-pair"><span>Email verified</span><b>{user.isVerified ? 'Yes' : 'Not verified'}</b></div>{Object.entries(user.profile || {}).map(([key, value]) => <div className="detail-pair" key={key}><span>{humanize(key)}</span><b>{String(value)}</b></div>)}</div><div className="detail-card"><h3>Submitted applications <span className="count-bubble">{applications.length}</span></h3>{applications.map((application) => <button className="profile-application" key={application._id} onClick={() => onOpenApplication(application._id)}><span><b>{categoryNames[application.category]} application</b><small>#{application._id.slice(-8).toUpperCase()} · {formatDate(application.createdAt)}</small></span><StatusBadge status={application.status} /></button>)}{applications.length === 0 && <p className="muted-copy">No applications submitted.</p>}</div></section></div>;
}

function ProductModal({ product, banks, onClose, onSaved }) {
  const isEdit = Boolean(product._id);
  const [category, setCategory] = useState(product.category || 'loan');
  const [form, setForm] = useState({
    type: product.type || '',
    companyName: product.companyName || '',
    bank: product.bank?._id || product.bank || '',
    interestRate: product.interestRate ?? '',
    processingFee: product.processingFee ?? '',
    tenureMonths: product.tenureMonths ?? '',
    minAmount: product.minAmount ?? '',
    maxAmount: product.maxAmount ?? '',
    lockInYears: product.lockInYears ?? '',
    riskLevel: product.riskLevel || 'Low',
    premiumBase: product.premiumBase ?? '',
    coverageAmount: product.coverageAmount ?? '',
    waitingPeriodMonths: product.waitingPeriodMonths ?? '',
    eligibilityCriteria: product.eligibilityCriteria || '',
    description: product.description || '',
    active: product.active !== false
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const submit = async (event) => {
    event.preventDefault(); setSaving(true); setError('');
    const payload = { ...form };
    for (const key of ['interestRate', 'processingFee', 'tenureMonths', 'minAmount', 'maxAmount', 'lockInYears', 'premiumBase', 'coverageAmount', 'waitingPeriodMonths']) {
      if (payload[key] !== '') payload[key] = Number(payload[key]);
      else delete payload[key];
    }
    if (category === 'insurance') {
      ['bank', 'interestRate', 'processingFee', 'tenureMonths', 'minAmount', 'maxAmount', 'lockInYears', 'riskLevel'].forEach((key) => delete payload[key]);
    } else {
      ['companyName', 'premiumBase', 'coverageAmount', 'waitingPeriodMonths'].forEach((key) => delete payload[key]);
      if (category === 'loan') ['lockInYears', 'riskLevel'].forEach((key) => delete payload[key]);
      if (category === 'investment') ['processingFee', 'tenureMonths'].forEach((key) => delete payload[key]);
    }
    if (!payload.bank) delete payload.bank;
    try {
      const url = isEdit ? `/products/${category}/${product._id}` : `/products/${category}`;
      await api(url, { method: isEdit ? 'PATCH' : 'POST', body: payload });
      onSaved();
    } catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  };
  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal" role="dialog" aria-modal="true">
        <div className="modal-header">
          <div><span className="eyebrow">Financial product</span><h2>{isEdit ? 'Edit product' : 'Add product'}</h2></div>
          <button className="icon-button" aria-label="Close" onClick={onClose}><X size={19} /></button>
        </div>
        <form className="form-stack product-form" onSubmit={submit}>
          {!isEdit && <label>{i18n.t("Category")}<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="loan">{i18n.t("Loan")}</option><option value="investment">{i18n.t("Investment")}</option><option value="insurance">{i18n.t("Insurance")}</option></select></label>}
          {category === 'insurance'
            ? <>
                <label>Company name<input required value={form.companyName} onChange={(event) => update('companyName', event.target.value)} /></label>
                <label>Insurance plan type<input required value={form.type} onChange={(event) => update('type', event.target.value)} /></label>
              </>
            : <label>Product / scheme name<input required value={form.type} onChange={(event) => update('type', event.target.value)} /></label>}
          {banks.length > 0 && category !== 'insurance' && <label>Bank (optional)<select value={form.bank} onChange={(event) => update('bank', event.target.value)}><option value="">Select a bank</option>{banks.map((bank) => <option value={bank._id} key={bank._id}>{bank.name}</option>)}</select></label>}
          <div className="form-two-col">
            {category === 'insurance'
              ? <>
                  <label>Premium<input type="number" min="0" required value={form.premiumBase} onChange={(event) => update('premiumBase', event.target.value)} /></label>
                  <label>Coverage amount<input type="number" min="0" required value={form.coverageAmount} onChange={(event) => update('coverageAmount', event.target.value)} /></label>
                </>
              : <>
                  <label>Interest rate (%)<input type="number" min="0" step="0.01" required value={form.interestRate} onChange={(event) => update('interestRate', event.target.value)} /></label>
                  {category === 'loan'
                    ? <label>Processing fee (%)<input type="number" min="0" step="0.01" value={form.processingFee} onChange={(event) => update('processingFee', event.target.value)} /></label>
                    : <label>Risk category<select value={form.riskLevel} onChange={(event) => update('riskLevel', event.target.value)}><option>{i18n.t("Low")}</option><option>{i18n.t("Moderate")}</option><option>{i18n.t("High")}</option></select></label>}
                </>}
          </div>
          {category === 'loan' && <div className="form-three-col">
            <label>{i18n.t("Tenure (months)")}<input type="number" min="1" value={form.tenureMonths} onChange={(event) => update('tenureMonths', event.target.value)} /></label>
            <label>Minimum amount<input type="number" min="0" value={form.minAmount} onChange={(event) => update('minAmount', event.target.value)} /></label>
            <label>Maximum amount<input type="number" min="0" value={form.maxAmount} onChange={(event) => update('maxAmount', event.target.value)} /></label>
          </div>}
          {category === 'investment' && <>
            <label>Investment duration (years)<input type="number" min="0" step="0.5" value={form.lockInYears} onChange={(event) => update('lockInYears', event.target.value)} /></label>
            <div className="form-two-col">
              <label>Minimum investment<input type="number" min="0" value={form.minAmount} onChange={(event) => update('minAmount', event.target.value)} /></label>
              <label>Maximum investment<input type="number" min="0" value={form.maxAmount} onChange={(event) => update('maxAmount', event.target.value)} /></label>
            </div>
          </>}
          {category === 'insurance' && <label>{i18n.t("Waiting period (months)")}<input type="number" min="0" value={form.waitingPeriodMonths} onChange={(event) => update('waitingPeriodMonths', event.target.value)} /></label>}
          <label>Eligibility requirements<textarea rows="3" value={form.eligibilityCriteria} onChange={(event) => update('eligibilityCriteria', event.target.value)} /></label>
          {category !== 'loan' && <label>Description<textarea rows="2" value={form.description} onChange={(event) => update('description', event.target.value)} /></label>}
          {isEdit && <label className="checkbox-field"><input type="checkbox" checked={form.active} onChange={(event) => update('active', event.target.checked)} />Active and visible to customers</label>}
          {error && <div className="inline-error">{error}</div>}
          <div className="modal-actions"><button type="button" className="button button-outline" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? 'Saving…' : isEdit ? 'Save changes' : 'Create product'}</button></div>
        </form>
      </section>
    </div>
  );
}


const financialToolTabs = [
  { id: 'calculators', label: 'Calculators', icon: CircleDollarSign },
  { id: 'ocr', label: 'Document OCR', icon: FileText },
  { id: 'assistant', label: 'AI assistant', icon: Activity },
  { id: 'planner', label: 'Financial planner', icon: LineChart },
  { id: 'matching', label: 'Product matching', icon: BriefcaseBusiness }
];

function FinancialToolsWorkspace({ onBrowse }) {
  const [active, setActive] = useState('calculators');
  return <section className="tools-workspace" aria-label="Financial tools"><WorkspaceHeading eyebrow="FINANCIAL INTELLIGENCE" title="Financial tools & insights" description="Plan, calculate and explore with illustrative estimates and educational tools." icon={LineChart}/>
    <nav aria-label="Financial tool categories" style={{display:'flex',flexWrap:'wrap',gap:8,padding:12,marginBottom:24,borderRadius:16,border:'1px solid rgba(128,128,128,.25)',background:'var(--surface, transparent)'}}>
      {financialToolTabs.map(({id,label,icon:Icon}) => <button key={id} type="button" aria-pressed={active === id} className={active === id ? 'button button-primary' : 'button button-outline'} onClick={() => setActive(id)} style={{display:'inline-flex',alignItems:'center',gap:8}}><Icon size={18} aria-hidden="true" />{label}</button>)}
    </nav>
    <div hidden={active !== 'calculators'}><FinancialTools /></div>
    <div hidden={active !== 'ocr'}><DocumentOCR /></div>
    <div hidden={active !== 'assistant'}><Assistant /></div>
    <div hidden={active !== 'planner'}><Planner /></div>
    <div hidden={active !== 'matching'}><Recommendations onBrowse={onBrowse} /></div>
  </section>;
}

function WorkspaceHeading({ eyebrow, title, description, icon: Icon }) {
  return <section className="workspace-heading"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div><span className="workspace-heading-icon" aria-hidden="true"><Icon size={32}/></span></section>;
}

function UserPortal({ user, onLogout, controls }) {
  const {t}=useTranslation();
  const [section, setSection] = useState('overview');
  const [applications, setApplications] = useState([]);
  const [products, setProducts] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [category, setCategory] = useState('loan');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [form, setForm] = useState({ amount: '', details: '', files: [] });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const appendNotification = useCallback((notification) => { setNotifications((items) => [notification, ...items]); }, []);
  useLiveNotifications(appendNotification);

  const loadUserData = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const [apps, productResponse, notificationResponse] = await Promise.all([
        api('/applications'),
        api(`/products/${category}`),
        api('/notifications')
      ]);
      setApplications(apps.data);
      setProducts(productResponse.data);
      setNotifications(notificationResponse.data);
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }, [category, refresh]);
  useEffect(() => { loadUserData(); }, [loadUserData]);

  const submitApplication = async (event) => {
    event.preventDefault(); setError(''); setBusy(true);
    const data = new FormData();
    data.append('category', category);
    data.append('amount', form.amount || '0');
    data.append('details', JSON.stringify(form.details ? { notes: form.details } : {}));
    if (selectedProduct?._id) data.append('product', selectedProduct._id);
    form.files.forEach((file) => data.append('documents', file));
    try {
      await api('/applications', { method: 'POST', body: data });
      setSelectedProduct(null); setForm({ amount: '', details: '', files: [] });
      setNotice('Your application was submitted successfully.');
      setRefresh((value) => value + 1);
      setSection('applications');
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  };

  const markRead = async (notification) => {
    if (notification.read) return;
    await api(`/notifications/${notification._id}/read`, { method: 'PATCH' });
    setNotifications((items) => items.map((item) => item._id === notification._id ? { ...item, read: true } : item));
  };
  const unread = notifications.filter((notification) => !notification.read).length;

  return <div className="user-app-shell" data-workspace={section.startsWith("application:") ? "applications" : section}><header className="user-topbar"><div className="sidebar-brand"><span className="brand-mark">W</span><span>WealthBridge</span></div><nav className="user-nav"><button className={section === 'overview' ? 'active' : ''} onClick={() => setSection('overview')}>{t('overview')}</button><button className={section === 'products' ? 'active' : ''} onClick={() => setSection('products')}>{t('products')}</button><button className={section === 'tools' ? 'active' : ''} onClick={() => setSection('tools')}>{t('tools')}</button><button className={section === 'applications' ? 'active' : ''} onClick={() => setSection('applications')}>{t('applications')}</button><button className={section === 'notifications' ? 'active' : ''} onClick={() => setSection('notifications')}>{t('notifications')} {unread > 0 && <span className="user-nav-count">{unread}</span>}</button></nav><div className="user-top-actions"><div className="header-preferences">{controls}</div><span className="avatar">{initials(user.name)}</span><button className="button button-outline header-logout" onClick={onLogout}><LogOut size={18}/>{t('logout')}</button></div></header><main className="user-content">{section === "overview" && <div className="user-welcome"><div><span className="eyebrow">YOUR FINANCIAL HOME</span><h1>{t('hello',{name:user.name.split(' ')[0]})}</h1><p>{t('welcome')}</p></div><span className="welcome-icon"><BriefcaseBusiness size={26} /></span></div>}{error && <div className="alert alert-error">{error}</div>}{notice && <div className="alert alert-success"><CheckCircle2 size={17} />{notice}<button onClick={() => setNotice('')}><X size={16} /></button></div>}{busy && <div className="loading-line"><span />Loading your data…</div>}{section === 'overview' && <><div className="user-summary-grid"><div className="user-summary-card"><span className="stat-icon blue"><ClipboardList size={19} /></span><span>{i18n.t("Total applications")}</span><b>{applications.length}</b></div><div className="user-summary-card"><span className="stat-icon teal"><Activity size={19} /></span><span>{i18n.t("In progress")}</span><b>{applications.filter((app) => ['Submitted', 'Documents Under Review', 'Bank Review'].includes(app.status)).length}</b></div><div className="user-summary-card"><span className="stat-icon purple"><Bell size={19} /></span><span>{i18n.t("Unread updates")}</span><b>{unread}</b></div></div><div className="quick-actions">{[{label:"Explore loans",copy:"Compare borrowing options",icon:CircleDollarSign,category:"loan"},{label:"Explore investments",copy:"Review savings and growth options",icon:TrendingUp,category:"investment"},{label:"Explore insurance",copy:"Compare coverage options",icon:ShieldCheck,category:"insurance"}].map(({label,copy,icon:Icon,category:target})=><button type="button" className="quick-action" key={target} onClick={()=>{setCategory(target);setSection("products");}}><span className="quick-icon"><Icon size={23}/></span><span><b>{label}</b><small>{copy}</small></span><ArrowRight size={18}/></button>)}</div><div className="panel table-panel"><PanelHeading title={i18n.t("Recent applications")} subtitle="Follow the latest status of your applications" /><ApplicationsTable applications={applications.slice(0, 5)} onOpen={(id) => setSection(`application:${id}`)} /></div><section className="product-intro"><div><span className="eyebrow">COMPARE AND APPLY</span><h2>Find a product that works for you</h2><p>Review rates, coverage and eligibility details.</p></div><button className="button button-primary" onClick={() => setSection('products')}>Browse products <ArrowRight size={16} /></button></section></>}{section === 'products' && <><WorkspaceHeading eyebrow="PRODUCT MARKETPLACE" title={i18n.t("Compare financial products")} description="Discover loans, investments and insurance. Compare catalog terms side by side." icon={BriefcaseBusiness}/><div className="category-tabs">{['loan', 'investment', 'insurance'].map((value) => <button className={category === value ? 'selected' : ''} key={value} onClick={() => setCategory(value)}>{value === 'loan' ? <CircleDollarSign size={19}/> : value === 'investment' ? <TrendingUp size={19}/> : <ShieldCheck size={19}/>} {value === 'insurance' ? 'Insurance' : categoryNames[value]+'s'}</button>)}</div><AdvancedProducts key={category} category={category} products={products} onApply={(product) => { setSelectedProduct(product); setForm({ amount: '', details: '', files: [] }); }} /></>}{section === 'tools' && <FinancialToolsWorkspace onBrowse={(value) => { setCategory(value); setSection('products'); }} />}{section === 'applications' && <><WorkspaceHeading eyebrow="APPLICATION TRACKING" title="Track your applications" description="Monitor progress, documents and verification status in one place." icon={ClipboardList}/><div className="application-summary-grid">{[{label:'Total applications',count:applications.length,icon:ClipboardList},{label:'Pending review',count:applications.filter(a=>['Submitted','Documents Under Review','Bank Review'].includes(a.status)).length,icon:Activity},{label:'Approved or disbursed',count:applications.filter(a=>['Approved','Disbursed'].includes(a.status)).length,icon:CheckCircle2},{label:'Rejected',count:applications.filter(a=>a.status==='Rejected').length,icon:X}].map(({label,count,icon:Icon})=><div className="user-summary-card" key={label}><span className="stat-icon"><Icon size={21}/></span><span>{label}</span><b>{count}</b></div>)}</div><section className="panel table-panel"><PanelHeading title="My applications" subtitle="Your submitted applications and current progress" /><ApplicationsTable applications={applications} onOpen={(id) => setSection(`application:${id}`)} />{applications.length > 0 && <div className="user-timeline-list">{applications.map((application) => <UserApplicationCard application={application} key={application._id} onOpen={(id)=>setSection(`application:${id}`)} />)}</div>}</section></>}{section.startsWith('application:') && <UserApplicationDetail id={section.split(':')[1]} onBack={() => setSection('applications')} />}{section === 'notifications' && <><WorkspaceHeading eyebrow="ACTIVITY CENTRE" title="Notification centre" description="Stay informed about your applications and account activity." icon={Bell}/><NotificationsList items={notifications} onRead={(id) => markRead(notifications.find((item) => item._id === id))} onReadAll={async () => { await api('/notifications/read-all', { method: 'PATCH' }); setNotifications((items) => items.map((item) => ({ ...item, read: true }))); }} /></>}</main>{selectedProduct && <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true"><div className="modal-header"><div><span className="eyebrow">New application · {categoryNames[category]}</span><h2>{selectedProduct.type || selectedProduct.companyName}</h2></div><button className="icon-button" onClick={() => setSelectedProduct(null)} aria-label="Close"><X size={19} /></button></div><form className="form-stack" onSubmit={submitApplication}><label>{category === 'insurance' ? 'Coverage requested (₹)' : 'Amount (₹)'}<input type="number" min="0" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label><label>Application notes<textarea rows="3" value={form.details} onChange={(event) => setForm({ ...form, details: event.target.value })} placeholder="Share information that may help assess your application" /></label><label>Supporting documents<input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" multiple onChange={(event) => setForm({ ...form, files: [...event.target.files].slice(0, 5) })} /><small className="muted-copy">PDF, JPG, PNG, or WebP · up to 5 files · max 5 MB each</small></label>{error && <div className="inline-error">{error}</div>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setSelectedProduct(null)}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Submitting…' : 'Submit application'}</button></div></form></section></div>}</div>;
}

function UserApplicationCard({ application, onOpen }) {
  useTranslation();
  const [expanded,setExpanded]=useState(false);
  const history=application.history || [];
  const rejected=application.status==='Rejected';
  const currentIndex=stages.indexOf(application.status);
  const reached=rejected?Math.max(-1,...history.map(entry=>stages.indexOf(entry.status))):currentIndex;
  const percent=Math.max(0,Math.round((reached+1)/stages.length*100));
  const product=application.product || {};
  const terms=application.consent?.terms || {};
  const icons=[FileText,FileCheck2,BriefcaseBusiness,CheckCircle2,CircleDollarSign];
  const provider=product.bank?.name || product.companyName;
  const title=product.type || terms.productType || (categoryNames[application.category]+' application');
  const rate=terms.interestRate ?? product.interestRate;
  const tenure=terms.tenureMonths ?? product.tenureMonths;
  if (onOpen) return <article className="panel tracking-card tracking-compact"><div className="tracking-header"><span className="tracking-brand"><BriefcaseBusiness size={22}/></span><div className="tracking-title"><h3>{title}</h3>{provider&&<p>{provider}</p>}<small>#{application._id.slice(-8).toUpperCase()} · {formatDate(application.createdAt)}</small></div><StatusBadge status={application.status}/></div><div className="tracking-compact-summary"><div><span>{i18n.t("Requested amount")}</span><b>{application.amount!=null?currency.format(application.amount):'—'}</b></div><div className="tracking-compact-progress">{rejected?<span className="tracking-stop">Application rejected</span>:<><span>Stages reached · {percent}%</span><progress max="100" value={percent} aria-label={i18n.t("Stages reached")}/></>}</div><button type="button" className="button button-primary" onClick={()=>{onOpen(application._id);window.scrollTo({top:0,behavior:'instant'});}}>View all details <ArrowRight size={18}/></button></div></article>;
  return <article className={'panel user-app-card tracking-card '+(rejected?'tracking-rejected':'')}><div className="tracking-header"><span className="tracking-brand"><BriefcaseBusiness size={26}/></span><div className="tracking-title"><h3>{title}</h3>{provider&&<p>{provider}</p>}<small>Application #{application._id.slice(-8).toUpperCase()} · {formatDate(application.createdAt)}</small></div><StatusBadge status={application.status}/></div><div className="tracking-metrics"><div><span>Requested {application.category==='insurance'?'coverage':'amount'}</span><b>{application.amount!=null?currency.format(application.amount):'—'}</b></div>{rate!=null&&<div><span>{i18n.t("Annual catalog rate")}</span><b>{rate}%</b></div>}{tenure!=null&&<div><span>{i18n.t("Catalog tenure")}</span><b>{tenure} months</b></div>}</div><ol className="tracking-steps" aria-label="Application stages">{stages.map((stage,index)=>{const Icon=icons[index];const done=index<reached||(!rejected&&index===reached&&['Approved','Disbursed'].includes(stage));const active=!rejected&&index===currentIndex&&!done;return <li key={stage} className={done?'done':active?'active':'upcoming'} aria-current={index===currentIndex?'step':undefined}><span className="tracking-step-icon">{done?<Check size={21}/>:<Icon size={21}/>}</span><span>{i18n.t(stage)}</span></li>})}</ol>{rejected?<div className="tracking-stop"><X size={20}/> Application rejected — review the status history for details.</div>:<div className="tracking-progress"><div><span>{i18n.t("Stages reached")}</span><b>{percent}%</b></div><progress max="100" value={percent} aria-label={i18n.t("Stages reached")}/><small>Stage completion indicator, not approval probability.</small></div>}<div className="tracking-actions"><button type="button" className="button button-outline" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?'Hide':'View'} timeline <ChevronDown size={18}/></button>{onOpen&&<button type="button" className="button button-primary" onClick={()=>onOpen(application._id)}>View details <ArrowRight size={18}/></button>}</div>{expanded&&<div className="tracking-history"><h4>{i18n.t("Application activity")}</h4>{history.length===0&&<p>No status history available.</p>}{history.map((entry,index)=><div className={'tracking-event '+(index===history.length-1?'latest':'')} key={entry._id||index}><span className={'tracking-event-icon '+(entry.status==='Rejected'?'rejected':'')}>{entry.status==='Rejected'?<X size={17}/>:<Check size={17}/>}</span><div><b>{entry.status}</b><small>{formatDateTime(entry.timestamp)}</small>{entry.remarks&&<p>{entry.remarks}</p>}</div></div>)}</div>}</article>;
}

function ConsentTerms({ terms }) {
  useTranslation();
  if (!terms) return null;
  const labels = { category: 'Category', productType: 'Product', amount: 'Requested amount (₹)', interestRate: 'Annual rate (%)', tenureMonths: 'Tenure (months)', processingFee: 'Processing fee (₹)', premiumBase: 'Base premium (₹)', coverageAmount: 'Coverage (₹)', lockInYears: 'Lock-in (years)', riskLevel: 'Risk level', waitingPeriodMonths: 'Waiting period (months)' };
  return <div>{Object.entries(labels).filter(([key]) => terms[key] != null).map(([key, label]) => <div className="detail-pair" key={key}><span>{i18n.t(label)}</span><b>{String(terms[key])}</b></div>)}</div>;
}

function ConsentPanel({ application, onRefresh }) {
  const {t}=useTranslation();
  const [accepted, setAccepted] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const consent = application.consent;
  if (!consent || consent.state === 'Not Requested') return null;
  const remaining = Math.max(0, Math.ceil((until - now) / 1000));
  const action = async (name) => {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await api('/applications/' + application._id + '/verification/' + name, { method: 'POST', body: { requestId: consent.requestId, ...(name === 'confirm' ? { code, accepted, termsDigest: consent.termsDigest } : {}) } });
      setMessage(result.message);
      if (name === 'send') { setUntil(Date.now() + 60000); setCode(''); }
      else { setCode(''); onRefresh(); }
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  return <section className="panel table-panel"><PanelHeading title={i18n.t("Application verification")} subtitle={i18n.t('Consent status')+': '+i18n.t(consent.state)} /><ConsentTerms terms={consent.terms} /><p className="muted-copy">This is a demonstration of financial application consent, not an actual financial agreement or disbursement.</p>{error && <div className="alert alert-error" role="alert">{t(error)}</div>}{message && <div className="alert alert-success" role="status">{t(message)}</div>}{consent.state === 'Pending' && application.status === 'Bank Review' && <div className="form-stack"><label><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} /> {t("I have reviewed and accept the displayed application terms.")}</label><button className="button button-outline" disabled={busy || !accepted || remaining > 0} onClick={() => action('send')}>{remaining ? t("Resend in")+" " + remaining + 's' : t("Send email OTP")}</button><label>{t("Six-digit OTP")}<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g, ''))} /></label><button className="button button-primary" disabled={busy || !accepted || code.length !== 6} onClick={() => action('confirm')}>{t("Confirm application")}</button><button className="button button-outline" disabled={busy} onClick={() => { if (window.confirm(t("Decline these application terms?"))) action('decline'); }}>{t("Decline application")}</button></div>}</section>;
}

function UserApplicationDetail({ id, onBack }) {
  const [application, setApplication] = useState(null);
  const [error, setError] = useState('');
  const [files, setFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    api(`/applications/${id}`).then(({ data }) => setApplication(data)).catch((requestError) => setError(requestError.message));
  }, [id, reload]);
  const uploadDocuments = async (event) => {
    event.preventDefault();
    if (!files.length) return;
    setUploading(true); setError('');
    const body = new FormData();
    files.forEach((file) => body.append('documents', file));
    try {
      await api(`/applications/${id}/documents`, { method: 'POST', body });
      setFiles([]);
      setReload((value) => value + 1);
    } catch (requestError) { setError(requestError.message); }
    finally { setUploading(false); }
  };
  if (error && !application) return <div className="alert alert-error">{error}</div>;
  if (!application) return <div className="loading-line"><span />Loading application details…</div>;
  const needsDocuments = application.documents?.some((document) => ['Additional Required', 'Rejected'].includes(document.status));
  return <div className="dashboard-stack application-detail-workspace"><button className="text-button" onClick={onBack}>{i18n.t("← Back to applications")}</button><UserApplicationCard application={application} /><div className="application-detail-secondary"><ConsentPanel key={application.consent?.requestId || id} application={application} onRefresh={() => setReload(value => value + 1)} /><section className="panel table-panel"><PanelHeading title={i18n.t("Submitted documents")} subtitle={i18n.t("Documents are private to your account")} /><div className="document-list">{error && <div className="alert alert-error">{error}</div>}{application.documents?.map((doc) => <div className="document-card" key={doc._id}><div className="document-top"><span className="file-icon"><FileText size={17} /></span><span className="document-title"><b>{doc.originalName}</b><small>{formatDate(doc.uploadedAt)}</small></span><StatusBadge status={doc.status} /></div>{doc.reason && <p className="muted-copy">{doc.reason}</p>}<button className="text-button download-button" onClick={() => downloadDocument(application._id, doc._id, doc.originalName).catch((downloadError) => setError(downloadError.message))}><ArrowDownToLine size={14} />{i18n.t("Download document")}</button></div>)}{!application.documents?.length && <p className="muted-copy">No documents were attached.</p>}{needsDocuments && !['Rejected', 'Disbursed'].includes(application.status) && <form className="additional-doc-form" onSubmit={uploadDocuments}><label className="field-label">Upload requested documents<input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" multiple required onChange={(event) => setFiles([...event.target.files].slice(0, 5))} /></label><small className="muted-copy">PDF, JPG, PNG, or WebP · up to 5 files · max 5 MB each</small><button className="button button-primary button-small" disabled={uploading}>{uploading ? 'Uploading…' : 'Submit additional documents'}</button></form>}</div></section></div></div>;
}

function PanelHeading({ title, subtitle }) {
  useTranslation();
  return <div className="panel-heading"><div><h2>{i18n.t(title)}</h2><p>{subtitle?i18n.t(subtitle):subtitle}</p></div></div>;
}
function StatusBadge({ status }) {
  useTranslation();
  const className = String(status || 'unknown').toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
  return <span className={`status-badge status-${className}`}>{i18n.t(status)}</span>;
}
function EmptyState({ title, description }) {
  useTranslation();
  return <div className="empty-state"><span className="empty-icon"><FileText size={20} /></span><b>{i18n.t(title)}</b><p>{description?i18n.t(description):description}</p></div>;
}
function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('') || 'W';
}
function formatNumber(number) {
  return new Intl.NumberFormat('en-IN').format(number || 0);
}
function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function formatBytes(bytes = 0) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
function humanize(value) {
  return value.replace(/([A-Z])/g, ' $1').replace(/[_-]/g, ' ').replace(/^./, (letter) => letter.toUpperCase());
}

export default App;
