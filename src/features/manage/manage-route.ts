import type { ManageLinkEntry } from './messages';

export type ManageEntry = 'info' | 'actions' | 'memo';
export type ManageRoute =
  { screen: 'picker' } | { screen: 'menu' | ManageEntry | 'delete'; linkId: number };
export type ManageStack = readonly ManageRoute[];

export function initialStack(links: readonly ManageLinkEntry[], entry?: ManageEntry): ManageStack {
  if (links.length > 1) return [{ screen: 'picker' }];
  const link = links[0];
  if (!link) return [];
  const stack: ManageStack = [{ screen: 'menu', linkId: link.linkId }];
  return entry ? push(stack, { screen: entry, linkId: link.linkId }) : stack;
}

export function push(stack: ManageStack, route: ManageRoute): ManageStack {
  return [...stack, route];
}

export function back(stack: ManageStack): ManageStack {
  return stack.length > 1 ? stack.slice(0, -1) : stack;
}

export function rootOf(stack: ManageStack): ManageRoute | undefined {
  return stack[0];
}

export function pickLink(stack: ManageStack, linkId: number, entry?: ManageEntry): ManageStack {
  const root = rootOf(stack);
  if (root?.screen !== 'picker') return stack;
  const menu = push([root], { screen: 'menu', linkId });
  return entry ? push(menu, { screen: entry, linkId }) : menu;
}
