import {BASE_PATH} from './base-path';

const WHATSAPP_EXTENSION_ID = 'onjgnljghdgomcnigpgogjgegjijljpn';
const CRM_PATH_BY_ORIGIN = new Map([
  ['http://127.0.0.1:1223', '/voronkahr'], ['http://localhost:1223', '/voronkahr'],
  ['http://nsvision-int.nsv.hq', '/hhvoronka'], ['https://nsvision-int.nsv.hq', '/hhvoronka'],
]);
const EXTENSION_TIMEOUT = 6000;

type ExtensionRuntime = {
  lastError?: {message?: string};
  sendMessage: (
    id: string,
    message: {type: 'open-whatsapp-chat'; phone: string},
    callback: (response?: {ok?: boolean; fallback?: boolean}) => void,
  ) => void;
};

type ExtensionResult = 'opened' | 'unavailable' | 'timeout';

export function openWhatsAppThroughExtension(phone: string): Promise<ExtensionResult> | undefined {
  const {origin, pathname} = window.location;
  const path = CRM_PATH_BY_ORIGIN.get(origin);
  if (!path || path !== BASE_PATH || (pathname !== path && pathname !== `${path}/`)) return;
  const runtime = (window as Window & {chrome?: {runtime?: ExtensionRuntime}}).chrome?.runtime;
  if (!runtime?.sendMessage) return;

  return new Promise(resolve => {
    const timer = window.setTimeout(() => resolve('timeout'), EXTENSION_TIMEOUT);
    const finish = (result: ExtensionResult) => {
      window.clearTimeout(timer);
      resolve(result);
    };
    try {
      runtime.sendMessage(WHATSAPP_EXTENSION_ID, {type: 'open-whatsapp-chat', phone}, response => {
        const error = runtime.lastError;
        if (error) {
          finish(error.message?.includes('Receiving end does not exist') ? 'unavailable' : 'timeout');
          return;
        }
        if (response?.ok) finish('opened');
        else finish(response?.fallback ? 'unavailable' : 'timeout');
      });
    } catch {
      finish('unavailable');
    }
  });
}
