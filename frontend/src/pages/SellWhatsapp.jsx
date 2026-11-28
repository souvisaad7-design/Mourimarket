// /sell/whatsapp – for people who find forms hard: they send their item to the admin's WhatsApp
// (a ready-made message, then the photos) and the team posts the listing for them.
// Nothing is stored here; the message goes straight from the person's phone to WhatsApp.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CitySelect, EmptyState, Field } from '../components/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useI18n } from '../i18n/index.jsx';
import { useDocumentTitle } from '../lib/hooks.js';

export default function SellWhatsapp() {
  const { t, lang } = useI18n();
  const { meta, user, categories } = useApp();
  const contact = useSettings().settings.contact || {};
  const wa = (contact.whatsapp || '').replace(/[^\d]/g, '');
  useDocumentTitle(t('sellWa.title'));
  const [f, setF] = useState({ item: '', price: '', city: user?.city || '', category: '', details: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target ? e.target.value : e });

  if (!wa) {
    return <div className="container-page py-10"><EmptyState icon="info" title={t('sellWa.off')}><Link to="/sell" className="btn-primary">{t('nav.post')}</Link></EmptyState></div>;
  }
  const cityName = meta.cities?.find((c) => c.key === f.city)?.[lang === 'hs' ? 'ar' : lang] || f.city;
  const catName = categories?.find((c) => String(c.id) === String(f.category))?.[`name_${lang === 'fr' || lang === 'en' ? lang : 'ar'}`] || '';
  // Only the filled-in lines, then a blank line and the reminder to send photos.
  const lines = [
    t('sellWa.msgIntro'),
    `${t('sellWa.msgItem')}: ${f.item || '…'}`,
    catName ? `${t('sellWa.category')}: ${catName}` : null,
    `${t('sellWa.price')}: ${f.price ? `${f.price} MRU` : '…'}`,
    `${t('sellWa.city')}: ${cityName || '…'}`,
    f.details ? `${t('sellWa.details')}: ${f.details}` : null,
    user ? `${t('sellWa.account')}: ${user.name}${user.phone ? ` (${user.phone})` : ''}` : t('sellWa.noAccount'),
  ].filter(Boolean);
  lines.push('', t('sellWa.msgPhotos'));
  const href = `https://wa.me/${wa}?text=${encodeURIComponent(lines.join('\n'))}`;

  return (
    <div className="container-page max-w-2xl space-y-5 py-8">
      <header className="rounded-3xl bg-gradient-to-l from-[#128C7E] to-[#075E54] p-6 text-white">
        <h1 className="text-2xl font-bold">💬 {t('sellWa.title')}</h1>
        <p className="mt-1 text-sm text-white/90">{t('sellWa.subtitle')}</p>
      </header>
      <ol className="grid gap-2 sm:grid-cols-3">
        {[1, 2, 3].map((n) => (
          <li key={n} className="card flex gap-3 p-4 text-sm">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#25D366] font-bold text-white">{n}</span>
            <span>{t(`sellWa.step${n}`)}</span>
          </li>
        ))}
      </ol>
      <section className="card space-y-3 p-5">
        <p className="text-xs text-slate-500">{t('sellWa.formHint')}</p>
        <Field label={t('sellWa.item')} optional><input className="input" maxLength={120} value={f.item} onChange={set('item')} placeholder={t('sellWa.itemPh')} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('sellWa.category')} optional>
            <select className="input" value={f.category} onChange={set('category')}>
              <option value="">—</option>
              {(categories || []).map((c) => <option key={c.id} value={c.id}>{c[`name_${lang === 'fr' || lang === 'en' ? lang : 'ar'}`]}</option>)}
            </select>
          </Field>
          <Field label={t('sellWa.price')} optional><input className="input" type="number" min="0" inputMode="numeric" dir="ltr" value={f.price} onChange={set('price')} placeholder="MRU" /></Field>
        </div>
        <Field label={t('sellWa.city')} optional><CitySelect value={f.city} onChange={(v) => setF({ ...f, city: v })} cities={meta.cities} placeholder="—" /></Field>
        <Field label={t('sellWa.details')} optional><textarea className="input" rows={3} maxLength={600} value={f.details} onChange={set('details')} placeholder={t('sellWa.detailsPh')} /></Field>
        <a href={href} target="_blank" rel="noreferrer" className="btn w-full bg-[#25D366] py-3 text-base font-bold text-white hover:brightness-95">💬 {t('sellWa.send')}</a>
        <p className="text-center text-xs text-slate-500">{t('sellWa.after')}</p>
      </section>
      <p className="text-center text-sm">{t('sellWa.orSelf')} <Link to="/sell" className="link">{t('nav.post')}</Link></p>
    </div>
  );
}
