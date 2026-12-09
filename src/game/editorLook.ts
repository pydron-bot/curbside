/**
 * The graph editor's VIEW IN 3D link (`?world=…&edit=1&look=x,z`): kept
 * apart from the editor so the game can read it at boot without loading it.
 */

/** Where `?edit=1&look=x,z` asks the camera to start, or null. */
export function editorLookAt(search: string): { x: number; z: number } | null {
  let q: URLSearchParams;
  try {
    q = new URLSearchParams(search);
  } catch {
    return null;
  }
  if (q.get('edit') !== '1') return null;
  const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(q.get('look') ?? '');
  if (!m) return null;
  const x = Number(m[1]);
  const z = Number(m[2]);
  return Math.abs(x) < 4096 && Math.abs(z) < 4096 ? { x, z } : null;
}
