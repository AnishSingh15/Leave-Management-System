import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { useAuth } from '../../contexts/AuthContext';
import {
  submitLeaveRequest,
  getWorkingDatesInRange,
  filterValidLeaveDates,
  getCompOffUsedInMonth,
  calculateLeaveBreakdown
} from '../../services/leaveService';
import { getManagers, getUserById } from '../../services/userService';
import { LeaveFormData, User } from '../../types';
import LeaveCalendar, { NATIONAL_HOLIDAYS } from '../Calendar/LeaveCalendar';
import './LeaveForm.css';

const LeaveForm: React.FC = () => {
  const { userData } = useAuth();
  const navigate = useNavigate();

  const [formData, setFormData] = useState<LeaveFormData>({
    leaveType: 'casual',
    startDate: '',
    endDate: '',
    reason: '',
    isHalfDay: false,
    managerId: '',
    useCompOff: false,
    useAnnualLeave: true
  });

  const [managers, setManagers] = useState<User[]>([]);
  const [dateMode, setDateMode] = useState<'range' | 'multiple'>('range');
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [compOffUsedInMonth, setCompOffUsedInMonth] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    const fetchManagers = async () => {
      try {
        const managerList = await getManagers();
        // Filter out current user from manager list
        setManagers(managerList.filter(m => m.uid !== userData?.uid));
      } catch (err) {
        console.error('Error fetching managers:', err);
      }
    };

    fetchManagers();
  }, [userData?.uid]);

  // Update default leave source based on balance
  useEffect(() => {
    if (userData) {
      // Default to annual leave; if unavailable, fallback to comp-off
      const hasAnnual = (userData.annualLeaveBalance || 0) > 0;
      const hasCompOff = (userData.compOffBalance || 0) > 0;
      setFormData(prev => ({
        ...prev,
        useCompOff: !hasAnnual && hasCompOff,
        useAnnualLeave: hasAnnual
      }));
    }
  }, [userData]);

  // When menstrual is selected, auto-sync endDate to startDate
  useEffect(() => {
    if (formData.leaveType === 'menstrual' && formData.startDate) {
      setFormData(prev => ({ ...prev, endDate: prev.startDate, isHalfDay: false }));
    }
  }, [formData.leaveType, formData.startDate]);

  // Calculate working dates and total days when inputs change
  const holidayDates = useMemo(() => NATIONAL_HOLIDAYS.map(h => h.date), []);

  useEffect(() => {
    if (dateMode !== 'range') return;
    const isExtraWork = formData.leaveType === 'extra_work';
    if (formData.startDate && formData.endDate) {
      const valid = getWorkingDatesInRange(formData.startDate, formData.endDate, holidayDates, isExtraWork);
      setSelectedDates(valid);
    } else {
      setSelectedDates(prev => (prev.length === 0 ? prev : []));
    }
  }, [dateMode, formData.startDate, formData.endDate, formData.leaveType, holidayDates]);

  useEffect(() => {
    if (dateMode !== 'multiple') return;
    const isExtraWork = formData.leaveType === 'extra_work';
    setSelectedDates(prev => {
      const valid = filterValidLeaveDates(prev, holidayDates, isExtraWork);
      return valid.length === prev.length ? prev : valid;
    });
  }, [dateMode, formData.leaveType, holidayDates]);

  const totalDays = useMemo(() => {
    if (selectedDates.length === 0) return 0;
    return formData.isHalfDay ? 0.5 : selectedDates.length;
  }, [selectedDates.length, formData.isHalfDay]);

  // Fetch already-used comp off in the primary month when dates or compOff toggle changes
  useEffect(() => {
    const primaryDate = selectedDates[0] || formData.startDate;
    if (!userData?.uid || !primaryDate || !formData.useCompOff) {
      setCompOffUsedInMonth(0);
      return;
    }

    let cancelled = false;
    getCompOffUsedInMonth(userData.uid, primaryDate)
      .then(used => {
        if (!cancelled) setCompOffUsedInMonth(used);
      })
      .catch(err => console.error('Error checking monthly comp off:', err));

    return () => {
      cancelled = true;
    };
  }, [userData?.uid, selectedDates, formData.startDate, formData.useCompOff]);

  const handleToggleCalendarDate = (dateStr: string) => {
    if (formData.leaveType === 'menstrual') {
      setFormData(prev => ({ ...prev, startDate: dateStr, endDate: dateStr }));
      setDateMode('range');
      return;
    }

    setDateMode('multiple');
    setSelectedDates(prev => {
      const exists = prev.includes(dateStr);
      const next = exists ? prev.filter(d => d !== dateStr) : [...prev, dateStr];
      const sorted = next.sort();
      setFormData(f => ({
        ...f,
        startDate: sorted[0] || '',
        endDate: sorted[sorted.length - 1] || ''
      }));
      return sorted;
    });
  };

  const handleSelectMultipleCalendarDates = (dates: string[]) => {
    if (formData.leaveType === 'menstrual') return;
    const isExtraWork = formData.leaveType === 'extra_work';
    const valid = filterValidLeaveDates(dates, holidayDates, isExtraWork);
    setDateMode('multiple');
    setSelectedDates(valid);
    setFormData(f => ({
      ...f,
      startDate: valid[0] || '',
      endDate: valid[valid.length - 1] || ''
    }));
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target;

    if (type === 'checkbox') {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData(prev => ({ ...prev, [name]: checked }));
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }
  };

  const sourceBreakdown = useMemo(() => {
    return calculateLeaveBreakdown(
      totalDays,
      userData?.compOffBalance || 0,
      userData?.annualLeaveBalance || 0,
      compOffUsedInMonth,
      formData.useCompOff,
      formData.useAnnualLeave
    );
  }, [totalDays, userData?.compOffBalance, userData?.annualLeaveBalance, compOffUsedInMonth, formData.useCompOff, formData.useAnnualLeave]);

  const validateForm = (): boolean => {
    if (dateMode === 'range') {
      if (!formData.startDate || !formData.endDate) {
        setError('Please select start and end dates');
        return false;
      }

      if (new Date(formData.startDate) > new Date(formData.endDate)) {
        setError('End date must be after start date');
        return false;
      }
    } else if (selectedDates.length === 0) {
      setError('Please select at least one working date on the calendar');
      return false;
    }

    if (totalDays <= 0) {
      setError('Selected dates fall on weekends or holidays — no working days to apply for.');
      return false;
    }

    if (!formData.reason.trim()) {
      setError('Please provide a reason for leave');
      return false;
    }

    if (!formData.managerId) {
      setError('Please select a manager for approval');
      return false;
    }

    // Validate leave source for leave types that deduct balance
    if (!['wfh', 'extra_work', 'menstrual'].includes(formData.leaveType)) {
      if (!sourceBreakdown.isValid) {
        setError(sourceBreakdown.error || 'Insufficient leave balance for selected sources');
        return false;
      }
    }

    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!validateForm() || !userData) return;

    setLoading(true);

    try {
      const manager = await getUserById(formData.managerId);
      if (!manager) {
        throw new Error('Selected manager not found');
      }

      await submitLeaveRequest(
        {
          ...formData,
          startDate: selectedDates[0] || formData.startDate,
          endDate: selectedDates[selectedDates.length - 1] || formData.endDate,
          selectedDates
        },
        userData,
        manager
      );
      setSuccess('Leave request submitted successfully!');

      setTimeout(() => {
        navigate('/my-leaves');
      }, 2000);
    } catch (err: any) {
      setError(err.message || 'Failed to submit leave request');
    } finally {
      setLoading(false);
    }
  };

  const isWFH = formData.leaveType === 'wfh';
  const isExtraWork = formData.leaveType === 'extra_work';
  const isMenstrual = formData.leaveType === 'menstrual';
  const noDeduction = isWFH || isExtraWork || isMenstrual;
  const compOffDisabled = !userData?.compOffBalance || userData.compOffBalance <= 0;
  const annualLeaveDisabled = !userData?.annualLeaveBalance || userData.annualLeaveBalance <= 0;

  const getPageTitle = () => {
    if (isExtraWork) return 'Submit Extra Day Work Request';
    if (isWFH) return 'Submit WFH Request';
    return 'Apply for Leave';
  };

  const getPageSubtitle = () => {
    if (isExtraWork) return 'Log weekend or holiday work to earn comp-off days';
    if (isWFH) return 'Submit your work from home request';
    return 'Fill in the details below to submit your leave request';
  };

  const getButtonText = () => {
    if (loading) return 'Submitting...';
    if (isExtraWork) return 'Submit Extra Day Work Request';
    if (isWFH) return 'Submit WFH Request';
    return 'Submit Leave Request';
  };

  return (
    <div className="leave-form-container">
      <div className="page-header">
        <h1>{getPageTitle()}</h1>
        <p>{getPageSubtitle()}</p>
      </div>

      <div className="card">
        <div className="leave-form-calendar">
          <LeaveCalendar
            compact
            selectable={!isMenstrual}
            selectedDates={selectedDates}
            onToggleDate={handleToggleCalendarDate}
            onSelectDates={handleSelectMultipleCalendarDates}
            allowWeekends={isExtraWork}
          />
        </div>

        <div className="balance-summary">
          <div className="balance-item">
            <span className="balance-label">Annual Leave:</span>
            <span className="balance-value">{userData?.annualLeaveBalance || 0} / 20 days</span>
          </div>
          <div className="balance-item">
            <span className="balance-label">Comp Off:</span>
            <span className="balance-value">{userData?.compOffBalance || 0} days</span>
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          {error && <div className="auth-error">{error}</div>}
          {success && <div className="success-message">{success}</div>}

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="leaveType">Leave Type *</label>
              <select
                id="leaveType"
                name="leaveType"
                value={formData.leaveType}
                onChange={handleChange}
                required
              >
                <option value="earned">Earned Leave</option>
                <option value="casual">Casual Leave</option>
                <option value="wfh">Work From Home</option>
                <option value="extra_work">Extra Day Work — Weekend / Holiday (Earn Comp Off)</option>
                <option value="menstrual">Menstrual Leave (Monthly 1 day)</option>
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="managerId">Approving Manager *</label>
              <select
                id="managerId"
                name="managerId"
                value={formData.managerId}
                onChange={handleChange}
                required
              >
                <option value="">Select Manager</option>
                {managers.map(manager => (
                  <option key={manager.uid} value={manager.uid}>
                    {manager.name} ({manager.role.replace('_', ' ')})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!isMenstrual && (
            <div className="date-mode-tabs">
              <button
                type="button"
                className={`date-mode-btn ${dateMode === 'range' ? 'active' : ''}`}
                onClick={() => setDateMode('range')}
              >
                📅 Date Range
              </button>
              <button
                type="button"
                className={`date-mode-btn ${dateMode === 'multiple' ? 'active' : ''}`}
                onClick={() => setDateMode('multiple')}
              >
                ☑️ Pick Multiple Dates (Click Calendar)
              </button>
            </div>
          )}

          {(isMenstrual || dateMode === 'range') ? (
            <div className="form-row">
              <div className="form-group">
                <label htmlFor="startDate">{isMenstrual ? 'Date *' : 'Start Date *'}</label>
                <input
                  type="date"
                  id="startDate"
                  name="startDate"
                  value={formData.startDate}
                  onChange={handleChange}
                  required
                />
              </div>

              {!isMenstrual && (
                <div className="form-group">
                  <label htmlFor="endDate">End Date *</label>
                  <input
                    type="date"
                    id="endDate"
                    name="endDate"
                    value={formData.endDate}
                    onChange={handleChange}
                    min={formData.startDate}
                    required
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="selected-dates-box">
              <div className="selected-dates-header">
                <span>Selected Dates ({selectedDates.length}) — click dates on the calendar above</span>
                {selectedDates.length > 0 && (
                  <button
                    type="button"
                    className="clear-dates-btn"
                    onClick={() => {
                      setSelectedDates([]);
                      setFormData(f => ({ ...f, startDate: '', endDate: '' }));
                    }}
                  >
                    Clear all
                  </button>
                )}
              </div>
              {selectedDates.length === 0 ? (
                <p className="help-text" style={{ margin: 0 }}>
                  Click any working day on the calendar above, or use &quot;Select All Absent Days&quot;. Weekends and holidays are ignored automatically.
                </p>
              ) : (
                <div className="selected-dates-chips">
                  {selectedDates.map(d => (
                    <span key={d} className="date-chip">
                      {format(new Date(d + 'T00:00:00'), 'MMM dd')}
                      <button
                        type="button"
                        onClick={() => handleToggleCalendarDate(d)}
                        title="Remove date"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="form-row">
            <div className="form-group">
              <label>Total Days</label>
              <div className="total-days-display">
                {isMenstrual ? '1 day' : `${totalDays} ${totalDays === 1 ? 'day' : 'days'}`}
              </div>
              {!isMenstrual && selectedDates.length > 0 && formData.leaveType === 'extra_work' && (
                <p className="help-text">All calendar days are counted for extra work.</p>
              )}
              {!isMenstrual && formData.leaveType !== 'extra_work' && (formData.startDate || dateMode === 'multiple') && totalDays === 0 && (
                <p className="help-text" style={{ color: '#e53e3e' }}>Selected dates fall on weekends or holidays — no working days.</p>
              )}
              {!isMenstrual && formData.leaveType !== 'extra_work' && totalDays > 0 && (
                <p className="help-text">Weekends (Sat/Sun) and national holidays are excluded automatically.</p>
              )}
            </div>
          </div>

          {!noDeduction && (
            <div className="form-group">
              <label>Leave Source *</label>
              <p className="help-text">
                Select Comp Off, Annual Leave, or <strong>both</strong> to automatically deduct up to 2 Comp Off days/month and the remaining from Annual Leave.
              </p>
              <div className="checkbox-group">
                <div className={`checkbox-item ${compOffDisabled ? 'disabled' : ''}`}>
                  <input
                    type="checkbox"
                    id="useCompOff"
                    name="useCompOff"
                    checked={formData.useCompOff}
                    onChange={handleChange}
                    disabled={compOffDisabled}
                  />
                  <label htmlFor="useCompOff">
                    Comp Off ({userData?.compOffBalance || 0} available)
                  </label>
                </div>

                <div className={`checkbox-item ${annualLeaveDisabled ? 'disabled' : ''}`}>
                  <input
                    type="checkbox"
                    id="useAnnualLeave"
                    name="useAnnualLeave"
                    checked={formData.useAnnualLeave}
                    onChange={handleChange}
                    disabled={annualLeaveDisabled}
                  />
                  <label htmlFor="useAnnualLeave">
                    Annual Leave ({userData?.annualLeaveBalance || 0} available)
                  </label>
                </div>
              </div>

              {totalDays > 0 && (
                <div className={`deduction-preview ${sourceBreakdown.isValid ? 'valid' : 'invalid'}`}>
                  {sourceBreakdown.isValid ? (
                    <>
                      📊 <strong>Deduction Split:</strong>{' '}
                      {sourceBreakdown.compOffToUse > 0 && `${sourceBreakdown.compOffToUse} day(s) from Comp Off`}
                      {sourceBreakdown.compOffToUse > 0 && sourceBreakdown.annualToUse > 0 && ' + '}
                      {sourceBreakdown.annualToUse > 0 && `${sourceBreakdown.annualToUse} day(s) from Annual Leave`}
                      {` = ${totalDays} day(s) total`}
                    </>
                  ) : (
                    <>⚠️ {sourceBreakdown.error}</>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="form-group">
            <label htmlFor="reason">Reason *</label>
            <textarea
              id="reason"
              name="reason"
              value={formData.reason}
              onChange={handleChange}
              placeholder="Provide a reason for your leave request"
              rows={4}
              required
            />
          </div>

          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => navigate('/dashboard')}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={loading}
            >
              {getButtonText()}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default LeaveForm;
