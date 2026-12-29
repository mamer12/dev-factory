/** A drawing board that takes every stroke and shows nothing, so painted surfaces can be made without a browser. */
export function paperDocument(): { createElement: () => unknown } {
  const board = (canvas: { width: number; height: number }): unknown => new Proxy({ canvas }, {
    get: (own, key) => {
      if (key in own) return own[key as 'canvas'];
      if (key === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      if (key === 'measureText') return () => ({ width: 10 });
      return () => ({ addColorStop: () => {} });
    },
    set: () => true,
  });
  return { createElement: () => { const canvas = { width: 1, height: 1, getContext: () => board(canvas) }; return canvas; } };
}
