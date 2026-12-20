// Type-only consumer test. It is compiled by tools/check-public-types.mjs.
// It checks that PostBar and DX Film Edge fields are readable without a text field.
import { decode } from '../index.js';
import type { DecodeResult } from '../index.js';

declare const image: { data: Uint8ClampedArray; width: number; height: number };

const results: DecodeResult[] = decode(image);

for (const result of results) {
  if (result.format === 'postbarc10' || result.format === 'postbard22' || result.format === 'postbarg12') {
    const postalCode: string | undefined = result.postalCode;
    const machineId: string | undefined = result.machineId;
    void postalCode;
    void machineId;
  }
  if (result.format === 'dxfilmedge') {
    const productCode: number | undefined = result.productCode;
    const generation: number | undefined = result.generation;
    const frameNumber: number | undefined = result.frameNumber;
    const halfFrame: boolean | undefined = result.halfFrame;
    void productCode;
    void generation;
    void frameNumber;
    void halfFrame;
  }
  // text can be missing, so a plain string assignment must fail.
  // @ts-expect-error text is optional
  const text: string = result.text;
  void text;
}
