import { app } from 'electron';
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'fs';
import { join } from 'path';
import { format } from 'util';

const MAX_BYTES = 2 * 1024 * 1024;

export const logDir = (): string => join(app.getPath('userData'), 'logs');

/**
 * Mirror main-process console output to %APPDATA%\Activity Monitor Pro\logs\main.log
 * (rotated at 2 MB, one backup kept), so problems on staff PCs can be diagnosed.
 */
export function setupFileLogging(): void {
  const dir = logDir();
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    return;
  }
  const file = join(dir, 'main.log');

  const write = (level: string, args: unknown[]) => {
    try {
      if (existsSync(file) && statSync(file).size > MAX_BYTES) renameSync(file, join(dir, 'main.old.log'));
      appendFileSync(file, `${new Date().toISOString()} [${level}] ${format(...args)}\n`);
    } catch {
      // Never let logging break the app.
    }
  };

  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      write(level.toUpperCase(), args);
    };
  }

  process.on('uncaughtException', (err) => write('FATAL', [err?.stack ?? err]));
  process.on('unhandledRejection', (err) => write('ERROR', ['Unhandled rejection', err]));
  console.info(`Activity Monitor Pro ${app.getVersion()} starting (${process.platform} ${process.arch})`);
}
