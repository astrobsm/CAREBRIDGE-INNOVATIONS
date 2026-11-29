// ============================================================
// AstroHEALTH Patient Selector Component
// Reusable patient search and selection for all forms
// With Quick-Add functionality for new patients
// ============================================================

import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Search, 
  X, 
  User, 
  Loader2, 
  AlertCircle,
  Phone,
  Calendar,
  CheckCircle,
  UserPlus,
  Save,
  ArrowLeft,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { patientService } from '../../services/patientService';
import { usePatientById } from '../../services/patientHooks';
import { db } from '../../database/db';
import { EncounterHospitalField } from '../hospital/EncounterHospitalField';
import type { Hospital, Patient } from '../../types';
import { HospitalNumberField, numberCheckBlocks, type NumberCheck } from '../../domains/patients/components/HospitalNumberField';
import { isDuplicateHospitalNumberError } from '../../domains/patients/services/patientDedupeService';
import { registerNewPatient } from '../../domains/patients/services/registration';
import { useRegistrationHospital } from '../../domains/patients/components/useRegistrationHospital';
import { maskDdMmYyyy, resolveOptionalDateOfBirth, formatDdMmYyyy, ageFromDob, type DobMode } from '../../domains/patients/registration';

// ============================================================
// QUICK ADD PATIENT FORM
// ============================================================

interface QuickAddPatientFormData {
  firstName: string;
  lastName: string;
  phone: string;
  address: string;
  /** Optional, no preselection: an untouched field never records Male. */
  gender: '' | 'male' | 'female';
  dobMode: DobMode;
  /** dd/mm/yyyy */
  dateOfBirth: string;
  ageYears: string;
  hospitalNumber: string;
}

