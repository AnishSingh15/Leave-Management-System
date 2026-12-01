import React, { useState, useMemo, useEffect } from 'react';
import {
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  addDays,
  addMonths,
  subMonths,
  format,
  isSameMonth,
  isWeekend,
  isToday,
  isBefore,
  startOfDay
} from 'date-fns';
import { getUserAttendanceHistory } from '../../services/attendanceService';
import { getEmployeeLeaves } from '../../services/leaveService';
import { AttendanceRecord } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import './LeaveCalendar.css';

// National holidays — update this list as needed
// Format: { date: 'YYYY-MM-DD', name: 'Holiday Name' }
export const NATIONAL_HOLIDAYS: { date: string; name: string }[] = [
  { date: '2026-01-01', name: 'New Year' },
  { date: '2026-01-15', name: 'Makara Sankranti' },
  { date: '2026-01-26', name: 'Republic Day' },
  { date: '2026-03-04', name: 'Holi' },
  { date: '2026-03-19', name: 'Ugadi' },
  { date: '2026-03-26', name: 'Ram Navami' },
  { date: '2026-04-03', name: 'Good Friday' },
  { date: '2026-05-01', name: 'Labour Day' },

  { date: '2026-09-14', name: 'Ganesh Chaturthi' },
  { date: '2026-10-02', name: 'Gandhi Jayanthi' },
  { date: '2026-10-19', name: 'Dussehra' },
  { date: '2026-10-20', name: 'Ayudha Pooja' },
  { date: '2026-10-21', name: 'Vijayadashami' },
  { date: '2026-11-09', name: 'Deepavali' },
  { date: '2026-11-10', name: 'Deepavali' },
  { date: '2026-12-25', name: 'Christmas' },
];

interface LeaveCalendarProps {
  compact?: boolean; // smaller version for forms
  selectable?: boolean;
  selectedDates?: string[];
  onToggleDate?: (dateStr: string) => void;
  onSelectDates?: (dates: string[]) => void;
  allowWeekends?: boolean;
}

