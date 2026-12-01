import { addCalendarDays, isOnOrBefore } from '../../lib/dates'
import {
  calculateDayBudget,
  isExpenseDue,
  type DayBudgetInput,
  type DayBudgetResult,
  type KnownExpense,
} from '../DayBudget/calculate'

export interface WeekBudgetInput extends DayBudgetInput {
  /** Length of the budgeting window. Defaults to 7. */
  periodDays?: number
}

export interface WeekBudgetResult extends DayBudgetResult {
  periodDays: number
  /** Inclusive last day of the budgeting window (from date + periodDays − 1). */
  periodEndDate: Date
  weekBudget: number
  /**
   * Known expenses reserved for this budgeting window: undated, or due after
   * the from-date through period end. Stays stable through the period so 75/25
   * at the end is not skewed when those due dates have already passed.
   */
  periodReservedExpenseTotal: number
}

export interface Rule7525Input {
  weeklyBudget: number
  /** Available sum at the start of the period */
  availableSum: number
  /** Balance / available sum left at the end of the period */
  endBalance: number
  /** Upcoming known expenses already reserved in the weekly plan */
  upcomingExpenseTotal: number
}

export interface Rule7525Result {
  weeklyBudget: number
  availableSum: number
  endBalance: number
  upcomingExpenseTotal: number
  /** Derived: start − end − reserved expenses */
  actualSpending: number
  unspentAllowance: number
  /** 25% of unspent — transfer to savings */
  savingsTransfer: number
  /** 75% of unspent — remains in account */
  retainedSurplus: number
  hasUnspent: boolean
}

const DEFAULT_PERIOD_DAYS = 7
const MIN_PERIOD_DAYS = 1
const MAX_PERIOD_DAYS = 14

export function clampPeriodDays(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PERIOD_DAYS
  return Math.min(MAX_PERIOD_DAYS, Math.max(MIN_PERIOD_DAYS, Math.round(value)))
}

/** Expenses expected to leave during the window (for 75/25 reconciliation). */
export function periodReservedExpenseTotal(
  expenses: KnownExpense[],
  startDate: Date,
  periodEndDate: Date,
): number {
  let total = 0
  for (const expense of expenses) {
    const amount = Math.max(0, expense.amount)
    if (!expense.dueDate) {
      total += amount
      continue
    }
    // Already due at period start — should already be reflected in the sum.
    if (isExpenseDue(expense, startDate)) continue
    // Due after the window — still in the end balance if unpaid; leave out.
    if (!isOnOrBefore(expense.dueDate, periodEndDate)) continue
    total += amount
  }
  return total
}

export function calculateWeekBudget(
  input: WeekBudgetInput,
): WeekBudgetResult | null {
  // Anchor due/upcoming to the from-date (not "today") so expenses that fall
  // inside the window stay reserved for planning and 75/25 through period end.
  const day = calculateDayBudget({
    ...input,
    referenceDate: input.startDate,
  })
  if (!day) return null

  const requested = clampPeriodDays(input.periodDays ?? DEFAULT_PERIOD_DAYS)
  const periodDays = Math.min(requested, day.daysRemaining)
  const weekBudget = day.dailyBudget * periodDays
  const periodEndDate = addCalendarDays(input.startDate, periodDays - 1)

  return {
    ...day,
    periodDays,
    periodEndDate,
    weekBudget,
    periodReservedExpenseTotal: periodReservedExpenseTotal(
      input.expenses,
      input.startDate,
      periodEndDate,
    ),
  }
}

/**
 * Weekly 75/25 from end balance:
 * spending = available sum − end balance − reserved known expenses
 * unspent = weekly budget − spending
 * 25% of unspent → savings, 75% remains in the account.
 */
export function calculate7525(input: Rule7525Input): Rule7525Result | null {
  const {
    weeklyBudget,
    availableSum,
    endBalance,
    upcomingExpenseTotal,
  } = input

  if (
    !Number.isFinite(weeklyBudget) ||
    !Number.isFinite(availableSum) ||
    !Number.isFinite(endBalance) ||
    !Number.isFinite(upcomingExpenseTotal) ||
    weeklyBudget < 0 ||
    availableSum < 0 ||
    endBalance < 0 ||
    upcomingExpenseTotal < 0
  ) {
    return null
  }

  const actualSpending =
    availableSum - endBalance - upcomingExpenseTotal
  const unspentAllowance = weeklyBudget - actualSpending

  if (unspentAllowance <= 0) {
    return {
      weeklyBudget,
      availableSum,
      endBalance,
      upcomingExpenseTotal,
      actualSpending,
      unspentAllowance,
      savingsTransfer: 0,
      retainedSurplus: 0,
      hasUnspent: false,
    }
  }

  return {
    weeklyBudget,
    availableSum,
    endBalance,
    upcomingExpenseTotal,
    actualSpending,
    unspentAllowance,
    savingsTransfer: unspentAllowance * 0.25,
    retainedSurplus: unspentAllowance * 0.75,
    hasUnspent: true,
  }
}

export { DEFAULT_PERIOD_DAYS, MIN_PERIOD_DAYS, MAX_PERIOD_DAYS }
