import { Suspense } from 'react';
import ThankYou from '@/components/thank-you';

export const dynamic = 'force-dynamic';

export default function ThankYouPage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center px-4 py-10">
      <Suspense fallback={<div className="h-40" />}>
        <ThankYou />
      </Suspense>
    </main>
  );
}
