import type { Metadata } from 'next';
import Link from 'next/link';
import BenchmarkLab from '@/components/BenchmarkLab';
import { SkipLink } from '@/components/shared/SkipLink';
import { pageSocial } from '@/lib/site';

const description =
  'Synthetic evaluation of failed-payment scoring, policy checks and a hash-chained audit ledger, including an 80-record adversarial held-out set. Outcomes are simulated.';

export const metadata: Metadata = {
  title: 'Benchmark Lab & Synthetic Evaluation',
  description,
  alternates: { canonical: '/demo' },
  ...pageSocial('Benchmark Lab & Synthetic Evaluation · RecoverFlow AI', description, '/demo'),
};

const inlineLink = 'underline underline-offset-2 hover:text-white';

export default function DemoPage() {
  return (
    <div>
      <SkipLink />
      <div
        role="note"
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-violet-400/20 bg-violet-950 px-5 py-3 text-sm text-violet-200"
      >
        <span>Benchmark Lab: synthetic evaluation with simulated outcomes. No live merchant execution.</span>
        <Link href="/login" className="font-semibold underline underline-offset-4">Open merchant workspace &rarr;</Link>
      </div>
      <section aria-labelledby="demo-about" className="border-b border-slate-800 bg-[#080b10] px-5 py-5 text-sm text-slate-300">
        <div className="mx-auto max-w-7xl space-y-2">
          <h2 id="demo-about" className="font-semibold text-white">About this demo</h2>
          <p>
            Every payment, customer and outcome below is synthetic sample data. Recovery results are simulated, and nothing here
            contacts a customer or moves money. Read the <Link href="/" className={inlineLink}>project overview</Link>,
            the <Link href="/privacy" className={inlineLink}>privacy policy</Link> and the <Link href="/terms" className={inlineLink}>terms</Link>.
          </p>
        </div>
      </section>
      <BenchmarkLab />
    </div>
  );
}
