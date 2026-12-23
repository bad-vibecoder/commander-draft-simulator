import { useState, useEffect } from 'react';
import { CardInstance } from '@shared/types';

interface CardInspectorProps {
  card: CardInstance | null;
  actionLabel?: string;
  onAction?: () => void;
}

const PIP_COLORS: Record<string, string> = {
  W: 'pip-w',
  U: 'pip-u',
  B: 'pip-b',
  R: 'pip-r',
  G: 'pip-g',
};

export function CardInspector({ card, actionLabel, onAction }: CardInspectorProps) {
  const [flipped, setFlipped] = useState(false);

  useEffect(() => {
    setFlipped(false);
  }, [card?.instanceId]);

  if (!card) {
    return (
      <aside className="inspector">
        <div className="inspector-empty">
          Hover or click a card to inspect its details.
        </div>
      </aside>
    );
  }

  const meta = card.metadata;
  const activeUrl = flipped ? meta?.backImageUrl : meta?.imageUrl;
  const hasBack = Boolean(meta?.backImageUrl);

  return (
    <aside className="inspector">
      <div className="inspector-art">
        {activeUrl ? (
          <img src={activeUrl} alt={card.name} draggable={false} />
        ) : (
          <div className="inspector-no-art">
            <div className="inspector-card-title">{card.name}</div>
            {meta?.manaCost && <div className="inspector-mana">{meta.manaCost}</div>}
            <div className="inspector-type">{meta?.typeLine}</div>
            <div className="inspector-oracle">{meta?.oracleText}</div>
          </div>
        )}
        {hasBack && (
          <button
            type="button"
            className="btn btn-secondary btn-sm inspector-flip"
            onClick={() => setFlipped((f) => !f)}
          >
            ↻ Show {flipped ? 'Front' : 'Back'} Face
          </button>
        )}
      </div>

      <div className="inspector-details">
        <div className="inspector-name-row">
          <h3>{flipped && meta?.backName ? meta.backName : card.name}</h3>
          {meta?.manaCost && <span className="mana-text">{meta.manaCost}</span>}
        </div>
        {meta?.typeLine && <div className="inspector-type-line">{meta.typeLine}</div>}

        <div className="inspector-meta-row">
          {meta?.colorIdentity && (
            <div className="pip-row">
              {meta.colorIdentity.length === 0 ? (
                <span className="pip pip-c">C</span>
              ) : (
                meta.colorIdentity.map((c) => (
                  <span key={c} className={`pip ${PIP_COLORS[c] ?? 'pip-c'}`}>
                    {c}
                  </span>
                ))
              )}
            </div>
          )}
          {meta?.rarity && <span className={`rarity-tag rarity-${meta.rarity}`}>{meta.rarity}</span>}
          {meta?.canBeCommander && <span className="cmdr-tag">Commander</span>}
        </div>

        {(flipped ? meta?.backOracleText : meta?.oracleText) && (
          <p className="inspector-oracle-text">
            {flipped ? meta?.backOracleText : meta?.oracleText}
          </p>
        )}

        {actionLabel && onAction && (
          <button type="button" className="btn btn-primary btn-block" onClick={onAction}>
            {actionLabel}
          </button>
        )}
      </div>
    </aside>
  );
}