const LeaveCalendar: React.FC<LeaveCalendarProps> = ({
  compact = false,
  selectable = false,
  selectedDates = [],
  onToggleDate,
  onSelectDates,
  allowWeekends = false
}) => {
  const { userData } = useAuth();
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [attendanceMap, setAttendanceMap] = useState<Map<string, AttendanceRecord>>(new Map());
  const [approvedLeaveMap, setApprovedLeaveMap] = useState<Map<string, string>>(new Map());
  const [loadingAttendance, setLoadingAttendance] = useState(false);

  const selectedSet = useMemo(() => new Set(selectedDates), [selectedDates]);

  const holidayMap = useMemo(() => {
    const map = new Map<string, string>();
    NATIONAL_HOLIDAYS.forEach(h => map.set(h.date, h.name));
    return map;
  }, []);

  // Fetch attendance for current month whenever month or user changes
  useEffect(() => {
    if (!userData?.uid) return;

    const fetchAttendance = async () => {
      setLoadingAttendance(true);
      try {
        const year = currentMonth.getFullYear();
        const month = currentMonth.getMonth() + 1; // 1-indexed
        const records = await getUserAttendanceHistory(userData.uid, year, month);
        const map = new Map<string, AttendanceRecord>();
        records.forEach(r => map.set(r.date, r));
        setAttendanceMap(map);
      } catch (err) {
        console.error('Error fetching attendance for calendar:', err);
      } finally {
        setLoadingAttendance(false);
      }
    };

    fetchAttendance();
  }, [userData?.uid, currentMonth]);

  // Fetch user's approved leaves to highlight them on the calendar
  useEffect(() => {
    if (!userData?.uid) {
      setApprovedLeaveMap(new Map());
      return;
    }

    const leaveTypeLabels: Record<string, string> = {
      earned: 'Earned Leave',
      casual: 'Casual Leave',
      paid: 'Paid Leave',
      comp_off: 'Comp Off',
      wfh: 'WFH',
      menstrual: 'Menstrual Leave'
    };

    const fetchApprovedLeaves = async () => {
      try {
        const leaves = await getEmployeeLeaves(userData.uid);
        const map = new Map<string, string>();
        leaves
          .filter(l => l.status === 'approved' && l.leaveType !== 'extra_work')
          .forEach(leave => {
            const label = leaveTypeLabels[leave.leaveType] || 'Leave';
            if (leave.selectedDates && leave.selectedDates.length > 0) {
              leave.selectedDates.forEach(dateStr => map.set(dateStr, label));
            } else {
              let d = startOfDay(new Date(leave.startDate));
              const end = startOfDay(new Date(leave.endDate));
              while (d <= end) {
                const dateStr = format(d, 'yyyy-MM-dd');
                if (!isWeekend(d) && !holidayMap.has(dateStr)) {
                  map.set(dateStr, label);
                }
                d = addDays(d, 1);
              }
            }
          });
        setApprovedLeaveMap(map);
      } catch (err) {
        console.error('Error fetching approved leaves for calendar:', err);
      }
    };

    fetchApprovedLeaves();
  }, [userData?.uid, holidayMap]);

  const handleSelectAbsentInMonth = () => {
    if (!onSelectDates) return;
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(monthStart);
    const todayStart = startOfDay(new Date());
    const absentDates: string[] = [];

    let d = monthStart;
    while (d <= monthEnd) {
      const dateStr = format(d, 'yyyy-MM-dd');
      const holiday = holidayMap.get(dateStr);
      const weekend = isWeekend(d);
      const today = isToday(d);
      const isPastDay = isBefore(startOfDay(d), todayStart);
      const isPresent = attendanceMap.has(dateStr);
      const isOnLeave = approvedLeaveMap.has(dateStr);

      if (isPastDay && !today && !weekend && !holiday && !isPresent && !isOnLeave) {
        absentDates.push(dateStr);
      }
      d = addDays(d, 1);
    }

    // Merge with any already-selected dates from other months
    const merged = Array.from(new Set([...selectedDates, ...absentDates])).sort();
    onSelectDates(merged);
  };

  const renderHeader = () => (
    <div className="cal-header">
      <button type="button" className="cal-nav-btn" onClick={() => setCurrentMonth(subMonths(currentMonth, 1))}>
        ‹
      </button>
      <h3 className="cal-month-title">
        {format(currentMonth, 'MMMM yyyy')}
        {loadingAttendance && <span className="cal-loading-dot" title="Loading attendance…"> ●</span>}
      </h3>
      <button type="button" className="cal-nav-btn" onClick={() => setCurrentMonth(addMonths(currentMonth, 1))}>
        ›
      </button>
    </div>
  );

  const renderDays = () => {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return (
      <div className="cal-days-row">
        {days.map(day => (
          <div key={day} className={`cal-day-label ${day === 'Sat' || day === 'Sun' ? 'weekend-label' : ''}`}>
            {day}
          </div>
        ))}
      </div>
    );
  };

  const renderCells = () => {
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(monthStart);
    const calStart = startOfWeek(monthStart);
    const calEnd = endOfWeek(monthEnd);
    const todayStart = startOfDay(new Date());

    const rows: React.ReactNode[] = [];
    let days: React.ReactNode[] = [];
    let day = calStart;

    while (day <= calEnd) {
      for (let i = 0; i < 7; i++) {
        const dateStr = format(day, 'yyyy-MM-dd');
        const inMonth = isSameMonth(day, monthStart);
        const holiday = holidayMap.get(dateStr);
        const weekend = isWeekend(day);
        const today = isToday(day);
        const isPastDay = isBefore(startOfDay(day), todayStart);

        // Attendance & approved leave status for this day
        const attendanceRecord = inMonth ? attendanceMap.get(dateStr) : undefined;
        const isPresent = !!attendanceRecord;
        const approvedLeave = inMonth ? approvedLeaveMap.get(dateStr) : undefined;
        const isOnLeave = !!approvedLeave && !isPresent;
        // Absent = past weekday in this month, not a holiday, not a weekend, not on approved leave, and no attendance record
        const isAbsent = inMonth && isPastDay && !today && !weekend && !holiday && !isPresent && !isOnLeave;

        const isSelected = selectedSet.has(dateStr);
        const isClickable = selectable && inMonth && (allowWeekends || (!weekend && !holiday));

        let cellClass = 'cal-cell';
        if (!inMonth) cellClass += ' cal-outside';
        if (weekend && inMonth) cellClass += ' cal-weekend';
        if (holiday && inMonth) cellClass += ' cal-holiday';
        if (today) cellClass += ' cal-today';
        if (isPresent && inMonth) cellClass += ' cal-present';
        if (isOnLeave && inMonth) cellClass += ' cal-on-leave';
        if (isAbsent) cellClass += ' cal-absent';
        if (isClickable) cellClass += ' cal-clickable';
        if (isSelected && inMonth) cellClass += ' cal-selected';

        let tooltipText = '';
        if (holiday && inMonth) tooltipText = holiday;
        else if (weekend && inMonth) tooltipText = 'Weekend';
        if (isPresent && inMonth) tooltipText = tooltipText ? `${tooltipText} · Present` : 'Present';
        else if (isOnLeave && inMonth) tooltipText = tooltipText ? `${tooltipText} · ${approvedLeave} (Approved)` : `${approvedLeave} (Approved)`;
        else if (isAbsent) tooltipText = tooltipText ? `${tooltipText} · Absent` : 'Absent';
        if (isClickable) tooltipText = tooltipText ? `${tooltipText} (Click to ${isSelected ? 'deselect' : 'select'})` : 'Click to select';

        days.push(
          <div
            key={dateStr}
            className={cellClass}
            title={tooltipText}
            onClick={() => isClickable && onToggleDate?.(dateStr)}
          >
            <span className="cal-date-num">{format(day, 'd')}</span>
            {holiday && inMonth && !compact && (
              <span className="cal-holiday-name">{holiday}</span>
            )}
            {holiday && inMonth && compact && (
              <span className="cal-holiday-dot" title={holiday}>•</span>
            )}
            {/* Attendance / Leave indicator dot */}
            {inMonth && !weekend && !holiday && isOnLeave && (
              <span className="cal-attend-dot on-leave" />
            )}
            {inMonth && !weekend && !holiday && !isOnLeave && isPastDay && !today && (
              <span className={`cal-attend-dot ${isPresent ? 'present' : 'absent'}`} />
            )}
          </div>
        );

        day = addDays(day, 1);
      }

      rows.push(
        <div className="cal-row" key={format(day, 'yyyy-MM-dd')}>
          {days}
        </div>
      );
      days = [];
    }

    return <div className="cal-body">{rows}</div>;
  };

  return (
    <div className={`leave-calendar ${compact ? 'compact' : ''}`}>
      {renderHeader()}
      {renderDays()}
      {renderCells()}
      <div className="cal-legend">
        <span className="cal-legend-item">
          <span className="cal-legend-dot weekend-dot"></span> Weekend
        </span>
        <span className="cal-legend-item">
          <span className="cal-legend-dot holiday-dot"></span> Holiday
        </span>
        <span className="cal-legend-item">
          <span className="cal-legend-dot today-dot"></span> Today
        </span>
        <span className="cal-legend-item">
          <span className="cal-legend-dot present-dot"></span> Present
        </span>
        <span className="cal-legend-item">
          <span className="cal-legend-dot absent-dot"></span> Absent
        </span>
        <span className="cal-legend-item">
          <span className="cal-legend-dot leave-dot"></span> On Leave
        </span>
        {selectable && (
          <span className="cal-legend-item">
            <span className="cal-legend-dot selected-dot"></span> Selected
          </span>
        )}
      </div>
      {selectable && onSelectDates && !allowWeekends && (
        <div className="cal-quick-actions">
          <button
            type="button"
            className="cal-quick-btn"
            onClick={handleSelectAbsentInMonth}
            disabled={loadingAttendance}
          >
            Select All Absent Days in {format(currentMonth, 'MMM')}
          </button>
        </div>
      )}
    </div>
  );
};

export default LeaveCalendar;
