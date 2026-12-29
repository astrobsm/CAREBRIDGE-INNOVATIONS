/**
 * Unified Laboratory & Investigations Page
 * AstroHEALTH Innovations in Healthcare
 * 
 * Combines laboratory requests and investigations into a single professional workflow
 */

import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus,
  Search,
  X,
  Save,
  Upload,
  TrendingUp,
  Clock,
  CheckCircle2,
  Beaker,
  Activity,
  FileImage,
  Calendar,
  User,
  Eye,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  AlertTriangle,
  Printer,
  Download,
  ShieldCheck,
  ClipboardCheck,
  History,
  Send,
  Sparkles,
  Loader2,
  Camera,
  BarChart2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Area,
  AreaChart,
  ReferenceLine,
} from 'recharts';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import { HospitalSelector } from '../../../components/hospital';
import { 
  investigationLabService, 
  testDefinitions, 
  referenceRanges,
  type UnifiedCategory 
} from '../../../services/investigationLabService';
import PathologyRequestForm, { 
  PathologyFormData, 
  defaultPathologyFormData 
} from '../components/PathologyRequestForm';
import { generatePathologyRequestPDF } from '../../../utils/clinicalPdfGenerators';
import { InvestigationApprovalPanel } from '../../../components/investigations';
import ScanToText from '../../../components/common/ScanToText';
import { ScanFieldScope } from '../../scan-queue/components/FieldScan';
import ECGReader from '../components/ECGReader';
import RadiologyReader from '../components/RadiologyReader';
import { scanImageAsText, savedForLaterText, settleReadNow } from '../../scan-queue/textScan';
import { textFieldTarget } from '../../scan-queue/records';
import { FieldScanBanner } from '../../scan-queue/components/FieldScan';
import { proxyChat } from '../../../services/aiProxy';
// investigationApprovalService import removed (unused - approval handled via InvestigationApprovalPanel)
import type { Investigation } from '../../../types';
import { Sheet } from '../../../components/motion';
import { patientFullName } from '../../../utils/patientName';
import LabRequestFormSheet from '../../laboratory/components/LabRequestFormSheet';
import { buildLabRequestDraft, draftFromInvestigation, draftFromInvestigations, type LabRequestFormDraft } from '../../laboratory/labRequestFormSource';
import {
  filterItems,
  groupByPatient,
  groupSummary,
  investigationToItem,
  type LabItem,
  type LabStage,
  type PatientLabGroup,
} from '../../laboratory/labRequestGroups';

// Form schemas
const requestSchema = z.object({
  patientId: z.string().min(1, 'Patient is required'),
  hospitalId: z.string().min(1, 'Hospital is required'),
  priority: z.enum(['routine', 'urgent', 'stat']),
  clinicalDetails: z.string().optional(),
  fasting: z.boolean().optional(),
});

type RequestFormData = z.infer<typeof requestSchema>;

// Tab types
type TabType = 'all' | 'pending' | 'processing' | 'completed' | 'approvals' | 'trends' | 'ecg' | 'radiology';

// The stages each request tab shows; 'all' shows every stage.
const TAB_STAGES: Partial<Record<TabType, LabStage[]>> = {
  all: [],
  pending: ['requested'],
  processing: ['collected', 'processing'],
  completed: ['resulted'],
};

