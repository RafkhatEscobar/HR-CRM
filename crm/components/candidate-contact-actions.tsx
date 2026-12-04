import {Phone} from 'lucide-react';
import {normalizeCandidatePhone} from '@/lib/candidate-phone';
import WhatsAppLink from './whatsapp-link';
import styles from './candidate-contact-actions.module.css';

export default function CandidateContactActions({phone}: {phone: string}) {
  const number = normalizeCandidatePhone(phone);
  if (!number) return null;

  return (
    <div className={styles.actions}>
      <WhatsAppLink number={number}/>
      <a className={styles.jabber} href={`ciscotel:+${number}`} onClick={event => event.stopPropagation()}>
        <Phone size={14} aria-hidden="true"/> Позвонить через Jabber
      </a>
    </div>
  );
}
