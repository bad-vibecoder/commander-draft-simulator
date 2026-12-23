import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import { NetworkAddresses } from '../shared/types';

const execFileAsync = promisify(execFile);

function isTailscaleIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return false;
  }
  // CGNAT range 100.64.0.0/10 used by Tailscale
  return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

export async function detectNetworkAddresses(): Promise<NetworkAddresses> {
  let tailscaleIp: string | null = null;
  const lanIps: string[] = [];

  try {
    const { stdout } = await execFileAsync('tailscale', ['ip', '-4'], { timeout: 2000 });
    const firstIp = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => /^\d+\.\d+\.\d+\.\d+$/.test(l));
    if (firstIp) {
      tailscaleIp = firstIp;
    }
  } catch {
    // tailscale CLI not installed or not running; fall back to interface scan
  }

  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family !== 'IPv4' || info.internal) continue;
      if (isTailscaleIpv4(info.address)) {
        if (!tailscaleIp) {
          tailscaleIp = info.address;
        }
      } else if (!lanIps.includes(info.address)) {
        lanIps.push(info.address);
      }
    }
  }

  return {
    tailscaleIp,
    lanIps,
    hasTailscale: tailscaleIp !== null,
  };
}
