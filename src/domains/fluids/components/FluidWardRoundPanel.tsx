/**
 * The ward round's fluid summary: the last full chart day (08:00–08:00),
 * today so far, and the verdicts, with a link to the Fluids tab.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { fmtMl, fmtNet } from '../chart';
import { fluidsHref } from '../summary';
import { useFluidPicture } from '../useFluidPicture';
import FluidStatusCard from './FluidStatusCard';

export const FluidWardRoundPanel: React.FC<{ patientId: string }> = ({ patientId }) => {
  const { picture } = useFluidPicture(patientId);
  if (!picture) return null;
  const y = picture.yesterday;
  const charted = y.entries.length > 0 || picture.today.entries.length > 0;
  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-2" aria-label="Fluids" data-testid="ward-round-fluids">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-gray-900">Fluids</h4>
        <Link to={fluidsHref(patientId)} className="text-sm text-sky-700">Fluid chart</Link>
      </div>
      {!charted ? (
        <p className="text-xs text-gray-500">Nothing on the fluid chart since yesterday 08:00.</p>
      ) : (
        <>
          {y.entries.length > 0 && (
            <p className="text-sm text-gray-800">
              <span className="text-gray-500">Last chart day {y.start.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} 08:00–08:00:</span>{' '}
              in {fmtMl(y.totals.inMl)}, out {fmtMl(y.totals.outMl)} (urine {fmtMl(y.totals.urineMl)}{y.totals.lossesMl ? `, drains / other losses ${fmtMl(y.totals.lossesMl)}` : ''}), net <strong>{fmtNet(y.totals.netMl)}</strong>
            </p>
          )}
          <FluidStatusCard picture={picture} patientId={patientId} compact />
        </>
      )}
    </section>
  );
};

export default FluidWardRoundPanel;
