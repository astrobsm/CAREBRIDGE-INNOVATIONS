/**
 * Small primitives shared by the Wound Monitor's dialogs: the dialog itself
 * (a Sheet), labelled fields and the toggle chips. Moved out of
 * WoundProgressMonitorPage unchanged, so the batch flow looks the same.
 */

import React from 'react';
import { X } from 'lucide-react';
import { Sheet } from '../../../components/motion';

export const Chip: React.FC<{
  active: boolean;
  onClick: () => void;
  tone?: 'teal' | 'red';
  children: React.ReactNode;
}> = ({ active, onClick, tone = 'teal', children }) => {
  const on = tone === 'red'
    ? 'bg-red-600 text-white border-red-600'
    : 'bg-teal-600 text-white border-teal-600';
  return (
    <button
      type="button" onClick={onClick}
      className={`px-2.5 py-1 rounded-full text-xs font-medium border capitalize transition-colors ${
        active ? on : 'bg-white text-gray-600 border-gray-300 hover:border-gray-400'
      }`}
    >
      {children}
    </button>
  );
};

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block">
    <span className="text-xs font-medium text-gray-600 mb-1 block">{label}</span>
    {children}
  </label>
);

export const NumField: React.FC<{ label: string; value: any; onChange: (v: string) => void }> = ({ label, value, onChange }) => (
  <Field label={label}>
    <input type="number" step="0.1" value={value ?? ''} onChange={e => onChange(e.target.value)} className="w-full border rounded-lg px-2 py-1.5 text-sm tabular-nums" />
  </Field>
);

/**
 * The page's dialogs. `picker`: a pick-from-a-list view, so it may be swiped
 * away and its search box is not unsaved work. `hasUnsavedInput`: passed to
 * the Sheet (false for a dialog whose work is kept elsewhere, e.g. on the device).
 */
export const Modal: React.FC<{
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
  picker?: boolean;
  hasUnsavedInput?: boolean;
}> = ({ title, onClose, children, wide, picker, hasUnsavedInput }) => (
  <Sheet onClose={onClose} label={title} size={wide ? '2xl' : 'lg'} scroll="content" className="max-h-[calc(100vh-2rem)]" closeOnBackdrop={false} dragToDismiss={picker} hasUnsavedInput={picker ? false : hasUnsavedInput}>
    {close => (<>
      <div className="flex items-center justify-between p-4 border-b">
        <h3 className="font-semibold text-gray-900">{title}</h3>
        <button onClick={close} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400" aria-label="Close"><X className="w-4 h-4" /></button>
      </div>
      <div className="p-4 overflow-y-auto">{children}</div>
    </>)}
  </Sheet>
);
