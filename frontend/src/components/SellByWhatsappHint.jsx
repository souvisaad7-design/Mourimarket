// "Easier? Send it to us on WhatsApp" – shown on the posting pages when the admin's WhatsApp number is set.
import { Link } from 'react-router-dom';
import { useSettings } from '../context/SettingsContext.jsx';
import { useI18n } from '../i18n/index.jsx';

export default function SellByWhatsappHint({ className = '' }) {
  const { t } = useI18n();
  const wa = (useSettings().settings.contact?.whatsapp || '').replace(/[^\d]/g, '');
  if (!wa) return null;
  return (
    <Link to="/sell/whatsapp" className={`mt-4 flex items-center gap-3 rounded-2xl border border-[#25D366]/40 bg-[#25D366]/10 p-3 text-sm font-semibold text-[#075E54] hover:bg-[#25D366]/15 ${className}`}>
      <span className="text-2xl" aria-hidden="true">💬</span>
      <span className="flex-1">{t('sellWa.hint')}</span>
      <span aria-hidden="true" className="inline-block rtl:rotate-180">→</span>
    </Link>
  );
}
