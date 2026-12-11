import { CloudNode } from '../types/node';
import { NodeProvider } from './provider';
import { LocalUnixProvider } from './localUnixProvider';

export class ProviderResolver {
  private providers: NodeProvider[];

  constructor(providers?: NodeProvider[]) {
    this.providers = providers ?? [new LocalUnixProvider()];
  }

  resolve(node: CloudNode): NodeProvider {
    const match = this.providers.find((provider) => provider.supports(node));
    if (!match) {
      throw new Error(`No compatible provider found for node ${node.id} (${node.platform})`);
    }
    return match;
  }
}
