export interface PipPoint {
  x: number;
  y: number;
}

export interface PipSize {
  width: number;
  height: number;
}

export const DEFAULT_PIP_PADDING = 12;

export function clampPipPosition(
  pos: PipPoint,
  container: PipSize,
  pip: PipSize,
  padding = DEFAULT_PIP_PADDING,
): PipPoint {
  const maxX = Math.max(padding, container.width - pip.width - padding);
  const maxY = Math.max(padding, container.height - pip.height - padding);

  return {
    x: Math.round(Math.min(Math.max(padding, pos.x), maxX)),
    y: Math.round(Math.min(Math.max(padding, pos.y), maxY)),
  };
}

export function getInitialPipPosition(
  container: PipSize,
  pip: PipSize,
  topOffset = 72,
  padding = 16,
): PipPoint {
  return clampPipPosition(
    {
      x: container.width - pip.width - padding,
      y: topOffset,
    },
    container,
    pip,
    DEFAULT_PIP_PADDING,
  );
}
