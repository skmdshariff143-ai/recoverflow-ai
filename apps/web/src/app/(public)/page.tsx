import type { Metadata } from 'next';
import Link from 'next/link';
import { SkipLink } from '@/components/shared/SkipLink';
import {
  AUTHOR_NAME,
  CONTACT_EMAIL,
  LAST_UPDATED,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_URL,
  SOURCE_URL,
  pageSocial,
  serializeJsonLd,
} from '@/lib/site';
import { ArrowDown, ArrowUpRight, Fingerprint, Layers3, ScanLine, ShieldCheck, Sparkles, Workflow } from 'lucide-react';

const PAGE_TITLE = 'RecoverFlow AI: failed payment recovery demo';
const PAGE_DESCRIPTION =
  'A demo of a failed-payment recovery console: case review, policy checks and an audit trail, with sample data. Built by Shaik Mahammad Shariff.';

export const metadata: Metadata = {
  title: { absolute: PAGE_TITLE },
  description: PAGE_DESCRIPTION,
  alternates: { canonical: '/' },
  ...pageSocial(PAGE_TITLE, PAGE_DESCRIPTION, '/'),
};

const structuredData = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      url: SITE_URL,
      name: SITE_NAME,
      description: SITE_DESCRIPTION,
      inLanguage: 'en',
    },
    {
      '@type': 'SoftwareApplication',
      '@id': `${SITE_URL}/#app`,
      name: SITE_NAME,
      description: SITE_DESCRIPTION,
      url: SITE_URL,
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
      author: { '@type': 'Person', name: AUTHOR_NAME },
    },
  ],
};

const evaluationPaths = [
  { href: '/demo?tour=1', label: 'Guided tour', text: 'Step-by-step highlights of the demo console.' },
  { href: '/demo?judge=1', label: 'Evaluator walkthrough', text: 'A one-page summary and demo script for reviewers.' },
  { href: '/demo?tamper=1', label: 'Tamper test', text: "Try to break the demo's safeguards in the replay view." },
];

const caseFlow = [
  { icon: ScanLine, title: 'Review the failure', text: 'Each case shows its decision history' },
  { icon: ShieldCheck, title: 'Check against policy', text: 'A second reviewer approves' },
  { icon: Fingerprint, title: 'Confirm the outcome', text: 'Recovery counts only after evidence is recorded' },
];

const features = [
  { icon: Layers3, title: 'Find and inspect cases', text: 'Browse cases and see amounts in their original currency.' },
  { icon: Sparkles, title: 'Compare estimates with outcomes', text: 'See model estimates next to recorded outcomes, with the data source shown.' },
  { icon: ShieldCheck, title: 'Review and audit', text: 'Require a second reviewer, record the reason, and read the audit trail.' },
];

const trustRows = [
  { area: 'Failed-payment data', status: 'Synthetic', text: 'Cases and benchmark sets are generated sample data, not merchant records.' },
  { area: 'Recovery outcomes', status: 'Simulated', text: 'Outcomes shown in the demo are simulated. None come from real customers.' },
  { area: 'Live payment recovery', status: 'Not enabled', text: 'Setting the environment to live does not start recovery jobs, payment actions or messages.' },
  { area: 'Scoring and policy checks', status: 'Runs in the demo', text: 'Scoring and policy rules run on the sample data.' },
  { area: 'Two-reviewer approval', status: 'Runs in the demo', text: 'Two different reviewers must approve with a reason. Approval changes eligibility, not payment success.' },
  { area: 'Audit log', status: 'Hash-chained', text: 'Entries are linked by SHA-256 hashes. The chain is not anchored to an outside system.' },
  { area: 'Payment provider', status: 'Test mode only', text: 'The Razorpay integration was exercised in test mode. Live keys are rejected.' },
  { area: 'Customers and case studies', status: 'None', text: 'This is a non-commercial demonstration project.' },
];

const inlineLink = 'underline underline-offset-2 hover:text-white';