export default function UnifiedLabPage() {
  const { user } = useAuth();
  
  // UI State
  // Opens on every request, one card per patient (owner, 2026-12-01).
  const [activeTab, setActiveTab] = useState<TabType>('all');
  const [showRequestModal, setShowRequestModal] = useState(false);
  // Dashboard "Request Lab" links here with ?request=new: open the request form.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get('request') === 'new') {
      setShowRequestModal(true);
      const next = new URLSearchParams(searchParams);
      next.delete('request');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);
  const [showResultModal, setShowResultModal] = useState(false);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [selectedInvestigation, setSelectedInvestigation] = useState<Investigation | null>(null);

  // Filters
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  
  // Test selection
  const [selectedTests, setSelectedTests] = useState<string[]>([]);
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set(['hematology', 'biochemistry']));
  
  // Result entry
  const [resultValues, setResultValues] = useState<Record<string, string>>({});
  const [interpretation, setInterpretation] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([]);
  
  // Trend analysis
  const [trendPatientId, setTrendPatientId] = useState<string>('');
  const [trendParameter, setTrendParameter] = useState<string>('Hemoglobin');

  // Data queries
  const hospitals = useLiveQuery(() => db.hospitals.where('isActive').equals(1).toArray(), []);
  const patients = useLiveQuery(() => db.patients.filter(p => p.isActive === true).toArray(), []);
  const investigations = useLiveQuery(() => db.investigations.orderBy('createdAt').reverse().toArray(), []);
  const patientById = useMemo(() => new Map((patients || []).map(p => [p.id, p])), [patients]);

  // One printable request form per request, for the laboratory the doctor picks.
  const [showFormSheet, setShowFormSheet] = useState(false);
  const [formDraft, setFormDraft] = useState<LabRequestFormDraft | null>(null);
  const openRequestForm = async (load: () => Promise<LabRequestFormDraft>) => {
    setFormDraft(null);
    setShowFormSheet(true);
    try {
      setFormDraft(await load());
    } catch (error) {
      console.error('Error preparing lab request form:', error);
      toast.error('Could not prepare the lab request form');
      setShowFormSheet(false);
    }
  };

  // Form
  const requestForm = useForm<RequestFormData>({
    resolver: zodResolver(requestSchema),
    defaultValues: {
      priority: 'routine',
      fasting: false,
      hospitalId: user?.hospitalId || '',
    },
  });

  // Categories for display
  const categories = investigationLabService.getCategories();

  // Statistics
  const stats = useMemo(() => {
    if (!investigations) return { pending: 0, processing: 0, completed: 0, stat: 0, urgent: 0, pendingApproval: 0, approved: 0, autoRequested: 0 };
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    return {
      pending: investigations.filter(i => i.status === 'requested').length,
      processing: investigations.filter(i => ['sample_collected', 'processing'].includes(i.status)).length,
      completed: investigations.filter(i => i.status === 'completed' && new Date(i.completedAt!) >= today).length,
      stat: investigations.filter(i => i.priority === 'stat' && !['completed', 'cancelled'].includes(i.status)).length,
      urgent: investigations.filter(i => i.priority === 'urgent' && !['completed', 'cancelled'].includes(i.status)).length,
      pendingApproval: investigations.filter(i => i.approvalStatus === 'pending' || !i.approvalStatus).length,
      approved: investigations.filter(i => i.approvalStatus === 'approved').length,
      autoRequested: investigations.filter(i => i.autoRequested === true).length,
    };
  }, [investigations]);

  // One card per patient: the requests that pass the tab and the filters,
  // grouped by patient (labRequestGroups.ts holds the orders).
  const patientGroups = useMemo(() => {
    if (!investigations) return [];
    const items = investigations.map(inv => investigationToItem(inv, patientById.get(inv.patientId)));
    return groupByPatient(filterItems(items, {
      stages: TAB_STAGES[activeTab] ?? [],
      category: selectedCategory,
      priority: priorityFilter,
      search: searchQuery,
    }));
  }, [investigations, patientById, activeTab, selectedCategory, priorityFilter, searchQuery]);

  // Card action: every request in the card still awaiting a sample, collected now.
  const handleCollectAll = async (group: PatientLabGroup<Investigation>) => {
    const awaiting = group.outstanding.filter(i => i.source.status === 'requested');
    if (awaiting.length === 0) return;
    const tests = awaiting.map(i => i.title).join(', ');
    if (!window.confirm(`Record the samples as collected for ${group.patientName}?\n\n${awaiting.length} request${awaiting.length === 1 ? '' : 's'}: ${tests}`)) return;
    let done = 0;
    const failed: string[] = [];
    for (const i of awaiting) {
      try {
        await investigationLabService.updateStatus(i.id, 'sample_collected', user?.id || '', user ? `${user.firstName} ${user.lastName}` : undefined);
        done++;
      } catch (error) {
        console.error('Error collecting sample:', error);
        failed.push(i.title);
      }
    }
    if (done) toast.success(`Samples collected for ${done} request${done === 1 ? '' : 's'}`);
    if (failed.length) toast.error(`Could not update: ${failed.join(', ')}`);
  };

  // Toggle category expansion
  const toggleCategory = (category: string) => {
    setExpandedCategories(prev => {
      const next = new Set(prev);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
  };

  // Toggle test selection
  const toggleTest = (testName: string) => {
    setSelectedTests(prev => 
      prev.includes(testName) 
        ? prev.filter(t => t !== testName)
        : [...prev, testName]
    );
  };

  // Select all tests in category
  const selectAllInCategory = (category: UnifiedCategory) => {
    const categoryTests = testDefinitions[category] || [];
    const testNames = categoryTests.map(t => t.name);
    const allSelected = testNames.every(t => selectedTests.includes(t));
    
    if (allSelected) {
      setSelectedTests(prev => prev.filter(t => !testNames.includes(t)));
    } else {
      setSelectedTests(prev => [...new Set([...prev, ...testNames])]);
    }
  };

  // Handle request submission
  const handleSubmitRequest = async (data: RequestFormData) => {
    if (selectedTests.length === 0) {
      toast.error('Please select at least one test');
      return;
    }

    try {
      const patient = patients?.find(p => p.id === data.patientId);
      if (!patient) {
        toast.error('Patient not found');
        return;
      }

      const created = await investigationLabService.createRequest({
        patientId: data.patientId,
        hospitalId: data.hospitalId,
        tests: selectedTests,
        priority: data.priority,
        clinicalDetails: data.clinicalDetails,
        fasting: data.fasting,
        requestedBy: user?.id || '',
        requestedByName: user ? `${user.firstName} ${user.lastName}` : undefined,
      }, patient);

      toast.success('Investigation request submitted. Print or share the request form.');
      setShowRequestModal(false);
      setSelectedTests([]);
      requestForm.reset();
      // Straight on to the one-page request form for the laboratory.
      void openRequestForm(() => draftFromInvestigation(created, patient));
    } catch (error) {
      console.error('Error submitting request:', error);
      toast.error('Failed to submit request');
    }
  };

  // Handle status update
  const handleStatusUpdate = async (investigation: Investigation, newStatus: Investigation['status']) => {
    try {
      await investigationLabService.updateStatus(
        investigation.id,
        newStatus as any,
        user?.id || '',
        user ? `${user.firstName} ${user.lastName}` : undefined
      );
      toast.success(`Status updated to ${newStatus.replace('_', ' ')}`);
    } catch (error: any) {
      toast.error(error.message || 'Failed to update status');
    }
  };

  // Handle result submission
  const handleSubmitResults = async () => {
    if (!selectedInvestigation) return;

    try {
      const results = Object.entries(resultValues)
        .filter(([_, value]) => value.trim() !== '')
        .map(([parameter, value]) => ({
          parameter,
          value: isNaN(Number(value)) ? value : Number(value),
          unit: referenceRanges[parameter]?.unit,
          referenceRange: referenceRanges[parameter] 
            ? `${referenceRanges[parameter].min} - ${referenceRanges[parameter].max}` 
            : undefined,
        }));

      if (results.length === 0) {
        toast.error('Please enter at least one result');
        return;
      }

      await investigationLabService.addResults(
        selectedInvestigation.id,
        results,
        interpretation,
        uploadedFiles.length > 0 ? uploadedFiles : undefined,
        user?.id,
        user ? `${user.firstName} ${user.lastName}` : undefined
      );

      toast.success('Results uploaded successfully');
      setShowResultModal(false);
      setSelectedInvestigation(null);
      setResultValues({});
      setInterpretation('');
      setUploadedFiles([]);
    } catch (error) {
      console.error('Error uploading results:', error);
      toast.error('Failed to upload results');
    }
  };

  // Get priority badge
  const getPriorityBadge = (priority: string) => {
    switch (priority) {
      case 'stat':
        return <span className="px-2 py-1 text-xs font-bold bg-red-100 text-red-800 rounded-full animate-pulse">STAT</span>;
      case 'urgent':
        return <span className="px-2 py-1 text-xs font-bold bg-orange-100 text-orange-800 rounded-full">URGENT</span>;
      default:
        return <span className="px-2 py-1 text-xs bg-gray-100 text-gray-600 rounded-full">Routine</span>;
    }
  };

  // Get status badge
  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'requested':
        return <span className="flex items-center gap-1 px-2 py-1 text-xs bg-yellow-100 text-yellow-800 rounded-full"><Clock size={12} /> Requested</span>;
      case 'sample_collected':
        return <span className="flex items-center gap-1 px-2 py-1 text-xs bg-blue-100 text-blue-800 rounded-full"><Beaker size={12} /> Collected</span>;
      case 'processing':
        return <span className="flex items-center gap-1 px-2 py-1 text-xs bg-purple-100 text-purple-800 rounded-full"><Activity size={12} /> Processing</span>;
      case 'completed':
        return <span className="flex items-center gap-1 px-2 py-1 text-xs bg-green-100 text-green-800 rounded-full"><CheckCircle2 size={12} /> Completed</span>;
      case 'cancelled':
        return <span className="flex items-center gap-1 px-2 py-1 text-xs bg-red-100 text-red-800 rounded-full"><X size={12} /> Cancelled</span>;
      default:
        return null;
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 mb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex items-center gap-2">
            <FlaskConical className="text-primary-600" />
            Laboratory & Investigations
          </h1>
          <p className="text-sm sm:text-base text-gray-500 mt-1">Manage investigation requests, results, and trends</p>
        </div>
        
        <button
          onClick={() => setShowRequestModal(true)}
          className="btn btn-primary flex items-center gap-2 w-full sm:w-auto"
        >
          <Plus size={18} />
          New Request
        </button>
      </div>

      {/* Statistics Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-3 md:grid-cols-5">
        <div className="bg-white rounded-xl p-3 sm:p-4 shadow-sm border border-gray-100">
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="p-1.5 sm:p-2 bg-yellow-100 rounded-lg">
              <Clock className="text-yellow-600" size={18} />
            </div>
            <div>
              <p className="text-xl sm:text-2xl font-bold text-gray-900">{stats.pending}</p>
              <p className="text-xs text-gray-500">Pending</p>
            </div>
          </div>
        </div>
        
        <div className="bg-white rounded-xl p-3 sm:p-4 shadow-sm border border-gray-100">
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="p-1.5 sm:p-2 bg-purple-100 rounded-lg">
              <Activity className="text-purple-600" size={18} />
            </div>
            <div>
              <p className="text-xl sm:text-2xl font-bold text-gray-900">{stats.processing}</p>
              <p className="text-xs text-gray-500">Processing</p>
            </div>
          </div>
        </div>
        
        <div className="bg-white rounded-xl p-3 sm:p-4 shadow-sm border border-gray-100">
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="p-1.5 sm:p-2 bg-green-100 rounded-lg">
              <CheckCircle2 className="text-green-600" size={18} />
            </div>
            <div>
              <p className="text-xl sm:text-2xl font-bold text-gray-900">{stats.completed}</p>
              <p className="text-xs text-gray-500">Today</p>
            </div>
          </div>
        </div>
        
        <div className="bg-white rounded-xl p-3 sm:p-4 shadow-sm border border-gray-100">
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="p-1.5 sm:p-2 bg-red-100 rounded-lg">
              <AlertTriangle className="text-red-600" size={18} />
            </div>
            <div>
              <p className="text-xl sm:text-2xl font-bold text-gray-900">{stats.stat}</p>
              <p className="text-xs text-gray-500">STAT</p>
            </div>
          </div>
        </div>
        
        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
          <div className="flex items-center gap-3">
            <div className="p-1.5 sm:p-2 bg-orange-100 rounded-lg">
              <Clock className="text-orange-600" size={18} />
            </div>
            <div>
              <p className="text-xl sm:text-2xl font-bold text-gray-900">{stats.urgent}</p>
              <p className="text-xs text-gray-500">Urgent</p>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs and Filters */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100">
        {/* Tabs */}
        <div className="border-b border-gray-200">
          <div className="flex overflow-x-auto">
            {[
              { id: 'all', label: 'All requests', icon: FlaskConical },
              { id: 'pending', label: 'Pending', icon: Clock, count: stats.pending },
              { id: 'processing', label: 'Processing', icon: Activity, count: stats.processing },
              { id: 'completed', label: 'Completed', icon: CheckCircle2 },
              { id: 'approvals', label: 'Approvals', icon: ShieldCheck, count: stats.pendingApproval },
              { id: 'trends', label: 'Trends', icon: TrendingUp },
              { id: 'ecg', label: 'ECG Reader', icon: Activity },
              { id: 'radiology', label: 'Radiology', icon: FileImage },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as TabType)}
                className={`flex items-center gap-2 px-6 py-4 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
                  activeTab === tab.id
                    ? 'border-primary-600 text-primary-600'
                    : 'border-transparent text-gray-500 hover:text-gray-700'
                }`}
              >
                <tab.icon size={16} />
                {tab.label}
                {tab.count !== undefined && tab.count > 0 && (
                  <span className="ml-1 px-2 py-0.5 text-xs bg-primary-100 text-primary-700 rounded-full">
                    {tab.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Filters */}
        {activeTab !== 'trends' && activeTab !== 'ecg' && activeTab !== 'radiology' && (
          <div className="p-3 sm:p-4 border-b border-gray-100 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:gap-4">
            {/* Search */}
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
              <input
                type="text"
                placeholder="Search by patient name, hospital number, test..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              />
            </div>
            
            {/* Category filter */}
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500"
              title="Filter by category"
            >
              <option value="all">All Categories</option>
              {categories.map(cat => (
                <option key={cat.category} value={cat.category}>
                  {cat.icon} {cat.label}
                </option>
              ))}
            </select>
            
            {/* Priority filter */}
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500"
              title="Filter by priority"
            >
              <option value="all">All Priorities</option>
              <option value="stat">STAT</option>
              <option value="urgent">Urgent</option>
              <option value="routine">Routine</option>
            </select>
          </div>
        )}

        {/* Content */}
        <div className="p-3 sm:p-4">
          {activeTab === 'approvals' ? (
            <div className="space-y-6">
              {/* Approval Statistics */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
                  <div className="flex items-center gap-3">
                    <ShieldCheck className="text-amber-600" size={24} />
                    <div>
                      <p className="text-2xl font-bold text-amber-700">{stats.pendingApproval}</p>
                      <p className="text-xs text-amber-600">Pending Approval</p>
                    </div>
                  </div>
                </div>
                <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                  <div className="flex items-center gap-3">
                    <CheckCircle2 className="text-green-600" size={24} />
                    <div>
                      <p className="text-2xl font-bold text-green-700">{stats.approved}</p>
                      <p className="text-xs text-green-600">Approved</p>
                    </div>
                  </div>
                </div>
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                  <div className="flex items-center gap-3">
                    <Send className="text-blue-600" size={24} />
                    <div>
                      <p className="text-2xl font-bold text-blue-700">{stats.autoRequested}</p>
                      <p className="text-xs text-blue-600">Auto-Sent to Lab</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Approval Panel */}
              <InvestigationApprovalPanel
                hospitalId={user?.hospitalId}
                onApprovalComplete={() => toast.success('Approval workflow updated')}
              />

              {/* Approved & Auto-Requested Tracking */}
              <ApprovalTrackingSection investigations={investigations || []} />
            </div>
          ) : activeTab === 'ecg' ? (
            <div className="p-2">
              <ECGReader />
            </div>
          ) : activeTab === 'radiology' ? (
            <div className="p-2">
              <RadiologyReader />
            </div>
          ) : activeTab === 'trends' ? (
            <TrendAnalysisView
              patients={patients || []}
              trendPatientId={trendPatientId}
              setTrendPatientId={setTrendPatientId}
              trendParameter={trendParameter}
              setTrendParameter={setTrendParameter}
              investigations={investigations || []}
            />
          ) : (
            <InvestigationsList
              groups={patientGroups}
              onStatusUpdate={handleStatusUpdate}
              onAddResults={(inv) => {
                setSelectedInvestigation(inv);
                setShowResultModal(true);
              }}
              onViewDetails={(inv) => {
                setSelectedInvestigation(inv);
                setShowDetailsModal(true);
              }}
              onRequestForm={(inv) => void openRequestForm(() => draftFromInvestigation(inv, patientById.get(inv.patientId)))}
              onGroupRequestForm={(group) => void openRequestForm(() => draftFromInvestigations(group.outstanding.map(i => i.source), patientById.get(group.patientId)))}
              onCollectAll={handleCollectAll}
              getPriorityBadge={getPriorityBadge}
              getStatusBadge={getStatusBadge}
            />
          )}
        </div>
      </div>

      {/* Request Modal */}
      <AnimatePresence>
        {showRequestModal && (
          <RequestModal
            form={requestForm}
            onSubmit={handleSubmitRequest}
            onClose={() => {
              setShowRequestModal(false);
              setSelectedTests([]);
              requestForm.reset();
            }}
            patients={patients || []}
            hospitals={hospitals || []}
            categories={categories}
            testDefinitions={testDefinitions}
            selectedTests={selectedTests}
            expandedCategories={expandedCategories}
            toggleCategory={toggleCategory}
            toggleTest={toggleTest}
            selectAllInCategory={selectAllInCategory}
            user={user}
            onPrintForm={() => {
              const { patientId, hospitalId, priority, clinicalDetails, fasting } = requestForm.getValues();
              if (!patientId || selectedTests.length === 0) {
                toast.error('Choose the patient and at least one test first');
                return;
              }
              const all = Object.values(testDefinitions).flat();
              void openRequestForm(() => buildLabRequestDraft({
                patientId,
                patient: patientById.get(patientId),
                hospitalId,
                requestedByName: user ? `${user.firstName} ${user.lastName}`.trim() : undefined,
                requestedAt: new Date(),
                priority: priority || 'routine',
                clinicalInfo: clinicalDetails,
                fasting,
                tests: selectedTests.map(name => ({ name, specimen: all.find(t => t.name === name || t.id === name)?.specimen })),
              }));
            }}
          />
        )}
      </AnimatePresence>

      {/* Result Entry Modal */}
      <AnimatePresence>
        {showResultModal && selectedInvestigation && (
          <ResultModal
            investigation={selectedInvestigation}
            onClose={() => {
              setShowResultModal(false);
              setSelectedInvestigation(null);
              setResultValues({});
              setInterpretation('');
              setUploadedFiles([]);
            }}
            resultValues={resultValues}
            setResultValues={setResultValues}
            interpretation={interpretation}
            setInterpretation={setInterpretation}
            uploadedFiles={uploadedFiles}
            setUploadedFiles={setUploadedFiles}
            onSubmit={handleSubmitResults}
          />
        )}
      </AnimatePresence>

      {/* Details Modal */}
      <AnimatePresence>
        {showDetailsModal && selectedInvestigation && (
          <DetailsModal
            investigation={selectedInvestigation}
            onClose={() => {
              setShowDetailsModal(false);
              setSelectedInvestigation(null);
            }}
          />
        )}
      </AnimatePresence>

      <LabRequestFormSheet open={showFormSheet} onClose={() => setShowFormSheet(false)} draft={formDraft} />
    </div>
  );
}

// Sub-components will be in separate chunks for clarity
// Investigations List Component: one card per patient, opened to show that
// patient's requests by category, newest first, then by stage.
function InvestigationsList({
  groups,
  onStatusUpdate,
  onAddResults,
  onViewDetails,
  onRequestForm,
  onGroupRequestForm,
  onCollectAll,
  getPriorityBadge,
  getStatusBadge,
}: {
  groups: PatientLabGroup<Investigation>[];
  onStatusUpdate: (inv: Investigation, status: Investigation['status']) => void;
  onAddResults: (inv: Investigation) => void;
  onViewDetails: (inv: Investigation) => void;
  /** One A4 request form with all the tests, for the chosen laboratory. */
  onRequestForm: (inv: Investigation) => void;
  /** One A4 form for all of this patient's outstanding requests in the card. */
  onGroupRequestForm: (group: PatientLabGroup<Investigation>) => void;
  /** Record the sample collected for every request still awaiting one. */
  onCollectAll: (group: PatientLabGroup<Investigation>) => Promise<void>;
  getPriorityBadge: (priority: string) => JSX.Element;
  getStatusBadge: (status: string) => JSX.Element | null;
}) {
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());
  const [collecting, setCollecting] = useState<string | null>(null);
  const toggle = (key: string) => setOpenKeys(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  // Thermal print function for investigation request (80mm, Font 12, Georgia)
  const handlePrintRequest = (item: LabItem<Investigation>) => {
    const inv = item.source;
    const printWindow = window.open('', '_blank', 'width=320,height=600');
    if (!printWindow) {
      toast.error('Failed to open print window. Please allow popups.');
      return;
    }

    const priorityLabel = inv.priority === 'stat' ? 'STAT (URGENT!)' : 
                          inv.priority === 'urgent' ? 'URGENT' : 'Routine';
    
    const priorityStyle = inv.priority === 'stat' ? 'background: #000; color: #fff; padding: 4px 8px; font-weight: 700;' :
                          inv.priority === 'urgent' ? 'background: #f97316; color: #fff; padding: 4px 8px; font-weight: 700;' :
                          'background: #e5e7eb; color: #374151; padding: 4px 8px;';

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <title>Lab Request - ${item.patientName}</title>
        <style>
          @media print {
            @page { 
              margin: 2mm; 
              size: 80mm auto;
            }
            body { 
              -webkit-print-color-adjust: exact; 
              print-color-adjust: exact; 
            }
          }
          * { box-sizing: border-box; }
          body { 
            font-family: Georgia, 'Times New Roman', serif; 
            font-size: 12px; 
            font-weight: 700;
            margin: 0; 
            padding: 4mm; 
            width: 80mm;
            max-width: 80mm;
            color: #000; 
            line-height: 1.3;
          }
          .header { 
            text-align: center; 
            border-bottom: 2px solid #000; 
            padding-bottom: 6px; 
            margin-bottom: 8px; 
          }
          .hospital-name { 
            font-size: 14px; 
            font-weight: 700; 
            margin: 0; 
            letter-spacing: 1px;
          }
          .subtitle { 
            font-size: 11px; 
            margin-top: 2px; 
          }
          .priority-badge {
            display: inline-block;
            margin-top: 4px;
            font-size: 11px;
            ${priorityStyle}
          }
          .patient-section { 
            border: 1px solid #000; 
            padding: 6px; 
            margin-bottom: 8px; 
          }
          .patient-name { 
            font-size: 13px; 
            font-weight: 700; 
          }
          .hospital-number {
            font-size: 11px;
            margin-top: 2px;
          }
          .test-section { 
            border: 1px solid #000; 
            padding: 6px; 
            margin-bottom: 8px; 
          }
          .test-name { 
            font-size: 13px; 
            font-weight: 700; 
          }
          .test-category {
            font-size: 10px;
            margin-top: 2px;
            text-transform: uppercase;
          }
          .clinical-details {
            margin-top: 8px;
            padding: 6px;
            border: 1px dashed #000;
            font-size: 11px;
          }
          .meta-section { 
            margin-top: 8px; 
            font-size: 10px; 
            border-top: 1px dashed #000; 
            padding-top: 6px; 
          }
          .meta-row { 
            display: flex; 
            justify-content: space-between; 
            margin-bottom: 2px; 
          }
          .footer { 
            margin-top: 8px; 
            padding-top: 6px; 
            border-top: 2px solid #000; 
            text-align: center; 
            font-size: 10px; 
          }
          .barcode-placeholder {
            text-align: center;
            margin: 8px 0;
            font-family: monospace;
            font-size: 14px;
            letter-spacing: 2px;
          }
          .cut-line {
            border-top: 1px dashed #000;
            margin-top: 10px;
            padding-top: 4px;
            text-align: center;
            font-size: 9px;
          }
        </style>
      </head>
      <body>
        <div class="header">
          <p class="hospital-name">ASTROHEALTH</p>
          <p class="subtitle">LABORATORY REQUEST</p>
          <span class="priority-badge">${priorityLabel}</span>
        </div>
        
        <div class="patient-section">
          <div class="patient-name">${item.patientName}</div>
          ${item.hospitalNumber ? `<div class="hospital-number">Hospital No: ${item.hospitalNumber}</div>` : ''}
        </div>
        
        <div class="test-section">
          <div class="test-name">${item.title}</div>
          <div class="test-category">${item.categoryLabel}</div>
          ${inv.fasting ? '<div style="margin-top: 4px; font-weight: 700; color: #dc2626;">⚠ FASTING REQUIRED</div>' : ''}
        </div>
        
        ${inv.clinicalDetails ? `
          <div class="clinical-details">
            <strong>Clinical Details:</strong><br/>
            ${inv.clinicalDetails}
          </div>
        ` : ''}
        
        <div class="barcode-placeholder">
          ID: ${inv.id.substring(0, 8).toUpperCase()}
        </div>
        
        <div class="meta-section">
          <div class="meta-row">
            <span>Requested:</span>
            <span>${format(new Date(inv.requestedAt), 'dd/MM/yy HH:mm')}</span>
          </div>
          <div class="meta-row">
            <span>By:</span>
            <span>${inv.requestedByName || 'Unknown'}</span>
          </div>
          <div class="meta-row">
            <span>Hospital:</span>
            <span>${inv.hospitalName || 'N/A'}</span>
          </div>
        </div>
        
        <div class="footer">
          <div>Printed: ${format(new Date(), 'dd/MM/yyyy HH:mm')}</div>
          <div>AstroHEALTH Laboratory Services</div>
        </div>
        
        <div class="cut-line">--- ✂ ---</div>
      </body>
      </html>
    `;

    printWindow.document.write(html);
    printWindow.document.close();

    printWindow.onload = () => {
      setTimeout(() => {
        printWindow.focus();
        printWindow.print();
      }, 250);
    };
  };

  if (groups.length === 0) {
    return (
      <div className="text-center py-12">
        <FlaskConical className="mx-auto text-gray-300" size={48} />
        <p className="mt-4 text-gray-500">No investigations found</p>
      </div>
    );
  }

  // The actions of one request, as before grouping.
  const requestActions = (item: LabItem<Investigation>) => {
    const inv = item.source;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => onRequestForm(inv)}
          className="px-3 py-1.5 text-sm bg-indigo-100 text-indigo-700 rounded-lg hover:bg-indigo-200"
          title="Lab request form: all the tests on one A4 form, for the laboratory you choose"
        >
          <Download size={14} className="inline mr-1" />
          Request form
        </button>
        {/* Print Request Button - always visible for requested/sample_collected/processing status */}
        {['requested', 'sample_collected', 'processing'].includes(inv.status) && (
          <button
            onClick={() => handlePrintRequest(item)}
            className="px-3 py-1.5 text-sm bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200"
            title="Print Lab Request"
          >
            <Printer size={14} className="inline mr-1" />
            Print
          </button>
        )}

        {inv.status === 'requested' && (
          <button
            onClick={() => onStatusUpdate(inv, 'sample_collected')}
            className="px-3 py-1.5 text-sm bg-blue-100 text-blue-700 rounded-lg hover:bg-blue-200"
          >
            <Beaker size={14} className="inline mr-1" />
            Collect Sample
          </button>
        )}

        {inv.status === 'sample_collected' && (
          <button
            onClick={() => onStatusUpdate(inv, 'processing')}
            className="px-3 py-1.5 text-sm bg-purple-100 text-purple-700 rounded-lg hover:bg-purple-200"
          >
            <Activity size={14} className="inline mr-1" />
            Start Processing
          </button>
        )}

        {inv.status === 'processing' && (
          <button
            onClick={() => onAddResults(inv)}
            className="px-3 py-1.5 text-sm bg-green-100 text-green-700 rounded-lg hover:bg-green-200"
          >
            <Upload size={14} className="inline mr-1" />
            Enter Results
          </button>
        )}

        {inv.status === 'completed' && (() => {
          // Check if results are incomplete
          const testTypes = inv.type?.split(',') || [];
          const allTests = Object.values(testDefinitions).flat();
          const expectedParams: string[] = [];
          testTypes.forEach((type: string) => {
            const test = allTests.find((t: any) => t.id === type.trim() || t.name === type.trim());
            if (test?.parameters) expectedParams.push(...test.parameters);
            else if (test) expectedParams.push(test.name);
          });
          const uniqueExpected = [...new Set(expectedParams)];
          const completedParams = inv.results?.map(r => (r.parameter ?? '').toLowerCase()) || [];
          const hasIncomplete = uniqueExpected.length > 0 && uniqueExpected.some(p => !completedParams.includes(p.toLowerCase()));

          return (
            <>
              <button
                onClick={() => onViewDetails(inv)}
                className="px-3 py-1.5 text-sm bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200"
              >
                <Eye size={14} className="inline mr-1" />
                View Results
              </button>
              {hasIncomplete && (
                <button
                  onClick={() => onAddResults(inv)}
                  className="px-3 py-1.5 text-sm bg-amber-100 text-amber-700 rounded-lg hover:bg-amber-200"
                >
                  <Upload size={14} className="inline mr-1" />
                  Add Remaining
                </button>
              )}
            </>
          );
        })()}
      </div>
    );
  };

  return (
    <div className="space-y-3" data-testid="lab-patient-cards">
      {groups.map((group) => {
        const open = openKeys.has(group.patientKey);
        const outstandingTests = group.outstanding.reduce((n, i) => n + i.testCount, 0);
        const awaiting = group.outstanding.filter(i => i.stage === 'requested');
        const panelId = `lab-card-${group.patientKey.replace(/[^A-Za-z0-9_-]/g, '_')}`;
        return (
          <motion.div
            key={group.patientKey}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className={`border rounded-lg transition-shadow hover:shadow-md ${
              group.topPriority === 'stat' ? 'border-red-200 bg-red-50' :
              group.topPriority === 'urgent' ? 'border-orange-200 bg-orange-50' :
              'border-gray-200 bg-white'
            }`}
          >
            <div className="p-4 flex flex-col gap-3 sm:flex-row sm:justify-between sm:gap-4">
              <button
                type="button"
                onClick={() => toggle(group.patientKey)}
                aria-expanded={open}
                aria-controls={panelId}
                className="flex-1 min-w-0 text-left flex items-start gap-2"
              >
                <span className="mt-0.5 text-gray-500">{open ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-gray-900">{group.patientName}</span>
                    {group.hospitalNumber && <span className="text-sm text-gray-500">({group.hospitalNumber})</span>}
                    {group.topPriority !== 'routine' && getPriorityBadge(group.topPriority)}
                  </span>
                  <span className="block text-sm text-gray-600 mt-1">{groupSummary(group)}</span>
                  <span className="flex items-center gap-1 mt-1 text-xs text-gray-500">
                    <Calendar size={12} />
                    Latest request {format(group.latestRequestAt, 'MMM d, yyyy HH:mm')}
                  </span>
                </span>
              </button>

              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                {group.outstanding.length > 0 && (
                  <button
                    onClick={() => onGroupRequestForm(group)}
                    className="px-3 py-1.5 text-sm bg-indigo-100 text-indigo-700 rounded-lg hover:bg-indigo-200"
                    title="One A4 request form with every outstanding test in this card, for the laboratory you choose"
                  >
                    <Download size={14} className="inline mr-1" />
                    Request form ({outstandingTests})
                  </button>
                )}
                {awaiting.length > 0 && (
                  <button
                    onClick={async () => {
                      setCollecting(group.patientKey);
                      try { await onCollectAll(group); } finally { setCollecting(null); }
                    }}
                    disabled={collecting === group.patientKey}
                    className="px-3 py-1.5 text-sm bg-blue-100 text-blue-700 rounded-lg hover:bg-blue-200 disabled:opacity-60"
                  >
                    {collecting === group.patientKey
                      ? <Loader2 size={14} className="inline mr-1 animate-spin" />
                      : <Beaker size={14} className="inline mr-1" />}
                    Collect all samples ({awaiting.length})
                  </button>
                )}
              </div>
            </div>

            {open && (
              <div id={panelId} className="border-t border-gray-200 bg-white/70 rounded-b-lg px-4 pb-4">
                {group.sections.map(section => (
                  <section key={section.categoryKey} className="pt-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">
                      {section.categoryLabel} <span className="font-normal normal-case">({section.items.length})</span>
                    </h4>
                    <div className="space-y-2">
                      {section.items.map(item => (
                        <div key={item.id} className="rounded-lg border border-gray-200 bg-white p-3 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-medium text-gray-900">{item.title}</span>
                              {getPriorityBadge(item.priority)}
                              {getStatusBadge(item.source.status)}
                            </div>
                            <div className="flex items-center gap-4 mt-1 text-xs text-gray-500">
                              <span className="flex items-center gap-1">
                                <Calendar size={12} />
                                {format(item.requestedAt, 'MMM d, yyyy HH:mm')}
                              </span>
                              <span className="flex items-center gap-1">
                                <User size={12} />
                                {item.source.requestedByName || 'Unknown'}
                              </span>
                            </div>
                          </div>
                          {requestActions(item)}
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </motion.div>
        );
      })}
    </div>
  );
}

// Trend Analysis Component
function TrendAnalysisView({
  patients,
  trendPatientId,
  setTrendPatientId,
  trendParameter,
  setTrendParameter,
  investigations,
}: {
  patients: any[];
  trendPatientId: string;
  setTrendPatientId: (id: string) => void;
  trendParameter: string;
  setTrendParameter: (param: string) => void;
  investigations: Investigation[];
}) {
  const trendData = useMemo(() => {
    if (!trendPatientId || !trendParameter) return [];
    
    const patientInvestigations = investigations.filter(
      inv => inv.patientId === trendPatientId && inv.status === 'completed' && inv.results
    );

    const data: { date: string; value: number; fullDate: Date }[] = [];
    
    patientInvestigations.forEach(inv => {
      inv.results?.forEach(result => {
        if (result.parameter === trendParameter && result.value !== undefined) {
          const numValue = typeof result.value === 'string' ? parseFloat(result.value) : result.value;
          if (!isNaN(numValue)) {
            data.push({
              date: format(new Date(result.resultDate || inv.completedAt || inv.createdAt), 'MMM d'),
              value: numValue,
              fullDate: new Date(result.resultDate || inv.completedAt || inv.createdAt),
            });
          }
        }
      });
    });

    return data.sort((a, b) => a.fullDate.getTime() - b.fullDate.getTime());
  }, [investigations, trendPatientId, trendParameter]);

  const refRange = referenceRanges[trendParameter];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Select Patient</label>
          <select
            value={trendPatientId}
            onChange={(e) => setTrendPatientId(e.target.value)}
            className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500"
            title="Select patient for trend analysis"
          >
            <option value="">Choose a patient</option>
            {patients.map(p => (
              <option key={p.id} value={p.id}>
                {patientFullName(p)} ({p.hospitalNumber})
              </option>
            ))}
          </select>
        </div>
        
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Parameter</label>
          <select
            value={trendParameter}
            onChange={(e) => setTrendParameter(e.target.value)}
            className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500"
            title="Select parameter for trend analysis"
          >
            {Object.keys(referenceRanges).map(param => (
              <option key={param} value={param}>{param}</option>
            ))}
          </select>
        </div>
      </div>

      {trendPatientId && trendData.length > 0 ? (
        <div className="bg-gray-50 rounded-lg p-4">
          <h3 className="text-lg font-semibold mb-4">{trendParameter} Trend</h3>
          <ResponsiveContainer width="100%" height={300}>
            <AreaChart data={trendData}>
              <defs>
                <linearGradient id="colorValue" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" />
              <YAxis domain={['auto', 'auto']} />
              <Tooltip />
              {refRange && (
                <>
                  <ReferenceLine y={refRange.min} stroke="#22c55e" strokeDasharray="5 5" label="Min" />
                  <ReferenceLine y={refRange.max} stroke="#22c55e" strokeDasharray="5 5" label="Max" />
                </>
              )}
              <Area type="monotone" dataKey="value" stroke="#6366f1" fill="url(#colorValue)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : trendPatientId ? (
        <div className="text-center py-12 text-gray-500">
          <TrendingUp className="mx-auto mb-4" size={48} />
          <p>No trend data available for this parameter</p>
        </div>
      ) : (
        <div className="text-center py-12 text-gray-500">
          <TrendingUp className="mx-auto mb-4" size={48} />
          <p>Select a patient to view trends</p>
        </div>
      )}
    </div>
  );
}

// Request Modal Component  
function RequestModal({
  form,
  onSubmit,
  onClose,
  patients,
  hospitals,
  categories,
  testDefinitions,
  selectedTests,
  expandedCategories,
  toggleCategory,
  toggleTest,
  selectAllInCategory,
  user,
  onPrintForm,
}: {
  form: any;
  onSubmit: (data: RequestFormData, pathologyData?: PathologyFormData) => void;
  onClose: () => void;
  patients: any[];
  hospitals: any[];
  categories: any[];
  testDefinitions: any;
  selectedTests: string[];
  expandedCategories: Set<string>;
  toggleCategory: (cat: string) => void;
  toggleTest: (test: string) => void;
  selectAllInCategory: (cat: UnifiedCategory) => void;
  user: any;
  /** Print or share the tests chosen so far on one request form, before submitting. */
  onPrintForm?: () => void;
}) {
  // Test search state
  const [testSearchQuery, setTestSearchQuery] = React.useState('');
  const [showSearchResults, setShowSearchResults] = React.useState(false);
  const searchInputRef = React.useRef<HTMLInputElement>(null);

  // Get all tests flattened for search
  const allTests = React.useMemo(() => {
    const tests: Array<{ id: string; name: string; category: string; categoryLabel: string }> = [];
    categories.forEach((cat: any) => {
      const categoryTests = testDefinitions[cat.category] || [];
      categoryTests.forEach((test: any) => {
        tests.push({
          id: test.id,
          name: test.name,
          category: cat.category,
          categoryLabel: cat.label,
        });
      });
    });
    return tests;
  }, [categories, testDefinitions]);

  // Filter tests based on search query
  const filteredTests = React.useMemo(() => {
    if (!testSearchQuery.trim()) return [];
    const query = testSearchQuery.toLowerCase();
    return allTests.filter(test => 
      test.name.toLowerCase().includes(query) ||
      test.category.toLowerCase().includes(query) ||
      test.categoryLabel.toLowerCase().includes(query)
    ).slice(0, 15); // Limit to 15 results
  }, [testSearchQuery, allTests]);

  // Handle test selection from search
  const handleSelectFromSearch = (testName: string) => {
    if (!selectedTests.includes(testName)) {
      toggleTest(testName);
    }
    setTestSearchQuery('');
    setShowSearchResults(false);
    searchInputRef.current?.focus();
  };

  // Handle removing a selected test
  const handleRemoveTest = (testName: string) => {
    toggleTest(testName);
  };

  // Pathology form state
  const [pathologyFormData, setPathologyFormData] = React.useState<PathologyFormData>({
    ...defaultPathologyFormData,
    collectionDate: format(new Date(), 'yyyy-MM-dd'),
    collectionTime: format(new Date(), 'HH:mm'),
    collector: user ? `${user.firstName} ${user.lastName}` : '',
  });

  // Check if pathology tests are selected
  const pathologyTests = [
    'Tissue Biopsy', 'Fine Needle Aspiration Cytology (FNAC)', 'Frozen Section',
    'Pap Smear', 'Fluid Cytology', 'Immunohistochemistry',
    'Histology', 'Cytology', 'Autopsy'
  ];
  const hasPathologySelected = selectedTests.some(t => pathologyTests.includes(t));
  
  // Watch for patient selection changes
  const selectedPatientId = form.watch('patientId');
  const selectedPatient = useMemo(() => {
    return patients.find(p => p.id === selectedPatientId);
  }, [patients, selectedPatientId]);

  // Calculate patient age
  const calculateAge = (dateOfBirth: Date | string): number => {
    const dob = new Date(dateOfBirth);
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const monthDiff = today.getMonth() - dob.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
      age--;
    }
    return age;
  };

  // Auto-select hospital when patient is selected
  React.useEffect(() => {
    if (selectedPatient?.registeredHospitalId) {
      form.setValue('hospitalId', selectedPatient.registeredHospitalId);
    }
  }, [selectedPatient, form]);

  // Get hospital name for the patient
  const patientHospital = useMemo(() => {
    if (!selectedPatient?.registeredHospitalId) return null;
    return hospitals.find(h => h.id === selectedPatient.registeredHospitalId);
  }, [hospitals, selectedPatient]);

  return (
    <Sheet onClose={onClose} label="New investigation request" size="4xl">
      {close => (
      <div>
        <div className="flex items-center justify-between p-4 border-b">
          <h2 className="text-xl font-semibold flex items-center gap-2">
            <FlaskConical className="text-primary-600" />
            New Investigation Request
          </h2>
          <button onClick={close} className="p-2 hover:bg-gray-100 rounded-lg" title="Close">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={form.handleSubmit(onSubmit)} className="overflow-y-auto max-h-[calc(90vh-8rem)]">
          <div className="p-4 space-y-4">
            {/* Patient Selection */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Patient *</label>
              <select
                {...form.register('patientId')}
                className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500"
              >
                <option value="">Select Patient</option>
                {patients.map(p => (
                  <option key={p.id} value={p.id}>
                    {patientFullName(p)} ({p.hospitalNumber})
                  </option>
                ))}
              </select>
              {form.formState.errors.patientId && (
                <p className="text-red-500 text-xs mt-1">{form.formState.errors.patientId.message}</p>
              )}
            </div>

            {/* Patient Details Card - Shows when patient is selected */}
            {selectedPatient && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-lg p-4"
              >
                <div className="flex items-start gap-4">
                  {/* Patient Avatar */}
                  <div className="flex-shrink-0">
                    <div className="w-16 h-16 bg-primary-100 rounded-full flex items-center justify-center">
                      <User className="w-8 h-8 text-primary-600" />
                    </div>
                  </div>
                  
                  {/* Patient Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-semibold text-gray-900">
                        {patientFullName(selectedPatient)}
                      </h3>
                      <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${
                        selectedPatient.gender === 'male' 
                          ? 'bg-blue-100 text-blue-700' 
                          : 'bg-pink-100 text-pink-700'
                      }`}>
                        {selectedPatient.gender === 'male' ? 'Male' : 'Female'}
                      </span>
                    </div>
                    
                    <div className="mt-2 grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                      <div>
                        <span className="text-gray-500">Hospital No:</span>
                        <p className="font-medium text-gray-900">{selectedPatient.hospitalNumber}</p>
                      </div>
                      <div>
                        <span className="text-gray-500">Age:</span>
                        <p className="font-medium text-gray-900">
                          {selectedPatient.dateOfBirth 
                            ? `${calculateAge(selectedPatient.dateOfBirth)} years` 
                            : 'N/A'}
                        </p>
                      </div>
                      <div>
                        <span className="text-gray-500">Blood Group:</span>
                        <p className="font-medium text-gray-900">
                          {selectedPatient.bloodGroup || 'Not specified'}
                        </p>
                      </div>
                      <div>
                        <span className="text-gray-500">Genotype:</span>
                        <p className="font-medium text-gray-900">
                          {selectedPatient.genotype || 'Not specified'}
                        </p>
                      </div>
                    </div>

                    {/* Allergies Warning */}
                    {selectedPatient.allergies && selectedPatient.allergies.length > 0 && (
                      <div className="mt-3 flex items-start gap-2 bg-red-50 border border-red-200 rounded-lg p-2">
                        <AlertTriangle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
                        <div>
                          <span className="text-xs font-medium text-red-700">Known Allergies:</span>
                          <p className="text-sm text-red-600">{selectedPatient.allergies.join(', ')}</p>
                        </div>
                      </div>
                    )}

                    {/* Chronic Conditions */}
                    {selectedPatient.chronicConditions && selectedPatient.chronicConditions.length > 0 && (
                      <div className="mt-2 flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg p-2">
                        <Activity className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                        <div>
                          <span className="text-xs font-medium text-amber-700">Chronic Conditions:</span>
                          <p className="text-sm text-amber-600">{selectedPatient.chronicConditions.join(', ')}</p>
                        </div>
                      </div>
                    )}

                    {/* Hospital Info */}
                    {patientHospital && (
                      <div className="mt-2 text-sm text-gray-600">
                        <span className="text-gray-500">Registered Hospital:</span>{' '}
                        <span className="font-medium">{patientHospital.name}</span>
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            )}

            {/* Hospital Selection */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Hospital *</label>
              <Controller
                name="hospitalId"
                control={form.control}
                render={({ field }) => (
                  <HospitalSelector
                    value={field.value}
                    onChange={field.onChange}
                    error={form.formState.errors.hospitalId?.message}
                  />
                )}
              />
            </div>

            {/* Priority and Fasting */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Priority</label>
                <select
                  {...form.register('priority')}
                  className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500"
                >
                  <option value="routine">Routine</option>
                  <option value="urgent">Urgent</option>
                  <option value="stat">STAT</option>
                </select>
              </div>

              <div className="flex items-center pt-6">
                <input
                  type="checkbox"
                  {...form.register('fasting')}
                  className="w-4 h-4 text-primary-600 rounded focus:ring-primary-500"
                />
                <label className="ml-2 text-sm text-gray-700">Patient is fasting</label>
              </div>
            </div>

            {/* Clinical Details */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-sm font-medium text-gray-700">Clinical Details</label>
                <ScanToText scanField="clinicalDetails" scanScope="lab-request" scanPatient={selectedPatientId || null} onTextRecognized={(t) => { const prev = form.getValues('clinicalDetails') || ''; form.setValue('clinicalDetails', prev ? prev + '\n' + t : t); }} iconOnly size="sm" />
              </div>
              <textarea
                {...form.register('clinicalDetails')}
                rows={2}
                className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500"
                placeholder="Relevant clinical information..."
              />
            </div>

            {/* Test Selection with Search */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Select Tests ({selectedTests.length} selected)
              </label>

              {/* Search Input */}
              <div className="relative mb-3">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" size={18} />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={testSearchQuery}
                    onChange={(e) => {
                      setTestSearchQuery(e.target.value);
                      setShowSearchResults(true);
                    }}
                    onFocus={() => setShowSearchResults(true)}
                    placeholder="Search for investigations... (e.g., FBC, glucose, HIV)"
                    className="w-full pl-10 pr-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                  />
                  {testSearchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setTestSearchQuery('');
                        setShowSearchResults(false);
                      }}
                      className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600"
                      title="Clear search"
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>

                {/* Search Results Dropdown */}
                {showSearchResults && filteredTests.length > 0 && (
                  <div className="absolute z-50 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-64 overflow-y-auto">
                    {filteredTests.map((test) => {
                      const isSelected = selectedTests.includes(test.name);
                      return (
                        <button
                          key={test.id}
                          type="button"
                          onClick={() => handleSelectFromSearch(test.name)}
                          className={`w-full text-left px-4 py-2.5 hover:bg-gray-50 flex items-center justify-between border-b last:border-b-0 ${
                            isSelected ? 'bg-primary-50' : ''
                          }`}
                        >
                          <div className="flex-1">
                            <div className="font-medium text-gray-900">{test.name}</div>
                            <div className="text-xs text-gray-500">{test.categoryLabel}</div>
                          </div>
                          {isSelected ? (
                            <span className="text-primary-600 text-xs font-medium flex items-center gap-1">
                              <CheckCircle2 size={14} /> Added
                            </span>
                          ) : (
                            <span className="text-primary-600 text-xs font-medium flex items-center gap-1">
                              <Plus size={14} /> Add
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* No results message */}
                {showSearchResults && testSearchQuery.trim() && filteredTests.length === 0 && (
                  <div className="absolute z-50 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg p-4 text-center text-gray-500">
                    <Search className="mx-auto mb-2 text-gray-400" size={24} />
                    <p className="text-sm">No tests found matching "{testSearchQuery}"</p>
                    <p className="text-xs mt-1">Try a different search term or browse categories below</p>
                  </div>
                )}
              </div>

              {/* Selected Tests Tags */}
              {selectedTests.length > 0 && (
                <div className="mb-3 p-3 bg-gray-50 rounded-lg border border-gray-200">
                  <div className="text-xs text-gray-500 mb-2 font-medium">Selected Investigations:</div>
                  <div className="flex flex-wrap gap-2">
                    {selectedTests.map((testName) => (
                      <span
                        key={testName}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-primary-100 text-primary-800 rounded-full text-sm"
                      >
                        <FlaskConical size={12} />
                        {testName}
                        <button
                          type="button"
                          onClick={() => handleRemoveTest(testName)}
                          className="ml-1 hover:bg-primary-200 rounded-full p-0.5"
                          title="Remove test"
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Category Browser (collapsed by default when search is used) */}
              <div className="border border-gray-200 rounded-lg max-h-64 overflow-y-auto">
                <div className="p-2 bg-gray-50 border-b text-xs text-gray-500 font-medium">
                  Or browse by category:
                </div>
                {categories.map(cat => (
                  <div key={cat.category} className="border-b last:border-b-0">
                    <button
                      type="button"
                      onClick={() => toggleCategory(cat.category)}
                      className="w-full flex items-center justify-between p-3 hover:bg-gray-50"
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <span>{cat.icon}</span>
                        {cat.label}
                        {(cat.category === 'histopathology' || cat.category === 'pathology') && (
                          <span className="ml-1 px-1.5 py-0.5 text-xs bg-amber-100 text-amber-700 rounded">WHO Form</span>
                        )}
                      </span>
                      {expandedCategories.has(cat.category) ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>
                    
                    {expandedCategories.has(cat.category) && (
                      <div className="px-3 pb-3 bg-gray-50">
                        <button
                          type="button"
                          onClick={() => selectAllInCategory(cat.category)}
                          className="text-xs text-primary-600 hover:underline mb-2"
                        >
                          Select/Deselect All
                        </button>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {(testDefinitions[cat.category] || []).map((test: any) => (
                            <label
                              key={test.id}
                              className="flex items-center gap-2 p-2 bg-white rounded border cursor-pointer hover:border-primary-300"
                            >
                              <input
                                type="checkbox"
                                checked={selectedTests.includes(test.name)}
                                onChange={() => toggleTest(test.name)}
                                className="w-4 h-4 text-primary-600 rounded"
                              />
                              <span className="text-sm">{test.name}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* WHO Pathology Request Form - Shows when pathology tests selected */}
            {hasPathologySelected && (
              <ScanFieldScope scope="pathology-request" patient={selectedPatientId || null}>
                <PathologyRequestForm
                  formData={pathologyFormData}
                  onChange={(updates) => setPathologyFormData(prev => ({ ...prev, ...updates }))}
                  selectedTests={selectedTests}
                />
              </ScanFieldScope>
            )}
          </div>

          <div className="flex justify-end gap-3 p-4 border-t bg-gray-50">
            <button type="button" onClick={close} className="px-4 py-2 text-gray-700 hover:bg-gray-100 rounded-lg">
              Cancel
            </button>
            {hasPathologySelected && (
              <button
                type="button"
                onClick={() => {
                  const patient = patients.find(p => p.id === form.getValues('patientId'));
                  const hospital = hospitals.find(h => h.id === form.getValues('hospitalId'));
                  if (!patient) {
                    toast.error('Please select a patient first');
                    return;
                  }
                  if (!pathologyFormData.clinicalHistory || !pathologyFormData.clinicalDiagnosis) {
                    toast.error('Please fill in required pathology fields (Clinical History and Diagnosis)');
                    return;
                  }
                  if (!pathologyFormData.specimenSite) {
                    toast.error('Please specify the specimen site');
                    return;
                  }
                  generatePathologyRequestPDF({
                    requestDate: new Date(),
                    patient: {
                      name: patientFullName(patient),
                      hospitalNumber: patient.hospitalNumber || patient.id.slice(0, 8).toUpperCase(),
                      age: patient.dateOfBirth ? Math.floor((new Date().getTime() - new Date(patient.dateOfBirth).getTime()) / (365.25 * 24 * 60 * 60 * 1000)) : undefined,
                      gender: patient.gender,
                      phone: patient.phone,
                    },
                    hospitalName: hospital?.name || 'AstroHEALTH Facility',
                    hospitalPhone: hospital?.phone,
                    hospitalEmail: hospital?.email,
                    requestedBy: user ? `${user.firstName} ${user.lastName}` : 'Requesting Clinician',
                    requestingDepartment: user?.specialization || 'Surgery',
                    priority: form.getValues('priority') === 'stat' ? 'frozen_section' : form.getValues('priority'),
                    ...pathologyFormData,
                  });
                  toast.success('Pathology request PDF downloaded');
                }}
                className="px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 flex items-center gap-2"
              >
                <Download size={16} />
                Download PDF
              </button>
            )}
            {onPrintForm && (
              <button
                type="button"
                onClick={onPrintForm}
                disabled={selectedTests.length === 0 || !selectedPatientId}
                className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 disabled:opacity-50 flex items-center gap-2"
                title="Print or share these tests on one request form before submitting"
              >
                <Printer size={16} />
                Print form
              </button>
            )}
            <button type="submit" className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 flex items-center gap-2">
              <Save size={16} />
              Submit Request
            </button>
          </div>
        </form>
      </div>
      )}
    </Sheet>
  );
}

// Result Modal Component
function ResultModal({
  investigation,
  onClose,
  resultValues,
  setResultValues,
  interpretation,
  setInterpretation,
  uploadedFiles,
  setUploadedFiles,
  onSubmit,
}: {
  investigation: Investigation;
  onClose: () => void;
  resultValues: Record<string, string>;
  setResultValues: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  interpretation: string;
  setInterpretation: (val: string) => void;
  uploadedFiles: File[];
  setUploadedFiles: React.Dispatch<React.SetStateAction<File[]>>;
  onSubmit: () => void;
}) {
  const { user } = useAuth();
  // The scan goes through the scan queue (saved first, read by Claude now or
  // when the network returns); a page read later is offered back here (Review).
  const resultScanTarget = textFieldTarget(`lab-result.${investigation.id}`, 'document');
  // OCR state
  const [isOCRScanning, setIsOCRScanning] = useState(false);
  const [ocrEngine, setOcrEngine] = useState<string>('');
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const ocrFileRef = useRef<HTMLInputElement>(null);

  // Trend state
  const [showTrend, setShowTrend] = useState(false);
  const [selectedTrendParam, setSelectedTrendParam] = useState('');

  // Get parameters for the tests
  const testTypes = investigation.type?.split(',') || [];
  const allTests = Object.values(testDefinitions).flat();
  const parameters: string[] = [];

  testTypes.forEach(type => {
    const test = allTests.find((t: any) => t.id === type || t.name === type);
    if (test?.parameters) {
      parameters.push(...test.parameters);
    } else if (test) {
      parameters.push(test.name);
    }
  });

  const uniqueParams = [...new Set(parameters)];

  // Pre-populate with existing results on mount
  const existingResultMap: Record<string, string> = {};
  investigation.results?.forEach(r => {
    if (r.parameter) existingResultMap[r.parameter] = String(r.value || '');
  });
  React.useEffect(() => {
    if (Object.keys(existingResultMap).length > 0) {
      setResultValues(prev => {
        const updated = { ...prev };
        for (const [param, val] of Object.entries(existingResultMap)) {
          if (!updated[param]) updated[param] = val;
        }
        return updated;
      });
    }
    if (uniqueParams.length > 0) setSelectedTrendParam(uniqueParams[0]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [investigation.id]);

  const completedCount = uniqueParams.filter(p => {
    const val = resultValues[p] || existingResultMap[p];
    return val && val.trim() !== '';
  }).length;

  // Historical results for trend chart
  const historicalInvestigations = useLiveQuery(
    async (): Promise<Investigation[]> => {
      if (!investigation.patientId) return [];
      return db.investigations
        .where('patientId').equals(investigation.patientId)
        .filter(inv => inv.status === 'completed' && !!inv.results?.length)
        .toArray();
    },
    [investigation.patientId]
  );

  const trendData = useMemo(() => {
    if (!selectedTrendParam || !historicalInvestigations?.length) return [];
    const data: { date: string; value: number; fullDate: Date }[] = [];
    historicalInvestigations.forEach(inv => {
      inv.results?.forEach(r => {
        if (r.parameter === selectedTrendParam && r.value !== undefined) {
          const n = typeof r.value === 'string' ? parseFloat(r.value) : r.value;
          if (!isNaN(n)) {
            data.push({
              date: format(new Date(r.resultDate || inv.completedAt || inv.createdAt), 'dd/MM'),
              value: n,
              fullDate: new Date(r.resultDate || inv.completedAt || inv.createdAt),
            });
          }
        }
      });
    });
    return data.sort((a, b) => a.fullDate.getTime() - b.fullDate.getTime());
  }, [historicalInvestigations, selectedTrendParam]);

  const numericParams = uniqueParams.filter(p => {
    const val = resultValues[p] || existingResultMap[p];
    return val && !isNaN(parseFloat(val));
  });

  // Claude-powered field parser from OCR text
  const parseOCRWithAI = useCallback(async (ocrText: string): Promise<Record<string, string>> => {
    if (!ocrText.trim()) return {};

    const prompt = `You are a medical lab result parser. Extract values for each parameter from the following OCR text from a medical report/lab result sheet.

Parameters to extract: ${uniqueParams.join(', ')}

OCR Text:
${ocrText}

Return a JSON object where keys are EXACT parameter names from the list above and values are the extracted values as strings.
Also include an "Interpretation" key if there is any clinical interpretation, impression, or conclusion text.
For ECG parameters: Rate (bpm number), Rhythm (text), Axis (degrees or text), PR Interval (ms), QRS Duration (ms), QTc (ms), ST Changes (text), Findings (text).
For chest X-ray: Heart Size, Lung Fields, Mediastinum, Costophrenic Angles, Findings.
Return ONLY valid JSON, no commentary, no markdown.`;

    try {
      const content = await proxyChat({
        prompt,
        responseFormat: { type: 'json_object' },
        maxTokens: 1024,
      });
      return JSON.parse(content || '{}');
    } catch {
      return {};
    }
  }, [uniqueParams]);

  // Offline/local parser: for each known parameter, find it in the OCR text and
  // grab the numeric value next to it. Fallback so the scribe still fills fields
  // when the AI parser is unavailable (no server API key / offline).
  const parseOCRHeuristic = useCallback((ocrText: string): Record<string, string> => {
    if (!ocrText.trim()) return {};
    const res: Record<string, string> = {};
    for (const param of uniqueParams) {
      const esc = param.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // e.g. "Haemoglobin: 12.3", "WBC = 8", "Sodium 140", "Potassium - 4.1"
      const re = new RegExp(`${esc}\\s*[:=\\-]?\\s*([<>]?\\s*\\d+(?:\\.\\d+)?)`, 'i');
      const m = re.exec(ocrText);
      if (m) res[param] = m[1].replace(/\s+/g, '');
    }
    return res;
  }, [uniqueParams]);

  /** Fill the result fields from text read off a scanned report (now, or on Review). */
  const fillFromResultText = useCallback(async (scannedText: string) => {
    const ocrResult = { text: scannedText, engine: 'Assisted' };
    setOcrEngine(ocrResult.engine);
    try {
      if (!ocrResult.text.trim()) {
        toast.error('Could not extract text — try a clearer image', { id: 'ocr-result' });
        return;
      }

      // Step 2: parse OCR text → parameter fields. Try Claude, always compute the
      // local heuristic too, and merge (Claude wins per field). Keeps the scribe
      // working when the AI proxy is unavailable (no key / offline).
      toast.loading('🧠 Parsing fields...', { id: 'ocr-result' });
      const aiParsed = await parseOCRWithAI(ocrResult.text);
      const heuristicParsed = parseOCRHeuristic(ocrResult.text);
      const parsed: Record<string, string> = { ...heuristicParsed };
      for (const [k, v] of Object.entries(aiParsed)) {
        if (v && String(v).trim()) parsed[k] = String(v).trim();
      }
      const aiUsed = Object.entries(aiParsed).some(
        ([k, v]) => k !== 'Interpretation' && v && String(v).trim()
      );

      let filled = 0;
      setResultValues(prev => {
        const updated = { ...prev };
        for (const [key, value] of Object.entries(parsed)) {
          if (key === 'Interpretation') continue;
          if (uniqueParams.includes(key) && String(value).trim()) {
            updated[key] = String(value).trim();
            filled++;
          }
        }
        return updated;
      });

      if (parsed['Interpretation']) {
        setInterpretation(String(parsed['Interpretation']));
        filled++;
      } else if (filled === 0) {
        // Never waste a successful scan: keep the raw extracted text so the user
        // can copy values in manually.
        setInterpretation(ocrResult.text.trim());
      }

      if (filled === 0) {
        toast.success(
          `Scanned via ${ocrResult.engine}. No parameters auto-matched — raw text placed in Interpretation.`,
          { id: 'ocr-result', duration: 6000 }
        );
      } else {
        toast.success(
          `✅ Scanned via ${ocrResult.engine} — ${filled} field(s) filled${aiUsed ? '' : ' · offline parse'}`,
          { id: 'ocr-result', duration: 4000 }
        );
      }
    } catch (err) {
      console.error('[ResultModal OCR]', err);
      toast.error('Could not fill the fields — enter values manually', { id: 'ocr-result' });
    }
  }, [parseOCRWithAI, parseOCRHeuristic, setResultValues, setInterpretation, uniqueParams]);

  // Scan handler: saved on the device first, read now when it can.
  const handleOCRScan = useCallback(async (imageFile: File | string) => {
    if (!user || !resultScanTarget) return;
    setIsOCRScanning(true);
    setOcrEngine('');
    toast.loading('🔍 Scanning document...', { id: 'ocr-result' });
    try {
      const outcome = await scanImageAsText({
        image: imageFile, target: resultScanTarget, patient: investigation.patientId || null, user,
        returnPath: window.location.pathname + window.location.search, label: `Lab result: ${investigation.typeName || investigation.type || 'investigation'}`,
      });
      if (outcome.text === null) {
        toast(savedForLaterText(outcome), { id: 'ocr-result', icon: '🕒', duration: 7000 });
        return;
      }
      await fillFromResultText(outcome.text);
      await settleReadNow(outcome, user);
    } catch (err) {
      console.error('[ResultModal OCR]', err);
      toast.error((err as Error)?.message || 'Scan failed — enter values manually', { id: 'ocr-result' });
    } finally {
      setIsOCRScanning(false);
    }
  }, [user, resultScanTarget, investigation.patientId, investigation.typeName, investigation.type, fillFromResultText]);

  const handleFileOCR = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const src = ev.target?.result as string;
      setCapturedImage(src);
      handleOCRScan(file);
    };
    reader.readAsDataURL(file);
  }, [handleOCRScan]);

  const refRange = referenceRanges[selectedTrendParam];

  return (
    <Sheet onClose={onClose} label="Enter results" size="3xl" scroll="content" className="max-h-[95vh]">
      {close => (
      <div className="flex flex-col min-h-0 flex-1">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b flex-shrink-0">
          <div>
            <h2 className="text-xl font-semibold">{investigation.results?.length ? 'Update Results' : 'Enter Results'}</h2>
            <p className="text-sm text-gray-500">{investigation.patientName} - {investigation.typeName}</p>
            {uniqueParams.length > 0 && (
              <p className="text-xs text-amber-600 mt-1">
                {completedCount} of {uniqueParams.length} parameters completed
              </p>
            )}
          </div>
          <button onClick={close} className="p-2 hover:bg-gray-100 rounded-lg" title="Close">
            <X size={20} />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-4">

          {/* ── OCR Scan & Auto-Fill Banner ── */}
          <div className="bg-gradient-to-r from-indigo-50 to-purple-50 border border-indigo-200 rounded-xl p-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <p className="text-sm font-semibold text-indigo-800 flex items-center gap-2">
                  <Sparkles className="w-4 h-4" />
                  Medical Scribe — Scan & Auto-Fill All Fields
                </p>
                <p className="text-xs text-indigo-600 mt-0.5">
                  Assisted reading — reads handwritten &amp; typed lab reports
                </p>
                {ocrEngine && !isOCRScanning && (
                  <p className="text-xs text-green-700 mt-1 font-medium">
                    ✓ Last scan: {ocrEngine}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {/* File/camera upload */}
                <input
                  ref={ocrFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  title="Capture or select an image for OCR scanning"
                  aria-label="Capture document for OCR"
                  onChange={handleFileOCR}
                />
                <button
                  type="button"
                  disabled={isOCRScanning}
                  onClick={() => ocrFileRef.current?.click()}
                  className="flex items-center gap-2 px-3 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-60 transition-colors font-medium"
                >
                  {isOCRScanning ? (
                    <><Loader2 className="w-4 h-4 animate-spin" /> Scanning...</>
                  ) : (
                    <><Camera className="w-4 h-4" /> Scan Document</>
                  )}
                </button>
                <label className="flex items-center gap-2 px-3 py-2 bg-white border border-indigo-300 text-indigo-700 text-sm rounded-lg hover:bg-indigo-50 cursor-pointer transition-colors font-medium">
                  <Upload className="w-4 h-4" />
                  Upload Image
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleFileOCR}
                  />
                </label>
              </div>
            </div>
            {/* Preview of scanned image */}
            {capturedImage && !isOCRScanning && (
              <div className="mt-3 flex items-center gap-3">
                <img src={capturedImage} alt="Scanned document" className="h-16 w-20 object-cover rounded border border-indigo-200" />
                <div>
                  <p className="text-xs text-indigo-700 font-medium">Document scanned</p>
                  <button
                    type="button"
                    onClick={() => handleOCRScan(capturedImage)}
                    className="mt-1 text-xs text-indigo-600 underline hover:no-underline"
                  >
                    Re-scan this image
                  </button>
                </div>
              </div>
            )}
            <FieldScanBanner target={resultScanTarget} patientId={investigation.patientId || null}
              onApply={(text) => { void fillFromResultText(text); }} className="mt-2" />
          </div>

          {/* ── Parameter inputs ── */}
          <div className="space-y-3">
            {uniqueParams.map(param => {
              const ref = referenceRanges[param];
              return (
                <div key={param} className="flex items-center gap-3 flex-wrap sm:flex-nowrap">
                  <label className="w-full sm:w-40 text-sm font-medium text-gray-700 shrink-0">{param}</label>
                  <input
                    type="text"
                    value={resultValues[param] || ''}
                    onChange={(e) => setResultValues(prev => ({ ...prev, [param]: e.target.value }))}
                    className={`flex-1 min-w-0 px-3 py-2 border rounded-lg focus:ring-2 focus:ring-primary-500 transition-colors text-sm ${
                      resultValues[param] ? 'border-green-300 bg-green-50' : 'border-gray-200'
                    }`}
                    placeholder={ref ? `Ref: ${ref.min}–${ref.max} ${ref.unit}` : 'Enter value'}
                  />
                  {ref && <span className="text-xs text-gray-400 w-16 shrink-0">{ref.unit}</span>}
                </div>
              );
            })}
          </div>

          {/* ── Trend Charts ── */}
          {uniqueParams.length > 0 && (
            <div className="border border-gray-200 rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowTrend(v => !v)}
                className="w-full flex items-center justify-between px-4 py-3 bg-gray-50 hover:bg-gray-100 transition-colors text-sm font-semibold text-gray-700"
              >
                <span className="flex items-center gap-2">
                  <BarChart2 className="w-4 h-4 text-indigo-500" />
                  Parameter Trend Analysis
                  {numericParams.length > 0 && (
                    <span className="text-xs bg-indigo-100 text-indigo-700 rounded-full px-2">{numericParams.length} numeric</span>
                  )}
                </span>
                {showTrend ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>

              {showTrend && (
                <div className="p-4 space-y-4">
                  {/* Parameter selector */}
                  <div className="flex items-center gap-3 flex-wrap">
                    <label className="text-xs font-medium text-gray-600">Select parameter:</label>
                    <div className="flex flex-wrap gap-2">
                      {uniqueParams.map(p => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setSelectedTrendParam(p)}
                          className={`px-2 py-1 text-xs rounded-full border transition-colors ${
                            selectedTrendParam === p
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white text-gray-600 border-gray-300 hover:border-indigo-400'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Chart */}
                  {trendData.length > 1 ? (
                    <div>
                      <p className="text-sm font-semibold text-gray-700 mb-2">
                        {selectedTrendParam} — Historical Trend
                        {refRange && <span className="text-xs text-gray-500 font-normal ml-2">Ref: {refRange.min}–{refRange.max} {refRange.unit}</span>}
                      </p>
                      <ResponsiveContainer width="100%" height={220}>
                        <AreaChart data={trendData} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                          <defs>
                            <linearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                              <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                          <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                          <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} />
                          <Tooltip
                            contentStyle={{ fontSize: 12, borderRadius: 8 }}
                            formatter={(v) => [`${v} ${refRange?.unit || ''}`, selectedTrendParam]}
                          />
                          {refRange && (
                            <>
                              <ReferenceLine y={refRange.min} stroke="#16a34a" strokeDasharray="4 4" label={{ value: 'Min', fontSize: 10, fill: '#16a34a' }} />
                              <ReferenceLine y={refRange.max} stroke="#16a34a" strokeDasharray="4 4" label={{ value: 'Max', fontSize: 10, fill: '#16a34a' }} />
                            </>
                          )}
                          <Area type="monotone" dataKey="value" stroke="#6366f1" strokeWidth={2} fill="url(#trendGrad)" dot={{ r: 4, fill: '#6366f1' }} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  ) : trendData.length === 1 ? (
                    <div className="text-center py-8 text-gray-500">
                      <TrendingUp className="mx-auto mb-2 text-gray-400" size={32} />
                      <p className="text-sm">Only one data point — need 2+ results to show trend</p>
                      <p className="text-xs text-gray-400 mt-1">Current: {trendData[0].value} {refRange?.unit || ''} on {trendData[0].date}</p>
                    </div>
                  ) : (
                    <div className="text-center py-8 text-gray-500">
                      <TrendingUp className="mx-auto mb-2 text-gray-400" size={32} />
                      <p className="text-sm">No historical data for {selectedTrendParam}</p>
                      <p className="text-xs text-gray-400 mt-1">Previous completed results will appear here</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ── Interpretation ── */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-sm font-medium text-gray-700">Interpretation</label>
              <ScanToText scanField="interpretation" scanScope={`lab-result.${investigation.id}`} scanPatient={investigation.patientId || null} onTextRecognized={(t) => setInterpretation(interpretation ? interpretation + '\n' + t : t)} iconOnly size="sm" />
            </div>
            <textarea
              value={interpretation}
              onChange={(e) => setInterpretation(e.target.value)}
              rows={3}
              className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500"
              placeholder="Clinical interpretation of results..."
            />
          </div>

          {/* ── File upload ── */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Attachments</label>
            <input
              type="file"
              multiple
              onChange={(e) => setUploadedFiles(Array.from(e.target.files || []))}
              className="w-full px-4 py-2 border border-gray-200 rounded-lg"
              title="Upload attachment files"
            />
            {uploadedFiles.length > 0 && (
              <p className="text-xs text-gray-500 mt-1">{uploadedFiles.length} file(s) selected</p>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-3 p-4 border-t bg-gray-50 flex-shrink-0">
          <button type="button" onClick={close} className="px-4 py-2 text-gray-700 hover:bg-gray-100 rounded-lg">
            Cancel
          </button>
          <button onClick={onSubmit} className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 flex items-center gap-2">
            <CheckCircle2 size={16} />
            {completedCount < uniqueParams.length && uniqueParams.length > 0 ? 'Save Partial Results' : 'Save Results'}
          </button>
        </div>
      </div>
      )}
    </Sheet>
  );
}

// Details Modal Component
function DetailsModal({
  investigation,
  onClose,
}: {
  investigation: Investigation;
  onClose: () => void;
}) {
  const handlePrint = () => {
    const printWindow = window.open('', '_blank', 'width=320,height=600');
    if (!printWindow) {
      toast.error('Failed to open print window. Please allow popups.');
      return;
    }

    const resultsRows = investigation.results && investigation.results.length > 0 
      ? investigation.results.map((result) => `
          <div style="border-bottom: 1px dashed #000; padding: 6px 0;">
            <div style="font-weight: 700;">${result.parameter}</div>
            <div style="display: flex; justify-content: space-between; margin-top: 2px;">
              <span><strong>${result.value}</strong> ${result.unit || ''}</span>
              <span style="font-size: 10px;">${result.referenceRange || '-'}${result.flag && result.flag !== 'normal' ? ` [${result.flag}]` : ''}</span>
            </div>
          </div>
        `).join('')
      : '<p style="text-align: center; padding: 10px;">No results</p>';

    const interpretation = investigation.interpretation
      ? `<div style="margin-top: 8px; padding: 6px; border: 1px solid #000;">
          <div style="font-weight: 700; margin-bottom: 4px;">Interpretation:</div>
          <div style="font-size: 11px;">${investigation.interpretation}</div>
        </div>`
      : '';

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <title>Lab Results - ${investigation.patientName}</title>
        <style>
          @media print {
            @page { 
              margin: 2mm; 
              size: 80mm auto;
            }
            body { 
              -webkit-print-color-adjust: exact; 
              print-color-adjust: exact; 
            }
          }
          * { box-sizing: border-box; }
          body { 
            font-family: Georgia, 'Times New Roman', serif; 
            font-size: 12px; 
            font-weight: 700;
            margin: 0; 
            padding: 4mm; 
            width: 80mm;
            max-width: 80mm;
            color: #000; 
            line-height: 1.3;
          }
          .header { 
            text-align: center; 
            border-bottom: 2px solid #000; 
            padding-bottom: 6px; 
            margin-bottom: 8px; 
          }
          .hospital-name { 
            font-size: 14px; 
            font-weight: 700; 
            margin: 0; 
            letter-spacing: 1px;
          }
          .subtitle { 
            font-size: 11px; 
            margin-top: 2px; 
          }
          .patient-section { 
            border: 1px solid #000; 
            padding: 6px; 
            margin-bottom: 8px; 
          }
          .patient-name { 
            font-size: 13px; 
            font-weight: 700; 
          }
          .test-name { 
            font-size: 11px; 
            margin-top: 2px; 
          }
          .section-title { 
            font-size: 12px; 
            font-weight: 700; 
            border-bottom: 1px solid #000; 
            padding-bottom: 4px; 
            margin-bottom: 6px; 
          }
          .meta-section { 
            margin-top: 8px; 
            font-size: 10px; 
            border-top: 1px dashed #000; 
            padding-top: 6px; 
          }
          .meta-row { 
            display: flex; 
            justify-content: space-between; 
            margin-bottom: 2px; 
          }
          .footer { 
            margin-top: 8px; 
            padding-top: 6px; 
            border-top: 2px solid #000; 
            text-align: center; 
            font-size: 10px; 
          }
          .cut-line {
            border-top: 1px dashed #000;
            margin-top: 10px;
            padding-top: 4px;
            text-align: center;
            font-size: 9px;
          }
        </style>
      </head>
      <body>
        <div class="header">
          <p class="hospital-name">ASTROHEALTH</p>
          <p class="subtitle">Laboratory Results</p>
        </div>
        
        <div class="patient-section">
          <div class="patient-name">${investigation.patientName}</div>
          <div class="test-name">${investigation.typeName}</div>
        </div>
        
        <div class="section-title">RESULTS</div>
        ${resultsRows}
        ${interpretation}
        
        <div class="meta-section">
          <div class="meta-row">
            <span>Requested:</span>
            <span>${format(new Date(investigation.requestedAt), 'dd/MM/yy HH:mm')}</span>
          </div>
          ${investigation.completedAt ? `
            <div class="meta-row">
              <span>Completed:</span>
              <span>${format(new Date(investigation.completedAt), 'dd/MM/yy HH:mm')}</span>
            </div>
          ` : ''}
          <div class="meta-row">
            <span>By:</span>
            <span>${investigation.completedByName || investigation.requestedByName}</span>
          </div>
        </div>
        
        <div class="footer">
          <div>${format(new Date(), 'dd/MM/yyyy HH:mm')}</div>
          <div>AstroHEALTH</div>
        </div>
        
        <div class="cut-line">--- ✂ ---</div>
      </body>
      </html>
    `;

    printWindow.document.write(html);
    printWindow.document.close();

    printWindow.onload = () => {
      setTimeout(() => {
        printWindow.focus();
        printWindow.print();
      }, 250);
    };
  };

  return (
    <Sheet onClose={onClose} label="Investigation results" size="2xl" dragToDismiss>
      {close => (
      <div>
        <div className="flex items-center justify-between p-4 border-b">
          <div>
            <h2 className="text-xl font-semibold">Investigation Results</h2>
            <p className="text-sm text-gray-500">{investigation.patientName} - {investigation.typeName}</p>
          </div>
          <button onClick={close} className="p-2 hover:bg-gray-100 rounded-lg" title="Close">
            <X size={20} />
          </button>
        </div>

        <div className="p-4 overflow-y-auto max-h-[calc(90vh-8rem)]">
          {/* Results Table */}
          {investigation.results && investigation.results.length > 0 ? (
            <table className="w-full">
              <thead>
                <tr className="border-b">
                  <th className="text-left py-2 px-3 text-sm font-medium text-gray-600">Parameter</th>
                  <th className="text-left py-2 px-3 text-sm font-medium text-gray-600">Result</th>
                  <th className="text-left py-2 px-3 text-sm font-medium text-gray-600">Unit</th>
                  <th className="text-left py-2 px-3 text-sm font-medium text-gray-600">Reference</th>
                  <th className="text-left py-2 px-3 text-sm font-medium text-gray-600">Flag</th>
                </tr>
              </thead>
              <tbody>
                {investigation.results.map((result, idx) => (
                  <tr key={idx} className="border-b">
                    <td className="py-2 px-3 text-sm">{result.parameter}</td>
                    <td className="py-2 px-3 text-sm font-medium">{result.value}</td>
                    <td className="py-2 px-3 text-sm text-gray-500">{result.unit || '-'}</td>
                    <td className="py-2 px-3 text-sm text-gray-500">{result.referenceRange || '-'}</td>
                    <td className="py-2 px-3">
                      {result.flag && result.flag !== 'normal' && (
                        <span className={`px-2 py-0.5 text-xs rounded ${
                          result.flag === 'H' || result.flag === 'HH' || result.flag === 'high' ? 'bg-red-100 text-red-700' :
                          result.flag === 'L' || result.flag === 'LL' || result.flag === 'low' ? 'bg-blue-100 text-blue-700' :
                          'bg-yellow-100 text-yellow-700'
                        }`}>
                          {result.flag}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-gray-500 text-center py-8">No results available</p>
          )}

          {/* Interpretation */}
          {investigation.interpretation && (
            <div className="mt-4 p-4 bg-gray-50 rounded-lg">
              <h4 className="font-medium text-gray-700 mb-2">Interpretation</h4>
              <p className="text-sm text-gray-600">{investigation.interpretation}</p>
            </div>
          )}

          {/* Attachments */}
          {investigation.attachments && investigation.attachments.length > 0 && (
            <div className="mt-4">
              <h4 className="font-medium text-gray-700 mb-2">Attachments</h4>
              <div className="grid grid-cols-2 gap-2">
                {investigation.attachments.map((att, idx) => (
                  <a
                    key={idx}
                    href={att.url}
                    download={att.fileName}
                    className="flex items-center gap-2 p-2 bg-gray-50 rounded-lg hover:bg-gray-100"
                  >
                    <FileImage size={16} className="text-gray-400" />
                    <span className="text-sm truncate">{att.fileName}</span>
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Metadata */}
          <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
            <div>
              <span className="text-gray-500">Requested:</span>
              <span className="ml-2">{format(new Date(investigation.requestedAt), 'MMM d, yyyy HH:mm')}</span>
            </div>
            {investigation.completedAt && (
              <div>
                <span className="text-gray-500">Completed:</span>
                <span className="ml-2">{format(new Date(investigation.completedAt), 'MMM d, yyyy HH:mm')}</span>
              </div>
            )}
            <div>
              <span className="text-gray-500">Requested by:</span>
              <span className="ml-2">{investigation.requestedByName}</span>
            </div>
            {investigation.completedByName && (
              <div>
                <span className="text-gray-500">Completed by:</span>
                <span className="ml-2">{investigation.completedByName}</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-3 p-4 border-t bg-gray-50">
          <button 
            onClick={handlePrint}
            className="px-4 py-2 text-gray-700 hover:bg-gray-100 rounded-lg flex items-center gap-2"
          >
            <Printer size={16} />
            Print
          </button>
          <button onClick={close} className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700">
            Close
          </button>
        </div>
      </div>
      )}
    </Sheet>
  );
}

// ==================== APPROVAL TRACKING SECTION ====================

function ApprovalTrackingSection({ investigations }: { investigations: Investigation[] }) {
  const [trackingFilter, setTrackingFilter] = useState<'approved' | 'rejected' | 'auto_requested'>('approved');
  
  const approvedInvestigations = useMemo(() => 
    investigations.filter(inv => inv.approvalStatus === 'approved')
      .sort((a, b) => new Date(b.approvedAt || b.createdAt).getTime() - new Date(a.approvedAt || a.createdAt).getTime()),
    [investigations]
  );
  
  const rejectedInvestigations = useMemo(() =>
    investigations.filter(inv => inv.approvalStatus === 'rejected')
      .sort((a, b) => new Date(b.rejectedAt || b.createdAt).getTime() - new Date(a.rejectedAt || a.createdAt).getTime()),
    [investigations]
  );
  
  const autoRequestedInvestigations = useMemo(() =>
    investigations.filter(inv => inv.autoRequested === true)
      .sort((a, b) => new Date(b.approvedAt || b.createdAt).getTime() - new Date(a.approvedAt || a.createdAt).getTime()),
    [investigations]
  );

  const displayList = trackingFilter === 'approved' ? approvedInvestigations 
    : trackingFilter === 'rejected' ? rejectedInvestigations 
    : autoRequestedInvestigations;

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <div className="p-4 border-b bg-gradient-to-r from-gray-50 to-blue-50">
        <h3 className="font-semibold text-gray-900 flex items-center gap-2 mb-3">
          <History size={20} className="text-primary-600" />
          Approval Tracking & Audit Trail
        </h3>
        <div className="flex gap-2">
          {[
            { key: 'approved' as const, label: `Approved (${approvedInvestigations.length})`, color: 'green' },
            { key: 'rejected' as const, label: `Rejected (${rejectedInvestigations.length})`, color: 'red' },
            { key: 'auto_requested' as const, label: `Auto-Requested (${autoRequestedInvestigations.length})`, color: 'blue' },
          ].map(btn => (
            <button
              key={btn.key}
              onClick={() => setTrackingFilter(btn.key)}
              className={`px-3 py-1.5 text-sm rounded-lg font-medium transition-colors ${
                trackingFilter === btn.key
                  ? `bg-${btn.color}-100 text-${btn.color}-700 border border-${btn.color}-300`
                  : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {displayList.length === 0 ? (
        <div className="p-8 text-center text-gray-500">
          <ClipboardCheck className="mx-auto mb-3 text-gray-300" size={40} />
          <p>No {trackingFilter.replace('_', ' ')} investigations found</p>
        </div>
      ) : (
        <div className="divide-y max-h-96 overflow-y-auto">
          {displayList.map(inv => (
            <div key={inv.id} className="p-4 hover:bg-gray-50 transition-colors">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <span className="font-semibold text-gray-900">{inv.typeName || inv.type}</span>
                    {inv.approvalStatus === 'approved' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs bg-green-100 text-green-700 rounded-full">
                        <CheckCircle2 size={12} /> Approved
                      </span>
                    )}
                    {inv.approvalStatus === 'rejected' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs bg-red-100 text-red-700 rounded-full">
                        <X size={12} /> Rejected
                      </span>
                    )}
                    {inv.autoRequested && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs bg-blue-100 text-blue-700 rounded-full">
                        <Send size={12} /> Auto-Sent to Lab
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-gray-600">
                    Patient: {inv.patientName || 'Unknown'} 
                    {inv.hospitalNumber && <span className="text-gray-400 ml-1">({inv.hospitalNumber})</span>}
                  </p>
                  <div className="flex items-center gap-4 mt-1 text-xs text-gray-500">
                    {inv.approvedBy && (
                      <span>Approved by: {inv.approvedByName || inv.approvedBy}</span>
                    )}
                    {inv.approvedAt && (
                      <span>{format(new Date(inv.approvedAt), 'dd MMM yyyy, HH:mm')}</span>
                    )}
                    {inv.rejectionReason && (
                      <span className="text-red-600">Reason: {inv.rejectionReason}</span>
                    )}
                    {inv.sourceApprovalId && (
                      <span className="text-blue-600">Lab Request: {inv.sourceApprovalId.substring(0, 8)}...</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <span className={`px-2 py-1 text-xs rounded-full ${
                    inv.priority === 'stat' ? 'bg-red-100 text-red-700' :
                    inv.priority === 'urgent' ? 'bg-orange-100 text-orange-700' :
                    'bg-gray-100 text-gray-600'
                  }`}>
                    {inv.priority.toUpperCase()}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
