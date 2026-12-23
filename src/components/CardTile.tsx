import { useEffect, useState } from 'react';
import { CardInstance } from '@shared/types';

interface CardTileProps {
  card: CardInstance;
  selectedOrder?: number; // 1-based pick order if selected
  dimmed?: boolean;
  offColor?: boolean;
  isCommander?: boolean;
  badgeText?: string;
  onClick?: () => void;
  onHover?: (card: CardInstance) => void;
  onHoverEnd?: (card: CardInstance) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}

const COLOR_BORDER_CLASS: Record<string, string> = {
  W: 'card-border-w',
  U: 'card-border-u',
  B: 'card-border-b',
  R: 'card-border-r',
  G: 'card-border-g',
};

function getBorderClass(card: CardInstance): string {
  const id = card.metadata?.colorIdentity ?? [];
  if (id.length === 0) return 'card-border-c';
  if (id.length > 1) return 'card-border-m';
  return COLOR_BORDER_CLASS[id[0]] ?? 'card-border-c';
}

export function CardTile({
  card,
  selectedOrder,
  dimmed,
  offColor,
  isCommander,
  badgeText,
  onClick,
  onHover,
  onHoverEnd,
  onContextMenu,
}: CardTileProps) {
  const [flipped, setFlipped] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const meta = card.metadata;
  const activeUrl = flipped ? meta?.backImageUrl : meta?.imageUrl;
  const hasBackFace = Boolean(meta?.backImageUrl);
  const showImage = Boolean(activeUrl) && !imgFailed;

  useEffect(() => {
    setFlipped(false);
  }, [card.instanceId]);

  useEffect(() => {
    setImgFailed(false);
  }, [activeUrl]);

  return (
    <div
      className={[
        'card-tile',
        selectedOrder ? 'selected' : '',
        dimmed ? 'dimmed' : '',
        offColor ? 'off-color' : '',
        isCommander ? 'commander' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={onClick}
      onMouseEnter={() => onHover?.(card)}
      onMouseLeave={() => onHoverEnd?.(card)}
      onContextMenu={onContextMenu}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick?.();
        }
      }}
      title={card.name}
    >
      {showImage ? (
        <img
          src={activeUrl!}
          alt={card.name}
          loading="lazy"
          draggable={false}
          onError={() => setImgFailed(true)}
        />
      ) : (
        <div className={`card-fallback ${getBorderClass(card)}`}>
          <div className="card-fallback-header">
            <span className="card-fallback-name">{card.name}</span>
            {meta?.manaCost && <span className="card-fallback-cost">{meta.manaCost}</span>}
          </div>
          <div className="card-fallback-art">
            {meta?.canBeCommander && <span className="cmd-crown">★ Commander</span>}
            {!meta && <span className="muted-tiny">Offline / Text</span>}
          </div>
          <div className="card-fallback-type">{meta?.typeLine || 'Card'}</div>
          <div className="card-fallback-text">
            {meta?.oracleText || 'Card art loads when Scryfall is reachable.'}
          </div>
        </div>
      )}

      {selectedOrder !== undefined && (
        <div className="pick-badge">#{selectedOrder}</div>
      )}

      {isCommander && <div className="commander-badge">CMDR</div>}
      {!isCommander && meta?.canBeCommander && (
        <div className="legend-dot" title="Can be your Commander">
          ★
        </div>
      )}

      {offColor && <div className="offcolor-badge">Off-Color</div>}
      {badgeText && <div className="custom-badge">{badgeText}</div>}

      {hasBackFace && (
        <button
          type="button"
          className="flip-btn"
          title="Flip double-faced card"
          onClick={(e) => {
            e.stopPropagation();
            setImgFailed(false);
            setFlipped((f) => !f);
          }}
        >
          ↻
        </button>
      )}
    </div>
  );
}
