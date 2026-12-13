/**
 * On Windows, `ChildProcess.kill` ends only the process it is given, so an
 * engine CLI's own children outlived a stopped or timed-out session. Cleanup
 * now takes the whole tree with `taskkill /T /F`, bounded and off the event
 * loop so a hung taskkill cannot stall the server, and falls back to `kill` if
 * taskkill fails. stop() settles once taskkill has finished.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';

const mockSpawn = vi.fn();
const mockExecFile = vi.fn();
vi.mock('node:child_process', () => ({
  execFile: (...args: unknown[]) => mockExecFile(...args),
}));
vi.mock('../engine-spawn.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../engine-spawn.js')>()),
  spawnEngine: (...args: unknown[]) => mockSpawn(...args),
}));

const { PersistentCodexSession } = await import('../persistent-codex-session.js');

function createMockProcess() {
  const proc = new EventEmitter() as EventEmitter & {
    stdout: Readable;
    stderr: EventEmitter;
    kill: ReturnType<typeof vi.fn>;
    pid: number;
    exitCode: null;
  };
  proc.stdout = new Readable({ read() {} });
  proc.stderr = new EventEmitter();
  proc.kill = vi.fn();
  // A pid no process can have: stopping the session signals the pid's process group on this machine.
  proc.pid = 2_147_483_647;
  proc.exitCode = null;
  return proc;
}

describe('one-shot session cleanup on Windows', () => {
  const realPlatform = process.platform;
  let proc: ReturnType<typeof createMockProcess>;
  let taskkillDone = false;

  beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    proc = createMockProcess();
    mockSpawn.mockReset().mockReturnValue(proc);
    // taskkill finishes later, like the real one: after stop() returned its promise
    taskkillDone = false;
    mockExecFile.mockReset().mockImplementation((...args: unknown[]) => {
      const done = args.at(-1) as (err: Error | null) => void;
      setTimeout(() => {
        taskkillDone = true;
        done(null);
      }, 20);
    });
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: realPlatform });
  });

  async function stopMidTurn() {
    const session = new PersistentCodexSession({ name: 'w', cwd: '/tmp' });
    await session.start();
    void session.send('hi').catch(() => undefined);
    await new Promise((r) => setTimeout(r, 5));
    await session.stop();
  }

  it('kills the whole process tree with a bounded taskkill, and stop() waits for it', async () => {
    await stopMidTurn();
    expect(mockExecFile).toHaveBeenCalledWith(
      'taskkill',
      ['/pid', '2147483647', '/T', '/F'],
      expect.objectContaining({ timeout: 5_000 }),
      expect.any(Function),
    );
    expect(taskkillDone).toBe(true);
    expect(proc.kill).not.toHaveBeenCalled();
  });

  it('falls back to kill when taskkill fails', async () => {
    mockExecFile.mockImplementation((...args: unknown[]) => {
      (args.at(-1) as (err: Error | null) => void)(new Error('taskkill: access denied'));
    });
    await stopMidTurn();
    expect(proc.kill).toHaveBeenCalledWith('SIGTERM');
  });
});
