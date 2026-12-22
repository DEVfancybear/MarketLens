import {
  TECHNICAL_ZONES,
  type TechnicalRating,
  type TechnicalZone,
} from "@/services/symbolDetails/technicalRating";

const LABELS: Record<TechnicalZone, string> = {
  strongSell: "Strong sell",
  sell: "Sell",
  neutral: "Neutral",
  buy: "Buy",
  strongBuy: "Strong buy",
};

// Geometry of TradingView's gauge (its svg viewBox), angles from the left end.
const CENTER_X = 158;
const CENTER_Y = 158.5;
const RADIUS = 151.68;
const SEGMENT_START = 2.387;
const SEGMENT_STEP = 36.456;
const SEGMENT_LENGTH = 29.4;

function arcPoint(degrees: number): string {
  const angle = (degrees * Math.PI) / 180;
  const x = CENTER_X - RADIUS * Math.cos(angle);
  const y = CENTER_Y - RADIUS * Math.sin(angle);
  return `${x.toFixed(2)} ${y.toFixed(2)}`;
}

function segmentPath(index: number): string {
  const start = SEGMENT_START + SEGMENT_STEP * index;
  return `M ${arcPoint(start)} A ${RADIUS} ${RADIUS} 0 0 1 ${arcPoint(start + SEGMENT_LENGTH)}`;
}

/** Rotation of the right-pointing needle to the middle of its zone. */
function needleAngle(zone: TechnicalZone): number {
  return (
    SEGMENT_START + SEGMENT_LENGTH / 2 + SEGMENT_STEP * TECHNICAL_ZONES.indexOf(zone) - 180
  );
}

/** Buy/sell gauge of the daily technical rating; no needle until it is known. */
export function TechnicalsGauge({ rating }: { rating: TechnicalRating | null }) {
  const label = rating ? LABELS[rating.zone] : "—";
  return (
    <div className="sd-gauge">
      <svg viewBox="0 0 316 158.5" role="img" aria-label={label}>
        {TECHNICAL_ZONES.map((zone, index) => (
          <path key={zone} className="sd-gauge-segment" data-zone={zone} d={segmentPath(index)} />
        ))}
        {rating && (
          <g className="sd-gauge-needle" style={{ transform: `rotate(${needleAngle(rating.zone)}deg)` }}>
            <path d="M 158 142.5 L 268.5 148.9 L 268.5 152.1 L 158 158.5 Z" />
            <circle cx="158" cy="150.5" r="8" />
          </g>
        )}
      </svg>
      {/* Keyed: the DOM localizer translates a text node once per element. */}
      <div key={label} className="sd-gauge-label" data-zone={rating?.zone}>
        {label}
      </div>
    </div>
  );
}
