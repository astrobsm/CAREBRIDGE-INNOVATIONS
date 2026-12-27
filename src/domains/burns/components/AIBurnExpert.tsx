/**
 * Burn assessment helper
 * AstroHEALTH Innovations in Healthcare
 *
 * Region-by-region burn assessment (the doctor marks every region):
 * - No photo estimate: the old one picked regions, size and depth at random
 *   and was removed on 26 Dec 2026. Do not add one back without a real method.
 * - Rule of 9s and Lund-Browder calculations
 * - Depth classification assistance
 * - WHO/ISBI guideline compliance
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Brain,
  Target,
  AlertTriangle,
  CheckCircle2,
  X,
  ChevronRight,
  ChevronDown,
  Info,
  Layers,
  Grid3X3,
  Lightbulb,
} from 'lucide-react';
import toast from 'react-hot-toast';
import type { BurnDepthType } from '../types';
import { LUND_BROWDER_CHART } from '../types';
import { ATLS_BURN_FLUID_NAME, atlsBurnFluidPlan, isBurnFluidChild } from '../services/atlsBurnFluids';
import { isMajorBurnTbsa } from '../../clinical/clerkingPlan/ownerDecisions';
import { Sheet } from '../../../components/motion';

// ==========================================
// TYPES & INTERFACES
// ==========================================

interface BodyRegionAssessment {
  regionId: string;
  regionName: string;
  percentBurned: number;
  depth: BurnDepthType;
  confidence: number;
  aiSuggested: boolean;
  maxPercent: number;
}

interface BurnExpertAnalysis {
  regions: BodyRegionAssessment[];
  totalTBSA: number;
  partialThicknessTBSA: number;
  fullThicknessTBSA: number;
  dominantDepth: BurnDepthType;
  severityLevel: 'minor' | 'moderate' | 'major' | 'critical';
  confidence: number;
  recommendations: string[];
  warnings: string[];
  calculationMethod: 'rule_of_9s' | 'lund_browder';
}

interface AIExpertProps {
  patientAge: number;
  patientWeight: number;
  patientGender?: 'male' | 'female';
  onAnalysisComplete: (analysis: BurnExpertAnalysis) => void;
  onClose: () => void;
}

// ==========================================
// CONSTANTS
// ==========================================

// Body regions for Rule of 9s (adults)
const RULE_OF_9_REGIONS = [
  { id: 'head', name: 'Head & Neck', adultPercent: 9, childPercent: 18, position: { x: 50, y: 8 } },
  { id: 'anterior_trunk', name: 'Anterior Trunk', adultPercent: 18, childPercent: 18, position: { x: 50, y: 32 } },
  { id: 'posterior_trunk', name: 'Posterior Trunk', adultPercent: 18, childPercent: 18, position: { x: 50, y: 32 } },
  { id: 'right_arm', name: 'Right Arm', adultPercent: 9, childPercent: 9, position: { x: 20, y: 40 } },
  { id: 'left_arm', name: 'Left Arm', adultPercent: 9, childPercent: 9, position: { x: 80, y: 40 } },
  { id: 'genitalia', name: 'Genitalia/Perineum', adultPercent: 1, childPercent: 1, position: { x: 50, y: 52 } },
  { id: 'right_leg', name: 'Right Leg', adultPercent: 18, childPercent: 13.5, position: { x: 35, y: 75 } },
  { id: 'left_leg', name: 'Left Leg', adultPercent: 18, childPercent: 13.5, position: { x: 65, y: 75 } },
];

// Lund-Browder detailed regions
const LUND_BROWDER_REGIONS = [
  { id: 'head', name: 'Head', group: 'head' },
  { id: 'neck', name: 'Neck', group: 'head' },
  { id: 'anterior_trunk', name: 'Anterior Trunk', group: 'trunk' },
  { id: 'posterior_trunk', name: 'Posterior Trunk', group: 'trunk' },
  { id: 'buttocks', name: 'Buttocks', group: 'trunk' },
  { id: 'genitalia', name: 'Genitalia/Perineum', group: 'trunk' },
  { id: 'right_upper_arm', name: 'Right Upper Arm', group: 'arms' },
  { id: 'left_upper_arm', name: 'Left Upper Arm', group: 'arms' },
  { id: 'right_lower_arm', name: 'Right Lower Arm', group: 'arms' },
  { id: 'left_lower_arm', name: 'Left Lower Arm', group: 'arms' },
  { id: 'right_hand', name: 'Right Hand', group: 'arms' },
  { id: 'left_hand', name: 'Left Hand', group: 'arms' },
  { id: 'right_thigh', name: 'Right Thigh', group: 'legs' },
  { id: 'left_thigh', name: 'Left Thigh', group: 'legs' },
  { id: 'right_lower_leg', name: 'Right Lower Leg', group: 'legs' },
  { id: 'left_lower_leg', name: 'Left Lower Leg', group: 'legs' },
  { id: 'right_foot', name: 'Right Foot', group: 'legs' },
  { id: 'left_foot', name: 'Left Foot', group: 'legs' },
];

// ==========================================
// AI BURN EXPERT COMPONENT
// ==========================================

export default function AIBurnExpert({
  patientAge,
  patientWeight,
  patientGender,
  onAnalysisComplete,
  onClose,
}: AIExpertProps) {
  // State management
  const [step, setStep] = useState<'intro' | 'assess'>('intro');
  const [calculationMethod, setCalculationMethod] = useState<'rule_of_9s' | 'lund_browder'>('lund_browder');
  const [aiMessage, setAiMessage] = useState<string>('');
  
  // Assessment state
  const [regionAssessments, setRegionAssessments] = useState<BodyRegionAssessment[]>([]);
  const [expandedGroups, setExpandedGroups] = useState<string[]>(['head', 'trunk', 'arms', 'legs']);
  
  // Get age group for Lund-Browder
  const ageGroup = useMemo(() => {
    if (patientAge < 1) return 'infant';
    if (patientAge < 5) return 'child_1';
    if (patientAge < 10) return 'child_5';
    if (patientAge < 15) return 'child_10';
    return 'adult';
  }, [patientAge]);

  // Initialize regions based on calculation method
  useEffect(() => {
    const regions = calculationMethod === 'lund_browder' ? LUND_BROWDER_REGIONS : RULE_OF_9_REGIONS;
    const initialAssessments: BodyRegionAssessment[] = regions.map(region => ({
      regionId: region.id,
      regionName: region.name,
      percentBurned: 0,
      depth: 'superficial_partial' as BurnDepthType,
      confidence: 0,
      aiSuggested: false,
      maxPercent: calculationMethod === 'lund_browder' 
        ? (LUND_BROWDER_CHART[region.id]?.[ageGroup] || 0)
        : (region as any).adultPercent || 0,
    }));
    setRegionAssessments(initialAssessments);
  }, [calculationMethod, ageGroup]);

  // The photo "estimate" was removed on 26 Dec 2026: it picked burned regions,
  // their size and depth at random. Burn size is marked region by region only.
  useEffect(() => {
    setAiMessage('Mark each burned region and its depth. The TBSA and fluids are calculated from what you enter.');
  }, []);

  // Update region assessment
  const updateRegion = (regionId: string, field: 'percentBurned' | 'depth', value: number | BurnDepthType) => {
    setRegionAssessments(prev => prev.map(region => {
      if (region.regionId === regionId) {
        const updated = { ...region, [field]: value, aiSuggested: false };
        // Validate percent doesn't exceed max
        if (field === 'percentBurned') {
          updated.percentBurned = Math.min(value as number, region.maxPercent);
        }
        return updated;
      }
      return region;
    }));
  };

  // Calculate totals
  const calculations = useMemo(() => {
    const totalTBSA = regionAssessments.reduce((sum, r) => sum + r.percentBurned, 0);
    const partialThicknessTBSA = regionAssessments
      .filter(r => r.depth === 'superficial_partial' || r.depth === 'deep_partial')
      .reduce((sum, r) => sum + r.percentBurned, 0);
    const fullThicknessTBSA = regionAssessments
      .filter(r => r.depth === 'full_thickness')
      .reduce((sum, r) => sum + r.percentBurned, 0);
    
    // Determine dominant depth
    const depthCounts = regionAssessments.reduce((acc, r) => {
      if (r.percentBurned > 0) {
        acc[r.depth] = (acc[r.depth] || 0) + r.percentBurned;
      }
      return acc;
    }, {} as Record<BurnDepthType, number>);
    
    const dominantDepth = Object.entries(depthCounts).sort((a, b) => b[1] - a[1])[0]?.[0] as BurnDepthType || 'superficial_partial';

    // Determine severity
    let severityLevel: 'minor' | 'moderate' | 'major' | 'critical';
    if (totalTBSA > 50 || fullThicknessTBSA > 20) {
      severityLevel = 'critical';
    } else if (totalTBSA > 25 || fullThicknessTBSA > 10) {
      severityLevel = 'major';
    } else if (totalTBSA > 10 || fullThicknessTBSA > 5) {
      severityLevel = 'moderate';
    } else {
      severityLevel = 'minor';
    }

    return { totalTBSA, partialThicknessTBSA, fullThicknessTBSA, dominantDepth, severityLevel };
  }, [regionAssessments]);

  // Generate AI recommendations
  const generateRecommendations = useCallback((): string[] => {
    const recommendations: string[] = [];
    const { totalTBSA, fullThicknessTBSA, severityLevel } = calculations;

    // Fluid resuscitation
    const fluidChild = isBurnFluidChild(patientAge, patientWeight);
    if (isMajorBurnTbsa(totalTBSA, fluidChild) && patientWeight > 0) {
      const f = atlsBurnFluidPlan({ weightKg: patientWeight, tbsa: totalTBSA, isChild: fluidChild });
      recommendations.push(`Start burn fluids, ${ATLS_BURN_FLUID_NAME} (ATLS 10th, ${f.mlPerKg} mL/kg/%TBSA ${fluidChild ? 'child under 14' : '14 and over'}): ${f.total24h} mL Ringer's lactate over 24 h from the time of the burn — ${f.first8h} mL in the first 8 h, ${f.next16h} mL over the next 16 h; titrate hourly to urine output ${f.urineTarget}`);
      if (f.maintenanceMlPerHour != null) {
        recommendations.push(`Child 30 kg or less: maintenance fluid with dextrose ${f.maintenanceMlPerHour} mL/h (Holliday–Segar) IN ADDITION to the resuscitation fluid`);
      }
    }

    // Transfer criteria
    if (totalTBSA > 20 || fullThicknessTBSA > 5) {
      recommendations.push('Consider transfer to specialized burn center per WHO/ISBI criteria');
    }

    // Airway management
    if (severityLevel === 'critical' || severityLevel === 'major') {
      recommendations.push('Assess airway carefully - consider early intubation if inhalation injury suspected');
    }

    // Escharotomy
    if (fullThicknessTBSA > 0) {
      recommendations.push('Monitor for compartment syndrome - escharotomy may be required for circumferential burns');
    }

    // Wound care
    recommendations.push('Clean with saline, apply appropriate burn dressing based on depth');

    // Pain management
    recommendations.push('Administer adequate analgesia - consider IV opioids for moderate-severe burns');

    // Tetanus
    recommendations.push('Verify tetanus immunization status and update if needed');

    // Nutrition
    if (totalTBSA >= 10) {
      const calories = Math.round(25 * patientWeight + 40 * totalTBSA);
      recommendations.push(`High-calorie nutrition required: ~${calories} kcal/day (Curreri formula)`);
    }

    return recommendations;
  }, [calculations, patientWeight, patientAge]);

  // Generate warnings
  const generateWarnings = useCallback((): string[] => {
    const warnings: string[] = [];
    const { totalTBSA, fullThicknessTBSA, severityLevel } = calculations;

    if (severityLevel === 'critical') {
      warnings.push('CRITICAL BURN - Immediate aggressive resuscitation required');
    }

    if (totalTBSA > 40) {
      warnings.push('HIGH MORTALITY RISK - Consider palliative care discussion');
    }

    if (fullThicknessTBSA > 10) {
      warnings.push('Significant full-thickness injury - Will require surgical debridement/grafting');
    }

    // Age-related warnings
    if (patientAge < 5 || patientAge > 60) {
      warnings.push('Extremes of age - Increased mortality risk, adjust resuscitation accordingly');
    }

    return warnings;
  }, [calculations, patientAge, regionAssessments]);

  // Complete analysis
  const completeAnalysis = () => {
    const analysis: BurnExpertAnalysis = {
      regions: regionAssessments.filter(r => r.percentBurned > 0),
      totalTBSA: calculations.totalTBSA,
      partialThicknessTBSA: calculations.partialThicknessTBSA,
      fullThicknessTBSA: calculations.fullThicknessTBSA,
      dominantDepth: calculations.dominantDepth,
      severityLevel: calculations.severityLevel,
      confidence: regionAssessments.filter(r => r.percentBurned > 0).reduce((sum, r) => sum + r.confidence, 0) / 
        Math.max(regionAssessments.filter(r => r.percentBurned > 0).length, 1),
      recommendations: generateRecommendations(),
      warnings: generateWarnings(),
      calculationMethod,
    };

    onAnalysisComplete(analysis);
    toast.success('Burn Expert analysis complete!');
  };

  // Toggle group expansion
  const toggleGroup = (group: string) => {
    setExpandedGroups(prev => 
      prev.includes(group) ? prev.filter(g => g !== group) : [...prev, group]
    );
  };

  // Get depth color
  const getDepthColor = (depth: BurnDepthType) => {
    switch (depth) {
      case 'superficial': return 'bg-pink-100 text-pink-700 border-pink-300';
      case 'superficial_partial': return 'bg-orange-100 text-orange-700 border-orange-300';
      case 'deep_partial': return 'bg-red-100 text-red-700 border-red-300';
      case 'full_thickness': return 'bg-gray-800 text-white border-gray-600';
    }
  };

  // Get severity color
  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'minor': return 'bg-green-100 text-green-700';
      case 'moderate': return 'bg-yellow-100 text-yellow-700';
      case 'major': return 'bg-orange-100 text-orange-700';
      case 'critical': return 'bg-red-100 text-red-700';
      default: return 'bg-gray-100 text-gray-700';
    }
  };

  // Render intro step
  const renderIntro = () => (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="text-center py-8 space-y-6"
    >
      <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-gradient-to-br from-orange-500 to-red-600 text-white mb-4">
        <Brain className="w-10 h-10" />
      </div>
      
      <div>
        <h2 className="text-2xl font-bold text-gray-900 mb-2">Burn assessment helper</h2>
        <p className="text-gray-600 max-w-md mx-auto">
          Burn assessment by region using WHO/ISBI guidelines for the TBSA calculation
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-lg mx-auto">
        <button
          onClick={() => setCalculationMethod('lund_browder')}
          className={`p-4 rounded-xl border-2 transition-all ${
            calculationMethod === 'lund_browder'
              ? 'border-orange-500 bg-orange-50'
              : 'border-gray-200 hover:border-orange-300'
          }`}
        >
          <Grid3X3 className="w-6 h-6 mx-auto mb-2 text-orange-600" />
          <p className="font-medium text-gray-900">Lund-Browder Chart</p>
          <p className="text-xs text-gray-500 mt-1">Most accurate - Age-adjusted</p>
        </button>
        
        <button
          onClick={() => setCalculationMethod('rule_of_9s')}
          className={`p-4 rounded-xl border-2 transition-all ${
            calculationMethod === 'rule_of_9s'
              ? 'border-orange-500 bg-orange-50'
              : 'border-gray-200 hover:border-orange-300'
          }`}
        >
          <Layers className="w-6 h-6 mx-auto mb-2 text-orange-600" />
          <p className="font-medium text-gray-900">Rule of 9s</p>
          <p className="text-xs text-gray-500 mt-1">Quick estimation - Adults</p>
        </button>
      </div>

      <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 max-w-md mx-auto">
        <div className="flex items-start gap-3">
          <Info className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
          <div className="text-left text-sm">
            <p className="font-medium text-blue-800">Patient Details</p>
            <p className="text-blue-700">
              Age: {patientAge} years ({ageGroup}) • Weight: {patientWeight} kg • Gender: {patientGender ?? 'not recorded'}
            </p>
          </div>
        </div>
      </div>

      <div className="flex gap-3 justify-center">
        <button
          onClick={() => setStep('assess')}
          className="btn btn-primary flex items-center gap-2"
        >
          <ChevronRight size={18} />
          Start assessment
        </button>
      </div>
    </motion.div>
  );

  // Render assessment step
  const renderAssess = () => {
    const groupedRegions = LUND_BROWDER_REGIONS.reduce((acc, region) => {
      const group = (region as any).group || 'other';
      if (!acc[group]) acc[group] = [];
      acc[group].push(region);
      return acc;
    }, {} as Record<string, typeof LUND_BROWDER_REGIONS>);

    return (
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="space-y-6"
      >
        {/* AI Message */}
        {aiMessage && (
          <div className="bg-gradient-to-r from-orange-50 to-amber-50 border border-orange-200 rounded-xl p-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-full bg-orange-500 flex items-center justify-center flex-shrink-0">
                <Brain className="w-4 h-4 text-white" />
              </div>
              <div>
                <p className="font-medium text-orange-800 text-sm">Burn assessment helper</p>
                <p className="text-orange-700 text-sm mt-1">{aiMessage}</p>
              </div>
            </div>
          </div>
        )}

        {/* Summary Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-white border rounded-xl p-3 text-center">
            <p className="text-2xl font-bold text-orange-600">{calculations.totalTBSA.toFixed(1)}%</p>
            <p className="text-xs text-gray-500">Total TBSA</p>
          </div>
          <div className="bg-white border rounded-xl p-3 text-center">
            <p className="text-2xl font-bold text-amber-600">{calculations.partialThicknessTBSA.toFixed(1)}%</p>
            <p className="text-xs text-gray-500">Partial Thickness</p>
          </div>
          <div className="bg-white border rounded-xl p-3 text-center">
            <p className="text-2xl font-bold text-red-600">{calculations.fullThicknessTBSA.toFixed(1)}%</p>
            <p className="text-xs text-gray-500">Full Thickness</p>
          </div>
          <div className={`border rounded-xl p-3 text-center ${getSeverityColor(calculations.severityLevel)}`}>
            <p className="text-lg font-bold uppercase">{calculations.severityLevel}</p>
            <p className="text-xs">Severity</p>
          </div>
        </div>

        {/* Region Assessment */}
        <div className="bg-white border rounded-xl overflow-hidden">
          <div className="p-4 border-b bg-gray-50">
            <h3 className="font-semibold text-gray-900 flex items-center gap-2">
              <Target size={18} />
              Body Region Assessment ({calculationMethod === 'lund_browder' ? 'Lund-Browder' : 'Rule of 9s'})
            </h3>
          </div>
          
          <div className="divide-y max-h-[400px] overflow-y-auto">
            {calculationMethod === 'lund_browder' ? (
              // Lund-Browder grouped view
              Object.entries(groupedRegions).map(([group, regions]) => (
                <div key={group}>
                  <button
                    onClick={() => toggleGroup(group)}
                    className="w-full px-4 py-2 flex items-center justify-between bg-gray-50 hover:bg-gray-100"
                  >
                    <span className="font-medium text-gray-700 capitalize">{group}</span>
                    {expandedGroups.includes(group) ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                  </button>
                  
                  <AnimatePresence>
                    {expandedGroups.includes(group) && (
                      <motion.div
                        initial={{ height: 0 }}
                        animate={{ height: 'auto' }}
                        exit={{ height: 0 }}
                        className="overflow-hidden"
                      >
                        {regions.map(region => {
                          const assessment = regionAssessments.find(r => r.regionId === region.id);
                          if (!assessment) return null;
                          
                          return (
                            <div
                              key={region.id}
                              className={`px-4 py-3 border-l-4 ${
                                assessment.percentBurned > 0 
                                  ? getDepthColor(assessment.depth).split(' ')[0] + ' border-l-orange-500'
                                  : 'border-l-transparent'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-4">
                                <div className="flex-1">
                                  <div className="flex items-center gap-2">
                                    <span className="font-medium text-gray-800 text-sm">{region.name}</span>
                                    <span className="text-xs text-gray-400">
                                      (max: {assessment.maxPercent}%)
                                    </span>
                                  </div>
                                </div>
                                
                                <div className="flex items-center gap-2">
                                  <input
                                    type="number"
                                    value={assessment.percentBurned || ''}
                                    onChange={(e) => updateRegion(region.id, 'percentBurned', parseFloat(e.target.value) || 0)}
                                    min={0}
                                    max={assessment.maxPercent}
                                    step={0.5}
                                    className="w-16 px-2 py-1 border rounded text-sm text-center"
                                    placeholder="0"
                                  />
                                  <span className="text-gray-500 text-sm">%</span>
                                  
                                  <select
                                    value={assessment.depth}
                                    onChange={(e) => updateRegion(region.id, 'depth', e.target.value as BurnDepthType)}
                                    className={`text-xs px-2 py-1 rounded border ${getDepthColor(assessment.depth)}`}
                                  >
                                    <option value="superficial">1° Superficial</option>
                                    <option value="superficial_partial">2° Sup Partial</option>
                                    <option value="deep_partial">2° Deep Partial</option>
                                    <option value="full_thickness">3° Full</option>
                                  </select>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ))
            ) : (
              // Rule of 9s simple view
              RULE_OF_9_REGIONS.map(region => {
                const assessment = regionAssessments.find(r => r.regionId === region.id);
                if (!assessment) return null;
                
                return (
                  <div
                    key={region.id}
                    className={`px-4 py-3 ${
                      assessment.percentBurned > 0 ? 'bg-orange-50' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex-1">
                        <span className="font-medium text-gray-800">{region.name}</span>
                        <span className="text-xs text-gray-400 ml-2">
                          (max: {patientAge < 10 ? region.childPercent : region.adultPercent}%)
                        </span>
                      </div>
                      
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          value={assessment.percentBurned || ''}
                          onChange={(e) => updateRegion(region.id, 'percentBurned', parseFloat(e.target.value) || 0)}
                          min={0}
                          max={assessment.maxPercent}
                          step={0.5}
                          className="w-16 px-2 py-1 border rounded text-sm text-center"
                          placeholder="0"
                        />
                        <span className="text-gray-500 text-sm">%</span>
                        
                        <select
                          value={assessment.depth}
                          onChange={(e) => updateRegion(region.id, 'depth', e.target.value as BurnDepthType)}
                          className={`text-xs px-2 py-1 rounded border ${getDepthColor(assessment.depth)}`}
                        >
                          <option value="superficial">1° Superficial</option>
                          <option value="superficial_partial">2° Sup Partial</option>
                          <option value="deep_partial">2° Deep Partial</option>
                          <option value="full_thickness">3° Full</option>
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* AI Recommendations Preview */}
        {calculations.totalTBSA > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
            <div className="flex items-center gap-2 mb-3">
              <Lightbulb className="w-5 h-5 text-amber-600" />
              <h4 className="font-medium text-amber-800">Recommendations</h4>
            </div>
            <ul className="space-y-2">
              {generateRecommendations().slice(0, 3).map((rec, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-amber-700">
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>{rec}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Warnings */}
        {generateWarnings().length > 0 && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4">
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle className="w-5 h-5 text-red-600" />
              <h4 className="font-medium text-red-800">Warnings</h4>
            </div>
            <ul className="space-y-2">
              {generateWarnings().map((warning, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-red-700">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>{warning}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Actions */}
        <div className="flex justify-between pt-4 border-t">
          <button
            onClick={() => setStep('intro')}
            className="btn btn-ghost"
          >
            Back
          </button>
          <button
            onClick={completeAnalysis}
            disabled={calculations.totalTBSA === 0}
            className="btn btn-primary flex items-center gap-2"
          >
            <CheckCircle2 size={18} />
            Complete Assessment
          </button>
        </div>
      </motion.div>
    );
  };

  return (
    <Sheet onClose={onClose} label="Burn assessment helper" size="3xl" scroll="content" closeOnBackdrop={false}>
      {close => (
      <div className="flex flex-col min-h-0 flex-1">
        {/* Header */}
        <div className="bg-gradient-to-r from-orange-500 to-red-600 text-white px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center">
              <Brain className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Burn assessment helper</h2>
              <p className="text-sm text-white/80">WHO/ISBI Compliant Assessment</p>
            </div>
          </div>
          <button
            onClick={close}
            className="p-2 hover:bg-white/20 rounded-lg transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Progress indicators */}
        <div className="px-6 py-3 bg-gray-50 border-b">
          <div className="flex items-center justify-center gap-2">
            {['intro', 'assess'].map((s, i) => (
              <div key={s} className="flex items-center">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                    step === s
                      ? 'bg-orange-500 text-white'
                      : ['intro', 'assess'].indexOf(step) > i
                      ? 'bg-green-500 text-white'
                      : 'bg-gray-200 text-gray-500'
                  }`}
                >
                  {['intro', 'assess'].indexOf(step) > i ? (
                    <CheckCircle2 size={16} />
                  ) : (
                    i + 1
                  )}
                </div>
                {i < 1 && <div className={`w-8 h-0.5 mx-1 ${['intro', 'assess'].indexOf(step) > i ? 'bg-green-500' : 'bg-gray-200'}`} />}
              </div>
            ))}
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {step === 'intro' && renderIntro()}
          {step === 'assess' && renderAssess()}
        </div>
      </div>
      )}
    </Sheet>
  );
}
