/**
 * Called once per marketplace account deletion/closure notification.
 *
 * This is the part eBay is actually asking you to implement: erase every copy of
 * this user's data you hold, including derived records, caches, backups you can
 * reach, and analytics exports.
 *
 * `data` is the notification payload's `notification.data`:
 *   { username, userId, eiasToken }
 *
 * Throwing here does NOT change the HTTP response — the endpoint has already
 * committed to a 200 so eBay stops retrying. Anything that can fail should be
 * queued/persisted rather than done inline, so it can be retried on your side.
 */
export async function deleteUserData(data, context = {}) {
  const { username, userId, eiasToken } = data;

  console.log('[ebay] account deletion request', {
    notificationId: context.notificationId,
    username,
    userId,
    eiasToken,
  });

  // TODO: replace with real deletion, e.g.
  //   await db.users.deleteMany({ ebayUserId: userId });
  //   await db.orders.deleteMany({ ebayUserId: userId });
  //   await cache.del(`user:${userId}`);
  //   await queue.publish('gdpr.purge', { userId, eiasToken });
}
