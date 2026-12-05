/**
 * Recipe links: a whole workflow packed into the URL fragment (#recipe=…). The fragment is
 * never sent to a server, and passwords are stripped before packing, so sharing a link
 * shares the steps only.
 */
import { exportRecipe, importRecipe, type Recipe } from './workflow.ts';

const PARAM = 'recipe';

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function encodeRecipe(recipe: Recipe): string {
  const compact = JSON.stringify(JSON.parse(exportRecipe(recipe)));
  return toBase64Url(new TextEncoder().encode(compact));
}

export function recipeLink(recipe: Recipe, base: string): string {
  return `${base.replace(/#.*$/, '')}#${PARAM}=${encodeRecipe(recipe)}`;
}

/** Reads a recipe from a URL fragment such as "#recipe=…". Returns null when there is none. */
export function readRecipeFromHash(hash: string): Recipe | null {
  const m = new RegExp(`(?:^#|&)${PARAM}=([A-Za-z0-9_-]+)`).exec(hash);
  if (!m) return null;
  let json: string;
  try {
    json = new TextDecoder().decode(fromBase64Url(m[1]));
  } catch {
    throw new Error('This recipe link is damaged. Ask for the link again.');
  }
  return importRecipe(json);
}
