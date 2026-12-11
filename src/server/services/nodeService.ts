import * as os from 'os';
import { CloudNode } from '../types/node';
import { ProviderResolver } from '../providers/providerResolver';
import { Capability } from '../types/capability';

export class NodeService {
  private nodes = new Map<string, CloudNode>();

  constructor(private providerResolver: ProviderResolver) {
    const localNode: CloudNode = {
      id: 'local-node',
      name: os.hostname() || 'Cloud107 Local Node',
      platform: process.platform,
      arch: process.arch,
      status: 'online',
      providerId: 'local-unix-provider',
      createdAt: new Date().toISOString(),
    };
    this.nodes.set(localNode.id, localNode);
  }

  async listNodes(): Promise<CloudNode[]> {
    return Array.from(this.nodes.values());
  }

  async getNode(nodeId: string): Promise<CloudNode | null> {
    return this.nodes.get(nodeId) ?? null;
  }

  async discoverCapabilities(nodeId: string): Promise<Capability[]> {
    const node = await this.getNode(nodeId);
    if (!node) throw new Error(`Node ${nodeId} not found`);
    const provider = this.providerResolver.resolve(node);
    return provider.discoverCapabilities(node);
  }
}
