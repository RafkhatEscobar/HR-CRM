import { spawn } from 'node:child_process';
import path from 'node:path';
import { errorResponse, requireUser } from '@/lib/auth';
import { enrollDesktopBreaks } from '@/lib/break-desktop';
import { ApiError } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const START_ERROR = 'Не удалось запустить фоновый помощник Windows.';

function startDesktopHelper(code: string, port: string): Promise<void> {
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = path.resolve(process.cwd(), 'scripts', 'break-desktop-windows.ps1');

  return new Promise((resolve, reject) => {
    const helper = spawn(powershell, [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-File', script, '-ReadPairingCode', '-Port', port,
    ], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    let settled = false;
    let output = '';
    const timeout = setTimeout(() => complete(START_ERROR), 15000);

    function complete(error?: string) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      helper.stdin.destroy();
      helper.stdout.destroy();
      if (error) {
        helper.kill();
        reject(new ApiError(error, 503));
      } else {
        helper.unref();
        resolve();
      }
    }

    helper.once('error', () => complete(START_ERROR));
    helper.once('exit', () => complete(START_ERROR));
    helper.stdin.on('error', () => complete(START_ERROR));
    helper.stdout.setEncoding('utf8');
    helper.stdout.on('data', chunk => {
      output += chunk;
      const end = output.indexOf('\n');
      if (end < 0) {
        if (output.length > 256) complete(START_ERROR);
        return;
      }
      const reply = output.slice(0, end).trim();
      if (reply === 'READY') complete();
      else if (reply === 'NOTIFICATIONS_DISABLED') complete('Разрешите уведомления для фонового помощника в параметрах Windows.');
      else complete(START_ERROR);
    });
    helper.stdin.end(code + '\n');
  });
}

export async function POST(request: Request) {
  try {
    const actor = requireUser(request);
    const { code } = enrollDesktopBreaks(request, actor);
    await startDesktopHelper(code, new URL(request.url).port || '80');
    return Response.json({ available: true, active: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}
