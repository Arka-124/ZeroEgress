/** A recipe that arrived by link, waiting for the Workflows screen to pick it up. */
import type { Recipe } from '../engine/workflow/workflow';

let incoming: Recipe | null = null;
export const INCOMING_RECIPE_EVENT = 'zeroegress:incoming-recipe';

export function deliverRecipe(r: Recipe): void {
  incoming = r;
  window.dispatchEvent(new Event(INCOMING_RECIPE_EVENT));
}
/** Read without clearing: a suspended first render may run the initializer again. */
export const peekRecipe = (): Recipe | null => incoming;
export function clearRecipe(): void {
  incoming = null;
}
