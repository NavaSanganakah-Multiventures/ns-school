import AdmissionForm from '@/components/admission-form';

export const dynamic = 'force-dynamic';

export default function AdmissionPage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center px-4 py-10">
      <AdmissionForm />
      <p className="mt-6 text-center text-xs text-slate-400">प्रज्ञा मित्र</p>
    </main>
  );
}
