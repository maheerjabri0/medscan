import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { ApiError, medscanApi } from '../lib/api';
import type { User } from '../types/medscan';

interface AuthPageProps {
  onAuthenticated: (token: string, user: User) => void;
  onCancel?: () => void;
  notice?: string | null;
}

export function AuthPage({ onAuthenticated, onCancel, notice }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [institution, setInstitution] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const res = await medscanApi.login({ email, password });
        onAuthenticated(res.token, res.user);
      } else {
        const res = await medscanApi.register({
          email,
          password,
          full_name: fullName,
          institution,
        });
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach the server. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] grid lg:grid-cols-12 rounded-xl overflow-hidden border border-slate-200 bg-white items-stretch">
      {/* Left architectural radiology image panel */}
      <div className="relative lg:col-span-6 bg-[#0B192C] hidden lg:flex flex-col justify-between overflow-hidden min-h-[560px]">
        <img
          src="/src/assets/images/medscan_auth_visual_1797794738691.jpg"
          alt="Radiology workstation displaying chest radiograph in dark reading room"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-80"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#06101E]/95 via-[#0B192C]/45 to-[#06101E]/55"
          aria-hidden="true"
        />
        <div className="relative z-10 p-10">
          <p className="text-xs font-medium text-cyan-300 tracking-wide">
            Thoracic Imaging Research Platform
          </p>
          <h2 className="font-display text-3xl font-semibold text-white mt-3 leading-tight max-w-md [text-wrap:balance]">
            Transparent chest X-ray analysis built for research rigor.
          </h2>
        </div>

        <div className="relative z-10 p-10 space-y-4">
          <div className="border-t border-white/15 pt-5 space-y-3 text-sm text-slate-200">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                Private SQLite record storage with scrypt password hashing and per-account image
                isolation.
              </p>
            </div>
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                Uploaded radiographs are never used for model training without explicit opt-in
                consent.
              </p>
            </div>
          </div>
          <p className="text-xs text-slate-400">
            Educational prototype · Not for primary clinical diagnosis
          </p>
        </div>
      </div>

      {/* Right form panel */}
      <div className="lg:col-span-6 flex flex-col justify-center p-6 sm:p-10 lg:p-12 bg-white">
        <div className="w-full max-w-md mx-auto">
          <div className="mb-7">
            <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
              {mode === 'login' ? 'Sign in to MedScan AI' : 'Create researcher account'}
            </h1>
            <p className="text-sm text-slate-600 mt-1.5">
              {mode === 'login'
                ? 'Access your saved chest X-ray records, analysis pipeline, and settings.'
                : 'Register locally in SQLite to upload radiographs and manage your scan history.'}
            </p>
          </div>

          {notice ? (
            <div className="mb-5 rounded-lg border border-cyan-200 bg-cyan-50/70 px-3.5 py-2.5 text-xs text-cyan-950">
              {notice}
            </div>
          ) : null}

          {/* Mode segmented tabs */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 mb-6"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`py-2 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`py-2 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Account
            </button>
          </div>

          {error ? (
            <div
              role="alert"
              className="mb-5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              {error}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' ? (
              <>
                <div>
                  <label
                    htmlFor="auth-fullname"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Full name
                  </label>
                  <input
                    id="auth-fullname"
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Dr. Sarah Chen"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="auth-institution"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Institution or lab (optional)
                  </label>
                  <input
                    id="auth-institution"
                    type="text"
                    value={institution}
                    onChange={(e) => setInstitution(e.target.value)}
                    placeholder="Thoracic Imaging Research Group"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
                  />
                </div>
              </>
            ) : null}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="researcher@institution.edu"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full h-10 pl-3 pr-10 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-lg bg-[#0B192C] hover:bg-[#132842] disabled:bg-slate-400 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2 mt-2"
            >
              <span>
                {submitting
                  ? mode === 'login'
                    ? 'Signing in...'
                    : 'Creating account...'
                  : mode === 'login'
                    ? 'Sign In'
                    : 'Create Account'}
              </span>
              {!submitting ? <ArrowRight className="w-4 h-4" aria-hidden="true" /> : null}
            </button>
          </form>

          <p className="text-xs text-slate-500 mt-6 leading-relaxed">
            Session tokens are kept strictly in browser memory for privacy and never persisted to
            localStorage. Passwords are stored exclusively as salted scrypt hashes in SQLite.
          </p>

          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="mt-4 text-xs font-medium text-cyan-700 hover:text-cyan-800"
            >
              Return to dashboard overview
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
