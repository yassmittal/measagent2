import type { Db } from 'mongodb';
import { chatUsageCollection, usersCollection } from '../../shared/collections.js';
import { CHAT_DAILY_TURN_LIMIT_PER_ACCOUNT } from '../../shared/constants.js';

/**
 * The daily turn counters behind chat. A turn is spent when it is accepted, not
 * when it finishes, so a turn that fails at the model still counts: the bill
 * was run up either way. Both days are UTC.
 */

function toUtcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Spend one of an account's turns for today. Atomic, so parallel requests from
 * one account cannot all take the last one. False once the day's are gone.
 */
export async function spendAccountChatTurn(db: Db, userId: string, now: Date): Promise<boolean> {
  const today = toUtcDay(now);
  const result = await usersCollection(db).updateOne(
    {
      _id: userId,
      $or: [
        { 'chatBudget.day': { $ne: today } },
        { 'chatBudget.used': { $lt: CHAT_DAILY_TURN_LIMIT_PER_ACCOUNT } },
      ],
    },
    [
      {
        $set: {
          chatBudget: {
            $cond: [
              { $eq: ['$chatBudget.day', today] },
              { day: today, used: { $add: ['$chatBudget.used', 1] } },
              { day: today, used: 1 },
            ],
          },
        },
      },
    ]
  );
  return result.modifiedCount === 1;
}

/**
 * Count one turn against the whole service's day and return the new total.
 * Refused turns are counted too, which is harmless: the answer for the rest of
 * the day is already no. Callers compare the total against the ceiling.
 */
export async function countServiceChatTurn(db: Db, now: Date): Promise<number> {
  const usage = await chatUsageCollection(db).findOneAndUpdate(
    { _id: toUtcDay(now) },
    { $inc: { turns: 1 } },
    { upsert: true, returnDocument: 'after' }
  );
  return usage?.turns ?? 1;
}
