import { db } from './db'

export const DEFAULT_LEAVE_YEAR = 2027
export const DEFAULT_LEAVE_DAYS = 25

export function leaveCycleStart(year: number): string {
  return `${year}-01-01`
}

export function leaveCycleEnd(year: number): string {
  return `${year}-12-31`
}

export function isValidLeaveYear(year: unknown): year is number {
  const n = typeof year === 'number' ? year : parseInt(String(year), 10)
  return Number.isInteger(n) && n >= 2000 && n <= 2100
}

export function yearFromDateValue(value: string | Date | null | undefined): number | null {
  if (!value) return null
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4})/)
    if (match) return parseInt(match[1], 10)
  }
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.getUTCFullYear()
}

export async function ensureLeaveSettingsSchema() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.leave_settings (
      id int PRIMARY KEY,
      excluded_weekdays int[] NOT NULL DEFAULT '{}',
      leave_year int NOT NULL DEFAULT ${DEFAULT_LEAVE_YEAR},
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `)
  await db.query(`
    ALTER TABLE public.leave_settings
    ADD COLUMN IF NOT EXISTS leave_year int NOT NULL DEFAULT ${DEFAULT_LEAVE_YEAR}
  `)
  await db.query(`
    CREATE TABLE IF NOT EXISTS public.holidays (
      id bigserial PRIMARY KEY,
      holiday_date date NOT NULL,
      name text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT holidays_unique_date UNIQUE (holiday_date)
    );
  `)
  await db.query(
    `INSERT INTO public.leave_settings (id, leave_year)
     VALUES (1, $1)
     ON CONFLICT (id) DO NOTHING`,
    [DEFAULT_LEAVE_YEAR]
  )
}

export async function getLeaveYear(): Promise<number> {
  await ensureLeaveSettingsSchema()
  const result = await db.query(
    'SELECT leave_year FROM public.leave_settings WHERE id = 1'
  )
  const year = parseInt(String(result.rows[0]?.leave_year ?? DEFAULT_LEAVE_YEAR), 10)
  return isValidLeaveYear(year) ? year : DEFAULT_LEAVE_YEAR
}

export async function ensureBalancesForYear(year: number) {
  await db.query(
    `
    INSERT INTO leave_balances (user_id, year, days_allocated, days_used)
    SELECT
      p.id,
      $1,
      COALESCE(prev.days_allocated, $2),
      0
    FROM profiles p
    LEFT JOIN LATERAL (
      SELECT days_allocated
      FROM leave_balances
      WHERE user_id = p.id
      ORDER BY year DESC
      LIMIT 1
    ) prev ON true
    WHERE p.role = 'employee'
      AND NOT EXISTS (
        SELECT 1
        FROM leave_balances lb
        WHERE lb.user_id = p.id AND lb.year = $1
      )
    ON CONFLICT DO NOTHING
    `,
    [year, DEFAULT_LEAVE_DAYS]
  )
}

export async function syncLeaveCycleStart(year: number) {
  await db.query(
    `UPDATE profiles
     SET leave_cycle_start = $1::date,
         updated_at = NOW()
     WHERE leave_cycle_start IS DISTINCT FROM $1::date`,
    [leaveCycleStart(year)]
  )
}

export async function prepareLeaveYear(year?: number): Promise<number> {
  const leaveYear = year ?? (await getLeaveYear())
  await ensureBalancesForYear(leaveYear)
  await syncLeaveCycleStart(leaveYear)
  return leaveYear
}

export async function setLeaveYear(year: number): Promise<number> {
  if (!isValidLeaveYear(year)) {
    throw new Error('Invalid leave year')
  }
  await ensureLeaveSettingsSchema()
  await db.query(
    `INSERT INTO public.leave_settings (id, leave_year)
     VALUES (1, $1)
     ON CONFLICT (id) DO UPDATE
     SET leave_year = EXCLUDED.leave_year,
         updated_at = NOW()`,
    [year]
  )
  await prepareLeaveYear(year)
  return year
}
