import { cn } from '../lib/cn';

export interface AnimatedBeamEdge {
  id: string;
  d: string;
  active?: boolean;
}

export interface AnimatedBeamProps {
  edges: readonly AnimatedBeamEdge[];
  viewBox?: string;
  className?: string;
}

export function AnimatedBeam({
  edges,
  viewBox = '0 0 220 90',
  className,
}: AnimatedBeamProps) {
  return (
    <svg
      viewBox={viewBox}
      className={cn('w-full overflow-visible', className)}
      aria-hidden
    >
      {edges.map((edge) => (
        <g key={edge.id}>
          <path
            d={edge.d}
            fill="none"
            stroke="currentColor"
            strokeOpacity={edge.active ? 0.35 : 0.14}
            strokeWidth={edge.active ? 2.5 : 1.5}
          />
          {edge.active && (
            <path
              d={edge.d}
              fill="none"
              stroke="hsl(var(--brand))"
              strokeWidth={2.5}
              className="sen-beam-flow"
            />
          )}
        </g>
      ))}
    </svg>
  );
}
