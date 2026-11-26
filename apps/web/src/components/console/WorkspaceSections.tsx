'use client';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Activity, ArrowUpRight, Check, Copy, KeyRound, RefreshCw, ShieldCheck, Zap } from 'lucide-react';
import { api, useWorkspace } from './WorkspaceProvider';
import { Empty, PageTitle, SourceNote, Status } from './ui';
import { CaseRows } from './CaseTable';

export function AuditPage() {
  const { data } = useWorkspace();
  const [result, setResult] = useState<{ valid: boolean; totalEvents: number; scope: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function verify() { setBusy(true); setError(''); try { setResult(await api('/api/console/audit', { method: 'POST', body: '{}' })); } catch (err) { setError((err as Error).message); } finally { setBusy(false); } }
  return <div className="space-y-6"><PageTitle eyebrow="ACCOUNTABILITY" title="Audit ledger" description="Inspect recorded operator decisions and verify the merchant’s stored hash chain." action={<button className="rf-button" disabled={busy} onClick={verify}><ShieldCheck size={16}/>{busy ? 'Verifying…' : 'Verify ledger'}</button>}/><SourceNote source={data.source}/>{result && <div role="status" className="rf-panel p-5"><Status value={result.totalEvents === 0 ? 'EMPTY_LEDGER' : result.valid ? 'VERIFIED' : 'FAILED'}/><p className="mt-3 text-sm text-slate-300">{result.totalEvents === 0 ? 'There are no events to verify yet.' : `${result.totalEvents} events checked. ${result.valid ? 'All checked hashes link correctly.' : 'Integrity check failed. Investigate before relying on this ledger.'}`}</p><p className="mt-2 text-xs text-slate-400">{result.scope}</p></div>}{error && <p role="alert" className="text-rose-300">{error}</p>}{data.audit.length ? <div className="rf-panel divide-y divide-slate-800">{data.audit.map((event) => <article key={event.id} className="p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-medium">{event.action.replaceAll('_', ' ')}</h2><span className="text-xs text-slate-400">{new Date(event.createdAt).toLocaleString()}</span></div><p className="mt-2 text-xs text-slate-400">{event.actor} · {event.entityId}</p>{event.reason && <p className="mt-3 text-sm text-slate-300">{event.reason}</p>}<p className="mt-3 break-all font-mono text-[10px] text-slate-400">SHA-256 {event.hash}</p></article>)}</div> : <Empty title="Your audit trail starts here" description="Record a case review to create an attributable ledger event. The console never invents audit records." href="/recovery/approvals" linkLabel="Open approval inbox"/>}</div>;
}

type Readiness = { data: { mode: string; status: string; timestamp: string; subsystems: Record<string, { status: string; latencyMs?: number }> } };
export function OperationsPage() {
  const { data } = useWorkspace();
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function check() { setBusy(true); setError(''); try { const response = await fetch('/api/ready', { cache: 'no-store' }); setReadiness(await response.json()); } catch { setError('Unable to reach the readiness service.'); } finally { setBusy(false); } }
  useEffect(() => { const controller = new AbortController(); fetch('/api/ready', { signal: controller.signal, cache: 'no-store' }).then((response) => response.json()).then(setReadiness).catch(() => { if (!controller.signal.aborted) setError('Unable to reach readiness service.'); }); return () => controller.abort(); }, []);
  return <div className="space-y-6"><PageTitle eyebrow="SYSTEM OPERATIONS" title="Service health" description="Connection checks from this running deployment. Configuration alone does not prove provider availability." action={<button className="rf-button-secondary" onClick={check} disabled={busy}><RefreshCw size={15} className={busy ? 'animate-spin' : ''}/>Run checks</button>}/>{error && <p role="alert" className="text-rose-300">{error}</p>}<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(readiness?.data.subsystems || {}).map(([name, subsystem]) => <div key={name} className="rf-panel p-6"><Activity size={19} className="text-slate-400"/><h2 className="my-4 text-sm font-medium capitalize">{name}</h2><Status value={subsystem.status}/>{subsystem.latencyMs !== undefined && <p className="mt-4 text-xs text-slate-400">Probe latency: {subsystem.latencyMs} ms</p>}</div>)}</div><div className="rf-panel p-6"><h2 className="text-sm font-semibold">Deployment boundaries</h2><p className="mt-3 text-sm leading-relaxed text-slate-400">{data.source === 'DEMO' ? data.persistence === 'POSTGRESQL' ? 'This hosted demo uses a separate PostgreSQL database. Sample sessions, policies, and reviews persist across serverless requests. External provider actions remain disabled.' : 'This deployment uses in-process sample data. PostgreSQL and Redis are not required. Demo records and changes reset with the server.' : 'The console uses PostgreSQL and checks Redis connectivity. Legacy provider ingestion and dispatch endpoints are held closed until tenant-scoped activation is complete.'}</p><p className="mt-4 text-xs text-slate-400">{readiness ? `Last probe: ${new Date(readiness.data.timestamp).toLocaleString()}` : 'Running initial probe…'}. Worker throughput, queue latency, and provider delivery are not inferred by these checks.</p></div></div>;
}

