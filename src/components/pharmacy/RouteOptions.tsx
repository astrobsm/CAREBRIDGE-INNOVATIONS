/**
 * The <option>s of a Route select: the drug's usual routes first, then every
 * other route (owner request 20 Dec 2026: every route can be picked, oral,
 * topical, IM, SC, IV, intrathecal and the rest). Put inside a <select>.
 */
import { routeGroups, routeLabel } from '../../data/dosing/routes';

interface Props {
  /** The drug's usual routes; none: every route in one list. */
  usual?: readonly string[];
  /** The value the form saves for a route (post-op notes keep 'iv', 'im', 'sc'). */
  routeValue?: (route: string) => string;
  /** The current value, kept as an option when it is in neither list. */
  current?: string;
}

export default function RouteOptions({ usual = [], routeValue = (r: string) => r, current }: Props) {
  const { usual: u, others } = routeGroups(usual);
  const opt = (r: string) => <option key={r} value={routeValue(r)}>{routeLabel(r)}</option>;
  const known = new Set([...u, ...others].map(r => routeValue(r)));
  return (
    <>
      {current && !known.has(current) && <option value={current}>{routeLabel(current) || current}</option>}
      {u.length > 0 ? (
        <>
          <optgroup label="Usual for this drug">{u.map(opt)}</optgroup>
          <optgroup label="All other routes">{others.map(opt)}</optgroup>
        </>
      ) : others.map(opt)}
    </>
  );
}
