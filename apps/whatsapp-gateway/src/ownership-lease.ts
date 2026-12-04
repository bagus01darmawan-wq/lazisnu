import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import path from 'node:path';

// Linux local filesystems only. flock(1) acquires an advisory lock on the
// inherited file descriptor; the parent retains the same open-file description
// after flock exits, so the kernel releases it only when the parent closes/dies.
// Every writer must use this protocol. Do not unlink/replace the lock file.
export async function acquireOwnershipLease(root: string) {
  if (!['linux', 'android'].includes(process.platform) || typeof constants.O_NOFOLLOW !== 'number') throw new Error('Unsupported ownership locking platform');
  const legacy = path.join(root, '.gateway.lock');
  async function assertNoLegacyLock() {
    try { await lstat(legacy); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error; }
    const error = new Error('Legacy lock requires manual inspection') as NodeJS.ErrnoException;
    error.code = 'EEXIST';
    throw error;
  }
  await assertNoLegacyLock();
  const lockPath = path.join(root, '.gateway.lease');
  const handle = await open(lockPath, constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
  let released = false;
  try {
    const file = await handle.stat();
    const current = await lstat(lockPath);
    if (!file.isFile() || file.nlink !== 1 || (file.mode & 0o077) !== 0 || current.isSymbolicLink() ||
        current.dev !== file.dev || current.ino !== file.ino ||
        (typeof process.getuid === 'function' && file.uid !== process.getuid())) throw new Error('Invalid ownership lock');
    await new Promise<void>((resolve, reject) => {
      // Only the lock fd is inherited; WA secrets are not passed in the environment.
      const child = spawn('flock', ['-n', '-E', '75', '3'], {
        stdio: ['ignore', 'ignore', 'ignore', handle.fd],
        env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LC_ALL: 'C' }
      });
      const timer = setTimeout(() => { child.kill('SIGKILL'); }, 5000);
      child.once('error', (error) => { clearTimeout(timer); reject(error); });
      child.once('exit', (code) => {
        clearTimeout(timer);
        if (code === 0) { resolve(); return; }
        const error = new Error('Session directory is locked or lock unavailable') as NodeJS.ErrnoException;
        if (code === 75) error.code = 'EEXIST';
        reject(error);
      });
    });
    const after = await lstat(lockPath);
    if (after.isSymbolicLink() || after.dev !== file.dev || after.ino !== file.ino || after.nlink !== 1) throw new Error('Ownership lock changed');
    await assertNoLegacyLock();
    return {
      async verify() {
        if (released) throw new Error('Ownership lease released');
        const entry = await lstat(lockPath);
        if (entry.isSymbolicLink() || entry.dev !== file.dev || entry.ino !== file.ino || entry.nlink !== 1) throw new Error('Ownership lock changed');
      },
      async release() {
        if (released) return;
        released = true;
        // Never unlink: replacing the inode could allow two owners.
        await handle.close();
      }
    };
  } catch (error) {
    await handle.close().catch(() => {});
    throw error;
  }
}
