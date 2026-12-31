import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

function readAllowedHosts(): string[] {
  const configured = process.env.C107_VITE_ALLOWED_HOSTS || 'localhost,127.0.0.1';
  const hosts = configured.split(',').map((host) => host.trim()).filter(Boolean);
  if (hosts.some((host) => host === '*' || host.startsWith('.'))) {
    throw new Error('C107_VITE_ALLOWED_HOSTS must contain exact hostnames, not wildcards.');
  }
  return hosts;
}

export default defineConfig(() => ({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  server: {
    host: process.env.C107_VITE_HOST || '127.0.0.1',
    port: 3000,
    allowedHosts: readAllowedHosts(),
    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    hmr: process.env.DISABLE_HMR !== 'true',
    // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
  },
}));
