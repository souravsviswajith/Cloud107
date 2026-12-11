export interface CloudNode {
  id: string;
  name: string;
  platform: NodeJS.Platform | string;
  arch?: string;
  status: 'online' | 'offline' | 'degraded';
  providerId?: string;
  createdAt?: string;
}