export function IntegrationsPage() {
  const { data } = useWorkspace();
  const getWebhookPath = (name: string) => {
    switch (name.toLowerCase()) {
      case 'razorpay': return '/api/webhooks/razorpay';
      case 'shopify': return '/api/webhooks/shopify/checkouts';
      case 'whatsapp': return '/api/webhooks/whatsapp';
      case 'stripe': return '/api/webhooks/stripe';
      default: return null;
    }
  };
  return (
    <div className="space-y-6">
      <PageTitle eyebrow="CONNECTIONS" title="Your commerce stack" description="Inspect configured provider credentials and the prerequisites for activating real traffic." />
      <SourceNote source={data.source} />
      <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-4 text-sm leading-relaxed text-amber-200">
        {data.source === 'DEMO'
          ? 'Demo mode is isolated. Connecting real providers requires a separate sandbox or live deployment.'
          : 'Provider activation is active. Inbound webhook routes enforce cryptographic HMAC signatures and tenant-scoped validation.'}
      </div>
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {data.integrations.map((integration) => {
          const webhook = getWebhookPath(integration.name);
          return (
            <article key={integration.name} className="rf-panel p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="rounded-xl border border-slate-700 bg-slate-800 p-3">
                    <Zap size={20} className={integration.configured ? 'text-emerald-400' : 'text-slate-400'} />
                  </span>
                  <Status value={integration.configured ? 'CONFIGURED' : 'NOT_CONFIGURED'} />
                </div>
                <h2 className="mt-5 text-lg font-semibold text-white">{integration.name}</h2>
                <p className="mt-2 text-sm text-slate-400">{integration.detail}</p>
              </div>
              <details className="mt-5 border-t border-slate-800 pt-4 text-xs text-slate-400">
                <summary className="cursor-pointer font-medium text-slate-300 hover:text-emerald-300 transition-colors">
                  Connection requirements
                </summary>
                <div className="mt-3 space-y-2 leading-relaxed">
                  <p>Provision credentials on the server, bind the integration to this merchant, and validate signed webhook delivery. Secrets are never exposed to the client.</p>
                  {webhook && (
                    <div className="rounded bg-slate-900/80 p-2 font-mono text-[11px] text-slate-300 border border-slate-800 break-all">
                      <span className="text-slate-400 block text-[10px] uppercase font-sans mb-0.5">Webhook Ingestion Route:</span>
                      {webhook}
                    </div>
                  )}
                </div>
              </details>
            </article>
          );
        })}
      </div>
      <Link href="/operations" className="inline-flex items-center gap-2 text-sm text-emerald-300 hover:text-emerald-200 transition-colors">
        Check infrastructure health
        <ArrowUpRight size={15} />
      </Link>
    </div>
  );
}

