/**
 * The wound monitor's ?returnTo= (a review's "Measure now"): only an in-app
 * path is honoured: one leading "/", never "//", a backslash or a scheme, so
 * the link can never send the clinician to another site.
 */
export function safeReturnPath(v: string | null | undefined): string | null {
  if (!v || !v.startsWith('/') || v.startsWith('//') || v.includes('\\') || /^\/[a-z]+:/i.test(v)) return null;
  return v;
}
