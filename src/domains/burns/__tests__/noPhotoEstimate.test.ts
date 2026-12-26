import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// The burn photo estimate picked regions, size and depth at random and could
// drive fluids. It was removed on 26 Dec 2026; this keeps it out.
describe('burn assessment helper', () => {
  const src = readFileSync(resolve(__dirname, '../components/AIBurnExpert.tsx'), 'utf8');
  it('has no random numbers', () => { expect(src).not.toMatch(/Math\.random/); });
  it('has no photo estimate', () => {
    expect(src).not.toMatch(/@tensorflow|getUserMedia|performBurnColorAnalysis|Estimate from photo/);
  });
});
