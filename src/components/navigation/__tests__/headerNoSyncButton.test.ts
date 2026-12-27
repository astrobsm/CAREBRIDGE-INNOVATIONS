import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// The owner asked on 27 Dec 2026 to keep the top-bar sync button (spinning
// arrows) hidden. The online/offline pill shows at every width instead.
describe('top bar', () => {
  const src = readFileSync(resolve(__dirname, '../Header.tsx'), 'utf8');
  it('does not show the sync button', () => {
    expect(src).not.toMatch(/<SyncIndicator/);
  });
  it('shows the online/offline status at every width', () => {
    expect(src).not.toMatch(/hidden xl:flex items-center gap-2/);
    expect(src).toMatch(/role="status"/);
  });
});