export function CommunicationsPage() {
  const { data } = useWorkspace();
  const [channel, setChannel] = useState('all');
  const entries = data.messages.filter((message) => channel === 'all' || message.channel === channel);
  return <div className="space-y-6"><PageTitle eyebrow="CUSTOMER EXPERIENCE" title="Communications" description="Recorded conversations and delivery status for the active merchant." action={<select aria-label="Filter message channel" className="rf-input w-auto" value={channel} onChange={(event) => setChannel(event.target.value)}><option value="all">All channels</option><option>WHATSAPP</option><option>EMAIL</option></select>}/><SourceNote source={data.source}/>{entries.length ? <div className="space-y-3">{entries.map((message) => <article className="rf-panel p-5" key={message.id}><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[10px] font-semibold tracking-wider text-slate-400">{message.channel} · {message.direction}</p><Status value={message.status}/></div><p className="mt-4 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-300">{message.content}</p><p className="mt-4 text-[10px] text-slate-400">{new Date(message.createdAt).toLocaleString()}</p></article>)}</div> : <Empty title="No recorded messages" description="Messages from connected channels appear here after ingestion."/>}</div>;
}

export function CustomersPage() {
  const { data } = useWorkspace();
  const customers = Array.from(new Set(data.cases.map((entry) => entry.customer)));
  return <div className="space-y-6"><PageTitle eyebrow="RELATIONSHIPS" title="Customer recovery profiles" description="Masked customer references from loaded cases. References are grouped as displayed and are not a unique customer count."/><SourceNote source={data.source}/><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{customers.map((customer) => { const cases = data.cases.filter((entry) => entry.customer === customer); return <article key={customer} className="rf-panel p-5"><h2 className="text-sm font-medium">{customer}</h2><p className="mt-2 text-xs text-slate-400">{cases.length} cases · {cases.filter((entry) => entry.status === 'RECOVERED').length} marked recovered</p><Link href={`/recovery/cases/${cases[0].id}`} className="mt-5 inline-flex items-center gap-2 text-xs text-emerald-300">Inspect latest case<ArrowUpRight size={14}/></Link></article>; })}</div>{!customers.length && <Empty title="No customer references yet" description="Customer references appear with ingested recovery cases."/>}</div>;
}

export function PaymentsPage() {
  const { data } = useWorkspace();
  return <div className="space-y-6"><PageTitle eyebrow="COMMERCE" title="Payment recovery records" description="Original payment amounts and recorded recovery states. This view is not a settlement ledger."/><SourceNote source={data.source}/><div className="rf-panel overflow-hidden">{data.cases.length ? <CaseRows cases={data.cases}/> : <Empty description="No payment recovery records have been ingested."/>}</div></div>;
}

export function SettingsPage() {
  const { data } = useWorkspace();
  return <div className="space-y-6"><PageTitle eyebrow="WORKSPACE" title="Organization settings" description="The authenticated workspace and its operating environment."/><div className="rf-panel max-w-3xl divide-y divide-slate-800 px-6">{[['Merchant', data.merchant.name], ['Store domain', data.merchant.domain], ['Workspace', data.session.organizationSlug], ['Runtime mode', data.mode], ['Session expires', new Date(data.session.expiresAt).toLocaleString()], ['Financial storage', 'Integer minor units, grouped by currency'], ['Persistence', data.persistence === 'MEMORY' ? 'In-memory demo, reset on server restart' : data.source === 'DEMO' ? 'PostgreSQL · isolated demo' : 'PostgreSQL']].map(([label, value]) => <div key={label} className="flex flex-wrap justify-between gap-3 py-5 text-sm"><span className="text-slate-400">{label}</span><span className="break-all text-slate-200">{value}</span></div>)}</div><Link href="/policies" className="rf-button-secondary">Edit merchant communication policy<ArrowUpRight size={15}/></Link></div>;
}

export function TeamPage() {
  const { data } = useWorkspace();
  return <div className="space-y-6"><PageTitle eyebrow="ACCESS CONTROL" title="Team & permissions" description="Your authenticated identity and available workspace roles."/><div className="rf-panel p-6"><div className="flex items-center gap-4"><span className="rounded-xl bg-emerald-400/10 p-3"><KeyRound className="text-emerald-400" size={21}/></span><div><h2 className="font-semibold">{data.session.name}</h2><p className="mt-1 text-sm text-slate-400">{data.session.email}</p></div><div className="ml-auto"><Status value={data.session.role}/></div></div><p className="mt-5 text-xs text-slate-400">{data.source === 'DEMO' ? 'Use the header’s demo role selector to exercise permissions. Each role is a different signed identity.' : 'Accounts are provisioned by the deployment administrator. Your role and merchant assignment are checked against current database membership on each API request.'}</p></div><div className="rf-panel overflow-x-auto"><table className="w-full min-w-[550px] text-left text-sm"><thead className="border-b border-slate-800 text-xs text-slate-400"><tr><th className="p-4">Role</th><th>Review cases</th><th>Edit policy</th><th>Export</th></tr></thead><tbody>{[['Owner / Admin', true, true, true], ['Recovery manager', true, true, true], ['Analyst', false, false, true], ['Viewer / Support', false, false, false]].map(([role, review, policy, exportAllowed]) => <tr className="border-b border-slate-800/60" key={String(role)}><td className="p-4 text-slate-300">{role}</td>{[review, policy, exportAllowed].map((allowed, index) => <td key={index} className="text-slate-400">{allowed ? 'Allowed' : 'Read only'}</td>)}</tr>)}</tbody></table></div></div>;
}

export function DevelopersPage() {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const origin = useSyncExternalStore(() => () => {}, () => window.location.origin, () => 'http://localhost:3000');
  const example = `curl --fail ${origin}/api/ready`;
  return <div className="space-y-6"><PageTitle eyebrow="DEVELOPER RESOURCES" title="Workspace API" description="Session-authenticated endpoints with tenant scoping, origin checks, and explicit response errors."/><div className="rf-panel overflow-hidden">{[['GET', '/api/console', 'Merchant snapshot; maximum 500 cases'], ['GET', '/api/console/cases/:id', 'Tenant-scoped case detail'], ['POST', '/api/console/review', 'Independent reviewer decision'], ['PATCH', '/api/console/settings', 'Validated communication policy'], ['GET', '/api/console/export', 'CSV with integer amounts and provenance'], ['POST', '/api/console/audit', 'Verify stored hash chain'], ['GET', '/api/ready', 'Public infrastructure readiness']].map(([method, path, description]) => <div key={path} className="flex flex-wrap items-center gap-4 border-b border-slate-800 p-4 text-xs"><span className="w-12 font-mono text-emerald-300">{method}</span><code className="min-w-0 break-all text-slate-200">{path}</code><span className="text-slate-400 md:ml-auto">{description}</span></div>)}</div><div className="rf-panel p-6"><div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Check readiness locally</h2><button className="rf-button-secondary px-3" aria-label={copied ? 'Copied readiness command' : 'Copy readiness command'} onClick={async () => { try { await navigator.clipboard.writeText(example); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setError('Clipboard unavailable. Select and copy the command below.'); } }}>{copied ? <Check size={15}/> : <Copy size={15}/>}{copied ? 'Copied' : 'Copy'}</button><span role="status" aria-live="polite" className="sr-only">{copied ? 'Command copied to clipboard' : ''}</span></div><pre className="mt-4 overflow-x-auto rounded-lg bg-slate-950 p-4 text-xs text-slate-300"><code>{example}</code></pre>{error && <p role="status" className="mt-3 text-xs text-slate-400">{error}</p>}<p className="mt-4 text-xs leading-relaxed text-slate-400">Mutations require a valid session and same-origin browser request. Error statuses: 401 unauthenticated, 403 forbidden, 404 missing case, 409 conflicting review, 429 sign-in rate limit, 503 unavailable infrastructure.</p></div></div>;
}

export function FeatureBoundary({ title, description }: { title: string; description: string }) {
  const { data } = useWorkspace();
  return <div className="space-y-6"><PageTitle eyebrow="COMMERCE & LABS" title={title} description={description}/><Empty title={data.source === 'DEMO' ? 'Explore this workflow in the benchmark lab' : 'Provider activation required'} description={data.source === 'DEMO' ? 'The isolated lab includes synthetic recovery scenarios, payment promises, model calibration, and replay evaluation. Results are explicitly simulated.' : 'This workflow is not connected to a tenant-scoped provider in this deployment. Configure and validate the integration before enabling live activity.'} href={data.source === 'DEMO' ? '/demo' : '/integrations'} linkLabel={data.source === 'DEMO' ? 'Open benchmark lab' : 'Review integration requirements'}/></div>;
}

