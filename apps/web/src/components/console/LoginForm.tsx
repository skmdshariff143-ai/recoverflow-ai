'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ArrowRight, LockKeyhole, Workflow, FlaskConical, LoaderCircle } from 'lucide-react';
import { SkipLink } from '../shared/SkipLink';
import { api } from './WorkspaceProvider';

export function LoginForm({ mode }: { mode: string }) {
  const router = useRouter();
  const demo = mode === 'DEMO' || mode === 'TEST';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function signIn(body: object) {
    if (busy) return;
    setBusy(true); setError('');
    try { await api('/api/auth/session', { method: 'POST', body: JSON.stringify(body) }); router.replace('/overview'); router.refresh(); }
    catch (err) { setError((err as Error).message); setBusy(false); }
  }
  const fieldProps = { 'aria-required': true, 'aria-invalid': Boolean(error), 'aria-describedby': error ? 'login-error' : undefined } as const;
  const busyClass = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-50';
  return <><SkipLink /><main id="main" tabIndex={-1} className="grid min-h-dvh bg-[#080b10] focus:outline-none lg:grid-cols-2">
    <div className="relative hidden flex-col justify-between overflow-hidden border-r border-slate-800 bg-[#080b10] p-14 lg:flex"><Link href="/" className="flex items-center gap-3 font-semibold"><Workflow aria-hidden="true" className="text-emerald-400"/>RecoverFlow AI</Link><div><p className="mb-6 text-xs font-semibold uppercase tracking-[.2em] text-emerald-400">EVERY RECOVERY HAS A REASON</p><p className="max-w-lg text-5xl font-semibold leading-tight tracking-tight">A clearer path<br/>from failed payment<br/>to recovered revenue.</p><p className="mt-7 max-w-md text-base leading-relaxed text-slate-400">Prioritize the right cases. Keep your team in control. Understand every decision.</p><div className="mt-10 flex gap-3">{['Explainable', 'Accountable', 'Measurable'].map((label) => <span key={label} className="rounded-full border border-slate-700 px-3 py-1.5 text-xs text-slate-300">{label}</span>)}</div></div><p className="text-xs text-slate-400">Built for thoughtful recovery operations.</p></div>
    <div className="flex items-center justify-center p-6"><div className="w-full max-w-sm"><Link href="/" className="mb-12 flex items-center gap-2 font-semibold lg:hidden"><Workflow aria-hidden="true" className="text-emerald-400"/>RecoverFlow AI</Link><span className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0f172a] px-3 py-2 text-xs text-slate-300"><LockKeyhole size={14} aria-hidden="true"/>{mode} environment</span><h1 className="mt-6 text-3xl font-semibold tracking-tight">Welcome to your workspace</h1><p className="mt-3 text-sm leading-relaxed text-slate-400">{demo ? 'Explore the complete console with a demo identity and sample merchant data.' : 'Sign in with the operator credentials provisioned by your workspace administrator.'}</p>
    {error && <p id="login-error" role="alert" className="mt-5 rounded-lg border border-rose-400/20 bg-rose-400/10 p-3 text-sm text-rose-300">{error}</p>}
    {demo ? <div className="mt-8 space-y-4"><button className={`rf-button w-full ${busyClass}`} aria-disabled={busy} onClick={() => signIn({ method: 'demo', role: 'ADMIN' })}>{busy ? <LoaderCircle size={16} aria-hidden="true" className="animate-spin"/> : <FlaskConical size={16} aria-hidden="true"/>}Open demo workspace<ArrowRight size={16} aria-hidden="true"/></button><p className="text-center text-xs leading-relaxed text-slate-400">No credentials required. Demo roles are available inside the console. External provider actions are disabled.</p><Link href="/demo" prefetch={false} className="block pt-4 text-center text-sm text-slate-300 hover:text-emerald-300">Explore the benchmark lab →</Link></div> : <form className="mt-8 space-y-5" onSubmit={(event) => { event.preventDefault(); if (busy) return; const form = new FormData(event.currentTarget); signIn({ method: 'password', email: form.get('email'), password: form.get('password'), organization: form.get('organization') }); }}><div><label htmlFor="workspace" className="mb-2 block text-xs font-medium text-slate-300">Workspace slug <span className="font-normal text-slate-300">(required)</span></label><input id="workspace" name="organization" autoComplete="organization" placeholder="your-company" className="rf-input" required {...fieldProps} maxLength={100}/></div><div><label htmlFor="email" className="mb-2 block text-xs font-medium text-slate-300">Work email <span className="font-normal text-slate-300">(required)</span></label><input id="email" name="email" type="email" autoComplete="username" className="rf-input" required {...fieldProps} maxLength={254}/></div><div><label htmlFor="password" className="mb-2 block text-xs font-medium text-slate-300">Password <span className="font-normal text-slate-300">(required)</span></label><input id="password" name="password" type="password" autoComplete="current-password" className="rf-input" required {...fieldProps} maxLength={256}/></div><button aria-disabled={busy} className={`rf-button w-full ${busyClass}`}>{busy ? 'Signing in…' : 'Sign in'}<ArrowRight size={16} aria-hidden="true"/></button><p className="text-xs leading-relaxed text-slate-400">Need access? Ask your administrator to provision your account. Demo identities cannot sign in here.</p></form>}
    <div className="mt-10 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400"><span>Sessions expire after 8 hours.</span><div className="flex items-center gap-4"><Link href="/" className="text-slate-300 hover:underline">Home</Link><Link href="/privacy" className="text-slate-300 hover:underline">Privacy</Link><Link href="/terms" className="text-slate-300 hover:underline">Terms</Link></div></div></div></div>
  </main></>;
}