function NewTabCue() {
  return (
    <>
      <span aria-hidden="true"> &#8599;</span>
      <span className="sr-only"> (opens in new tab)</span>
    </>
  );
}

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#080b10] text-slate-100">
      <SkipLink />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
      />
      <header className="mx-auto flex h-24 max-w-7xl items-center justify-between gap-4 px-6 lg:px-10">
        <Link href="/" className="flex items-center gap-3 text-base font-semibold tracking-tight">
          <span aria-hidden="true" className="rounded-xl bg-emerald-400 p-2 text-slate-950">
            <Workflow size={21} />
          </span>
          <span>RecoverFlow<span className="ml-1 text-emerald-400">AI</span></span>
        </Link>
        <nav aria-label="Main navigation" className="hidden items-center gap-8 text-sm text-slate-300 md:flex">
          <a href="#how-it-works" className="transition-colors hover:text-white">How it works</a>
          <a href="#built-for-control" className="transition-colors hover:text-white">Built for control</a>
          <Link href="/demo" prefetch={false} className="transition-colors hover:text-white">Demo</Link>
        </nav>
        <Link href="/login" className="rf-button-secondary">
          <span>Open workspace</span>
          <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </header>

      <main id="main" tabIndex={-1} className="focus:outline-none">
        <section className="mx-auto grid max-w-7xl items-center gap-14 px-6 pb-20 pt-12 lg:grid-cols-[1fr_1.05fr] lg:px-10 lg:pb-28 lg:pt-24">
          <div>
            <h1 className="text-balance text-[clamp(2rem,6vw,3.5rem)] font-semibold leading-[1.1] tracking-[-.04em]">
              Recover failed payments with a review step.
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-8 text-slate-300">
              A demo console for reviewing failed payments, checking them against policy, and keeping a record of every decision. It runs on sample data.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/demo" prefetch={false} className="rf-button px-6 py-3">Explore the demo</Link>
              <Link href="/login" className="rf-button-secondary px-5 py-3">Open the workspace</Link>
            </div>
            <p className="mt-4 text-sm text-slate-300">Sample data only. No account or API keys needed.</p>

            <div className="mt-10 max-w-lg">
              <h2 className="text-sm font-semibold text-white">Ways to evaluate it</h2>
              <ul className="mt-3 divide-y divide-slate-800 border-y border-slate-800 text-sm">
                {evaluationPaths.map((path) => (
                  <li key={path.href} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3">
                    <Link href={path.href} prefetch={false} className="font-medium text-emerald-300 underline underline-offset-2 hover:text-emerald-200">{path.label}</Link>
                    <span className="text-slate-300">{path.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <section
            aria-label="Illustrative preview of the case flow"
            className="mx-auto w-full max-w-2xl rounded-2xl border border-slate-700/70 bg-[#0c1422] lg:mx-0"
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <div aria-hidden="true" className="flex gap-1.5">{[1, 2, 3].map((n) => <span key={n} className="h-2 w-2 rounded-full bg-slate-700" />)}</div>
              <span className="text-xs text-slate-300">Illustrative preview</span>
              <Workflow aria-hidden="true" size={15} className="text-emerald-400" />
            </div>
            <div className="p-5 sm:p-7">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-slate-200">Case flow (illustrative)</p>
                <span className="rounded border border-violet-400/20 bg-violet-400/10 px-2 py-1 text-xs font-semibold text-violet-300">Sample data</span>
              </div>
              <ol className="mt-6 space-y-3">
                {caseFlow.map((step, i) => (
                  <li key={step.title}>
                    <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                      <div aria-hidden="true" className="rounded-lg bg-emerald-400/10 p-2 text-emerald-300">
                        <step.icon size={17} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-100">{step.title}</p>
                        <p className="mt-1 text-sm leading-relaxed text-slate-300">{step.text}</p>
                      </div>
                    </div>
                    {i < caseFlow.length - 1 && <ArrowDown aria-hidden="true" className="mx-auto mt-3 text-slate-400" size={13} />}
                  </li>
                ))}
              </ol>
              <p className="mt-6 flex items-center gap-2 border-t border-slate-800 pt-4 text-sm text-slate-300">
                <ShieldCheck aria-hidden="true" size={14} className="text-emerald-400" />
                The AI suggests. Policy rules decide.
              </p>
            </div>
          </section>
        </section>

        <section id="how-it-works" className="border-y border-slate-800/70 bg-slate-900/20">
          <div className="mx-auto max-w-7xl px-6 py-20 lg:px-10">
            <h2 className="text-3xl font-semibold tracking-tight">What the console does</h2>
            <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {features.map((feature) => (
                <article key={feature.title} className="border-t border-slate-700 pt-6">
                  <feature.icon aria-hidden="true" size={23} className="text-emerald-300" />
                  <h3 className="mt-5 text-lg font-medium">{feature.title}</h3>
                  <p className="mt-3 text-sm leading-6 text-slate-300">{feature.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="built-for-control" className="mx-auto max-w-7xl px-6 py-20 lg:px-10">
          <div className="max-w-5xl">
          <h2 className="text-3xl font-semibold tracking-tight">What is real and what is simulated</h2>
          <p className="mt-4 max-w-2xl text-base leading-7 text-slate-300">
            Everything in the demo runs on synthetic data. Live payment recovery is not enabled.
          </p>
          <div className="mt-8">
            <table className="block w-full text-left text-sm md:table">
              <caption className="sr-only">Which parts of RecoverFlow AI are real, simulated or not enabled</caption>
              <thead className="sr-only text-slate-300 md:not-sr-only md:table-header-group">
                <tr className="border-b border-slate-700">
                  <th scope="col" className="py-3 pr-4 font-semibold">Area</th>
                  <th scope="col" className="py-3 pr-4 font-semibold">Status</th>
                  <th scope="col" className="py-3 font-semibold">Detail</th>
                </tr>
              </thead>
              <tbody className="block divide-y divide-slate-800 md:table-row-group">
                {trustRows.map((row) => (
                  <tr key={row.area} className="block py-3 md:table-row md:py-0">
                    <th scope="row" className="block pr-4 text-left align-top font-medium text-white md:table-cell md:py-3">{row.area}</th>
                    <td className="block pr-4 align-top text-emerald-300 md:table-cell md:py-3">{row.status}</td>
                    <td className="mt-1 block align-top text-slate-300 md:table-cell md:py-3">{row.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm text-slate-300">
            <li>
              <a href={`${SOURCE_URL}/blob/main/SECURITY.md`} target="_blank" rel="noopener noreferrer" className={inlineLink}>
                SECURITY.md<NewTabCue />
              </a>
            </li>
            <li><a href={`mailto:${CONTACT_EMAIL}`} className={inlineLink}>{CONTACT_EMAIL}</a></li>
          </ul>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-800">
        <div className="mx-auto flex max-w-7xl flex-wrap items-start px-6 py-8 lg:px-10 justify-between gap-x-6 gap-y-3 text-sm text-slate-300">
          <div className="space-y-2">
            <p>Independent project by {AUTHOR_NAME}. Not an incorporated company.</p>
            <p>Contact: <a href={`mailto:${CONTACT_EMAIL}`} className={inlineLink}>{CONTACT_EMAIL}</a></p>
            <p>Last updated {LAST_UPDATED}</p>
            <p>&copy; {AUTHOR_NAME}</p>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link href="/privacy" className="hover:text-white">Privacy</Link>
            <Link href="/terms" className="hover:text-white">Terms</Link>
            <Link href="/demo" prefetch={false} className="hover:text-white">Demo</Link>
            <Link href="/login" className="hover:text-white">Workspace</Link>
            <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="hover:text-white">
              Source<NewTabCue />
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
