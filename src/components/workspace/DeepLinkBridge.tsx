import { useEffect } from 'react';
import {
  clearPendingIntent,
  intentHref,
  readPendingIntent,
} from '../../lib/deepLink';
import { pushToast } from '../ui/react/Toast';
import { translateNow } from '../../lib/i18n';
import { $sessionId } from '../../stores/clinic';


export default function DeepLinkBridge() {
  useEffect(() => {
    const run = () => {
      
      
      if (!$sessionId.get()) return;
      const intent = readPendingIntent();
      if (!intent) return;
      if (intent.route !== window.location.pathname) {
        
        clearPendingIntent();
        window.location.replace(intentHref(intent));
        return;
      }
      clearPendingIntent();
      if (!intent.action) {
        pushToast(translateNow('deepLink.invalid'), 'error');
        return;
      }
      window.dispatchEvent(
        new CustomEvent('dermave:action', {
          detail: { route: intent.route, action: intent.action, params: intent.params },
        }),
      );
    };
    run();
    
    document.addEventListener('astro:page-load', run);
    return () => document.removeEventListener('astro:page-load', run);
  }, []);

  return null;
}