function QuickAddPatientForm({
  onSave,
  onCancel,
  initialName,
  hospitalId,
}: {
  onSave: (patient: Patient) => void;
  onCancel: () => void;
  initialName?: string;
  /** Hospital the selector is scoped to; the new patient is registered there. */
  hospitalId?: string;
}) {
  const [formData, setFormData] = useState<QuickAddPatientFormData>({
    firstName: initialName?.split(' ')[0] || '',
    lastName: initialName?.split(' ').slice(1).join(' ') || '',
    phone: '',
    address: '',
    gender: '',
    dobMode: 'dob',
    dateOfBirth: '',
    ageYears: '',
    hospitalNumber: '',
  });
  // The selector's hospital, else the New Patient page's default.
  const { user, hospitalId: registeringAt, hospitalName: registeringName } = useRegistrationHospital(hospitalId);
  const dobPreview = resolveOptionalDateOfBirth({ mode: formData.dobMode, dobText: formData.dateOfBirth, ageText: formData.ageYears });
  const [saving, setSaving] = useState(false);
  const [numberCheck, setNumberCheck] = useState<NumberCheck>({ state: 'empty' });

  // The number is already registered: carry on with that patient instead.
  const pickExisting = async (id: string) => {
    const existing = await db.patients.get(id) ?? await patientService.getById(id);
    if (existing) {
      toast.success(`Using existing record for ${existing.firstName} ${existing.lastName}`);
      onSave(existing);
    } else {
      toast.error('That patient is registered elsewhere and has not reached this device yet. Sync and search again.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!formData.firstName.trim() || !formData.lastName.trim()) {
      toast.error('First name and last name are required');
      return;
    }

    if (numberCheckBlocks(numberCheck)) {
      toast.error(numberCheck.state === 'checking'
        ? 'Still checking the hospital number - try again in a moment.'
        : 'This hospital number is already registered - use the existing patient.');
      return;
    }

    setSaving(true);
    try {
      // The same save as the New Patient page (fields, auto-number, date of
      // birth, hospital, cloud sync): see registerNewPatient.
      const { patient: newPatient, message } = await registerNewPatient({
        firstName: formData.firstName,
        lastName: formData.lastName,
        gender: formData.gender,
        phone: formData.phone,
        address: formData.address,
        dobMode: formData.dobMode,
        dateOfBirth: formData.dateOfBirth,
        ageYears: formData.ageYears,
        folderNumber: formData.hospitalNumber,
        hospitalId: registeringAt,
      }, user);
      toast.success(message);
      onSave(newPatient);
    } catch (error) {
      console.error('Failed to add patient:', error);
      toast.error(isDuplicateHospitalNumberError(error) || error instanceof Error ? error.message : 'Failed to register patient');
    } finally {
      setSaving(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      className="border-t border-gray-200"
    >
      <form onSubmit={handleSubmit} className="p-4 space-y-3 bg-sky-50/50">
        <div className="flex items-center gap-2 mb-3">
          <UserPlus size={18} className="text-sky-600" />
          <span className="font-medium text-gray-900">Quick Add Patient</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">First Name *</label>
            <input
              type="text"
              value={formData.firstName}
              onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
              placeholder="First name"
              autoFocus
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Last Name *</label>
            <input
              type="text"
              value={formData.lastName}
              onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
              placeholder="Last name"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Sex</label>
            <select
              value={formData.gender}
              onChange={(e) => setFormData({ ...formData, gender: e.target.value as QuickAddPatientFormData['gender'] })}
              title="Patient sex (optional)"
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
            >
              <option value="">Choose…</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Phone</label>
            <input
              type="tel"
              inputMode="tel"
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
              placeholder="08012345678"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="block text-xs font-medium text-gray-700">
                {formData.dobMode === 'dob' ? 'Date of birth' : 'Age (years)'}
              </span>
              <button
                type="button"
                onClick={() => setFormData({ ...formData, dobMode: formData.dobMode === 'dob' ? 'age' : 'dob' })}
                className="text-xs font-medium text-sky-700 hover:underline"
              >
                {formData.dobMode === 'dob' ? 'Age only' : 'Date of birth'}
              </button>
            </div>
            {formData.dobMode === 'dob' ? (
              <input
                aria-label="Date of birth (dd/mm/yyyy)"
                inputMode="numeric"
                placeholder="dd/mm/yyyy"
                value={formData.dateOfBirth}
                onChange={(e) => setFormData({ ...formData, dateOfBirth: maskDdMmYyyy(e.target.value) })}
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                autoComplete="off"
              />
            ) : (
              <input
                aria-label="Age in years"
                inputMode="numeric"
                placeholder="e.g. 45"
                value={formData.ageYears}
                onChange={(e) => setFormData({ ...formData, ageYears: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                autoComplete="off"
              />
            )}
            {!dobPreview.ok ? (
              <p className="text-xs text-red-600 mt-1">{dobPreview.error}</p>
            ) : dobPreview.dateOfBirth && (
              <p className="text-xs text-gray-600 mt-1">
                {dobPreview.dobEstimated
                  ? <>Date of birth {formatDdMmYyyy(dobPreview.dateOfBirth)} <span className="font-semibold text-amber-700">(estimated)</span></>
                  : <>Age {ageFromDob(dobPreview.dateOfBirth)} years</>}
              </p>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Address</label>
            <input
              type="text"
              value={formData.address}
              onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
              placeholder="Contact address"
            />
          </div>
        </div>

        <HospitalNumberField
          value={formData.hospitalNumber}
          onChange={(v) => setFormData({ ...formData, hospitalNumber: v })}
          hospitalId={registeringAt}
          onCheck={setNumberCheck}
          onUseExisting={(m) => { void pickExisting(m.id); }}
          hint="Optional - leave blank to auto-generate (CB + YY + 5 digits)"
          labelClassName="block text-xs font-medium text-gray-700 mb-1"
          inputClassName="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
        />

        {registeringName && (
          <p className="text-xs text-gray-500">Registering at {registeringName}.</p>
        )}

        <div className="flex gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 px-3 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
          >
            <ArrowLeft size={14} className="inline mr-1" />
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 px-3 py-2 text-sm font-medium text-white bg-sky-600 rounded-lg hover:bg-sky-700 disabled:opacity-50 transition-colors"
          >
            {saving ? (
              <Loader2 size={14} className="inline mr-1 animate-spin" />
            ) : (
              <Save size={14} className="inline mr-1" />
            )}
            Save Patient
          </button>
        </div>

        <p className="text-xs text-gray-500 text-center">
          Full details can be added later from Patient Record
        </p>
      </form>
    </motion.div>
  );
}

// ============================================================
// TYPES
// ============================================================

export interface PatientSelectorProps {
  value?: string;
  onChange: (patientId: string | undefined, patient?: Patient) => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  error?: string;
  hospitalId?: string;
  className?: string;
  showAddNew?: boolean;
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'default' | 'minimal';
  /**
   * Show a "seen at" hospital field once a patient is chosen.
   *
   * Every page that picks a patient then files a record somewhere, and the
   * hospital it files under used to be the patient's registration — which is
   * wrong the moment the patient is seen anywhere else. Drive these from
   * useEncounterHospital so the default, the reset on patient change and the
   * difference notice all behave the same wherever a patient is selected.
   */
  showEncounterHospital?: boolean;
  encounterHospitalId?: string;
  onEncounterHospitalChange?: (id: string | undefined) => void;
  /** From useEncounterHospital, for the notice under the field. */
  registeredHospital?: Hospital;
  isEncounterElsewhere?: boolean;
  encounterHospitalLabel?: string;
}

export interface PatientDisplayProps {
  patient: Patient | undefined;
  loading?: boolean;
  showDetails?: boolean;
  showVitals?: boolean;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

// ============================================================
// PATIENT SELECTOR COMPONENT
// ============================================================

export function PatientSelector({
  value,
  onChange,
  placeholder = 'Search patient by name or hospital number...',
  disabled = false,
  required = false,
  error,
  hospitalId,
  className = '',
  showAddNew = true,
  label,
  size = 'md',
  variant: _variant = 'default',
  showEncounterHospital = false,
  encounterHospitalId,
  onEncounterHospitalChange,
  registeredHospital,
  isEncounterElsewhere = false,
  encounterHospitalLabel,
}: PatientSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(false);
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceTimer = useRef<NodeJS.Timeout>();

  // Get selected patient details
  const { patient: selectedPatient, loading: _patientLoading } = usePatientById(value);

  // Handle search
  useEffect(() => {
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current);
    }

    if (searchQuery.length < 2) {
      setSearchResults([]);
      setLoading(false);
      return;
    }

    setLoading(true);

    debounceTimer.current = setTimeout(async () => {
      try {
        const results = await patientService.quickSearch(searchQuery, 50);
        const filtered = hospitalId 
          ? results.filter(p => p.registeredHospitalId === hospitalId)
          : results;
        setSearchResults(filtered);
      } catch (err) {
        console.error('Patient search error:', err);
        setSearchResults([]);
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => {
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current);
      }
    };
  }, [searchQuery, hospitalId]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setSearchQuery('');
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelect = useCallback((patient: Patient) => {
    onChange(patient.id, patient);
    setIsOpen(false);
    setSearchQuery('');
    setSearchResults([]);
  }, [onChange]);

  const handleClear = useCallback(() => {
    onChange(undefined, undefined);
    setSearchQuery('');
    setSearchResults([]);
    inputRef.current?.focus();
  }, [onChange]);

  const handleFocus = useCallback(() => {
    setIsOpen(true);
  }, []);

  const sizeClasses = {
    sm: 'h-9 text-sm',
    md: 'h-10 text-base',
    lg: 'h-12 text-lg',
  };

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      {label && (
        <label className="block text-sm font-medium text-gray-700 mb-1">
          {label}
          {required && <span className="text-red-500 ml-1">*</span>}
        </label>
      )}

      {/* Selected Patient Display or Search Input */}
      {selectedPatient && !isOpen ? (
        <div 
          className={`
            flex items-center justify-between border rounded-lg px-3 py-2 bg-white
            ${disabled ? 'bg-gray-50 cursor-not-allowed' : 'cursor-pointer hover:border-sky-300'}
            ${error ? 'border-red-300' : 'border-gray-300'}
            ${sizeClasses[size]}
          `}
          onClick={() => !disabled && setIsOpen(true)}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 bg-gradient-to-br from-sky-400 to-indigo-500 rounded-full flex items-center justify-center text-white text-sm font-medium flex-shrink-0">
              {selectedPatient.firstName?.[0]}{selectedPatient.lastName?.[0]}
            </div>
            <div className="min-w-0">
              <p className="font-medium text-gray-900 truncate">
                {selectedPatient.firstName} {selectedPatient.lastName}
              </p>
              <p className="text-xs text-gray-500 truncate">
                {selectedPatient.hospitalNumber} • {patientService.calculateAge(selectedPatient.dateOfBirth)}
              </p>
            </div>
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleClear();
              }}
              className="p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-gray-600"
            >
              <X size={16} />
            </button>
          )}
        </div>
      ) : (
        <div className="relative">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            ref={inputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={handleFocus}
            placeholder={placeholder}
            disabled={disabled}
            className={`
              w-full pl-10 pr-10 border rounded-lg
              ${disabled ? 'bg-gray-50 cursor-not-allowed' : 'bg-white'}
              ${error ? 'border-red-300 focus:ring-red-500 focus:border-red-500' : 'border-gray-300 focus:ring-sky-500 focus:border-sky-500'}
              ${sizeClasses[size]}
              focus:outline-none focus:ring-2
            `}
          />
          {loading && (
            <Loader2 size={18} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 animate-spin" />
          )}
          {!loading && searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchResults([]);
              }}
              title="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 hover:bg-gray-100 rounded-full text-gray-400 hover:text-gray-600"
            >
              <X size={16} />
            </button>
          )}
        </div>
      )}

      {/* Dropdown Results */}
      <AnimatePresence>
        {isOpen && (searchQuery.length >= 2 || (!value && searchQuery.length === 0)) && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="absolute z-50 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-80 overflow-y-auto"
          >
            {loading ? (
              <div className="flex items-center justify-center p-4 text-gray-500">
                <Loader2 size={20} className="animate-spin mr-2" />
                Searching...
              </div>
            ) : searchResults.length > 0 ? (
              <ul className="py-1">
                {searchResults.map((patient) => (
                  <li key={patient.id}>
                    <button
                      type="button"
                      onClick={() => handleSelect(patient)}
                      className="w-full px-4 py-3 flex items-center gap-3 hover:bg-sky-50 transition-colors text-left"
                    >
                      <div className="w-10 h-10 bg-gradient-to-br from-sky-400 to-indigo-500 rounded-full flex items-center justify-center text-white font-medium flex-shrink-0">
                        {patient.firstName?.[0]}{patient.lastName?.[0]}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-gray-900">
                          {patient.firstName} {patient.lastName}
                        </p>
                        <div className="flex items-center gap-3 text-xs text-gray-500">
                          <span className="font-mono">{patient.hospitalNumber}</span>
                          <span>•</span>
                          <span>{patientService.calculateAge(patient.dateOfBirth)}</span>
                          <span>•</span>
                          <span className="capitalize">{patient.gender}</span>
                        </div>
                        {patient.phone && (
                          <div className="flex items-center gap-1 text-xs text-gray-400 mt-0.5">
                            <Phone size={10} />
                            {patient.phone}
                          </div>
                        )}
                      </div>
                      <CheckCircle size={18} className={value === patient.id ? 'text-sky-500' : 'text-gray-200'} />
                    </button>
                  </li>
                ))}
                {/* Add New Patient Option */}
                {showAddNew && !showQuickAdd && (
                  <li className="border-t border-gray-100">
                    <button
                      type="button"
                      onClick={() => setShowQuickAdd(true)}
                      className="w-full px-4 py-3 flex items-center gap-3 hover:bg-emerald-50 transition-colors text-left text-emerald-700"
                    >
                      <div className="w-10 h-10 bg-emerald-100 rounded-full flex items-center justify-center text-emerald-600 flex-shrink-0">
                        <UserPlus size={20} />
                      </div>
                      <div className="flex-1">
                        <p className="font-medium">Add New Patient</p>
                        <p className="text-xs text-emerald-600">Quick register with name & contact</p>
                      </div>
                    </button>
                  </li>
                )}
              </ul>
            ) : searchQuery.length >= 2 ? (
              <div className="p-4 text-center">
                <AlertCircle size={24} className="mx-auto text-gray-400 mb-2" />
                <p className="text-gray-500 text-sm">No patients found for "{searchQuery}"</p>
                {showAddNew && !showQuickAdd && (
                  <button
                    type="button"
                    onClick={() => setShowQuickAdd(true)}
                    className="inline-flex items-center gap-1 mt-3 px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 text-sm font-medium transition-colors"
                  >
                    <UserPlus size={16} />
                    Add "{searchQuery}" as New Patient
                  </button>
                )}
              </div>
            ) : !showQuickAdd ? (
              <div className="p-4">
                <p className="text-center text-gray-500 text-sm mb-3">Type at least 2 characters to search</p>
                {showAddNew && (
                  <button
                    type="button"
                    onClick={() => setShowQuickAdd(true)}
                    className="w-full flex items-center gap-3 p-3 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors text-emerald-700"
                  >
                    <UserPlus size={20} />
                    <div>
                      <p className="font-medium text-sm">Add New Patient</p>
                      <p className="text-xs text-emerald-600">Quick register with name & contact</p>
                    </div>
                  </button>
                )}
              </div>
            ) : null}

            {/* Quick Add Form */}
            <AnimatePresence>
              {showQuickAdd && (
                <QuickAddPatientForm
                  initialName={searchQuery}
                  hospitalId={hospitalId}
                  onSave={(patient) => {
                    setShowQuickAdd(false);
                    handleSelect(patient);
                  }}
                  onCancel={() => setShowQuickAdd(false)}
                />
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Error Message */}
      {error && (
        <p className="mt-1 text-sm text-red-600 flex items-center gap-1">
          <AlertCircle size={14} />
          {error}
        </p>
      )}

      {/* Where this visit is happening — asked here because this is where the
          patient is chosen, and the answer is what the record gets filed under. */}
      {showEncounterHospital && selectedPatient && onEncounterHospitalChange && (
        <EncounterHospitalField
          className="mt-3"
          patient={selectedPatient}
          value={encounterHospitalId}
          onChange={onEncounterHospitalChange}
          registeredHospital={registeredHospital}
          isElsewhere={isEncounterElsewhere}
          {...(encounterHospitalLabel ? { label: encounterHospitalLabel } : {})}
        />
      )}
    </div>
  );
}

// ============================================================
// PATIENT DISPLAY COMPONENT
// Shows patient info in read-only format
// ============================================================

export function PatientDisplay({
  patient,
  loading = false,
  showDetails = true,
  className = '',
  size = 'md',
}: PatientDisplayProps) {
  if (loading) {
    return (
      <div className={`flex items-center gap-3 ${className}`}>
        <div className="w-10 h-10 bg-gray-200 rounded-full animate-pulse" />
        <div className="space-y-2">
          <div className="h-4 w-32 bg-gray-200 rounded animate-pulse" />
          <div className="h-3 w-24 bg-gray-200 rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (!patient) {
    return (
      <div className={`flex items-center gap-3 text-gray-400 ${className}`}>
        <div className="w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center">
          <User size={20} />
        </div>
        <span className="text-sm">No patient selected</span>
      </div>
    );
  }

  const sizeConfig = {
    sm: { avatar: 'w-8 h-8 text-xs', text: 'text-sm', subtext: 'text-xs' },
    md: { avatar: 'w-10 h-10 text-sm', text: 'text-base', subtext: 'text-xs' },
    lg: { avatar: 'w-12 h-12 text-base', text: 'text-lg', subtext: 'text-sm' },
  };

  const config = sizeConfig[size];

  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <div className={`${config.avatar} bg-gradient-to-br from-sky-400 to-indigo-500 rounded-full flex items-center justify-center text-white font-medium`}>
        {patient.firstName?.[0]}{patient.lastName?.[0]}
      </div>
      <div>
        <p className={`font-medium text-gray-900 ${config.text}`}>
          {patient.firstName} {patient.lastName}
        </p>
        {showDetails && (
          <div className={`flex items-center gap-2 ${config.subtext} text-gray-500`}>
            <span className="font-mono">{patient.hospitalNumber}</span>
            <span>•</span>
            <span>{patientService.calculateAge(patient.dateOfBirth)}</span>
            <span>•</span>
            <span className="capitalize">{patient.gender}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================
// PATIENT CARD COMPONENT
// Full patient info card for details display
// ============================================================

export interface PatientCardProps {
  patientId: string | undefined;
  showActions?: boolean;
  showVitals?: boolean;
  showAdmissionStatus?: boolean;
  className?: string;
  onViewDetails?: () => void;
}

export function PatientCard({
  patientId,
  showActions = true,
  showVitals: _showVitals = false,
  showAdmissionStatus: _showAdmissionStatus = true,
  className = '',
  onViewDetails: _onViewDetails,
}: PatientCardProps) {
  const { patient, loading } = usePatientById(patientId);

  if (loading) {
    return (
      <div className={`bg-white rounded-lg border border-gray-200 p-4 animate-pulse ${className}`}>
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 bg-gray-200 rounded-full" />
          <div className="flex-1 space-y-2">
            <div className="h-5 bg-gray-200 rounded w-1/2" />
            <div className="h-4 bg-gray-200 rounded w-1/3" />
            <div className="h-3 bg-gray-200 rounded w-1/4" />
          </div>
        </div>
      </div>
    );
  }

  if (!patient) {
    return (
      <div className={`bg-white rounded-lg border border-gray-200 p-4 text-center ${className}`}>
        <User size={32} className="mx-auto text-gray-300 mb-2" />
        <p className="text-gray-500 text-sm">No patient selected</p>
      </div>
    );
  }

  return (
    <div className={`bg-white rounded-lg border border-gray-200 p-4 ${className}`}>
      <div className="flex items-start gap-4">
        <div className="w-16 h-16 bg-gradient-to-br from-sky-400 to-indigo-500 rounded-full flex items-center justify-center text-white text-xl font-medium flex-shrink-0">
          {patient.firstName?.[0]}{patient.lastName?.[0]}
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="text-lg font-semibold text-gray-900">
            {patient.firstName} {patient.lastName}
          </h3>
          <p className="text-sm text-gray-600 font-mono">{patient.hospitalNumber}</p>
          
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-sm text-gray-500">
            <span className="flex items-center gap-1">
              <Calendar size={14} />
              {patientService.calculateAge(patient.dateOfBirth)}
            </span>
            <span className="capitalize">{patient.gender}</span>
            {patient.bloodGroup && (
              <span className="bg-red-100 text-red-700 px-2 py-0.5 rounded text-xs font-medium">
                {patient.bloodGroup}
              </span>
            )}
            {patient.phone && (
              <span className="flex items-center gap-1">
                <Phone size={14} />
                {patient.phone}
              </span>
            )}
          </div>

          {patient.allergies && patient.allergies.length > 0 && (
            <div className="mt-2 flex items-center gap-1 text-amber-600 text-sm">
              <AlertCircle size={14} />
              <span>Allergies: {patient.allergies.join(', ')}</span>
            </div>
          )}
        </div>
      </div>

      {showActions && (
        <div className="mt-4 pt-3 border-t border-gray-100 flex gap-2">
          <Link
            to={`/patients/${patient.id}`}
            className="flex-1 text-center py-2 text-sm font-medium text-sky-600 hover:bg-sky-50 rounded-lg transition-colors"
          >
            View Full Record
          </Link>
          <Link
            to={`/patients/${patient.id}/encounter`}
            className="flex-1 text-center py-2 text-sm font-medium text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
          >
            Start Encounter
          </Link>
        </div>
      )}
    </div>
  );
}

// ============================================================
// EXPORTS
// ============================================================

export default PatientSelector;
