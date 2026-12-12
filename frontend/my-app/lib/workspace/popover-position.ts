/** Room kept between a popover and the window's edge, in pixels. */
const EDGE_MARGIN = 16;

/**
 * Where a popover opens under its button so it stays on screen: aligned to the
 * button's left edge when it fits, else to its right edge, else on whichever side
 * has more room, shrunk to that room.
 */
export function popoverPlacement({
  anchorLeft,
  anchorRight,
  width,
  viewportWidth,
}: {
  anchorLeft: number;
  anchorRight: number;
  width: number;
  viewportWidth: number;
}): { align: 'left' | 'right'; maxWidth: number } {
  const roomOpeningRight = viewportWidth - EDGE_MARGIN - anchorLeft;
  const roomOpeningLeft = anchorRight - EDGE_MARGIN;
  if (roomOpeningRight >= width) return { align: 'left', maxWidth: width };
  if (roomOpeningLeft >= width) return { align: 'right', maxWidth: width };
  return roomOpeningRight >= roomOpeningLeft
    ? { align: 'left', maxWidth: roomOpeningRight }
    : { align: 'right', maxWidth: roomOpeningLeft };
}
