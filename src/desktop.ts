// What Lookback asks of the desktop: open a page in the browser, and leave something to click on, so
// that after the first time nobody needs a terminal.
import { execFile, spawn } from 'node:child_process';
import { chmod, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const COMMAND = 'npx --yes github:meruw/lookback';

export function show(url: string): void {
  const [program, args] =
    process.platform === 'win32'
      ? (['rundll32', ['url.dll,FileProtocolHandler', url]] as const)
      : process.platform === 'darwin'
        ? (['open', [url]] as const)
        : (['xdg-open', [url]] as const);
  // Whoever has no browser there still sees the address.
  spawn(program, args, { stdio: 'ignore', detached: true })
    .on('error', () => {})
    .unref();
}

/** The desktop is not always where one expects: people move it, and some systems translate its name. */
async function desktop(): Promise<string> {
  const ask = (program: string, args: string[]) =>
    promisify(execFile)(program, args, { timeout: 15_000, windowsHide: true }).then(
      r => r.stdout.trim(),
      () => ''
    );
  const told =
      process.platform === 'win32'
        ? await ask('powershell', [
            '-NoProfile',
            '-Command',
            "[Console]::OutputEncoding = [Text.Encoding]::UTF8; [Environment]::GetFolderPath('Desktop')"
          ])
        : process.platform === 'linux'
          ? await ask('xdg-user-dir', ['DESKTOP'])
          : '',
    at = told || join(homedir(), 'Desktop');
  if (!(await stat(at).catch(() => null))?.isDirectory()) throw new Error('Lookback did not find your desktop.');
  return at;
}

export function launcher(system: NodeJS.Platform): { name: string; text: string } {
  if (system === 'win32')
    return {
      name: 'Lookback.cmd',
      text: `@echo off\r\ntitle Lookback\r\necho Lookback is starting. Close this window to stop it.\r\ncall ${COMMAND}\r\npause\r\n`
    };
  // A login shell, because Node.js is often only known there.
  if (system === 'darwin')
    return {
      name: 'Lookback.command',
      text: `#!/bin/zsh -l\necho "Lookback is starting. Close this window to stop it."\n${COMMAND}\n`
    };
  return {
    name: 'lookback.desktop',
    text: `[Desktop Entry]\nType=Application\nName=Lookback\nComment=See what your app looked like\nExec=bash -lc "${COMMAND}"\nTerminal=true\n`
  };
}

export async function shortcut(folder?: string): Promise<string> {
  const { name, text } = launcher(process.platform),
    file = join(folder ?? (await desktop()), name),
    there = await readFile(file, 'utf8').catch(() => null);
  if (there !== null && !there.includes(COMMAND))
    throw new Error(`There is already something called ${name} on your desktop.`);
  await writeFile(file, text);
  if (process.platform !== 'win32') await chmod(file, 0o755);
  return name;
}
