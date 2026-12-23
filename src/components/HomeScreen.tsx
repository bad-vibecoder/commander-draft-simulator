import { useState } from 'react';
import { NetworkAddresses } from '@shared/types';

interface HomeScreenProps {
  defaults: {
    playerName: string;
    lastHost: string;
    lastPort: number;
  };
  networkAddresses: NetworkAddresses;
  status: string;
  error: string | null;
  onHost: (name: string, port: number) => void;
  onJoin: (name: string, host: string, port: number) => void;
}

export function HomeScreen({
  defaults,
  networkAddresses,
  status,
  error,
  onHost,
  onJoin,
}: HomeScreenProps) {
  const [name, setName] = useState(defaults.playerName || '');
  const [hostPort, setHostPort] = useState(defaults.lastPort || 4242);
  const [joinIp, setJoinIp] = useState(defaults.lastHost || '');
  const [joinPort, setJoinPort] = useState(defaults.lastPort || 4242);

  const busy = status === 'connecting' || status === 'reconnecting';
  const effectiveName = name.trim() || 'Player';

  return (
    <div className="home-screen">
      <div className="home-hero">
        <div className="brand-badge">4-PLAYER FFA • TAILSCALE • COCKATRICE</div>
        <h1>Commander Draft</h1>
        <p>
          Private multiplayer Magic: The Gathering Commander drafts over Tailscale.
          Import any card list, generate random 20-card packs, build your deck, and export straight to Cockatrice.
        </p>
      </div>

      <div className="home-name-bar">
        <label htmlFor="player-name-input">Display Name</label>
        <input
          id="player-name-input"
          type="text"
          placeholder="Enter your name (e.g. Max)"
          maxLength={28}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="home-cards">
        <section className="panel home-card">
          <div className="panel-header">
            <h2>Host a Draft</h2>
            <span className="tag tag-gold">Table Server</span>
          </div>
          <p className="muted">
            Run the private draft server on your machine. Your friends connect using your Tailscale IP.
          </p>

          <div className="network-pill">
            {networkAddresses.tailscaleIp ? (
              <>
                <span className="dot dot-green" />
                Tailscale IP: <strong>{networkAddresses.tailscaleIp}</strong>
              </>
            ) : (
              <>
                <span className="dot dot-amber" />
                Tailscale not detected
                {networkAddresses.lanIps[0] && (
                  <span className="muted"> (LAN: {networkAddresses.lanIps[0]})</span>
                )}
              </>
            )}
          </div>

          <div className="field-row">
            <label htmlFor="host-port">Port</label>
            <input
              id="host-port"
              type="number"
              min={1024}
              max={65535}
              value={hostPort}
              onChange={(e) => setHostPort(Number(e.target.value) || 4242)}
            />
          </div>

          <button
            type="button"
            className="btn btn-primary btn-lg btn-block"
            disabled={busy}
            onClick={() => onHost(effectiveName, hostPort)}
          >
            {busy ? 'Starting Server…' : 'Host New Draft'}
          </button>
        </section>

        <section className="panel home-card">
          <div className="panel-header">
            <h2>Join a Draft</h2>
            <span className="tag">Remote Player</span>
          </div>
          <p className="muted">
            Connect to a host&apos;s Tailscale IP address to join their private 4-player draft pod.
          </p>

          <div className="field-row">
            <label htmlFor="join-ip">Host Tailscale IP</label>
            <input
              id="join-ip"
              type="text"
              placeholder="e.g. 100.101.102.103"
              value={joinIp}
              onChange={(e) => setJoinIp(e.target.value)}
            />
          </div>

          <div className="field-row">
            <label htmlFor="join-port">Port</label>
            <input
              id="join-port"
              type="number"
              min={1024}
              max={65535}
              value={joinPort}
              onChange={(e) => setJoinPort(Number(e.target.value) || 4242)}
            />
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-lg btn-block"
            disabled={busy || !joinIp.trim()}
            onClick={() => onJoin(effectiveName, joinIp, joinPort)}
          >
            {busy ? 'Connecting…' : 'Join Draft Table'}
          </button>
        </section>
      </div>
    </div>
  );
}
