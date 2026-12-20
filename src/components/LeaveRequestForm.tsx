'use client'

import { useEffect, useMemo, useState } from 'react'
import DateRangePicker from './DateRangePicker'

interface LeaveRequestFormProps {
  onSuccess: () => void
  onCancel: () => void
}

export default function LeaveRequestForm({ onSuccess, onCancel }: LeaveRequestFormProps) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [showReason, setShowReason] = useState(false)
  const [formData, setFormData] = useState({
    startDate: '',
    endDate: '',
    reason: ''
  })
  const [excludedWeekdays, setExcludedWeekdays] = useState<number[]>([])
  const [holidays, setHolidays] = useState<Array<{ holiday_date: string; name: string }>>([])
  const [disabledDates, setDisabledDates] = useState<Set<string>>(new Set())
  const [leaveYear, setLeaveYear] = useState(2027)

  // Load settings and user's existing leave to build disabled calendar dates
  useEffect(() => {
    (async () => {
      try {
        const token = localStorage.getItem('auth_token')
        if (!token) return
        // Fetch settings, user's leave, and position capacity
        const [resSettings, resMyLeave, resCapacity] = await Promise.all([
          fetch('/api/settings/leave', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/employee/my-leave', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/leave-requests/position-capacity', { headers: { Authorization: `Bearer ${token}` } }),
        ])
        const dataSettings = await resSettings.json()
        if (resSettings.ok && dataSettings.success) {
          setExcludedWeekdays(dataSettings.settings?.excluded_weekdays || [])
          setHolidays(dataSettings.holidays || [])
          setLeaveYear(dataSettings.settings?.leave_year || 2027)
        }
        const disabled = new Set<string>()

        // Add user's existing leave dates
        const dataMyLeave = await resMyLeave.json()
        if (resMyLeave.ok && dataMyLeave.success) {
          const requests = (dataMyLeave.leaveRequests || []) as Array<{ start_date: string; end_date: string; status: string }>
          const active = requests.filter(r => r.status === 'pending' || r.status === 'approved')
          for (const r of active) {
            const s = new Date(r.start_date)
            const e = new Date(r.end_date)
            // iterate inclusive range in UTC
            const cur = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate()))
            const end = new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate()))
            while (cur.getTime() <= end.getTime()) {
              disabled.add(cur.toISOString().split('T')[0])
              cur.setUTCDate(cur.getUTCDate() + 1)
            }
          }
        }

        // Add dates at capacity for user's position
        const dataCapacity = await resCapacity.json()
        if (resCapacity.ok && dataCapacity.success) {
          for (const date of dataCapacity.disabledDates || []) {
            disabled.add(date)
          }
        }

        setDisabledDates(disabled)
      } catch {
        // ignore
      }
    })()
  }, [])


  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const token = localStorage.getItem('auth_token')
      if (!token) {
        setError('Authentication required')
        return
      }

      const response = await fetch('/api/leave-requests/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(formData)
      })

      const result = await response.json()

      if (response.ok && result.success) {
        onSuccess()
      } else {
        setError(result.error || 'Failed to submit leave request')
      }
    } catch (error) {
      console.error('Error submitting leave request:', error)
      setError('An error occurred while submitting your request')
    } finally {
      setLoading(false)
    }
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target
    setFormData(prev => ({ ...prev, [name]: value }))
  }

  // Calculate working days for preview - leave runs 7 days a week, only exclude holidays
  const calculateWorkingDays = (startDate: string, endDate: string): number => {
    if (!startDate || !endDate) return 0
    const s = new Date(startDate)
    const e = new Date(endDate)
    const startUTC = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate()))
    const endUTC = new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate()))
    let count = 0
    const current = new Date(startUTC)
    const holidaySet = new Set(holidays.map((h) => h.holiday_date))
    while (current.getTime() <= endUTC.getTime()) {
      const dateStr = current.toISOString().split('T')[0]
      // Count all days except holidays (leave runs 7 days/week)
      if (!holidaySet.has(dateStr)) {
        count++
      }
      current.setUTCDate(current.getUTCDate() + 1)
    }
    return count
  }

  const workingDays = calculateWorkingDays(formData.startDate, formData.endDate)

  // Build a dynamic summary of exclusions within the selected period
  const excludedSummary = useMemo(() => {
    const { startDate, endDate } = formData
    if (!startDate || !endDate) return ''
    const s = new Date(startDate)
    const e = new Date(endDate)
    const startUTC = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate()))
    const endUTC = new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate()))

    // Weekday names aligned with getUTCDay()
    const weekdayNames = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']

    // Which excluded weekdays actually occur in the selected range
    const occurred = new Set<number>()
    const d = new Date(startUTC)
    while (d.getTime() <= endUTC.getTime()) {
      const dow = d.getUTCDay()
      if (excludedWeekdays.includes(dow)) occurred.add(dow)
      d.setUTCDate(d.getUTCDate() + 1)
    }
    const occurredWeekdayNames = Array.from(occurred).sort((a,b)=>a-b).map(i => weekdayNames[i])

    // Holidays within range
    const holidaysInRange = holidays.filter(h => h.holiday_date >= startDate && h.holiday_date <= endDate)

    const parts: string[] = []
    if (occurredWeekdayNames.length) parts.push(`Weekdays: ${occurredWeekdayNames.join(', ')}`)
    if (holidaysInRange.length) parts.push(`Holidays: ${holidaysInRange.map(h => `${h.holiday_date} ${h.name}`).join('; ')}`)

    return parts.join(' | ')
  }, [formData.startDate, formData.endDate, excludedWeekdays, holidays])

  return (
    <div className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50">
      <div className="relative top-20 mx-auto p-5 border w-96 shadow-lg rounded-md bg-white">
        <div className="mt-3">
          <h3 className="text-lg font-medium text-gray-900 mb-4">Request Leave</h3>

          {error && (
            <div className="mb-4 bg-red-50 border-l-4 border-red-500 text-red-700 px-4 py-3 rounded shadow-sm">
              <div className="flex items-start">
                <div className="flex-shrink-0">
                  <svg className="h-5 w-5 text-red-500" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
                  </svg>
                </div>
                <div className="ml-3">
                  <p className="text-sm font-medium">{error}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setError('')}
                  className="ml-auto flex-shrink-0 text-red-500 hover:text-red-700"
                >
                  <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                  </svg>
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Select date range
              </label>
              <DateRangePicker
                startDate={formData.startDate || undefined}
                endDate={formData.endDate || undefined}
                onChange={(s, e) => setFormData(prev => ({ ...prev, startDate: s || '', endDate: e || '' }))}
                disabledDates={disabledDates}
                minDate={new Date().toISOString().split('T')[0]}
                leaveYear={leaveYear}
              />
            </div>

            {workingDays > 0 && (
              <div className="bg-blue-50 border border-blue-200 rounded-md p-3">
                <p className="text-sm text-blue-700">
                  <strong>Working days:</strong> {workingDays} day{workingDays !== 1 ? 's' : ''}
                </p>
                <p className="text-xs text-blue-600 mt-1">
                  {excludedSummary ? `Excluded this period: ${excludedSummary}` : '(No exclusions configured in this period)'}
                </p>
              </div>
            )}

            {!showReason ? (
              <div>
                <button
                  type="button"
                  onClick={() => setShowReason(true)}
                  className="text-sm text-blue-600 hover:text-blue-800 underline"
                >
                  + Add reason (optional)
                </button>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="reason" className="block text-sm font-medium text-gray-700">
                    Reason (optional)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setShowReason(false)
                      setFormData(prev => ({ ...prev, reason: '' }))
                    }}
                    className="text-xs text-gray-500 hover:text-gray-700"
                  >
                    Remove
                  </button>
                </div>
                <textarea
                  id="reason"
                  name="reason"
                  value={formData.reason}
                  onChange={handleInputChange}
                  rows={3}
                  placeholder="Please provide a reason for your leave request..."
                  className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            )}

            <div className="flex justify-end space-x-3 pt-4">
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 border border-gray-300 rounded-md shadow-sm text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || !formData.startDate || !formData.endDate}
                className="px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? 'Submitting...' : 'Submit Request'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
