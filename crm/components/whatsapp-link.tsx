'use client';

import {useRef, useState, type MouseEvent} from 'react';
import {MessageCircle} from 'lucide-react';
import {openWhatsAppThroughExtension} from '@/lib/whatsapp';
import styles from './whatsapp-link.module.css';

function openFallback(href: string): boolean {
  const tab = window.open('about:blank', '_blank');
  if (!tab) return false;
  try {
    tab.opener = null;
    tab.location.replace(href);
    return true;
  } catch {
    tab.close();
    return false;
  }
}

export default function WhatsAppLink({number}: {number: string}) {
  const [status, setStatus] = useState<{number: string; pending: boolean} | null>(null);
  const attempt = useRef(0);

  const href = `https://web.whatsapp.com/send?phone=${number}`;
  const pending = status?.number === number && status.pending;
  const useDirectLink = status?.number === number && !status.pending;

  function openChat(event: MouseEvent<HTMLAnchorElement>) {
    event.stopPropagation();
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (useDirectLink) {
      setStatus(null);
      return;
    }
    if (pending) {
      event.preventDefault();
      return;
    }

    const result = openWhatsAppThroughExtension(number);
    if (!result) return;
    event.preventDefault();
    const request = ++attempt.current;
    setStatus({number, pending: true});
    void result.then(value => {
      if (request !== attempt.current) return;
      if (value === 'opened' || (value === 'unavailable' && openFallback(href))) {
        setStatus(null);
        return;
      }
      // After a timeout the extension may still open the chat, so leave the direct link available.
      setStatus({number, pending: false});
    });
  }

  return <>
    <a className={styles.link} href={href} target="_blank" rel="noopener noreferrer" aria-busy={pending} onClick={openChat}>
      <MessageCircle size={14} aria-hidden="true"/> Написать на WhatsApp
    </a>
    {useDirectLink && <small className={styles.notice} role="status">Нажмите ещё раз, чтобы открыть WhatsApp Web напрямую.</small>}
  </>;
}
