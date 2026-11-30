/** Only the content surface can paste; card chrome always selects. */
export function cardClickAction(
  inContent: boolean,
  modified: boolean,
  singleClickPaste: boolean,
  doubleClick = false
): 'select' | 'paste' | 'none' {
  if (doubleClick) return inContent && !modified && !singleClickPaste ? 'paste' : 'none';
  return !inContent || modified || !singleClickPaste ? 'select' : 'paste';
}
