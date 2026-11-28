// /privacy and /terms. The text lives in the site texts (legal.privacy.*, legal.terms.*), so the admin can
// change any section from Admin → Site texts. Sections are tN (title) + bN (body; "|" separates list items).
import { Link } from 'react-router-dom';
import { useSettings } from '../context/SettingsContext.jsx';
import { useI18n } from '../i18n/index.jsx';
import { useDocumentTitle } from '../lib/hooks.js';

const UPDATED = '2026-11-27';

export default function Legal({ kind }) {
  const { t, date, siteName } = useI18n();
  const contact = useSettings().settings.contact || {};
  useDocumentTitle(t(`legal.nav.${kind}`));
  const sections = [];
  for (let i = 1; i <= 30; i += 1) {
    const title = t(`legal.${kind}.t${i}`);
    if (title === `legal.${kind}.t${i}`) break;
    sections.push([i, title, t(`legal.${kind}.b${i}`, { site: siteName })]);
  }
  const wa = (contact.whatsapp || '').replace(/[^\d]/g, '');
  const other = kind === 'privacy' ? 'terms' : 'privacy';
  return (
    <div className="container-page max-w-3xl space-y-6 py-10">
      <header>
        <h1 className="text-3xl font-bold">{t(`legal.nav.${kind}`)}</h1>
        <p className="mt-1 text-xs text-slate-500">{t('legal.updated', { d: date(UPDATED) })}</p>
        <p className="mt-4 leading-relaxed text-slate-700">{t(`legal.${kind}.intro`, { site: siteName })}</p>
      </header>
      <nav className="card p-4 text-sm" aria-label={t(`legal.nav.${kind}`)}>
        <ol className="grid gap-1 sm:grid-cols-2">
          {sections.map(([i, title]) => <li key={i}><a href={`#s${i}`} className="text-brand-700 hover:underline">{i}. {title}</a></li>)}
        </ol>
      </nav>
      {sections.map(([i, title, body]) => {
        const items = body.split('|').map((x) => x.trim()).filter(Boolean);
        return (
          <section key={i} id={`s${i}`} className="scroll-mt-24 space-y-2">
            <h2 className="text-xl font-bold">{i}. {title}</h2>
            {items.length > 1
              ? <ul className="ms-5 list-disc space-y-1.5 leading-relaxed text-slate-700">{items.map((x) => <li key={x}>{x}</li>)}</ul>
              : <p className="leading-relaxed text-slate-700">{items[0]}</p>}
          </section>
        );
      })}
      <section className="card space-y-1 p-5 text-sm">
        <h2 className="font-bold">✉️ {t('legal.contactTitle')}</h2>
        {contact.email && <p><a href={`mailto:${contact.email}`} className="link" dir="ltr">{contact.email}</a></p>}
        {wa && <p><a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="link"><bdi dir="ltr">{contact.whatsapp}</bdi></a></p>}
        {contact.phone && <p><bdi dir="ltr">{contact.phone}</bdi></p>}
        <p><Link to="/about#contact" className="link">{t('about.title')}</Link> · <Link to={`/${other}`} className="link">{t(`legal.nav.${other}`)}</Link></p>
      </section>
    </div>
  );
}
