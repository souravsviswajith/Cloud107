import { NodeProvider } from './provider';
import { CloudNode } from '../types/node';
import { Capability } from '../types/capability';
import { Workload } from '../types/workload';
import * as os from 'os';
import { spawn } from 'child_process';
import { mkdir, copyFile, chmod, readFile, stat, realpath } from 'fs/promises';
import { join, basename, resolve, relative } from 'path';
import * as fs from 'fs';

const activeWorkloads = new Map<string, Workload>();
const WORKLOAD_BASE_DIR = join(os.tmpdir(), 'cloud107', 'workloads');
const ARTIFACT_SOURCE_BASE_DIR = join(os.tmpdir(), 'cloud107', 'artifacts');

const WORKLOAD_ENVIRONMENT = Object.freeze({
  PATH: '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
  LANG: 'C',
  LC_ALL: 'C',
});

const UNSANDBOXED_WORKLOAD_OPT_IN = 'C107_ALLOW_UNSANDBOXED_LOCAL_WORKLOADS';

export function createWorkloadEnvironment(): NodeJS.ProcessEnv {
  return { ...WORKLOAD_ENVIRONMENT };
}

export function assertLocalWorkloadExecutionEnabled(
  environment: NodeJS.ProcessEnv = process.env,
): void {
  if (environment[UNSANDBOXED_WORKLOAD_OPT_IN] !== 'true') {
    throw new Error(
      `Direct local workload execution is disabled by default because it is not sandboxed. Set ${UNSANDBOXED_WORKLOAD_OPT_IN}=true only for trusted workloads.`,
    );
  }
}

export class LocalUnixProvider implements NodeProvider {
  readonly id = 'local-unix-provider';

  supports(node: CloudNode): boolean {
    return node.platform === 'linux' || node.platform === 'darwin';
  }

  async discoverCapabilities(node: CloudNode): Promise<Capability[]> {
    void node;
    return [
      {
        id: 'resource.cpu',
        version: '1.0',
        name: 'CPU Load Average',
        description: 'Current 1, 5, and 15 minute CPU load averages',
        type: 'readonly',
        readable: true,
        writable: false,
        schema: { type: 'array' }
      },
      {
        id: 'resource.memory',
        version: '1.0',
        name: 'Free Memory',
        description: 'Available system memory in bytes',
        type: 'readonly',
        readable: true,
        writable: false,
        schema: { type: 'number' }
      },
    ];
  }

  async executeCapability(node: CloudNode, capability: Capability, input: unknown): Promise<unknown> {
    void input; // The remaining advertised capabilities are read-only and take no input.
    if (capability.id === 'resource.cpu') return { value: os.loadavg() };
    if (capability.id === 'resource.memory') return { value: os.freemem(), total: os.totalmem() };
    if (capability.id === 'process.execute') {
      throw new Error('Native shell execution is disabled until a workload isolation boundary is implemented.');
    }
    throw new Error(`Capability ${capability.id} is not supported by ${this.id}`);
  }

  async stageArtifact(node: CloudNode, workloadId: string, urn: string, sourceFilePath: string): Promise<string> {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(workloadId)) {
      throw new Error('Invalid workload identifier');
    }
    const workloadDir = join(WORKLOAD_BASE_DIR, workloadId);
    await mkdir(workloadDir, { recursive: true });
    const rawArtifactName = urn.split('/')[1]?.split('@')[0] || 'binary';
    const artifactName = basename(rawArtifactName);
    if (!artifactName || !/^[A-Za-z0-9._-]+$/.test(artifactName)) {
      throw new Error('Invalid artifact name derived from URN');
    }
    const stagingPath = join(workloadDir, artifactName);
    const logPath = join(workloadDir, 'output.log');
    const allowedSourceRoot = await realpath(ARTIFACT_SOURCE_BASE_DIR).catch(() => {
      throw new Error('Artifact source directory is unavailable');
    });
    if (typeof sourceFilePath !== 'string' || !sourceFilePath || sourceFilePath.includes('\\\\')) {
      throw new Error('Invalid source file path');
    }
    const candidatePath = resolve(allowedSourceRoot, sourceFilePath);
    const resolvedSourcePath = await realpath(candidatePath);
    const sourceRelativePath = relative(allowedSourceRoot, resolvedSourcePath);
    if (
      sourceRelativePath === '' ||
      sourceRelativePath === '..' ||
      sourceRelativePath.startsWith(`..${require('path').sep}`) ||
      require('path').isAbsolute(sourceRelativePath)
    ) {
      throw new Error('Invalid source file path');
    }
    const sourceInfo = await stat(resolvedSourcePath);
    if (!sourceInfo.isFile()) throw new Error('Artifact source must be a regular file');
    await copyFile(resolvedSourcePath, stagingPath);
    await chmod(stagingPath, 0o755);
    activeWorkloads.set(workloadId, {
      id: workloadId,
      urn,
      nodeId: node.id,
      status: 'staged',
      stagingPath,
      logPath,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
    return stagingPath;
  }

  async startWorkload(node: CloudNode, workloadId: string): Promise<void> {
    const workload = activeWorkloads.get(workloadId);
    if (!workload || !workload.stagingPath) throw new Error(`Workload ${workloadId} not found or not staged.`);
    assertLocalWorkloadExecutionEnabled();
    const logStream = fs.createWriteStream(workload.logPath!, { flags: 'a' });
    const child = spawn(workload.stagingPath, [], {
      detached: true,
      env: createWorkloadEnvironment(),
      stdio: ['ignore', logStream, logStream]
    });
    child.unref();
    workload.pid = child.pid;
    workload.status = 'running';
    workload.updatedAt = new Date().toISOString();
    activeWorkloads.set(workloadId, workload);
    child.on('error', () => {
      workload.status = 'failed';
      workload.updatedAt = new Date().toISOString();
      activeWorkloads.set(workloadId, workload);
      logStream.end();
    });
    child.on('exit', (code) => {
      workload.status = code === 0 ? 'stopped' : 'failed';
      workload.updatedAt = new Date().toISOString();
      activeWorkloads.set(workloadId, workload);
      logStream.end();
    });
  }

  async inspectWorkload(node: CloudNode, workloadId: string): Promise<Workload> {
    const workload = activeWorkloads.get(workloadId);
    if (!workload) throw new Error(`Workload ${workloadId} not found on local node.`);
    if (workload.status === 'running' && workload.pid) {
      try {
        process.kill(workload.pid, 0);
      } catch {
        workload.status = 'unknown';
      }
    }
    return workload;
  }

  async getWorkloadLogs(node: CloudNode, workloadId: string, lines: number = 100): Promise<string[]> {
    const workload = activeWorkloads.get(workloadId);
    if (!workload || !workload.logPath) throw new Error(`Workload logs not found for ${workloadId}`);
    try {
      await stat(workload.logPath);
      const logData = await readFile(workload.logPath, 'utf8');
      const logLines = logData.split('\n').filter(line => line.trim().length > 0);
      return logLines.slice(-Math.abs(lines));
    } catch {
      return ['[System] Log file empty or unreadable.'];
    }
  }
}