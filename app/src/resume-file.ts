import { readSnapshot, type SessionHandle, type Snapshot } from './file-session.ts';

/** Automatic refresh retains the live, user-authorized capability, never a stored clone. */
export async function resumeFile(liveHandle: SessionHandle | null, restore: () => Promise<SessionHandle | null>): Promise<{ handle: SessionHandle; snapshot: Snapshot } | null> {
  const handle = liveHandle ?? await restore();
  if (!handle) return null;
  return { handle, snapshot: await readSnapshot(handle) };
}
