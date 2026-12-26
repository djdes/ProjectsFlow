// i18n-ignore-file: the legal documents are published in Russian only.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ProductMark } from '@/presentation/auth/AuthFormCard';
import { LEGAL_OPERATOR, LEGAL_REVISION } from './operator';

// Unfilled «[…]» values are not shown: the line appears once the owner fills them in operator.ts.
const filled = (value: string): boolean => !value.startsWith('[');
const DETAILS = [
  LEGAL_OPERATOR.name,
  filled(LEGAL_OPERATOR.inn) ? `ИНН ${LEGAL_OPERATOR.inn}` : LEGAL_OPERATOR.inn,
  filled(LEGAL_OPERATOR.ogrn) ? `ОГРН ${LEGAL_OPERATOR.ogrn}` : LEGAL_OPERATOR.ogrn,
  LEGAL_OPERATOR.address,
].filter((part) => !part.startsWith('['));

// Public legal document: a plain readable column, no sign-in needed.
export function LegalPage({ title, children }: { title: string; children: ReactNode }): React.ReactElement {
  return (
    <main className="h-dvh overflow-y-auto bg-background pbe-[max(3rem,env(safe-area-inset-bottom))] pbs-[max(2rem,env(safe-area-inset-top))] pe-[max(1rem,env(safe-area-inset-right))] ps-[max(1rem,env(safe-area-inset-left))]">
      <article lang="ru" className="mx-auto flex w-full max-w-2xl flex-col gap-4 text-sm leading-relaxed [&_h2]:mbs-4 [&_h2]:text-base [&_h2]:font-semibold [&_li]:mbs-1 [&_ol]:list-decimal [&_ol]:ps-5 [&_ul]:list-disc [&_ul]:ps-5">
        <Link to="/" className="flex items-center gap-2 self-start">
          <ProductMark />
          <span className="font-semibold">ProjectsFlow</span>
        </Link>
        <h1 className="font-serif text-h1 font-semibold leading-tight">{title}</h1>
        <p className="text-muted-foreground">Редакция от {LEGAL_REVISION}</p>
        {children}
        <h2>Реквизиты и контакты</h2>
        <p>
          {DETAILS.length > 0 && (
            <>
              {DETAILS.join(', ')}.
              <br />
            </>
          )}
          Электронная почта для обращений:{' '}
          <a href={`mailto:${LEGAL_OPERATOR.email}`} className="text-primary-ink underline">
            {LEGAL_OPERATOR.email}
          </a>
        </p>
      </article>
    </main>
  );
}
