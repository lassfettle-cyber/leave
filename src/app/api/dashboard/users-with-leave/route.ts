import { NextRequest, NextResponse } from 'next/server'
import jwt from 'jsonwebtoken'
import { db } from '@/lib/db'
import { prepareLeaveYear } from '@/lib/leaveYear'

const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret'

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization')
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Authorization token required' },
        { status: 401 }
      )
    }

    const token = authHeader.substring(7)
    jwt.verify(token, JWT_SECRET)

    const leaveYear = await prepareLeaveYear()
    const result = await db.query(`
      SELECT
        p.id,
        p.first_name,
        p.last_name,
        (p.first_name || ' ' || p.last_name) as full_name,
        p.phone,
        p.email,
        lb.days_allocated,
        lb.days_used,
        (lb.days_allocated - lb.days_used) as days_remaining,
        lb.year
      FROM profiles p
      JOIN leave_balances lb ON lb.user_id = p.id AND lb.year = $1
      WHERE p.role = 'employee'
        AND (lb.days_allocated - lb.days_used) > 0
      ORDER BY days_remaining DESC
    `, [leaveYear])

    return NextResponse.json({
      success: true,
      data: result.rows
    })
  } catch (error) {
    console.error('Error fetching users with leave:', error)
    return NextResponse.json(
      { error: 'Failed to fetch users with leave' },
      { status: 500 }
    )
  }
}
