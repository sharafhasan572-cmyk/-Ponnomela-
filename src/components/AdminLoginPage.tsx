import { ArrowLeft, Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Language, User } from '../types';
import { apiFetch, setAuthToken } from '../utils/api';

interface AdminLoginPageProps {
  lang: Language;
  initialMode?: 'login' | 'reset';
  onLoginSuccess: (user: User) => void;
  onBackToStore: () => void;
  onNavigate?: (path: string) => void;
}

interface AdminStatus {
  envPasscodeConfigured: boolean;
  ownerClaimed: boolean;
  recoveryKeyConfigured: boolean;
}

export function AdminLoginPage({
  lang,
  initialMode = 'login',
  onLoginSuccess,
  onBackToStore,
  onNavigate,
}: AdminLoginPageProps) {
  const [statusLoading, setStatusLoading] = useState(true);
  const [adminStatus, setAdminStatus] = useState<AdminStatus>({
    envPasscodeConfigured: false,
    ownerClaimed: true,
    recoveryKeyConfigured: false,
  });

  const [mode, setMode] = useState<'login' | 'reset'>(initialMode);

  // Form states — intentionally blank; never hardcode or prefill admin credentials
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Reset password states
  const [resetMethod, setResetMethod] = useState<'token' | 'recoveryKey'>('token');
  const [resetToken, setResetToken] = useState('');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [resetRequestSentMsg, setResetRequestSentMsg] = useState('');
  const [resetSuccessMsg, setResetSuccessMsg] = useState('');

  const [authErr, setAuthErr] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    let active = true;
    setStatusLoading(true);
    apiFetch<AdminStatus>('/api/admin/status')
      .then((res) => {
        if (active) setAdminStatus(res);
      })
      .catch(() => {
        if (active) setAuthErr('Unable to verify admin setup status. Please try again.');
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const isFirstRunSetup = !statusLoading && !adminStatus.envPasscodeConfigured && !adminStatus.ownerClaimed;

  const switchMode = (next: 'login' | 'reset') => {
    setMode(next);
    setAuthErr('');
    setResetSuccessMsg('');
    setPassword('');
    setConfirmPassword('');
    if (onNavigate) {
      onNavigate(next === 'reset' ? '/admin/reset-password' : '/admin/login');
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErr('');
    if (password !== confirmPassword) {
      setAuthErr(lang === 'bn' ? 'পাসওয়ার্ড দুটি মিলছে না।' : 'Passwords do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/admin/claim', {
        method: 'POST',
        body: JSON.stringify({
          full_name: fullName,
          email,
          password,
        }),
      });
      setAuthToken(res.token);
      setPassword('');
      setConfirmPassword('');
      onLoginSuccess(res.user);
    } catch (err: any) {
      setAuthErr(err.message || 'Unable to set up admin account.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErr('');
    setResetSuccessMsg('');
    setAuthBusy(true);
    try {
      const res = await apiFetch<{ token: string; user: User }>('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAuthToken(res.token);
      setPassword('');
      onLoginSuccess(res.user);
    } catch (err: any) {
      setAuthErr(err.message || 'Invalid admin email or password.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRequestResetToken = async () => {
    setAuthErr('');
    setResetRequestSentMsg('');
    setResetSuccessMsg('');
    if (!email.trim()) {
      setAuthErr('Enter your admin email address first to generate a reset token.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/admin/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setResetRequestSentMsg(res.message);
    } catch (err: any) {
      setAuthErr(err.message || 'Unable to request password reset.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErr('');
    setResetSuccessMsg('');
    if (password !== confirmPassword) {
      setAuthErr('New password and confirmation do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/admin/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          email,
          token: resetMethod === 'token' ? resetToken : '',
          recoveryKey: resetMethod === 'recoveryKey' ? recoveryKey : '',
          newPassword: password,
        }),
      });
      setResetToken('');
      setRecoveryKey('');
      setPassword('');
      setConfirmPassword('');
      setResetRequestSentMsg('');
      setResetSuccessMsg(res.message);
      setMode('login');
      if (onNavigate) onNavigate('/admin/login');
    } catch (err: any) {
      setAuthErr(err.message || 'Password reset failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F9] text-[#1B1619]">
      {/* Clean Single-Row Admin Auth Header */}
      <header className="bg-white border-b border-[#1B1619]/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBackToStore}
            className="text-lg sm:text-xl font-bold tracking-tight text-[#1B1619] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="text-[#D94F86]">পণ্য মেলা</span>
            <span className="text-[#D4AF37] mx-1.5">·</span>
            <span className="font-display italic font-semibold">Ponnomela</span>
          </button>

          <button
            type="button"
            onClick={onBackToStore}
            className="px-3.5 py-2 rounded-lg border border-[#1B1619]/15 bg-white hover:border-[#D94F86] hover:text-[#D94F86] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'স্টোরফ্রন্টে ফিরুন' : 'Back to Storefront'}</span>
          </button>
        </div>
      </header>

      {/* Main Centered Admin Authentication Container */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-md bg-white border border-[#1B1619]/10 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-6 py-5 bg-[#1B1619] text-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                {mode === 'reset' ? (
                  <KeyRound className="w-4 h-4 text-[#D4AF37]" />
                ) : (
                  <Lock className="w-4 h-4 text-[#D4AF37]" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-white/70 truncate">
                  Ponnomela Administration
                </p>
                <h1 className="text-base font-bold truncate">
                  {isFirstRunSetup
                    ? 'Initial Admin Setup'
                    : mode === 'reset'
                      ? 'Reset Admin Password'
                      : 'Admin Sign In'}
                </h1>
              </div>
            </div>
            <ShieldCheck className="w-5 h-5 text-[#D94F86] shrink-0" />
          </div>

          <div className="p-6 space-y-5">
            {statusLoading ? (
              <div className="py-10 text-center space-y-2">
                <div className="w-6 h-6 border-2 border-[#D94F86] border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs text-[#1B1619]/60">Checking authentication configuration...</p>
              </div>
            ) : isFirstRunSetup ? (
              <form onSubmit={handleClaimAdmin} className="space-y-4">
                <div className="p-3 rounded-lg bg-[#FDF2F6] border border-[#D94F86]/20 text-xs text-[#1B1619]/80 leading-relaxed">
                  First-run setup: Create the administrator account to manage products, inventory, orders, and customers. Credentials are stored hashed on the server.
                </div>

                <div>
                  <label htmlFor="claim-name" className="block text-xs font-semibold mb-1.5">
                    Administrator Full Name
                  </label>
                  <input
                    id="claim-name"
                    required
                    minLength={2}
                    maxLength={100}
                    autoComplete="name"
                    placeholder="Store Administrator"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#D94F86]"
                  />
                </div>

                <div>
                  <label htmlFor="claim-email" className="block text-xs font-semibold mb-1.5">
                    Admin Email Address
                  </label>
                  <input
                    id="claim-email"
                    required
                    type="email"
                    autoComplete="username"
                    placeholder="admin@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#D94F86]"
                  />
                </div>

                <div>
                  <label htmlFor="claim-password" className="block text-xs font-semibold mb-1.5">
                    Choose Strong Password
                  </label>
                  <div className="relative">
                    <input
                      id="claim-password"
                      required
                      minLength={8}
                      maxLength={128}
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Minimum 8 characters (letters + numbers)"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-lg border border-[#1B1619]/15 pl-3.5 pr-10 py-2.5 text-sm focus:outline-none focus:border-[#D94F86]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#1B1619]/50 hover:text-[#1B1619] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="claim-confirm" className="block text-xs font-semibold mb-1.5">
                    Confirm Password
                  </label>
                  <input
                    id="claim-confirm"
                    required
                    minLength={8}
                    maxLength={128}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Re-enter password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#D94F86]"
                  />
                </div>

                {authErr && (
                  <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {authErr}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full py-3 rounded-lg bg-[#D94F86] text-white text-sm font-semibold hover:bg-[#B83A6D] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {authBusy ? 'Creating Admin Account...' : 'Complete Admin Setup'}
                </button>
              </form>
            ) : mode === 'reset' ? (
              <div className="space-y-4">
                {adminStatus.envPasscodeConfigured ? (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-[#FAF8F9] border border-[#1B1619]/10 text-xs text-[#1B1619]/80 space-y-2 leading-relaxed">
                      <p className="font-bold text-[#1B1619]">Environment-Managed Admin Password Active</p>
                      <p>
                        This server has <code className="font-mono bg-white px-1 py-0.5 rounded border border-[#1B1619]/10">ADMIN_PASSWORD</code> configured in environment Secrets. For security, passwords enforced by environment secrets cannot be overwritten from the browser.
                      </p>
                      <p>
                        To reset or rotate it, update <code className="font-mono bg-white px-1 py-0.5 rounded border border-[#1B1619]/10">ADMIN_PASSWORD</code> in your AI Studio Secrets or Cloud Run environment variables.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="w-full py-2.5 rounded-lg bg-[#1B1619] text-white text-xs font-semibold hover:bg-[#D94F86] transition-colors cursor-pointer"
                    >
                      Return to Admin Sign In
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleResetPassword} className="space-y-4">
                    <p className="text-xs text-[#1B1619]/70 leading-relaxed">
                      Request a time-limited one-time reset token (written to your private server logs) or verify using your server Recovery Key.
                    </p>

                    <div>
                      <label htmlFor="reset-email" className="block text-xs font-semibold mb-1.5">
                        Admin Email Address
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="reset-email"
                          required
                          type="email"
                          autoComplete="username"
                          placeholder="admin@example.com"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="flex-1 rounded-lg border border-[#1B1619]/15 px-3.5 py-2 text-sm focus:outline-none focus:border-[#D94F86]"
                        />
                        {resetMethod === 'token' && (
                          <button
                            type="button"
                            disabled={authBusy}
                            onClick={handleRequestResetToken}
                            className="px-3 py-2 rounded-lg border border-[#1B1619]/20 bg-[#FAF8F9] hover:border-[#D94F86] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Generate Token
                          </button>
                        )}
                      </div>
                    </div>

                    {resetRequestSentMsg && (
                      <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 leading-relaxed">
                        {resetRequestSentMsg}
                      </div>
                    )}

                    {adminStatus.recoveryKeyConfigured && (
                      <div className="flex items-center gap-1 p-1 rounded-lg bg-[#FAF8F9] border border-[#1B1619]/10">
                        <button
                          type="button"
                          onClick={() => setResetMethod('token')}
                          className={`flex-1 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                            resetMethod === 'token' ? 'bg-white text-[#1B1619] shadow-xs' : 'text-[#1B1619]/60'
                          }`}
                        >
                          Server Reset Token
                        </button>
                        <button
                          type="button"
                          onClick={() => setResetMethod('recoveryKey')}
                          className={`flex-1 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                            resetMethod === 'recoveryKey' ? 'bg-white text-[#1B1619] shadow-xs' : 'text-[#1B1619]/60'
                          }`}
                        >
                          Recovery Key
                        </button>
                      </div>
                    )}

                    {resetMethod === 'token' ? (
                      <div>
                        <label htmlFor="reset-token" className="block text-xs font-semibold mb-1.5">
                          One-Time Reset Token (from Server Logs)
                        </label>
                        <input
                          id="reset-token"
                          required
                          type="text"
                          placeholder="Paste 48-character token from server logs"
                          value={resetToken}
                          onChange={(e) => setResetToken(e.target.value)}
                          className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-xs font-mono focus:outline-none focus:border-[#D94F86]"
                        />
                      </div>
                    ) : (
                      <div>
                        <label htmlFor="recovery-key" className="block text-xs font-semibold mb-1.5">
                          Server Recovery Key
                        </label>
                        <input
                          id="recovery-key"
                          required
                          type="password"
                          placeholder="Enter configured ADMIN_RECOVERY_KEY"
                          value={recoveryKey}
                          onChange={(e) => setRecoveryKey(e.target.value)}
                          className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:border-[#D94F86]"
                        />
                      </div>
                    )}

                    <div>
                      <label htmlFor="reset-new-password" className="block text-xs font-semibold mb-1.5">
                        New Admin Password
                      </label>
                      <div className="relative">
                        <input
                          id="reset-new-password"
                          required
                          minLength={8}
                          maxLength={128}
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          placeholder="Min 8 chars, letters + numbers or symbols"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="w-full rounded-lg border border-[#1B1619]/15 pl-3.5 pr-10 py-2.5 text-sm focus:outline-none focus:border-[#D94F86]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#1B1619]/50 hover:text-[#1B1619] cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="reset-confirm-password" className="block text-xs font-semibold mb-1.5">
                        Confirm New Password
                      </label>
                      <input
                        id="reset-confirm-password"
                        required
                        minLength={8}
                        maxLength={128}
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="Re-enter new password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#D94F86]"
                      />
                    </div>

                    {authErr && (
                      <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                        {authErr}
                      </p>
                    )}

                    <div className="space-y-2">
                      <button
                        type="submit"
                        disabled={authBusy}
                        className="w-full py-3 rounded-lg bg-[#D94F86] text-white text-sm font-semibold hover:bg-[#B83A6D] disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        {authBusy ? 'Updating Password...' : 'Reset Admin Password'}
                      </button>
                      <button
                        type="button"
                        onClick={() => switchMode('login')}
                        className="w-full py-2 text-xs font-semibold text-[#1B1619]/70 hover:text-[#1B1619] cursor-pointer"
                      >
                        Back to Sign In
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : (
              <form onSubmit={handleAdminLogin} className="space-y-4">
                <p className="text-xs text-[#1B1619]/65 leading-relaxed">
                  Sign in with your administrator credentials to access Ponnomela products, inventory, orders, and customers.
                </p>

                {resetSuccessMsg && (
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                    {resetSuccessMsg}
                  </div>
                )}

                <div>
                  <label htmlFor="admin-login-email" className="block text-xs font-semibold mb-1.5">
                    Admin Email
                  </label>
                  <input
                    id="admin-login-email"
                    required
                    type="email"
                    autoComplete="username"
                    placeholder="admin@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-[#1B1619]/15 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#D94F86]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="admin-login-password" className="block text-xs font-semibold">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-xs font-semibold text-[#D94F86] hover:underline cursor-pointer"
                    >
                      Forgot / Reset Password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="admin-login-password"
                      required
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-lg border border-[#1B1619]/15 pl-3.5 pr-10 py-2.5 text-sm focus:outline-none focus:border-[#D94F86]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#1B1619]/50 hover:text-[#1B1619] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {authErr && (
                  <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {authErr}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full py-3 rounded-lg bg-[#1B1619] text-white text-sm font-semibold hover:bg-[#D94F86] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {authBusy ? 'Signing In...' : 'Sign In to Admin Dashboard'}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
