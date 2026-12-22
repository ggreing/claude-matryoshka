/**
 * Inside the Matryoshka workspace every part is told where it is used, so a memo left on it
 * reaches the file that placed it and not only this kit. Each part hands that on to the thing
 * it draws. Outside the workspace nothing is passed and this adds nothing.
 */
export function usedAt(props: object): { 'userData-mxAt'?: string } {
  const at = (props as Record<string, unknown>)['data-mx-at'];
  return typeof at === 'string' ? { 'userData-mxAt': at } : {};
}
