import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Read local files only, so a crafted playlist cannot make FFmpeg fetch from the network. */
export const LOCAL_ONLY = ['-protocol_whitelist', 'file,crypto,data'];

export class MediaError extends Error {
  override readonly name = 'MediaError';
}

/**
 * FFMPEG_PATH and FFPROBE_PATH win. Otherwise a winget install is used directly, because a
 * terminal opened before the install does not have it on PATH yet. Failing both, PATH is searched.
 */
export function findTool(tool: 'ffmpeg' | 'ffprobe', env = process.env): string {
  const override = env[`${tool.toUpperCase()}_PATH`];
  if (override) return override;
  if (env.LOCALAPPDATA) {
    const winget = join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', `${tool}.exe`);
    if (existsSync(winget)) return winget;
  }
  return tool;
}

/** Runs ffmpeg or ffprobe without a shell. */
export async function runTool(tool: 'ffmpeg' | 'ffprobe', args: string[]): Promise<string> {
  const command = findTool(tool);
  try {
    const { stdout } = await run(command, args, { maxBuffer: 16 * 1024 * 1024 });
    return stdout;
  } catch (error) {
    const { code, stderr } = error as NodeJS.ErrnoException & { stderr?: string };
    if (code === 'ENOENT') {
      throw new MediaError(`${tool} was not found. Install FFmpeg and open a new terminal.`);
    }
    throw new MediaError(`${tool} failed: ${stderr?.trim().split('\n').slice(-3).join(' ')}`);
  }
}
