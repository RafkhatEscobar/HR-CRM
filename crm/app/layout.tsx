import './globals.css';
import './team.css';
import './analytics.css';
import './favorites.css';
import './productivity.css';
import './typography.css';
import './breaks.css';
import './break-settings.css';
import './interaction.css';
import './admin-hub.css';
import './font-settings.css';
import './candidate-search.css';
import './navigation.css';
import './data-transfer.css';
import './messenger.css';
import './live-clock.css';
import './workload-periods.css';
import './crm.css';
import './hh-archive.css';
import localFont from 'next/font/local';
import FormFeedback from '@/components/form-feedback';
import type { Metadata,Viewport } from 'next';
import { appPath } from '@/lib/base-path';
const golos = localFont({src:'./fonts/golos-text-variable.ttf',weight:'400 900',style:'normal',display:'swap',variable:'--font-golos',preload:true,fallback:['Segoe UI','Arial','sans-serif']});
export const viewport:Viewport={themeColor:'#2563eb',width:'device-width',initialScale:1};
export const metadata: Metadata = {
  title:'Воронка HR', description:'HR-приложение для кандидатов, задач и командной работы', applicationName:'Воронка HR',
  manifest:appPath('/manifest.webmanifest'), appleWebApp:{capable:true,statusBarStyle:'default',title:'Воронка HR'},
  icons:{
    icon:[{url:appPath('/icon.svg'),type:'image/svg+xml'},{url:appPath('/icons/icon-192.png'),sizes:'192x192',type:'image/png'}],
    apple:appPath('/apple-icon.png'),
  },
};
export default function Layout({children}:Readonly<{children:React.ReactNode}>) {return <html lang="ru" className={golos.variable}><body><FormFeedback/>{children}</body></html>;}
