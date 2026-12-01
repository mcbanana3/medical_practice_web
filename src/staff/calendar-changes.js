const overlaps = (a, b) => Date.parse(a.startsAt) < Date.parse(b.endsAt) && Date.parse(a.endsAt) > Date.parse(b.startsAt);

export function calendarChanges(data, closed, blockedStarts) {
  const selected = new Set(blockedStarts);
  const blocks = data.slots.filter(slot => selected.has(slot.startsAt));
  // Match the server's preservation of older blocks outside the current slot grid.
  if (selected.size) blocks.push(...data.blocks.filter(block => !data.slots.some(slot => overlaps(slot, block))));
  const wasAffected = booking => data.closed || data.blocks.some(block => overlaps(booking, block));
  const affected = data.bookings.filter(booking => !wasAffected(booking) && (closed || blocks.some(block => overlaps(booking, block))));
  const newlyBlocked = data.slots.filter(slot => selected.has(slot.startsAt) && !slot.blocked);
  const released = data.slots.filter(slot => !selected.has(slot.startsAt) && slot.blocked);
  return {affected, newlyBlocked, released, changed: closed !== data.closed || newlyBlocked.length > 0 || released.length > 0};
}
